// The copy for a reviewer: opened from the disk with no network, commented on, and brought back.
import AxeBuilder from '@axe-core/playwright';
import { expect, test as base, type Page } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { startEngine, type Engine } from './engine';

const test = base.extend<{ engine: Engine }>({
  // eslint-disable-next-line no-empty-pattern
  engine: async ({}, run) => {
    const engine = await startEngine();
    await run(engine);
    await engine.stop();
  },
});

/** Export a copy and open it with no network. Gives what it asked for beside itself, and what went wrong. */
async function open(page: Page, engine: Engine, access: 'view' | 'comment') {
  await engine.call('export', { format: 'review', access });
  const file = engine.at('.design-canvas/exports/designs/approvals/approvals-review.html');
  const url = pathToFileURL(file).href;
  const asked: string[] = [];
  page.on('request', (r) => {
    if (r.url() !== url && !/^(blob|data|about):/.test(r.url())) asked.push(r.url());
  });
  page.on('console', (m) => {
    if (m.type() === 'error') asked.push(m.text());
  });
  page.on('pageerror', (e) => asked.push(e.message));
  await page.context().setOffline(true);
  await page.goto(url);
  return asked;
}

const heading = (page: Page) =>
  page.frameLocator('iframe[title="Launch poster"]').locator('h1').first();

/** Press the poster's heading and write there. */
async function place(page: Page, text: string) {
  const box = (await page.locator('iframe[title="Launch poster"]').boundingBox())!;
  const zoom = box.width / 640;
  await page.mouse.click(box.x + 150 * zoom, box.y + 70 * zoom);
  await page.getByRole('textbox', { name: 'Comment' }).fill(text);
  await page.keyboard.press('Control+Enter');
}

async function comment(page: Page, text: string) {
  await page.keyboard.press('c');
  await place(page, text);
}

const axe = async (page: Page) =>
  expect((await new AxeBuilder({ page }).exclude('iframe').analyze()).violations).toEqual([]);

test('a reviewer comments in one file, offline, and the comments come back', async ({
  engine,
  page,
}) => {
  const asked = await open(page, engine, 'comment');
  await expect(page).toHaveTitle('Approvals');
  const welcome = page.getByRole('dialog', { name: 'Review Approvals' });
  await axe(page);
  await welcome.getByRole('button', { name: 'Start' }).click();
  await expect(welcome.getByRole('alert')).toBeVisible();
  await welcome.getByRole('textbox', { name: 'Your name' }).fill('Dana Reyes');
  await page.keyboard.press('Enter');
  await expect(welcome).toHaveCount(0);
  await expect(heading(page)).toBeVisible();

  await comment(page, 'Could this be @claude shorter?');
  const thread = page.getByRole('dialog', { name: 'Comments on Heading 1, Launch poster' });
  await expect(thread).toContainText('Dana Reyes');
  await expect(thread).not.toContainText(/\bAI\b|Claude/);
  await expect(thread.getByRole('button', { name: 'Resolve' })).toHaveCount(0);
  await axe(page);

  // It is still there when the file is opened again.
  await page.reload();
  await expect(page.locator('.dz-pin[data-thread]')).toHaveCount(1);
  await expect(page.getByText('Your comments are only in this browser')).toBeVisible();

  // Another name goes on what was said before too.
  await page.getByRole('button', { name: /Change your name/ }).click();
  await welcome.getByRole('textbox', { name: 'Your name' }).fill('Dana R');
  await page.keyboard.press('Enter');

  // One that is written and not sent is not left out without a word.
  const more = page.getByRole('textbox', { name: 'Reply' });
  await page.locator('.dz-pin[data-thread]').click();
  await more.fill('And bolder');
  await page.getByRole('button', { name: 'Save comments' }).click();
  await expect(page.locator('.dz-notice')).toContainText('nothing was saved');
  await more.fill('');
  await page.keyboard.press('Escape');

  const saving = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Save comments' }).click();
  const download = await saving;
  expect(download.suggestedFilename()).toBe('approvals-comments-dana-r.json');
  await expect(page.getByText('Your comments are only in this browser')).toHaveCount(0);
  // The status begins where the title over it does.
  const count = await page.getByText(/^\d+ artboards?$/).boundingBox();
  expect(count!.x).toBe(16);
  expect(asked).toEqual([]);

  const said = await engine.call('import_comments', { file: await download.path() });
  expect(said).toContain('Could this be @claude shorter?');
  const [back] = engine.threads();
  expect(back).toMatchObject({
    anchor: { artboard: 'poster', quote: 'Requests, sorted' },
    comments: [{ author: { kind: 'person', name: 'Dana R' }, via: 'copy' }],
  });
  const { elements } = (back as unknown as { anchor: { elements: string[] } }).anchor;
  expect(engine.source('poster')).toContain(`data-dc-id="${elements[0]}"`);
  expect(readFileSync(await download.path(), 'utf8')).not.toContain('toClaude');

  // The person sees it where the reviewer put it.
  await page.context().setOffline(false);
  await page.goto(engine.url);
  await page.locator('.dz-pin[data-thread]').click();
  await expect(thread).toContainText('from a copy');
  await expect(thread.getByRole('button', { name: 'Edit the comment' })).toHaveCount(0);
});

test('a comment has a name on it, and two tabs with the copy keep up with each other', async ({
  engine,
  page,
  context,
}) => {
  await open(page, engine, 'comment');
  await page.getByRole('button', { name: 'Only look' }).click();
  await page.getByRole('button', { name: 'Comments', exact: true }).click();
  // Its heading is as wide as the card, and of its color.
  const [card, head] = await page
    .locator('.dz-threads, .dz-threads > .dz-kit-head')
    .evaluateAll((all) => all.map((el) => [el.clientWidth, getComputedStyle(el).backgroundColor]));
  expect(head).toEqual(card);
  await page.locator('.dz-comments').getByRole('button', { name: 'Comment', exact: true }).click();
  await page.getByRole('textbox', { name: 'Your name' }).fill('Dana');
  await page.keyboard.press('Enter');
  // What was begun goes on.
  await expect(page.locator('.dz-aiming')).toBeVisible();
  await place(page, 'First');

  const other = await context.newPage();
  await other.goto(page.url());
  await expect(heading(other)).toBeVisible();
  const pins = (on: Page) => on.locator('.dz-pin[data-thread]');
  await expect(pins(other)).toHaveCount(1);
  await comment(other, 'Second');
  await expect(pins(page)).toHaveCount(2);
  await page.keyboard.press('Escape');
  await comment(page, 'Third');
  await expect(pins(other)).toHaveCount(3);
  await other.reload();
  await expect(pins(other)).toHaveCount(3);
});

test('comments that do not fit in the browser stay on the page', async ({
  engine,
  page,
  context,
}) => {
  await open(page, engine, 'comment');
  await page.getByRole('textbox', { name: 'Your name' }).fill('Dana');
  await page.keyboard.press('Enter');
  // A comment is about the element under it only once that is drawn, and its card opens elsewhere.
  await expect(heading(page)).toBeVisible();
  await comment(page, 'First');
  const other = await context.newPage();
  await other.goto(page.url());
  await expect(heading(other)).toBeVisible();
  const pins = (on: Page) => on.locator('.dz-pin[data-thread]');
  await expect(pins(other)).toHaveCount(1);
  await page.evaluate(() => {
    const put = Storage.prototype.setItem;
    Storage.prototype.setItem = function (key: string, value: string) {
      if (key.endsWith('.said')) throw new DOMException('full', 'QuotaExceededError');
      put.call(this, key, value);
    };
  });
  await page.keyboard.press('Escape');
  await comment(page, 'Second');
  await expect(pins(page)).toHaveCount(2);
  // The other tab has not heard of the second one, and stores what it has.
  await comment(other, 'Third');
  await expect(pins(page)).toHaveCount(3);
  // What is taken away there goes here too, and what never got there stays.
  await pins(other).first().click();
  await other.getByRole('button', { name: 'More' }).click();
  await other.getByRole('menuitem', { name: 'Delete the thread' }).click();
  await other.getByRole('button', { name: 'Delete', exact: true }).click();
  await expect(pins(page)).toHaveCount(2);
  await expect(page.getByText('Second').first()).toBeVisible();
});

test('a copy cannot be changed, and one only to look at has no comments', async ({
  engine,
  page,
}) => {
  const asked = await open(page, engine, 'view');
  await expect(heading(page)).toBeVisible();
  await expect(page.getByRole('button', { name: /omment/ })).toHaveCount(0);
  await axe(page);
  const poster = page.locator('iframe[title="Launch poster"]');
  const before = (await poster.boundingBox())!;
  await page.mouse.click(before.x + before.width / 2, before.y + before.height / 2);
  for (const key of ['ArrowRight', 'Delete', 'c', 'Control+z', 'Enter'])
    await page.keyboard.press(key);
  await page.keyboard.type('words');
  expect(await poster.boundingBox()).toEqual(before);
  await expect(page.locator('.dz-aiming, .dz-handle')).toHaveCount(0);
  await expect(heading(page)).toHaveText('Requests, sorted');

  // Playing works as on the canvas.
  await page.getByRole('button', { name: 'Play', exact: true }).click();
  await expect(page.locator('.dz-playbar')).toBeVisible();
  const playing = page.frameLocator('iframe[title="Launch poster, playing"]');
  await expect(playing.locator('h1')).toBeVisible();
  await page.getByRole('button', { name: 'Stop playing' }).click();
  await expect(page.locator('.dz-playbar')).toHaveCount(0);
  expect(asked).toEqual([]);
});

test('the small buttons of a copy say what they do', async ({ engine, page }) => {
  await open(page, engine, 'view');
  await page.locator('.dz-label', { hasText: 'Launch poster' }).hover();
  await page.getByRole('button', { name: 'Play from Launch poster' }).hover();
  await expect(page.getByRole('tooltip')).toContainText('Play from here');
});

test('a copy opens with the sample data it was made with', async ({ engine, page }) => {
  const source = `export const samples = { few: 'Two rows', many: 'Ninety rows' };
export default ({ sample = samples.few }) => <main><h1>{sample}</h1></main>;
`;
  const list = { id: 'list', name: 'List', width: 300, height: 200, source };
  await engine.call('add_artboard', { artboards: [list] });
  await engine.call('export', { format: 'review', samples: { list: 'many' } });
  const file = engine.at('.design-canvas/exports/designs/approvals/approvals-review.html');
  await page.goto(pathToFileURL(file).href);
  await expect(
    page.frameLocator('iframe[title="List"]').getByRole('heading', { name: 'Ninety rows' }),
  ).toBeVisible();
});

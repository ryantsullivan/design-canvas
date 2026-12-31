// Taking back what Claude did last, on the real engine: what it changed at once, what it suggested, and
// what of that the person accepted.
import { existsSync, readdirSync } from 'node:fs';
import type { Locator, Page } from '@playwright/test';
import { expect } from '@playwright/test';
import { resized, type Canvas } from './canvas';
import { DESIGN, test, type Engine } from './engine';

const notice = (page: Page) => page.locator('.dz-notice');
const code = (engine: Engine) => engine.source('poster');
const has = (engine: Engine, text: string) => expect.poll(() => code(engine)).toContain(text);

/** What the page puts in the browser's console as an error. */
function errors(page: Page): string[] {
  const all: string[] = [];
  page.on('console', (m) => m.type() === 'error' && all.push(m.text()));
  return all;
}

const add = (engine: Engine, name: string) =>
  engine.call('add_artboard', { mode: 'direct', artboards: [{ name }] });

async function suggest(engine: Engine, to: string) {
  const read = await engine.call('read_design', { artboard: 'poster' });
  const based_on = /\\"version\\": ?\\"(\w+)\\"/.exec(read)?.[1];
  const source = engine.read(`${DESIGN}/artboards/poster.tsx`).replace('Requests, sorted', to);
  const how = { mode: 'suggest', reason: 'Shorter.' };
  await engine.call('write_artboard', { artboard: 'poster', source, based_on, ...how });
}

const accept = async (page: Page) => {
  await page.getByRole('button', { name: 'Accept the suggestion for Launch poster' }).click();
  await expect(page.getByRole('article')).toHaveCount(0);
};

/** Move a box of the poster by one, as the person. */
async function move(canvas: Canvas, page: Page) {
  await canvas.frame('Launch poster').locator('h1').waitFor();
  await page.waitForTimeout(100);
  await canvas.click('Launch poster', 100, 300);
  await expect(canvas.picked).toHaveCount(1);
  await page.keyboard.press('Alt+ArrowDown');
}

test('Alt+Z takes back what was accepted last, and leaves what Claude made before', async ({
  engine,
  canvas,
  page,
}) => {
  const wrong = errors(page);
  await page.goto(engine.url);
  await add(engine, 'Made by Claude');
  await expect(canvas.label('Made by Claude')).toBeVisible();
  await suggest(engine, 'Decide faster');
  await accept(page);
  await has(engine, 'Decide faster');

  await page.keyboard.press('Alt+z');
  await has(engine, 'Requests, sorted');
  await expect(canvas.card('Launch poster')).toBeVisible();
  await expect(canvas.label('Made by Claude')).toBeVisible();
  await expect(notice(page)).toContainText('The change you accepted last is open again.');
  await notice(page).getByRole('button', { name: 'Redo' }).click();
  await has(engine, 'Decide faster');
  await expect(canvas.card('Launch poster')).toHaveCount(0);
  await expect(notice(page)).toHaveCount(0);

  // The same step by hand, back and forth, and then the key once more.
  await page.keyboard.press('Control+z');
  await has(engine, 'Requests, sorted');
  await page.keyboard.press('Control+Shift+z');
  await has(engine, 'Decide faster');
  await page.keyboard.press('Alt+z');
  await has(engine, 'Requests, sorted');
  await page.keyboard.press('Control+Shift+z');
  await has(engine, 'Decide faster');
  await expect(canvas.label('Made by Claude')).toBeVisible();
  expect(wrong).toEqual([]);
});

test('Alt+Z passes over what the person did after they accepted', async ({
  engine,
  canvas,
  page,
}) => {
  await page.goto(engine.url);
  await suggest(engine, 'Decide faster');
  await accept(page);
  await has(engine, 'Decide faster');
  await move(canvas, page);
  await has(engine, 'top: 241');
  await page.keyboard.press('Alt+z');
  await has(engine, 'Requests, sorted');
  expect(code(engine)).toContain('top: 241');
  // The person's own undo is about what they did, and does not bring Claude's words back.
  await page.keyboard.press('Control+z');
  await expect.poll(() => code(engine)).not.toContain('top: 241');
  expect(code(engine)).toContain('Requests, sorted');
  // Redo has both, the last one first.
  await page.keyboard.press('Control+Shift+z');
  await has(engine, 'top: 241');
  expect(code(engine)).toContain('Requests, sorted');
  await page.keyboard.press('Control+Shift+z');
  await has(engine, 'Decide faster');
  expect(code(engine)).toContain('top: 241');
});

test('Alt+Z takes away what is only suggested, then what was made, and says what went', async ({
  engine,
  canvas,
  page,
}) => {
  const wrong = errors(page);
  await page.goto(engine.url);
  await add(engine, 'Made by Claude');
  const made = canvas.label('Made by Claude');
  await expect(made).toBeVisible();
  await suggest(engine, 'Decide faster');
  await expect(canvas.card('Launch poster')).toBeVisible();
  await page.keyboard.press('Alt+z');
  await expect(canvas.card('Launch poster')).toHaveCount(0);
  await expect(notice(page)).toContainText('undone. 1 suggestion went away.');
  await expect(made).toBeVisible();

  await page.keyboard.press('Alt+z');
  await expect(made).toHaveCount(0);
  await expect(notice(page)).toContainText('undone. 1 artboard went away.');
  // The key for redo brings all of that back.
  await page.keyboard.press('Control+Shift+z');
  await expect(made).toBeVisible();
  await page.keyboard.press('Control+Shift+z');
  await expect(canvas.card('Launch poster')).toBeVisible();
  expect(wrong).toEqual([]);
});

test('after something of their own, Ctrl+Z is about that and not about Claude', async ({
  engine,
  canvas,
  page,
}) => {
  await page.goto(engine.url);
  await add(engine, 'Made by Claude');
  const made = canvas.label('Made by Claude');
  await expect(made).toBeVisible();
  await page.keyboard.press('Alt+z');
  await expect(made).toHaveCount(0);
  await move(canvas, page);
  await has(engine, 'top: 241');
  await page.keyboard.press('Control+z');
  await expect.poll(() => code(engine)).not.toContain('top: 241');
  await expect(made).toHaveCount(0);
});

test('on a board Alt+Z opens again what was accepted last', async ({ engine, page }) => {
  const path = 'boards/plan';
  const made = await engine.call('open_board', { path });
  await engine.call('add_items', { path, items: [{ id: 'one', type: 'note', text: 'First' }] });
  await page.goto(/http:\/\/[^\s"\\)]+/.exec(made)![0]);
  await expect(page.getByText('1 item', { exact: true })).toBeVisible();
  const items = [{ id: 'one', text: 'Better' }];
  await engine.call('update_items', { path, items, mode: 'suggest', reason: 'Clearer.' });
  await page.getByRole('button', { name: /^Accept/ }).click();
  await expect.poll(() => engine.file(`${path}/board.jsonl`)).toContain('Better');
  await page.keyboard.press('Alt+z');
  await expect.poll(() => engine.file(`${path}/board.jsonl`)).toContain('First');
  await expect(page.getByRole('button', { name: /^Accept/ })).toBeVisible();
  await expect(page.getByText('1 item', { exact: true })).toBeVisible();
  await expect(notice(page)).toContainText('The change you accepted last is open again.');
  // It takes no more of the board than what it says.
  expect((await page.locator('.dz-notes').boundingBox())!.height).toBeLessThan(80);
  await page.keyboard.press('Control+Shift+z');
  await expect.poll(() => engine.file(`${path}/board.jsonl`)).toContain('Better');
});

// The person's words and Claude's on the same heading, in every order.

const HEADING = 'Requests, sorted';

/** Type over the heading of the poster. */
async function retype(canvas: Canvas, page: Page, to: string) {
  const heading = canvas.frame('Launch poster').locator('h1');
  await heading.waitFor();
  await page.waitForTimeout(100);
  await page.mouse.dblclick(...(await canvas.at('Launch poster', 150, 70)));
  await expect(heading).toBeFocused();
  await page.keyboard.press('Control+a');
  await page.keyboard.type(to);
  await page.keyboard.press('Escape');
}

async function rewrite(engine: Engine, from: string, to: string) {
  const read = await engine.call('read_design', { artboard: 'poster' });
  const based_on = /\\"version\\": ?\\"(\w+)\\"/.exec(read)?.[1];
  const source = engine.read(`${DESIGN}/artboards/poster.tsx`).replace(from, to);
  await engine.call('write_artboard', { artboard: 'poster', source, based_on, mode: 'direct' });
}

test('undo leaves words that Claude changed since, and says so', async ({
  engine,
  canvas,
  page,
}) => {
  await retype(canvas, page, 'Summer picnic');
  await has(engine, 'Summer picnic');
  await rewrite(engine, 'Summer picnic', 'Staff picnic in June');
  await expect(canvas.frame('Launch poster').locator('h1')).toHaveText('Staff picnic in June');
  await page.keyboard.press('Control+z');
  await expect(notice(page)).toContainText('Not undone: the AI or somebody else changed');
  expect(code(engine)).toContain('> Staff picnic in June </h1>');

  // With Claude's words gone, the person's step can be taken after all.
  await page.keyboard.press('Alt+z');
  await has(engine, '> Summer picnic </h1>');
  await page.keyboard.press('Control+z');
  await has(engine, `> ${HEADING} </h1>`);
  // And all of it done again.
  await page.keyboard.press('Control+Shift+z');
  await has(engine, '> Summer picnic </h1>');
  await page.keyboard.press('Control+Shift+z');
  await has(engine, '> Staff picnic in June </h1>');
});

test('undo keeps what Claude did to the same element since', async ({ engine, canvas, page }) => {
  await retype(canvas, page, 'Summer picnic');
  await has(engine, 'Summer picnic');
  await rewrite(engine, 'left: 48, top: 48', 'left: 60, top: 48');
  await has(engine, 'left: 60, top: 48');
  await page.keyboard.press('Control+z');
  await has(engine, `> ${HEADING} </h1>`);
  expect(code(engine)).toContain('left: 60, top: 48');
});

test('accepted words that are taken back leave the ones before whole', async ({
  engine,
  canvas,
  page,
}) => {
  await retype(canvas, page, 'Summer picnic');
  await has(engine, 'Summer picnic');
  const read = await engine.call('read_design', { artboard: 'poster' });
  const based_on = /\\"version\\": ?\\"(\w+)\\"/.exec(read)?.[1];
  const file = engine.read(`${DESIGN}/artboards/poster.tsx`);
  const source = file.replace('Summer picnic', 'Staff picnic in June');
  const how = { mode: 'suggest', reason: 'Clearer.' };
  await engine.call('write_artboard', { artboard: 'poster', source, based_on, ...how });
  await accept(page);
  await has(engine, 'Staff picnic in June');
  await page.keyboard.press('Alt+z');
  await has(engine, '> Summer picnic </h1>');
  await page.keyboard.press('Control+z');
  await has(engine, `> ${HEADING} </h1>`);
});

test('on a board undo leaves words that Claude changed since, and says so', async ({
  engine,
  page,
}) => {
  const path = 'boards/plan';
  const made = await engine.call('open_board', { path });
  await engine.call('add_items', { path, items: [{ id: 'one', type: 'note', text: 'First' }] });
  await page.goto(/http:\/\/[^\s"\\)]+/.exec(made)![0]);
  const file = () => engine.file(`${path}/board.jsonl`);
  await expect(page.getByText('1 item', { exact: true })).toBeVisible();
  await page.getByRole('application', { name: 'Board' }).press('Control+a');
  await page.keyboard.press('Enter');
  await page.keyboard.press('Control+a');
  await page.keyboard.type('Mine');
  await page.keyboard.press('Escape');
  await expect.poll(file).toContain('Mine');
  const items = [{ id: 'one', text: 'Of Claude' }];
  await engine.call('update_items', { path, items, mode: 'direct' });
  await expect.poll(file).toContain('Of Claude');
  // The board is one picture, so nothing tells when the page has it too.
  await page.waitForTimeout(300);
  await page.keyboard.press('Control+z');
  await expect(notice(page)).toContainText('Not undone: the AI or somebody else changed');
  expect(file()).toContain('Of Claude');
  await page.keyboard.press('Alt+z');
  await expect.poll(file).toContain('Mine');
  await page.waitForTimeout(300);
  await page.keyboard.press('Control+z');
  await expect.poll(file).toContain('First');
});

test('Ctrl+Z is about the person again once Claude has gone on', async ({
  engine,
  canvas,
  page,
}) => {
  await move(canvas, page);
  await has(engine, 'top: 241');
  await add(engine, 'First');
  await expect(canvas.label('First')).toBeVisible();
  await page.keyboard.press('Alt+z');
  await expect(canvas.label('First')).toHaveCount(0);
  await add(engine, 'Second');
  await expect(canvas.label('Second')).toBeVisible();
  await page.keyboard.press('Control+z');
  await expect.poll(() => code(engine)).not.toContain('top: 241');
  await expect(canvas.label('Second')).toBeVisible();
});

test('the offer to redo goes once the person does something else', async ({
  engine,
  canvas,
  page,
}) => {
  await add(engine, 'First');
  await expect(canvas.label('First')).toBeVisible();
  await page.keyboard.press('Alt+z');
  const redo = notice(page).getByRole('button', { name: 'Redo' });
  await expect(redo).toBeVisible();
  await move(canvas, page);
  await expect(redo).toHaveCount(0);
});

test('a suggestion to remove an artboard that is gone already can be accepted', async ({
  engine,
  canvas,
  page,
}) => {
  await engine.call('remove_artboard', { artboard: 'poster', mode: 'suggest', reason: 'Old.' });
  const accept = page.getByRole('button', { name: 'Accept the suggestion for Launch poster' });
  await expect(accept).toBeVisible();
  await canvas.label('Launch poster').click();
  await page.keyboard.press('Delete');
  await expect(canvas.label('Launch poster')).toHaveCount(0);
  // There is no place for its card any more, and the bar for all of them still has it.
  const all = page.getByRole('region', { name: 'Suggestions' });
  await all.getByRole('button', { name: 'Accept', exact: true }).click();
  await expect(all).toHaveCount(0);
  await expect(notice(page)).toHaveCount(0);
});

/** Suggest a change of the poster with a reason of its own. */
const propose = (engine: Engine, find: string, replace: string, reason: string) =>
  engine.call('propose_edit', { artboard: 'poster', find, replace, reason, mode: 'suggest' });

test('a suggestion stays good after an edit beside it', async ({ engine, canvas, page }) => {
  const wrong = errors(page);
  await propose(engine, HEADING, 'Decide faster', 'Shorter heading.');
  await propose(engine, 'One inbox', 'A single inbox', 'Plainer.');
  const card = canvas.card('Launch poster');
  await expect(card).toContainText('suggests 2 changes');
  await card.getByRole('button', { name: 'Before' }).click();
  await retype(canvas, page, 'Summer picnic');
  await has(engine, 'Summer picnic');

  // The person has the heading now, and the other change is as good as it was.
  await expect(card).toContainText('One change is left out');
  await expect(card).not.toContainText('cannot be accepted');
  await card.getByRole('button', { name: 'Ask AI again' }).click();
  await expect(card.getByRole('button', { name: 'Waiting for the AI' })).toBeDisabled();
  // It asks for the one that does not fit.
  const comments = `${engine.root}/${DESIGN}/comments`;
  await expect.poll(() => (existsSync(comments) ? readdirSync(comments).length : 0)).toBe(1);
  const asked = engine.read(`${DESIGN}/comments/${readdirSync(comments)[0]}`);
  expect(asked).toContain('Shorter heading.');
  expect(asked).not.toContain('Plainer.');
  // Settling the one leaves the other open, as something that does not fit.
  await card.getByRole('button', { name: 'Accept the change: Plainer.' }).click();
  await has(engine, 'A single inbox');
  expect(code(engine)).toContain('Summer picnic');
  await expect(card).toContainText('Shorter heading.');
  await expect(card).toContainText('This cannot be accepted.');
  expect(wrong).toEqual([]);
});

test('a suggestion for words that the person changed says so, without a fault', async ({
  engine,
  canvas,
  page,
}) => {
  const wrong = errors(page);
  await propose(engine, HEADING, 'Decide faster', 'Shorter heading.');
  const card = canvas.card('Launch poster');
  await card.getByRole('button', { name: 'Before' }).click();
  await retype(canvas, page, 'Summer picnic');
  await expect(card).toContainText('The same part of the artboard changed since');
  await expect(card.getByRole('button', { name: /^Accept/ })).toBeDisabled();
  await expect(card.getByRole('button', { name: 'Ask AI again' })).toBeEnabled();
  expect(wrong).toEqual([]);
});

test('taking back one accepted change leaves the rejected one rejected', async ({
  engine,
  canvas,
  page,
}) => {
  await propose(engine, HEADING, 'Decide faster', 'Shorter heading.');
  await propose(engine, 'One inbox', 'A single inbox', 'Plainer.');
  const card = canvas.card('Launch poster');
  await card.getByRole('button', { name: 'Accept the change: Shorter heading.' }).click();
  await has(engine, 'Decide faster');
  await card.getByRole('button', { name: 'Reject the suggestion for Launch poster' }).click();
  await expect(card).toHaveCount(0);
  await page.keyboard.press('Alt+z');
  await has(engine, HEADING);
  await expect(card).toContainText('Shorter heading.');
  await expect(card).not.toContainText('Plainer.');
  // What it says does not lie over what came back.
  const [note, at] = [await notice(page).boundingBox(), await card.boundingBox()];
  expect(note!.y + note!.height <= at!.y || note!.y >= at!.y + at!.height).toBe(true);
  await card.getByRole('button', { name: /^Accept/ }).click();
  await has(engine, 'Decide faster');
  expect(code(engine)).toContain('One inbox');
});

test('accepting all of several keeps the one that does not fit open', async ({
  engine,
  canvas,
  page,
}) => {
  await propose(engine, HEADING, 'Decide faster', 'Shorter heading.');
  await propose(engine, 'One inbox', 'A single inbox', 'Plainer.');
  await propose(engine, 'top: 240', 'top: 200', 'Closer.');
  const card = canvas.card('Launch poster');
  await expect(card).toContainText('suggests 3 changes');
  await card.getByRole('button', { name: 'Before' }).click();
  await retype(canvas, page, 'Summer picnic');
  await has(engine, 'Summer picnic');
  await expect(card).toContainText('One change is left out');
  const row = card.getByRole('listitem').filter({ hasText: 'Shorter heading.' });
  await expect(row).toContainText('Left out');
  await expect(row.getByRole('button', { name: /^Accept/ })).toBeDisabled();
  await expect(row.getByRole('button', { name: /^Reject/ })).toBeEnabled();

  await card.getByRole('button', { name: /^Accept 2 of 3/ }).click();
  await has(engine, 'A single inbox');
  await has(engine, 'top: 200');
  expect(code(engine)).toContain('Summer picnic');
  await expect(notice(page)).toContainText('“Shorter heading.” is still open');
  await expect(card).toContainText('This cannot be accepted.');

  // Both were one step.
  await page.keyboard.press('Control+z');
  await has(engine, 'One inbox');
  await has(engine, 'top: 240');
  await expect(card).toContainText('suggests 3 changes');
});

test('a change that fits in part can be accepted, and a studio that is away stops nothing', async ({
  engine,
  canvas,
  page,
}) => {
  const read = await engine.call('read_design', { artboard: 'poster' });
  const based_on = /\\"version\\": ?\\"(\w+)\\"/.exec(read)?.[1];
  const source = engine
    .read(`${DESIGN}/artboards/poster.tsx`)
    .replace(HEADING, 'Decide faster')
    .replace('top: 240', 'top: 200');
  const how = { mode: 'suggest', reason: 'Shorter and closer.' };
  await engine.call('write_artboard', { artboard: 'poster', source, based_on, ...how });
  await propose(engine, 'One inbox', 'A single inbox', 'Plainer.');
  const card = canvas.card('Launch poster');
  await expect(card).toContainText('suggests 2 changes');
  await card.getByRole('button', { name: 'Before' }).click();
  await retype(canvas, page, 'Summer picnic');
  await has(engine, 'Summer picnic');
  const row = card.getByRole('listitem').filter({ hasText: 'Shorter and closer.' });
  await expect(row).toContainText('Partly left out');

  await page.route('**/merge', (route) =>
    route.request().postData()?.includes('"accept"') ? route.abort() : route.continue(),
  );
  const some = card.getByRole('button', { name: /^Accept 1 of 2/ });
  await some.click();
  await expect(notice(page)).toContainText('The canvas did not answer.');
  expect(code(engine)).toContain('One inbox');
  await page.unroute('**/merge');
  // Edits still go through.
  await canvas.click('Launch poster', 250, 290);
  await expect(canvas.picked).toHaveCount(1);
  await page.keyboard.press('ArrowRight');
  await has(engine, 'left: 201');

  await row.getByRole('button', { name: /^Accept/ }).click();
  await expect(row).toHaveCount(0);
  expect(code(engine)).toContain('Summer picnic');
  expect(code(engine)).toContain('One inbox');
});

for (const [width, height] of [
  [1440, 900],
  [1024, 768],
] as const)
  test(`an answer, its suggestions and the toolbar keep off each other at ${width}`, async ({
    engine,
    canvas,
    page,
  }) => {
    await resized(page, width, height);
    await canvas.label('Launch poster').click();
    await page.keyboard.press('Shift+2');
    await canvas.click('Launch poster', 150, 70);
    await page.keyboard.press('Alt+Shift+a');
    await page.keyboard.type('Please make this clearer');
    await page.keyboard.press('Control+Enter');
    const thread = page.getByRole('dialog', { name: /^Comments on/ });
    await expect(thread).toBeVisible();
    await propose(engine, HEADING, 'Decide faster', 'Shorter heading.');
    await propose(engine, 'One inbox', 'A single inbox', 'Plainer.');
    await propose(engine, 'top: 240', 'top: 200', 'Closer.');
    const card = canvas.card('Launch poster');
    await expect(card).toContainText('suggests 3 changes');
    const box = async (of: Locator) => (await of.boundingBox())!;
    const apart = async (a: Locator, b: Locator) => {
      const [p, q] = [await box(a), await box(b)];
      return (
        p.x >= q.x + q.width ||
        q.x >= p.x + p.width ||
        p.y >= q.y + q.height ||
        q.y >= p.y + p.height
      );
    };
    await expect(canvas.bar).toHaveCount(0);
    await expect.poll(() => apart(thread, card)).toBe(true);
    await expect.poll(() => apart(page.locator('.dz-pin').first(), card)).toBe(true);

    await page.keyboard.press('Escape');
    await expect(thread).toHaveCount(0);
    await canvas.label('Launch poster').click();
    await page.keyboard.press('Shift+2');
    await expect(canvas.bar).toBeVisible();
    await expect.poll(() => apart(canvas.bar, card)).toBe(true);
    await expect.poll(() => apart(page.locator('.dz-pin').first(), card)).toBe(true);
  });

test('what Alt+Z says keeps off the bar of what is selected', async ({ engine, canvas, page }) => {
  await page.goto(engine.url);
  await suggest(engine, 'Decide faster');
  await expect(canvas.card('Launch poster')).toBeVisible();
  await add(engine, 'Made by Claude');
  await expect(canvas.label('Made by Claude')).toBeVisible();
  await canvas.label('Launch poster').click();
  const bar = page.locator('.dz-floating').first();
  await expect(bar).toBeVisible();
  // As high as the notice would be, which has the top of the window while suggestions are open.
  const at = (await bar.boundingBox())!;
  const top = (await page.locator('#dz-stage').boundingBox())!.y;
  await page.mouse.move(at.x + at.width / 2, 700);
  await page.mouse.wheel(0, at.y - top - 16);
  await expect.poll(async () => (await bar.boundingBox())!.y).toBeLessThan(top + 40);
  await page.keyboard.press('Alt+z');
  const said = notice(page);
  await expect(said).toBeVisible();
  const [a, b] = [(await said.boundingBox())!, (await bar.boundingBox())!];
  expect(a.y >= b.y + b.height || a.y + a.height <= b.y || a.x >= b.x + b.width).toBe(true);
});

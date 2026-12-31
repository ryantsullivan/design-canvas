// The pictures of the README, taken from the real engine on a made-up project: `pnpm pictures`.
// Each one also proves that what the README shows still works. A picture that looks the same as the
// one in the repository is left alone, so only what changed shows up in git.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { expect, test as base, type Page } from '@playwright/test';
import { startEngine, type Engine } from '../e2e/engine';

const here = (path: string) => fileURLToPath(new URL(path, import.meta.url));
const OUT = process.env.PICTURES_OUT ?? here('../../assets/readme');
const LAUNCH = 'designs/launch';

const test = base.extend<{ engine: Engine }>({
  // eslint-disable-next-line no-empty-pattern
  engine: async ({}, run) => {
    // Comments are signed with the name git has, which must be nobody's here.
    process.env.GIT_CONFIG_COUNT = '1';
    process.env.GIT_CONFIG_KEY_0 = 'user.name';
    process.env.GIT_CONFIG_VALUE_0 = 'Dana';
    const engine = await startEngine(here('./project'));
    await run(engine);
    await engine.stop();
  },
});

/** Open a design or a board, and wait until its artboards have drawn. */
async function open(page: Page, engine: Engine, path: string, ...artboards: string[]) {
  const tool = path.startsWith('boards/') ? 'open_board' : 'open_design';
  const url = /http:\/\/[^\s"\\)]+/.exec(await engine.call(tool, { path }))![0];
  await page.goto(url);
  // The first drawing of a 3D scene takes a slow machine without a graphics card many seconds.
  for (const name of artboards)
    await expect(
      page.frameLocator(`iframe[title="${name}"]`).locator('[data-dc-id]').first(),
    ).toBeVisible({ timeout: 25_000 });
}

const label = (page: Page, name: string) => page.getByRole('button', { name: `${name}, artboard` });

/** Take the picture, and keep the old one when nothing in it changed that a person could see. */
async function picture(page: Page, name: string) {
  await page.mouse.move(0, 0);
  await expect(page.getByRole('tooltip')).toHaveCount(0);
  await page.waitForTimeout(600);
  const taken = await page.screenshot({ animations: 'disabled', caret: 'hide' });
  const file = join(OUT, `${name}.png`);
  if (existsSync(file) && (await same(page, readFileSync(file), taken))) return;
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, taken);
}

/** Whether at most a few pixels differ by more than a shade. One changed word is far more. */
async function same(page: Page, before: Buffer, after: Buffer): Promise<boolean> {
  const blank = await page.context().newPage();
  const differs = await blank.evaluate(
    async (pictures) => {
      const [a, b] = await Promise.all(
        pictures.map(async (data) => {
          const image = new Image();
          image.src = `data:image/png;base64,${data}`;
          await image.decode();
          const { width, height } = image;
          const ground = new OffscreenCanvas(width, height).getContext('2d')!;
          ground.drawImage(image, 0, 0);
          return ground.getImageData(0, 0, width, height);
        }),
      );
      if (a!.width !== b!.width || a!.height !== b!.height) return Infinity;
      let count = 0;
      for (let i = 0; i < a!.data.length; i += 4)
        if ([0, 1, 2].some((c) => Math.abs(a!.data[i + c]! - b!.data[i + c]!) > 24)) count++;
      return count;
    },
    [before.toString('base64'), after.toString('base64')],
  );
  await blank.close();
  return differs <= 100;
}

test('canvas', async ({ engine, page }) => {
  await open(page, engine, 'designs/approvals', 'Inbox', 'One request', 'Approved', 'Inbox, phone');
  await label(page, 'One request').click();
  await expect(page.getByRole('complementary', { name: 'Properties' })).toContainText(
    'One request',
  );
  await picture(page, 'canvas');
});

test('suggestion', async ({ engine, page }) => {
  await open(page, engine, 'designs/approvals', 'Inbox', 'One request');
  await label(page, 'One request').click();
  await page.keyboard.press('Shift+2');
  await page.keyboard.press('Escape');
  await page.keyboard.press('c');
  const ask = page
    .frameLocator('iframe[title="One request"]')
    .getByRole('button', { name: 'Ask a question' });
  await ask.scrollIntoViewIfNeeded();
  const waiting = engine.call('await_requests', { timeout_sec: 20 });
  const box = (await ask.boundingBox())!;
  await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
  await page.keyboard.type('Who gets this question?');
  await page.getByRole('checkbox', { name: 'Send to the AI' }).check();
  await page.keyboard.press('Control+Enter');
  const { requests } = (
    JSON.parse(await waiting) as { structuredContent: { requests: { thread: string }[] } }
  ).structuredContent;
  await engine.call('propose_edit', {
    artboard: 'request',
    find: 'Ask a question',
    replace: 'Ask Jonas',
    mode: 'suggest',
    reason: 'Says who gets the question.',
  });
  await engine.call('reply', {
    thread: requests[0]!.thread,
    body: 'Jonas Berg, who asked for the laptop. I suggest that the button says so.',
  });
  await expect(page.getByRole('dialog')).toContainText('Jonas Berg, who asked');
  await expect(
    page.getByRole('article', { name: 'Suggestion from AI for One request' }),
  ).toContainText('Says who gets the question.');
  await picture(page, 'suggestion');
});

test('ask-claude', async ({ engine, page }) => {
  await open(page, engine, 'designs/approvals', 'Inbox', 'One request');
  await label(page, 'Inbox').click();
  await page.keyboard.press('Shift+2');
  await page.keyboard.press('Escape');
  await page.keyboard.press('c');
  const title = page
    .frameLocator('iframe[title="Inbox"]')
    .getByText('Approved spending', { exact: true });
  await title.scrollIntoViewIfNeeded();
  const box = (await title.boundingBox())!;
  await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
  await page.keyboard.type('@ai compare this with last year');
  await expect(page.getByRole('textbox', { name: 'Comment' })).toHaveValue(/last year$/);
  await picture(page, 'ask-claude');
});

test('dark', async ({ engine, page }) => {
  await page.emulateMedia({ colorScheme: 'dark' });
  await open(page, engine, 'designs/approvals', 'Inbox', 'One request', 'Approved', 'Inbox, phone');
  await label(page, 'One request').click();
  await expect(page.locator('html')).toHaveCSS('color-scheme', /dark/);
  await picture(page, 'dark');
});

test('brief', async ({ engine, page }) => {
  await open(page, engine, 'designs/lake-swim');
  await page
    .getByRole('textbox', { name: 'What this design is for' })
    .fill(
      'Sign up for the lake swim, on a phone. Swimmers read the safety rules, choose a distance and a start time, and pay.',
    );
  const chosen = page.waitForEvent('filechooser');
  await page.getByRole('button', { name: 'Add files' }).click();
  const buffer = Buffer.from('Nobody swims alone.');
  await (await chosen).setFiles([{ name: 'safety-rules.txt', mimeType: 'text/plain', buffer }]);
  await expect(page.getByRole('list', { name: 'Files for the AI' })).toBeVisible();
  await page.evaluate(() => (document.activeElement as HTMLElement).blur());
  await picture(page, 'brief');
});

test('flow', async ({ engine, page }) => {
  await open(page, engine, 'designs/approvals', 'Inbox', 'One request', 'Approved');
  await page.keyboard.press('Shift+L');
  // Between artboards that stand close, a link shows what it does as an icon.
  await expect(page.locator('.dz-link-label').first()).toBeVisible();
  await picture(page, 'flow');
});

test('variants', async ({ engine, page }) => {
  const source = (name: string) => readFileSync(here(`./variants/${name}.tsx`), 'utf8');
  await engine.call('make_variants', {
    path: LAUNCH,
    artboard: 'card',
    variants: [
      { name: 'One request', source: source('one-request') },
      { name: 'Big number', source: source('big-number') },
      { name: 'Quiet serif', source: source('quiet-serif') },
    ],
  });
  await open(page, engine, LAUNCH, 'Launch card', 'One request', 'Big number', 'Quiet serif');
  await page.keyboard.press('Control+Shift+\\');
  await page.keyboard.press('Control+0');
  await label(page, 'Launch card').click();
  await expect(page.getByRole('slider', { name: 'Space' })).toBeVisible();
  await picture(page, 'variants');
});

test('states', async ({ engine, page }) => {
  const path = 'designs/phone';
  const usual = here('./project/designs/approvals/artboards/inbox-phone.tsx');
  const size = { width: 390, height: 720 };
  await engine.call('open_design', { path, title: 'Inbox on a phone' });
  await engine.call('add_artboard', {
    path,
    artboards: [
      { id: 'inbox', name: 'Inbox', ...size, source: readFileSync(usual, 'utf8') },
      ...['empty', 'loading', 'error'].map((state, i) => ({
        id: `inbox-${state}`,
        name: `Inbox, ${state}`,
        kind: 'state',
        of: 'inbox',
        state,
        x: 470 * (i + 1),
        y: 0,
        ...size,
        source: readFileSync(here(`./states/${state}.tsx`), 'utf8'),
      })),
    ],
  });
  await open(page, engine, path, 'Inbox', 'Inbox, empty', 'Inbox, loading', 'Inbox, error');
  await label(page, 'Inbox').click();
  await expect(page.getByRole('group', { name: 'States of Inbox' })).toBeVisible();
  await picture(page, 'states');
});

test('export', async ({ engine, page }) => {
  await open(page, engine, 'designs/approvals', 'Inbox', 'One request', 'Approved', 'Inbox, phone');
  await page.keyboard.press('Control+Shift+E');
  const dialog = page.getByRole('dialog', { name: 'Export the design' });
  await expect(dialog.getByRole('radio', { name: 'PNG' })).toBeVisible();
  await picture(page, 'export');
});

test('kit', async ({ engine, page }) => {
  await open(page, engine, 'designs/approvals', 'Inbox', 'One request');
  await page.keyboard.press('Alt+Shift+K');
  await page.keyboard.press('Alt+Shift+D');
  await expect(page.getByRole('complementary', { name: 'Kit' })).toContainText('Starter');
  await expect(
    page.frameLocator('iframe[title="Inbox"]').locator('html[data-theme="dark"]'),
  ).toBeAttached();
  await picture(page, 'kit');
});

const BOARD = 'boards/launch';

/** A launch plan as linked steps in two sections, and one with open questions. */
async function plan(engine: Engine) {
  const path = BOARD;
  await engine.call('open_board', { path, title: 'Launch plan' });
  await engine.call('add_items', {
    path,
    items: [
      { id: 'before', type: 'section', text: 'Before the launch', color: 'blue' },
      {
        id: 'list',
        type: 'shape',
        shape: 'rounded',
        in: 'before',
        text: 'List who asks for what today',
      },
      {
        id: 'trial',
        type: 'shape',
        shape: 'rectangle',
        in: 'before',
        text: 'Try it with one team',
      },
      {
        id: 'ready',
        type: 'shape',
        shape: 'diamond',
        in: 'before',
        text: 'Would they keep it?',
        color: 'yellow',
      },
      { id: 'after', type: 'section', text: 'Launch week', color: 'green' },
      {
        id: 'invite',
        type: 'shape',
        shape: 'rectangle',
        in: 'after',
        text: 'Invite every team lead',
      },
      {
        id: 'answer',
        type: 'shape',
        shape: 'rectangle',
        in: 'after',
        text: 'Answer questions each morning',
      },
      {
        id: 'done',
        type: 'shape',
        shape: 'rounded',
        in: 'after',
        text: 'Close the old form',
        color: 'green',
      },
      { type: 'arrow', from: 'list', to: 'trial' },
      { type: 'arrow', from: 'trial', to: 'ready' },
      { type: 'arrow', from: 'ready', to: 'invite', text: 'Yes' },
      { type: 'arrow', from: 'invite', to: 'answer' },
      { type: 'arrow', from: 'answer', to: 'done' },
    ],
  });
  await engine.call('add_items', {
    path,
    layout: 'grid',
    items: [
      { id: 'questions', type: 'section', text: 'Open questions', color: 'yellow' },
      { in: 'questions', text: 'Which team tries it first?' },
      { in: 'questions', text: 'What happens to requests in the old form?', color: 'blue' },
      { in: 'questions', text: 'Who answers while Dana is away?', color: 'pink' },
    ],
  });
}

test('board', async ({ engine, page }) => {
  const path = BOARD;
  await plan(engine);
  await engine.call('add_items', {
    path,
    mode: 'suggest',
    items: [
      {
        text: 'How do we hear that it works?',
        x: 820,
        y: 441,
        color: 'green',
        reason: 'The plan has no way to tell whether the launch went well.',
      },
    ],
  });
  await open(page, engine, path);
  await expect(page.getByRole('application', { name: 'Board' })).toBeVisible();
  await expect(page.getByText('17 items')).toBeVisible();
  await expect(page.getByRole('toolbar', { name: 'Review suggestions' })).toBeVisible();
  await picture(page, 'board');
});

test('home', async ({ engine, page }) => {
  await plan(engine);
  await engine.call('open_board', {
    path: 'boards/retro',
    title: 'First month',
    template: 'retro',
  });
  await engine.call('open_design', { path: 'designs/settings', title: 'Settings' });
  // The order is by time, which has to be the same whenever the picture is taken.
  const times = ['designs/approvals', BOARD, LAUNCH, 'boards/retro', 'designs/settings'];
  await open(page, engine, LAUNCH, 'Launch card');
  await page.getByRole('link', { name: 'All files' }).click();
  await expect(page).toHaveURL(/\/k\/home\//);
  await expect(page.getByRole('listitem')).toHaveCount(5);
  times.forEach((path, i) => engine.age(path, [0.1, 1, 3, 26, 50][i]!));
  await page.reload();
  await expect(page.getByRole('listitem').first()).toContainText('min ago', {
    timeout: 20_000,
  });
  // They are drawn one after the other.
  const drawn = () =>
    page
      .locator('.dc-file-picture img')
      .evaluateAll((all) => all.filter((i) => (i as HTMLImageElement).naturalWidth > 0).length);
  await expect.poll(drawn, { timeout: 60_000 }).toBe(4);
  await picture(page, 'home');
});

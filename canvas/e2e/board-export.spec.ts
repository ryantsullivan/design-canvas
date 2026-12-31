// Exporting a board from its page, and making something else of it, with the real engine.
import { readFileSync } from 'node:fs';
import AxeBuilder from '@axe-core/playwright';
import { test as base, expect, type Page } from '@playwright/test';
import { startEngine, type Engine } from './engine';
import { openExport } from './bar';

const PATH = 'boards/plan';
const ITEMS = [
  { id: 'how', type: 'section', x: 0, y: 0, width: 900, height: 400, text: 'How it goes' },
  { id: 'ask', type: 'shape', x: 60, y: 120, width: 200, height: 100, text: 'Ask' },
  { id: 'pay', type: 'shape', x: 560, y: 120, width: 200, height: 100, text: 'Pay' },
  { id: 'ask-pay', type: 'arrow', from: { item: 'ask' }, to: { item: 'pay' } },
  { id: 'idea', type: 'note', x: 1000, y: 0, width: 200, height: 200, text: 'One form' },
];

const test = base.extend<{ engine: Engine }>({
  engine: async ({ page }, run) => {
    const head = { type: 'board', version: 1, title: 'Launch plan' };
    const board = [head, ...ITEMS].map((line) => JSON.stringify(line)).join('\n');
    const engine = await startEngine();
    engine.put(`${PATH}/board.jsonl`, `${board}\n`);
    const opened = await engine.call('open_board', { path: PATH });
    const problems: string[] = [];
    page.on('pageerror', (e) => problems.push(e.message));
    await page.goto(/http:\/\/[^\s"\\)]+/.exec(opened)![0]);
    await expect(page.getByText('5 items')).toBeVisible();
    await run(engine);
    await engine.stop();
    expect(problems).toEqual([]);
  },
});

const dialog = (page: Page) => page.getByRole('dialog', { name: 'Export the board' });
const make = (page: Page) =>
  dialog(page).getByRole('button', { name: 'Export', exact: true }).click();
const axe = async (page: Page) =>
  expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);

test('a board and a section of it download as a picture and as a drawing', async ({
  page,
  engine,
}) => {
  await openExport(page);
  await axe(page);
  const whole = page.waitForEvent('download');
  await make(page);
  const picture = await whole;
  expect(picture.suggestedFilename()).toBe('launch-plan@2x.png');
  const png = readFileSync(await picture.path());
  expect(png.readUInt32BE(16)).toBe(2 * 1280);

  await engine.call('update_items', {
    path: PATH,
    items: [{ id: 'idea', text: 'One short form' }],
    mode: 'suggest',
    reason: 'Clearer.',
  });
  await expect(dialog(page).getByText('1 suggestion is not included.')).toBeVisible();
  await dialog(page).getByRole('radio', { name: 'SVG' }).check();
  await dialog(page)
    .getByRole('button', { name: /^Part: / })
    .click();
  await page.getByRole('menuitemradio', { name: 'How it goes', exact: true }).click();
  // It is about a note outside this section.
  await expect(dialog(page).getByText('not included')).toHaveCount(0);
  const part = page.waitForEvent('download');
  await make(page);
  const drawing = await part;
  expect(drawing.suggestedFilename()).toBe('launch-plan-how-it-goes.svg');
  expect(readFileSync(await drawing.path(), 'utf8')).toContain('<title>How it goes</title>');
});

test('a board becomes a doc, a deck and wireframes to open', async ({ page, engine }) => {
  await page.keyboard.press('Control+Shift+E');
  await dialog(page).getByRole('radio', { name: 'Doc' }).check();
  await expect(dialog(page).getByRole('checkbox', { name: 'In dark' })).toHaveCount(0);
  await make(page);
  const status = dialog(page).getByRole('status');
  await expect(status).toContainText('The doc is in boards/plan.md. Any text editor opens it.');
  expect(engine.file('boards/plan.md')).toContain('1. Ask\n2. Pay\n');

  // A deck is of no use without the canvas that opens it.
  const deck = dialog(page).getByRole('radio', { name: 'Deck' });
  await expect(deck).toBeDisabled();
  await expect(dialog(page)).toContainText('Needs the deck-canvas plugin');

  await dialog(page).getByRole('radio', { name: 'Wireframes' }).check();
  await make(page);
  await expect(dialog(page).getByRole('status')).toContainText('no arrow joins it');
  await axe(page);
  await dialog(page).getByRole('link', { name: 'Open them' }).click();
  await expect(page.locator('iframe').first()).toBeVisible();
  await expect(page).toHaveTitle(/Launch plan/);
});

test('a deck opens where its canvas is running', async ({ page, engine }) => {
  let made = false;
  await page.route('**/api/home/files', (route) =>
    route.fulfill({
      json: {
        kinds: [{ kind: 'deck', canvas: 'deck-canvas', state: 'here' }],
        files: made
          ? [
              {
                kind: 'deck',
                path: 'boards/plan.deck',
                href: '/k/deck/?deck=deck:boards/plan.deck',
              },
            ]
          : [],
      },
    }),
  );
  // While the page still asks for other things, a route that is new may miss the next request.
  await page.reload();
  await expect(page.getByText('5 items')).toBeVisible();
  await page.keyboard.press('Control+Shift+E');
  await dialog(page).getByRole('radio', { name: 'Deck' }).check();
  made = true;
  await make(page);
  const status = dialog(page).getByRole('status');
  await expect(status).toContainText('The deck is in boards/plan.deck.');
  expect(engine.file('boards/plan.deck/deck.json')).toContain('Launch plan');
  await expect(status.getByRole('link', { name: 'Open it' })).toHaveAttribute(
    'href',
    '/k/deck/?deck=deck:boards/plan.deck',
  );
});

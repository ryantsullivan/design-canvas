// What a new design and a new board offer, and a link to one that is not there, on the real engine.
import { readdirSync } from 'node:fs';
import { join } from 'node:path';
import AxeBuilder from '@axe-core/playwright';
import { expect } from '@playwright/test';
import { test, type Engine } from './engine';
import { CLAUDE } from './canvas';

const open = async (engine: Engine, tool: string, path: string) =>
  /http:\/\/[^\s"\\)]+/.exec(await engine.call(tool, { path }))![0];

test('a new design starts with an artboard of a common size', async ({ engine, page }) => {
  await page.goto(await open(engine, 'open_design', 'designs/sign-in'));
  const start = page.getByRole('region', { name: 'Nothing is on this canvas yet.' });
  await expect(start.getByRole('button', { name: /^Phone/ })).toBeEnabled();
  expect((await new AxeBuilder({ page }).include('.dz-start').analyze()).violations).toEqual([]);
  // It makes way while something is drawn.
  await page.keyboard.press('a');
  await expect(start).toHaveCount(0);
  await page.keyboard.press('Escape');
  await start.getByRole('button', { name: /^Phone/ }).click();
  await expect(start).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Phone, artboard' })).toBeFocused();
  const about = () => JSON.parse(engine.read('designs/sign-in/canvas.json')) as object;
  await expect
    .poll(about)
    .toMatchObject({ artboards: [{ name: 'Phone', width: 390, height: 844 }] });
  // Undone, the canvas is empty again. The offer was taken, so it does not come back.
  await page.keyboard.press('Control+z');
  await expect(page.getByText('Press A to draw an artboard')).toBeVisible();
  await expect(start).toHaveCount(0);
});

test('an offer that was closed stays away for that design alone', async ({ engine, page }) => {
  const path = await open(engine, 'open_design', 'designs/one');
  await page.goto(path);
  const start = page.getByRole('region', { name: 'Nothing is on this canvas yet.' });
  await start.getByRole('button', { name: 'Close' }).click();
  await expect(start).toHaveCount(0);
  await page.reload();
  await expect(page.getByText('Press A to draw an artboard')).toBeVisible();
  await expect(start).toHaveCount(0);
  await page.goto(await open(engine, 'open_design', 'designs/two'));
  await expect(start).toBeVisible();
});

test('a new board starts with a template, and one undo takes it away', async ({ engine, page }) => {
  await page.goto(await open(engine, 'open_board', 'boards/retro'));
  const start = page.getByRole('region', { name: 'Nothing is on this board yet.' });
  await expect(start.getByRole('button')).toHaveCount(8);
  expect((await new AxeBuilder({ page }).include('.dz-start').analyze()).violations).toEqual([]);
  await start.getByRole('button', { name: /^Retro/ }).click();
  await expect(page.getByText('18 items')).toBeVisible();
  await expect
    .poll(() => engine.read('boards/retro/board.jsonl'))
    .toContain('"text":"What went well"');
  // They are the person's own, so Claude suggests when it changes them.
  expect(engine.read('boards/retro/board.jsonl')).not.toContain('"by":"claude"');
  await page.keyboard.press('Control+z');
  await expect(page.getByText('Double-click to write a note, or ask the AI')).toBeVisible();
  await expect(start).toHaveCount(0);
});

test('writing goes through the empty notes of a template, and wireframes leave out the rest', async ({
  engine,
  page,
}) => {
  await page.goto(await open(engine, 'open_board', 'boards/retro'));
  await page
    .locator('.dz-start')
    .getByRole('button', { name: /^Retro/ })
    .click();
  await expect(page.getByText('18 items')).toBeVisible();
  const notes = () =>
    engine
      .read('boards/retro/board.jsonl')
      .split('\n')
      .filter((line) => line.includes('"type":"note"'))
      .map((line) => JSON.parse(line) as { id: string; text?: string; x: number; y: number });
  await expect.poll(() => notes().length).toBe(12);
  const first = notes().sort((a, b) => a.y - b.y || a.x - b.x)[0]!;
  const mark = page.locator(`.dz-picked[data-item="${first.id}"]`);
  await page.keyboard.press('Escape');
  await page.getByRole('application', { name: 'Board' }).focus();
  for (let i = 0; i < 20 && !(await mark.count()); i++) await page.keyboard.press('Tab');
  await page.keyboard.press('Enter');
  await expect(page.locator('textarea.dz-words')).toBeFocused();
  await page.keyboard.type('Quick answers');
  await page.keyboard.press('Control+Enter');
  await page.keyboard.type('Good notes');
  await page.keyboard.press('Escape');
  await expect.poll(() => notes().filter((n) => n.text).length).toBe(2);
  expect(notes()).toHaveLength(12);
  expect(notes().find((n) => n.id === first.id)!.text).toBe('Quick answers');

  await page.keyboard.press('Control+Shift+E');
  const dialog = page.getByRole('dialog', { name: 'Export the board' });
  await dialog.getByRole('radio', { name: 'Wireframes' }).check();
  await expect(dialog.getByText('A screen for each section')).toBeVisible();
  await dialog.getByRole('button', { name: 'Export', exact: true }).click();
  await expect(dialog.getByRole('status')).toContainText('The wireframes are in');
  const screens = readdirSync(join(engine.root, 'boards/retro-wireframes/artboards')).map((name) =>
    engine.read(`boards/retro-wireframes/artboards/${name}`),
  );
  expect(screens.join('').match(/<Annotation/g)).toHaveLength(2);
});

test('a design whose kit is missing says so, and not that the design is', async ({
  engine,
  page,
}) => {
  const design = await open(engine, 'open_design', 'designs/kitless');
  await page.route('**/api/design/kit?*', (route) =>
    route.fulfill({ status: 404, json: { message: 'There is no kit named `lost`.' } }),
  );
  await page.goto(design);
  await expect(page.getByText('There is no kit named `lost`.')).toBeVisible();
  await expect(page.getByText('This design is not here')).toHaveCount(0);
});

test('a link to something that is not there says so in words', async ({ engine, page }) => {
  const design = await open(engine, 'open_design', 'designs/gone');
  await page.goto(design.replace('designs/gone', 'designs/lost'));
  await expect(page.getByText('This design is not here')).toBeVisible();
  // What is there is one press away.
  await page.getByRole('button', { name: 'All files' }).click();
  await expect(page).toHaveURL(/\/k\/home\//);
  await expect(page.getByRole('link', { name: /gone/i })).toBeVisible();
  const board = await open(engine, 'open_board', 'boards/gone');
  await page.goto(board.replace('boards/gone', 'boards/lost'));
  await expect(page.getByText('This board is not here')).toBeVisible();
});

test('a board that goes while it is open stays in sight, and says so', async ({ engine, page }) => {
  let gone = false;
  let cut = () => {};
  await page.routeWebSocket(/.*/, (ws) => {
    if (gone) return void ws.close();
    ws.connectToServer();
    cut = () => void ws.close();
  });
  await page.goto(await open(engine, 'open_board', 'boards/retro'));
  await page
    .locator('.dz-start')
    .getByRole('button', { name: /^Retro/ })
    .click();
  await expect(page.getByText('18 items')).toBeVisible();
  gone = true;
  cut();
  await expect(page.getByText('This board is not here')).toBeVisible();
  await expect(page.getByText('18 items')).toBeVisible();
  await page.getByRole('status').getByRole('link', { name: 'All files' }).click();
  await expect(page).toHaveURL(/\/k\/home\//);
});

test('notes written one after another stay in their section, which makes room', async ({
  engine,
  page,
}) => {
  await page.goto(await open(engine, 'open_board', 'boards/priorities'));
  await page
    .locator('.dz-start')
    .getByRole('button', { name: /^Priorities/ })
    .click();
  type Line = { id: string; type: string; x: number; y: number; height: number; text?: string };
  const items = () =>
    engine
      .read('boards/priorities/board.jsonl')
      .split('\n')
      .filter((line) => line.includes('"id"'))
      .map((line) => JSON.parse(line) as Line);
  const section = (title: string) => items().find((i) => i.text === title)!;
  await expect.poll(() => items().length).toBeGreaterThan(8);
  const was = items();
  const [wins, below] = [section('Quick wins'), section('Fill-ins')];
  const first = was
    .filter((i) => i.type === 'note' && i.y > wins.y && i.y < wins.y + wins.height)
    .sort((a, b) => a.x - b.x)[0]!;
  const mark = page.locator(`.dz-picked[data-item="${first.id}"]`);
  await page.keyboard.press('Escape');
  await page.getByRole('application', { name: 'Board' }).focus();
  for (let i = 0; i < 20 && !(await mark.count()); i++) await page.keyboard.press('Tab');
  await page.keyboard.press('Enter');
  for (const text of ['One', 'Two', 'Three', 'Four']) {
    if (text !== 'One') await page.keyboard.press('Control+Enter');
    await page.keyboard.type(text);
  }
  await expect.poll(() => section('Four')).toBeTruthy();
  const at = (text: string) => [section(text).x, section(text).y];
  expect(at('Three')).toEqual([first.x, first.y + 240]);
  expect(at('Four')).toEqual([first.x + 240, first.y + 240]);
  // The same space is left under the notes, and between the sections.
  expect(section('Quick wins').height).toBe(wins.height + 240);
  expect(section('Fill-ins').y).toBe(below.y + 240);
  await page.keyboard.press('Escape');
  // The fourth goes, and then the third with the room that was made for it.
  await page.keyboard.press('Control+z');
  await page.keyboard.press('Control+z');
  await expect.poll(() => section('Fill-ins').y).toBe(below.y);
  expect(section('Quick wins').height).toBe(wins.height);
  expect(items()).toHaveLength(was.length);
});

test('an artboard that was never drawn says so on itself, with a way to repair it', async ({
  engine,
  page,
}) => {
  const from = 'designs/approvals';
  for (const file of ['canvas.json', 'artboards/inbox.tsx', 'artboards/inbox-phone.tsx'])
    engine.put(`designs/torn/${file}`, engine.read(`${from}/${file}`));
  const good = engine.read(`${from}/artboards/poster.tsx`);
  engine.put('designs/torn/artboards/poster.tsx', good.replace('</h1>', '</h2>'));
  await page.goto(engine.url.replace(/doc=.*/, 'doc=design:designs/torn'));
  const card = page.locator('.dz-broken-place');
  await expect(card).toContainText('This artboard cannot be drawn');
  await expect(card).not.toContainText('how it looked before');
  await expect(card).not.toContainText('Line');
  const ask = card.getByRole('button', { name: 'Ask AI to repair it' });
  await expect(ask.locator('svg')).toHaveCSS('color', CLAUDE);
  await ask.click();
  await expect(card).toContainText('Waiting for the AI.');
  await expect
    .poll(() => engine.call('get_feedback', { path: 'designs/torn' }))
    .toContain('This artboard cannot be drawn. Repair it');
  engine.put('designs/torn/artboards/poster.tsx', good);
  await expect(card).toHaveCount(0);
  await expect(page.getByText('Cannot be drawn')).toHaveCount(0);
});

test('what an empty canvas offers all shows at 200% zoom', async ({ engine, page }) => {
  await page.setViewportSize({ width: 720, height: 450 });
  for (const [tool, path] of [
    ['open_design', 'designs/low'],
    ['open_board', 'boards/low'],
  ] as const) {
    await page.goto(await open(engine, tool, path));
    const start = page.getByRole('region', { name: /^Nothing is on this/ });
    await expect(start).toBeVisible();
    expect(await start.evaluate((el) => el.scrollHeight - el.clientHeight)).toBeLessThanOrEqual(0);
  }
  // Lower still it scrolls, also over the words.
  await page.setViewportSize({ width: 720, height: 300 });
  const start = page.getByRole('region', { name: /^Nothing is on this/ });
  await start.getByRole('button', { name: /^Retro/ }).hover();
  await page.mouse.wheel(0, 200);
  await expect.poll(() => start.evaluate((el) => el.scrollTop)).toBeGreaterThan(0);
});

// The page of a board on the real engine: what a person does there is in the board's file, and what
// Claude does shows on it.
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import AxeBuilder from '@axe-core/playwright';
import { test as base, expect, type Locator, type Page } from '@playwright/test';
import { holds, meets, type Box } from '../src/geometry';
import { titleBox, type Item } from '../src/board/items';
import { startEngine, type Engine } from './engine';
import { crowded, resized } from './canvas';
import { DRAWING, paste, pasteWords, png } from './files';
import { touching } from './touch';
import { reviewButton } from './bar';

const PATH = 'boards/plan';
const LONG = 'What the first team wants to know before the fair opens';

/** Turn the page light or dark, and wait until its colours are there. Even without motion each goes
 * over in a transition, which lasts a frame or two, and until then has its old value. */
async function dress(page: Page, colorScheme: 'light' | 'dark') {
  await page.emulateMedia({ colorScheme, reducedMotion: 'reduce' });
  await page.waitForFunction(() => document.getAnimations().length === 0);
}

class Board {
  constructor(
    readonly page: Page,
    readonly engine: Engine,
    readonly url: string,
  ) {}
  items(): Item[] {
    const lines = this.engine.file(`${PATH}/board.jsonl`).trim().split('\n').slice(1);
    return lines.map((line) => JSON.parse(line) as Item);
  }
  item = (id: string) => this.items().find((i) => i.id === id);
  call = (name: string, args: object) => this.engine.call(name, { path: PATH, ...args });
  get stage() {
    return this.page.getByRole('application', { name: 'Board' });
  }
  tool = (name: string) =>
    this.page
      .getByRole('toolbar', { name: 'Tools' })
      .getByRole('button', { name, exact: true })
      .click();
  get picked() {
    return this.page.locator('.dz-picked[data-item]');
  }
  /** Drag from one place in the window to another. */
  async drag(from: [number, number], to: [number, number]) {
    await this.page.mouse.move(...from);
    await this.page.mouse.down();
    await this.page.mouse.move((from[0] + to[0]) / 2, (from[1] + to[1]) / 2, { steps: 3 });
    await this.page.mouse.move(...to, { steps: 3 });
    await this.page.mouse.up();
  }
  /** Where the middle of an item is in the window, once it is picked by going to it. */
  async middle(id: string): Promise<[number, number]> {
    await this.page.keyboard.press('Escape');
    await this.stage.focus();
    const mark = this.page.locator(`.dz-picked[data-item="${id}"]`);
    // On a board that is still empty, Tab would go on to the rest of the page.
    await expect(this.page.getByText(/^[1-9][\d,]* items?$/)).toBeVisible();
    for (let i = 0; i < 20 && !(await mark.count()); i++) await this.page.keyboard.press('Tab');
    const box = (await mark.boundingBox())!;
    return [box.x + box.width / 2, box.y + box.height / 2];
  }
}

const test = base.extend<{ board: Board }>({
  board: async ({ page }, run) => {
    const engine = await startEngine();
    const made = await engine.call('open_board', { path: PATH, title: 'Launch plan' });
    const url = /http:\/\/[^\s"\\)]+/.exec(made)![0];
    const problems: string[] = [];
    page.on('pageerror', (e) => problems.push(e.message));
    await page.goto(url);
    await expect(page.getByText('Nothing is on this board yet.')).toBeVisible();
    await run(new Board(page, engine, url));
    await engine.stop();
    expect(problems).toEqual([]);
  },
});

test('notes, shapes, arrows and sections come from the toolbar', async ({ board, page }) => {
  await board.tool('Section');
  await board.drag([200, 150], [1100, 600]);
  await page.keyboard.type('First week');
  await page.keyboard.press('Enter');

  await board.tool('Sticky note');
  await page.mouse.click(400, 400);
  await page.keyboard.type('Send the invitation');
  await page.keyboard.press('Escape');

  await page.getByRole('button', { name: 'Kinds of shape' }).click();
  await page.getByRole('menuitemradio', { name: 'Diamond' }).click();
  await board.drag([800, 330], [1000, 470]);
  await page.keyboard.type('Ready?');
  await page.keyboard.press('Escape');

  await board.tool('Arrow');
  await board.drag([450, 420], [900, 400]);
  await expect.poll(() => board.items().length).toBe(4);
  const [arrow, note, section, shape] = ['arrow', 'note', 'section', 'shape'].map((type) =>
    board.items().find((i) => i.type === type),
  );
  expect(note).toMatchObject({ text: 'Send the invitation', color: 'yellow', width: 200 });
  expect(section).toMatchObject({ text: 'First week', width: 900, height: 450 });
  expect(shape).toMatchObject({ text: 'Ready?', shape: 'diamond', width: 200, height: 140 });
  expect(arrow).toMatchObject({ from: { item: note!.id }, to: { item: shape!.id } });
  // Claude reads them where they are.
  const read = await board.call('read_board', {});
  expect(read).toContain(`"in":"${section!.id}"`);

  await board.tool('Text');
  await page.mouse.click(300, 680);
  await page.keyboard.press('Escape');
  await expect.poll(() => board.items().length).toBe(4);
  await board.tool('Pen');
  await board.drag([300, 650], [500, 700]);
  await page.keyboard.press('Escape');
  await board.tool('Sticker');
  await page.mouse.click(700, 680);
  await expect.poll(() => board.items().map((i) => i.type)).toContain('sticker');
  expect(board.items().find((i) => i.type === 'stroke')!.points!.length).toBeGreaterThan(1);
});

test('a note is put down by keyboard on a board that was only just opened', async ({
  board,
  page,
}) => {
  await page.keyboard.press('n');
  await page.keyboard.press('Enter');
  await page.keyboard.type('First');
  await page.keyboard.press('Escape');
  await expect.poll(() => board.items().map((i) => i.text)).toEqual(['First']);
});

test('arrow keys move what is selected also while nothing has the keyboard', async ({
  board,
  page,
}) => {
  await board.call('add_items', {
    items: [{ id: 'a', type: 'note', x: 0, y: 0, text: 'Book the van' }],
  });
  await page.reload();
  await expect(page.getByText('1 item', { exact: true })).toBeVisible();
  await page.keyboard.press('Control+a');
  await expect(board.picked).toHaveCount(1);
  await page.keyboard.press('ArrowRight');
  await expect.poll(() => board.item('a')!.x).toBeGreaterThan(0);
  const x = board.item('a')!.x;
  // The button that was pressed goes dim, and takes the keyboard with it.
  const undo = page.getByRole('button', { name: 'Undo', exact: true });
  await undo.click();
  await expect(undo).toBeDisabled();
  await expect.poll(() => board.item('a')!.x).toBe(0);
  await page.keyboard.press('ArrowRight');
  await expect.poll(() => board.item('a')!.x).toBe(x);

  await page.keyboard.press('Escape');
  await page.mouse.move(600, 400);
  for (let i = 0; i < 6; i++) await page.mouse.wheel(0, 4000);
  await page.getByRole('button', { name: 'Back to content' }).click();
  await expect(page.getByRole('button', { name: 'Back to content' })).toHaveCount(0);
});

test('the pointer looks like the tool that is on', async ({ board }) => {
  await expect(board.stage).toHaveCSS('cursor', 'auto');
  await board.tool('Text');
  await expect(board.stage).toHaveCSS('cursor', 'text');
  await board.tool('Select');
  await expect(board.stage).toHaveCSS('cursor', 'auto');
});

test('notes follow one another by a double click and a key', async ({ board, page }) => {
  await page.mouse.dblclick(400, 300);
  await page.keyboard.type('One');
  await page.keyboard.press('Control+Enter');
  await page.keyboard.type('Two');
  await page.keyboard.press('Control+Enter');
  await page.keyboard.type('Three');
  await page.keyboard.press('Escape');
  const notes = () => board.items().map(({ type, text }) => `${type} ${text}`);
  await expect.poll(() => notes().sort()).toEqual(['note One', 'note Three', 'note Two']);
  const at = (text: string) => board.items().find((i) => i.text === text)!;
  expect(at('Two')).toMatchObject({ x: at('One').x! + 220, y: at('One').y });
  expect(at('Three')).toMatchObject({ x: at('One').x! + 440, y: at('One').y });
  // Each is one step to undo, with its words.
  await page.keyboard.press('Control+z');
  await expect.poll(() => notes().sort()).toEqual(['note One', 'note Two']);

  // The next shape is linked to the one before, and a double click on a note writes in it.
  await page.keyboard.press('Escape');
  await page.keyboard.press('r');
  await page.mouse.click(400, 600);
  await page.keyboard.press('Escape');
  // The tool that is on has no part in it.
  await page.keyboard.press('l');
  await page.keyboard.press('Control+Enter');
  await page.keyboard.type('Then');
  await page.keyboard.press('Escape');
  await expect.poll(() => board.items().filter((i) => i.type === 'arrow').length).toBe(1);
  const link = board.items().find((i) => i.type === 'arrow')!;
  expect(link.to).toEqual({ item: at('Then').id });
  expect(link.heads).toBeUndefined();
  await page.mouse.dblclick(400, 300);
  await page.keyboard.type('First');
  await page.keyboard.press('Escape');
  await expect.poll(() => notes()).toContain('note First');
  expect(board.items()).toHaveLength(5);
});

test('a tool shows what a press would put down', async ({ board, page }) => {
  const ghost = page.locator('.dz-ghost');
  await page.mouse.move(400, 300);
  await expect(ghost).toHaveCount(0);
  await board.stage.focus();
  await page.keyboard.press('n');
  await expect(ghost).toHaveAttribute('data-kind', 'note');
  await page.mouse.move(500, 400);
  await expect(ghost).toBeVisible();
  // Not while the pointer is on the tools.
  await page.getByRole('button', { name: 'Kinds of shape' }).hover();
  await expect(ghost).toHaveCount(0);
  await page.mouse.move(500, 400);
  await page.mouse.click(500, 400);
  await expect(ghost).toHaveCount(0);
  await page.keyboard.press('Escape');

  // With the keyboard alone, one goes in the middle. The note is let go of first, since letters are
  // written in it.
  await page.keyboard.press('Escape');
  await page.keyboard.press('o');
  await page.keyboard.press('Enter');
  await page.keyboard.press('Escape');
  await expect.poll(() => board.items().find((i) => i.type === 'shape')?.shape).toBe('ellipse');
});

test('one put down by the keyboard covers nothing', async ({ board, page }) => {
  for (let i = 0; i < 2; i++) {
    await page.keyboard.press('Escape');
    await page.keyboard.press('Escape');
    await page.keyboard.press('n');
    await page.keyboard.press('Enter');
    await page.keyboard.type(`Note ${i}`);
    await page.keyboard.press('Escape');
  }
  const made = () => board.items().filter((i) => i.text?.startsWith('Note '));
  await expect.poll(() => made().length).toBe(2);
  const [a, b] = made().map(({ x, y, width, height }) => ({
    x: x!,
    y: y!,
    w: width!,
    h: height!,
  })) as [Box, Box];
  expect(a.x + a.w <= b.x || b.x + b.w <= a.x || a.y + a.h <= b.y || b.y + b.h <= a.y).toBe(true);
});

test('shapes are chosen from pictures, and L draws a plain line', async ({ board, page }) => {
  await page.getByRole('button', { name: 'Kinds of shape' }).click();
  const menu = page.getByRole('menu');
  await expect(menu.locator('svg')).toHaveCount(8);
  await page.keyboard.press('Home');
  for (const key of ['ArrowRight', 'ArrowDown', 'ArrowRight']) await page.keyboard.press(key);
  await expect(menu.getByRole('menuitemradio', { name: 'Hexagon' })).toBeFocused();
  await page.keyboard.press('Enter');
  await page.mouse.click(400, 300);
  await page.keyboard.press('Escape');
  await expect.poll(() => board.items()[0]?.shape).toBe('hexagon');

  await page.keyboard.press('Escape');
  await page.keyboard.press('l');
  await board.drag([600, 200], [800, 400]);
  const line = () => board.items().find((i) => i.type === 'arrow');
  await expect.poll(line).toMatchObject({ heads: 'none', route: 'straight' });
  await page.keyboard.press('Escape');
  await page.keyboard.press('a');
  await board.drag([900, 200], [1000, 400]);
  await expect
    .poll(() => board.items().filter((i) => i.type === 'arrow' && !i.heads).length)
    .toBe(1);
});

test('an arrow stays on its items when they move', async ({ board, page }) => {
  await board.call('add_items', {
    items: [
      { id: 'a', text: 'A', x: 0, y: 0 },
      { id: 'b', text: 'B', x: 500, y: 0 },
      { id: 'l', type: 'arrow', from: 'a', to: 'b' },
    ],
  });
  await page.keyboard.press('Control+0');
  const [x, y] = await board.middle('b');
  const end = page.locator('.dz-end[data-end="to"]');
  const pickArrow = async () => {
    await board.stage.focus();
    await page.keyboard.press('Escape');
    for (let i = 0; i < 4 && !(await end.count()); i++) await page.keyboard.press('Tab');
    const box = (await end.boundingBox())!;
    return [box.x + box.width / 2, box.y + box.height / 2];
  };
  const before = await pickArrow();
  expect(Math.abs(before[0]! - (x - 100))).toBeLessThan(2);

  await board.drag([x, y], [x + 60, y + 200]);
  await expect.poll(() => board.item('b')!.y).toBe(200);
  const { from, to } = board.item('l')!;
  expect([from, to]).toEqual([{ item: 'a' }, { item: 'b' }]);
  const box = await board.middle('b');
  const after = await pickArrow();
  // On an edge of the note where it is now.
  const away = [Math.abs(after[0]! - box[0]), Math.abs(after[1]! - box[1])];
  expect(Math.abs(Math.max(...away) - 100)).toBeLessThan(2);

  // Its end can go somewhere else, and its item takes it along when it goes.
  await board.drag([after[0]!, after[1]!], [x + 200, y - 180]);
  await expect.poll(() => board.item('l')!.to!.item).toBeUndefined();
  await page.keyboard.press('Control+z');
  await expect.poll(() => board.item('l')!.to!.item).toBe('b');
  await board.middle('b');
  await page.keyboard.press('Delete');
  await expect.poll(() => board.items().map((i) => i.id)).toEqual(['a']);
  await page.keyboard.press('Control+z');
  await expect.poll(() => board.items().length).toBe(3);
});

test('a section takes along what is in it, and words undo as one', async ({ board, page }) => {
  await board.call('add_items', {
    items: [
      { id: 's', type: 'section', text: 'Week one', x: 0, y: 0, width: 600, height: 400 },
      { id: 'n', text: 'Old', x: 40, y: 100 },
      { id: 'out', text: 'Outside', x: 700, y: 0 },
    ],
  });
  await page.keyboard.press('Control+0');
  const [x, y] = await board.middle('n');
  await page.keyboard.press('Escape');
  // By its title, since a press inside it draws a box to pick with.
  await board.drag([x - 70, y - 164], [x - 33, y - 113]);
  await expect.poll(() => board.item('s')!.y).toBeGreaterThan(0);
  expect(board.item('n')).toMatchObject({
    x: board.item('s')!.x! + 40,
    y: board.item('s')!.y! + 100,
  });
  expect(board.item('out')).toMatchObject({ x: 700, y: 0 });

  await board.middle('n');
  await page.keyboard.press('Enter');
  await page.keyboard.type('New words');
  await page.keyboard.press('Escape');
  await expect.poll(() => board.item('n')!.text).toBe('New words');
  expect(board.item('n')!.by).toBeUndefined();
  await page.keyboard.press('Control+z');
  await expect.poll(() => board.item('n')!.text).toBe('Old');

  await page.keyboard.press('ArrowRight');
  await page.keyboard.press('Control+d');
  await expect(board.picked).toHaveCount(1);
  await expect.poll(() => board.items().length).toBe(4);
  await page.getByRole('button', { name: /^Color/ }).click();
  await page.getByRole('menuitemradio', { name: 'Green' }).click();
  await expect.poll(() => board.items().filter((i) => i.color === 'green').length).toBe(1);
});

test('cut, copied and pasted, items keep what belongs to them', async ({ board, page }) => {
  await board.call('add_items', {
    items: [
      { id: 's', type: 'section', text: 'Week one', x: 0, y: 0, width: 700, height: 400 },
      { id: 'a', text: 'A', x: 40, y: 100 },
      { id: 'b', text: 'B', x: 440, y: 100 },
      { id: 'l', type: 'arrow', from: 'a', to: 'b' },
    ],
  });
  await page.keyboard.press('Control+0');
  await board.middle('s');
  await page.keyboard.press('Control+x');
  await expect.poll(() => board.items().length).toBe(0);
  await page.keyboard.press('Control+v');
  await expect.poll(() => board.items().length).toBe(4);
  const id = (text: string) => board.items().find((i) => i.text === text)!.id;
  const line = board.items().find((i) => i.type === 'arrow')!;
  expect([line.from, line.to]).toEqual([{ item: id('A') }, { item: id('B') }]);

  // An arrow on its own comes back where its ends were, and a copy lies over its original.
  await page.keyboard.press('Escape');
  const end = page.locator('.dz-end[data-end="to"]');
  for (let i = 0; i < 5 && !(await end.count()); i++) await page.keyboard.press('Tab');
  await page.keyboard.press('Control+d');
  await expect.poll(() => board.items().length).toBe(5);
  expect(
    board.items().filter((i) => i.type === 'arrow' && i.from!.item === undefined),
  ).toHaveLength(1);
  await board.middle(id('A'));
  await page.keyboard.press('Control+d');
  await expect.poll(() => board.items().filter((i) => i.text === 'A').length).toBe(2);
  const heights = board.items().flatMap((i) => (i.text === 'A' ? [i.z ?? 0] : []));
  expect(new Set(heights).size).toBe(2);
  expect(board.item(id('A'))!.z ?? 0).toBeLessThanOrEqual(Math.max(...heights));
});

test('a section goes past a note, and into line with one inside it', async ({ board, page }) => {
  await board.call('add_items', {
    items: [
      { id: 's', type: 'section', text: 'Moves', x: 0, y: 0, width: 300, height: 300 },
      { id: 'n', text: 'Stays', x: 310, y: 60 },
      { id: 'o', type: 'section', text: 'Outer', x: 0, y: 600, width: 900, height: 500 },
      { id: 'i', type: 'section', text: 'Inner', x: 200, y: 680, width: 400, height: 380 },
      { id: 'w', text: 'Within', x: 260, y: 780 },
    ],
  });
  await page.keyboard.press('Control+0');
  await board.middle('s');
  for (let i = 0; i < 36; i++) await page.keyboard.press('Shift+ArrowRight');
  await expect.poll(() => board.item('s')!.x).toBe(360);
  expect(board.item('n')!.x).toBe(310);

  await page.keyboard.press('Escape');
  const at = async (id: string) => {
    await board.middle(id);
    const b = (await page.locator(`.dz-picked[data-item="${id}"]`).boundingBox())!;
    return [b.x + 1, b.y + b.height * 0.7] as const;
  };
  const [outer, inner] = [await at('o'), await at('i')];
  await page.keyboard.press('Escape');
  await page.mouse.click(...outer);
  await page.keyboard.down('Shift');
  await page.mouse.click(...inner);
  await page.keyboard.up('Shift');
  await expect(board.picked).toHaveCount(2);
  await page.getByRole('button', { name: 'Align' }).click();
  await page.getByRole('menuitem', { name: /left/i }).click();
  await expect.poll(() => board.item('i')!.x).toBe(0);
  expect(board.item('w')!.x).toBe(60);
});

test('words beside a short arrow are pressed as the arrow is, and its bar leaves them to be read', async ({
  board,
  page,
}) => {
  const step = (id: string, x: number) => ({ id, type: 'shape', x, y: 0, width: 200, height: 100 });
  await board.call('add_items', {
    layout: 'none',
    items: [
      { ...step('a', 0), text: 'Sieve the sand' },
      { ...step('b', 280), text: 'Label the finds' },
      { id: 'l', type: 'arrow', from: 'a', to: 'b', text: 'when it is dry enough' },
    ],
  });
  await expect.poll(() => board.item('l')).toBeTruthy();
  const [a, b] = [await board.middle('a'), await board.middle('b')];
  const zoom = (b[0] - a[0]) / 280;
  // Three narrow lines, which stand on the arrow.
  const words = [(a[0] + b[0]) / 2, a[1] - 40 * zoom] as const;
  await page.keyboard.press('Escape');
  await page.mouse.click(...words);
  const bar = page.locator('.dz-floating').first();
  await expect(bar).toBeVisible();
  await expect
    .poll(async () => {
      const { x, y, width, height } = (await bar.boundingBox())!;
      const box = { x: words[0] - 34 * zoom, y: words[1] - 36 * zoom, w: 68 * zoom, h: 72 * zoom };
      return meets({ x, y, w: width, h: height }, box);
    })
    .toBe(false);
  await page.mouse.dblclick(...words);
  await expect(page.locator('textarea')).toHaveValue('when it is dry enough');
});

test('what belongs to an arrow stands at its words, and covers none of them', async ({
  board,
  page,
}) => {
  await board.call('add_items', {
    items: [
      { id: 'a', type: 'shape', text: 'Count the nests', x: 0, y: 0 },
      { id: 'b', type: 'shape', text: 'Build the boxes', x: 560, y: 0 },
    ],
  });
  const label = 'By the end of March';
  const items = [{ id: 'l', type: 'arrow', from: 'a', to: 'b', text: label }];
  await board.call('add_items', { items, mode: 'suggest', reason: 'So' });
  const mark = page.locator('.dz-suggestion-mark');
  await expect(mark).toBeVisible();
  await page.keyboard.press('Shift+1');
  // The words are around the middle of the line between the two shapes, 14 px high.
  const [x, y] = [720, 427];
  const words = { x: x - 65, y: y - 7, w: 130, h: 14 };
  const boxOn = async (what: Locator): Promise<Box> => {
    const b = (await what.boundingBox())!;
    return { x: b.x, y: b.y, w: b.width, h: b.height };
  };
  await expect.poll(async () => meets(await boxOn(mark), words)).toBe(false);
  const by = await boxOn(mark);
  expect(Math.hypot(by.x + 12 - x, by.y + 12 - y)).toBeLessThan(100);
  await mark.click();
  await page.keyboard.press('Control+Alt+Enter');
  await expect.poll(() => board.items().some((i) => i.id === 'l')).toBe(true);

  await page.keyboard.press('Escape');
  await page.keyboard.press('c');
  await page.mouse.click(x, y);
  await page.keyboard.type('Is this right?');
  await page.keyboard.press('Control+Enter');
  const [pin, lit] = [page.locator('.dz-pin'), page.locator('.dz-commented')];
  await expect(pin).toBeVisible();
  if (process.env.SHOTS) await page.screenshot({ path: '/tmp/arrow2.png' });
  // Its glow goes around them and not through, and its pin is not in one of the shapes.
  expect(holds(await boxOn(lit), words)).toBe(true);
  const at = await boxOn(pin);
  expect(meets(at, words)).toBe(false);
  expect(Math.abs(at.x - x)).toBeLessThan(110);
});

test('undoing what Claude linked to takes the arrow too, and copies are the person’s', async ({
  board,
  page,
}) => {
  await board.tool('Sticky note');
  await page.mouse.click(400, 400);
  await page.keyboard.type('Mine');
  await page.keyboard.press('Escape');
  await expect.poll(() => board.items().length).toBe(1);
  const mine = board.items()[0]!.id;
  await board.call('add_items', {
    items: [
      { id: 'c', text: 'Claude' },
      { id: 'l', type: 'arrow', from: mine, to: 'c' },
    ],
  });
  await expect(page.getByText('3 items', { exact: true })).toBeVisible();
  await page.keyboard.press('Control+z');
  await expect.poll(() => board.items().map((i) => i.id)).toEqual(['c']);
  await page.keyboard.press('Control+Shift+z');
  await expect
    .poll(() =>
      board
        .items()
        .map((i) => i.id)
        .sort(),
    )
    .toEqual(['c', 'l', mine]);
  await page.keyboard.press('Control+z');
  await expect.poll(() => board.items().map((i) => i.id)).toEqual(['c']);
  await board.middle('c');
  await page.keyboard.press('Control+d');
  await expect
    .poll(() =>
      board
        .items()
        .map((i) => i.by)
        .sort(),
    )
    .toEqual(['claude', undefined]);
});

test('what a file holds that the page does not know leaves the rest in view', async ({
  board,
  page,
}) => {
  board.engine.put(
    `${PATH}/board.jsonl`,
    board.engine.file(`${PATH}/board.jsonl`) +
      [
        { id: 'a', type: 'note', x: 0, y: 0, text: 'A' },
        { id: 'b', type: 'note', x: 400, y: 0, text: 'B' },
        {
          id: 'l',
          type: 'arrow',
          from: { item: 'a', side: 'center' },
          to: { item: 'b' },
          color: 'black',
        },
        { id: 'm', type: 'arrow', from: { x: 5000, y: 5 }, to: { x: 5000, y: 5 } },
      ]
        .map((i) => JSON.stringify(i) + '\n')
        .join(''),
  );
  await expect(page.getByText('4 items', { exact: true })).toBeVisible();
  await board.middle('b');
  await expect(board.picked).toHaveCount(1);
  // The board is drawn: the middle of the note has its colour.
  const [x, y] = await board.middle('b');
  const shot = await page.screenshot({ clip: { x, y, width: 2, height: 2 } });
  const blue = await page.evaluate(
    async (src) => {
      const image = new Image();
      image.src = src;
      await image.decode();
      const pen = new OffscreenCanvas(2, 2).getContext('2d')!;
      pen.drawImage(image, 0, 0);
      return [...pen.getImageData(0, 0, 1, 1).data.slice(0, 3)];
    },
    `data:image/png;base64,${shot.toString('base64')}`,
  );
  expect(blue).toEqual([0xff, 0xe5, 0x8f]);
});

test('zoomed out, a press makes the usual size, and a drag no more than a board allows', async ({
  board,
  page,
}) => {
  for (let i = 0; i < 12; i++) await page.keyboard.press('Control+-');
  await board.tool('Sticky note');
  await board.drag([500, 400], [504, 404]);
  await page.keyboard.press('Escape');
  await expect.poll(() => board.items()[0]?.width).toBe(200);
  await board.tool('Section');
  await board.drag([100, 100], [1400, 700]);
  await page.keyboard.press('Escape');
  await expect.poll(() => board.items().length).toBe(2);
  expect(board.items().find((i) => i.type === 'section')!.width).toBeLessThanOrEqual(20_000);
  expect(await board.call('read_board', {})).toContain('"problems":[]');
});

test('with Space the board moves, also from a handle, and undo leaves other arrows', async ({
  board,
  page,
}) => {
  board.engine.put(
    `${PATH}/board.jsonl`,
    board.engine.file(`${PATH}/board.jsonl`) +
      '{"id":"a","type":"note","x":0,"y":0}\n' +
      '{"id":"l","type":"arrow","from":{"item":"a"},"to":{"item":"typo"}}\n',
  );
  await expect(page.getByText('2 items', { exact: true })).toBeVisible();
  const [x, y] = await board.middle('a');
  await page.keyboard.down(' ');
  await board.drag([x + 100, y], [x + 200, y]);
  await page.keyboard.up(' ');
  expect((await board.middle('a'))[0]).toBeCloseTo(x + 100, 0);
  await page.keyboard.press('ArrowRight');
  await expect.poll(() => board.item('a')!.x).toBeGreaterThan(0);
  expect(board.item('a')!.width ?? 200).toBe(200);
  await page.keyboard.press('Control+z');
  await expect.poll(() => board.item('a')!.x).toBe(0);
  expect(board.item('l')).toBeDefined();
});

test('what Claude adds shows at once, and what is selected reaches Claude', async ({
  board,
  page,
}) => {
  await board.call('add_items', { items: [{ id: 'mine', text: 'From Claude' }] });
  await expect(page.getByText('1 item', { exact: true })).toBeVisible();
  await board.middle('mine');
  await expect(board.picked).toHaveCount(1);
  await expect.poll(() => board.call('get_selection', {})).toContain('mine');
});

test('the page has no accessibility problems, in light and in dark', async ({ board, page }) => {
  await board.call('open_board', {});
  await board.call('add_items', { items: [{ id: 'n', text: 'A note' }] });
  await board.middle('n');
  for (const colorScheme of ['light', 'dark'] as const) {
    await dress(page, colorScheme);
    const { violations } = await new AxeBuilder({ page }).analyze();
    expect(violations).toEqual([]);
  }
  // Tab leaves the board after its last item.
  await page.keyboard.press('Tab');
  await expect(board.stage).not.toBeFocused();
});

test('a comment on an area reaches Claude, who changes what is in it and nothing else', async ({
  board,
  page,
}) => {
  await board.call('add_items', {
    items: [
      { id: 'in', text: 'Inside', x: 0, y: 0 },
      { id: 'out', text: 'Outside', x: 500, y: 0 },
    ],
  });
  await page.keyboard.press('Control+0');
  const [x, y] = await board.middle('in');
  await page.keyboard.press('Escape');
  await page.keyboard.press('c');
  await expect(page.getByText('Press an item, or drag around an area.')).toBeVisible();
  await board.drag([x - 120, y - 120], [x + 130, y + 130]);
  const card = page.getByRole('dialog', { name: 'New comment on an area of the board' });
  await expect(card).toBeVisible();
  await page.keyboard.type('Make this shorter');
  await page.getByRole('checkbox', { name: 'Send to the AI' }).check();
  await page.keyboard.press('Control+Enter');
  await expect(
    page.getByRole('button', { name: /Comment from .*Make this shorter/ }),
  ).toBeVisible();

  const requests = await board.call('await_requests', { timeout: 5 });
  expect(requests).toContain('Make this shorter');
  expect(requests).toContain('Inside');
  expect(requests).not.toContain('Outside');
  const thread = /t-[a-z0-9]+/.exec(requests)![0];
  const refused = await board
    .call('update_items', { items: [{ id: 'out', text: 'No' }], within: thread })
    .catch(String);
  expect(refused).toMatch(/comment/);
  await board.call('update_items', { items: [{ id: 'in', text: 'In' }], within: thread });
  await expect.poll(() => board.item('in')!.text).toBe('In');
  expect(board.item('out')!.text).toBe('Outside');

  // A press on an item is a comment on that item.
  await page.keyboard.press('Escape');
  await page.keyboard.press('c');
  await page.mouse.click(x + 500, y);
  await expect(page.getByRole('dialog', { name: /Sticky note “Outside”/ })).toBeVisible();
});

test('gaps come as dashed suggestions, each accepted or rejected', async ({ board, page }) => {
  await board.call('add_items', { items: [{ id: 'a', text: 'Plan', x: 0, y: 0 }] });
  await board.call('add_items', {
    mode: 'suggest',
    reason: 'Nobody is named for this yet.',
    items: [
      { id: 'who', text: 'Who signs it off?', x: 400, y: 0 },
      { id: 'when', text: 'By when?', x: 800, y: 0 },
      { id: 'l', type: 'arrow', from: 'a', to: 'who' },
      { id: 'm', type: 'arrow', from: 'a', to: 'when' },
    ],
  });
  await expect(page.getByText('4 suggestions', { exact: true })).toBeVisible();
  expect(board.items().map((i) => i.id)).toEqual(['a']);
  await page.keyboard.press('Control+0');
  await page.getByRole('button', { name: 'Go to the suggestion for Sticky note “Who' }).click();
  const card = page.getByRole('article', { name: /Who signs it off/ });
  await expect(card).toContainText('Nobody is named for this yet.');
  await expect(card).toContainText('A new sticky note');
  // Escape on the board closes the card.
  await page.keyboard.press('Escape');
  await expect(card).toHaveCount(0);
  await page.getByRole('button', { name: 'Go to the suggestion for Sticky note “Who' }).click();
  for (const colorScheme of ['light', 'dark'] as const) {
    await dress(page, colorScheme);
    expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
  }
  await page.keyboard.press('Control+Enter');
  await expect.poll(() => board.items().map((i) => i.id)).toEqual(['a', 'who']);

  // The next one opens by itself. Rejecting it takes the arrow to it along.
  await expect(page.getByRole('article', { name: /By when/ })).toBeVisible();
  await page.keyboard.press('Control+Backspace');
  await expect(page.getByText('1 suggestion', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Accept', exact: true }).last().click();
  await expect.poll(() => board.items().length).toBe(3);
  await page.keyboard.press('Control+z');
  await expect(page.getByText('1 suggestion', { exact: true })).toBeVisible();
  await expect.poll(() => board.items().map((i) => i.id)).toEqual(['a', 'who']);
});

test('after a note is rejected with its arrow, the next note opens', async ({ board, page }) => {
  await board.call('add_items', { items: [{ id: 'a', text: 'Plan', x: 0, y: 0 }] });
  await board.call('add_items', {
    mode: 'suggest',
    reason: 'More to plan.',
    items: [
      { id: 'who', text: 'Who signs it off?', x: 500, y: 0 },
      { id: 'l', type: 'arrow', from: 'who', to: 'a' },
      { id: 'when', text: 'By when?', x: 0, y: 500 },
      { id: 'where', text: 'And where?', x: 500, y: 500 },
    ],
  });
  await expect(page.getByText('4 suggestions', { exact: true })).toBeVisible();
  await page.keyboard.press('Control+0');
  await page.getByRole('button', { name: 'Go to the suggestion for Sticky note “Who' }).click();
  await expect(page.getByRole('article', { name: /Who signs it off/ })).toBeVisible();
  await page.keyboard.press('Control+Backspace');
  await expect(page.getByText('2 suggestions', { exact: true })).toBeVisible();
  await expect(page.getByRole('article', { name: /By when/ })).toBeVisible();
});

test('the next suggestion on a board is the next one as it is read', async ({ board, page }) => {
  const at = { c: [0, 0], a: [260, 10], b: [0, 260] } as const;
  await board.call('add_items', {
    items: Object.entries(at).map(([id, [x, y]]) => ({ id, text: `Note ${id}`, x, y })),
  });
  await expect.poll(() => board.items().length).toBe(3);
  await page.keyboard.press('Shift+1');
  const written = board.items().map((i) => i.id);
  await page.mouse.click(1100, 700);
  for (const id of written) {
    await board.call('update_items', {
      mode: 'suggest',
      items: [{ id, text: `Better ${id}` }],
      reason: `For ${id}.`,
    });
  }
  await expect(page.getByText('3 suggestions', { exact: true })).toBeVisible();
  for (const id of ['c', 'a', 'b', 'c']) {
    await page.keyboard.press(']');
    await expect(page.getByRole('article')).toContainText(`For ${id}.`);
  }
});

test('new words for a note show before and after, and working on it shows it as it is', async ({
  board,
  page,
}) => {
  await board.tool('Sticky note');
  await page.mouse.click(700, 400);
  await page.keyboard.type('My own words');
  await page.keyboard.press('Escape');
  await expect.poll(() => board.items()[0]?.text).toBe('My own words');
  const { id } = board.items()[0]!;
  await board.call('update_items', { items: [{ id, text: 'Better words' }], reason: 'Clearer.' });
  await expect(page.getByText('1 suggestion', { exact: true })).toBeVisible();
  await page.keyboard.press(']');
  const card = page.getByRole('article', { name: /My own words/ });
  await expect(card).toContainText('New words');
  await expect(card.getByRole('button', { name: 'After' })).toHaveAttribute('aria-pressed', 'true');
  await card.getByRole('button', { name: 'Before' }).click();
  await page.mouse.click(700, 400);
  await expect(board.picked).toHaveCount(1);
  await page.keyboard.press(']');
  await page.keyboard.press('Control+Enter');
  await expect.poll(() => board.item(id)!.text).toBe('Better words');
});

test('a note suggested in a section grows it when it is accepted, and moves nothing', async ({
  board,
  page,
}) => {
  await board.call('add_items', {
    items: [
      { id: 's', type: 'section', text: 'Stalls', x: 0, y: 0, width: 520, height: 320 },
      { id: 'a', text: 'Plants', x: 40, y: 80 },
      { id: 'b', text: 'Mugs', x: 280, y: 80 },
    ],
  });
  const was = board.items();
  await board.call('add_items', {
    mode: 'suggest',
    reason: 'Nobody has it yet.',
    items: [
      { id: 'c', text: 'Food', in: 's' },
      { id: 'd', text: 'First aid', in: 's' },
    ],
  });
  await expect(page.getByText('2 suggestions', { exact: true })).toBeVisible();
  await page.keyboard.press('Control+0');
  await page.getByRole('button', { name: 'Go to the suggestion for Sticky note “First' }).click();
  await page.keyboard.press('Control+Enter');
  await expect(page.getByText('1 suggestion', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Reject', exact: true }).last().click();
  await expect.poll(() => board.items().map((i) => i.id)).toEqual(['a', 'b', 'd', 's']);
  const [s, d] = [board.item('s')!, board.item('d')!];
  expect(s.y! + s.height!).toBeGreaterThanOrEqual(d.y! + d.height!);
  for (const item of was.filter((i) => i.id !== 's')) expect(board.item(item.id)).toEqual(item);
  // The section and the note go together when that is undone.
  await page.keyboard.press('Control+z');
  await page.keyboard.press('Control+z');
  await expect.poll(() => board.items()).toEqual(was);
});

test('two pages that write in the same note keep what both wrote', async ({
  board,
  browser,
  page,
}) => {
  await board.call('add_items', { items: [{ id: 'a', type: 'text', text: 'Hello', x: 0, y: 0 }] });
  const write = async (on: Page) => {
    const field = on.getByRole('textbox', { name: 'Words of the text' });
    await on.getByRole('application', { name: 'Board' }).focus();
    await on.keyboard.press('Tab');
    await on.keyboard.press('Enter');
    await expect(field).toBeFocused();
    await on.keyboard.press('Control+End');
    return field;
  };
  const other = await browser.newPage();
  await other.goto(board.url);
  await expect(other.getByText('1 item', { exact: true })).toBeVisible();
  const [mine, theirs] = [await write(page), await write(other)];
  for (let i = 0; i < 6; i++) {
    await Promise.all([
      page.keyboard.type([' for', ' you', ' today', ' at', ' the', ' fair'][i]!),
      other.keyboard.type([' and', ' me', ' and', ' all', ' of', ' us'][i]!),
    ]);
  }
  await page.waitForTimeout(500);
  await page.keyboard.press('Escape');
  await other.keyboard.press('Escape');
  await expect(mine).toHaveCount(0);
  await expect(theirs).toHaveCount(0);
  const words = (text = '') => text.split(/\s+/).sort().join(' ');
  const all = words('Hello for you today at the fair and me and all of us');
  await expect.poll(() => words(board.item('a')!.text)).toBe(all);
  await expect(page.locator('.dz-notice')).toHaveCount(0);
  await expect(other.locator('.dz-notice')).toHaveCount(0);
  await other.close();
});

test('one word can be bold, by keys and from the bar over it', async ({ board, page }) => {
  await board.tool('Text');
  await page.mouse.click(500, 300);
  await page.keyboard.type('Spring plan for the fair');
  await page.keyboard.press('Control+Shift+ArrowLeft');
  await page.keyboard.press('Control+b');
  const it = () => board.items()[0]!;
  await expect.poll(() => it()?.boldWords).toEqual([{ words: 'fair' }]);
  expect(it().bold).toBeUndefined();
  // It shows at once, just where the word is, and the words stay open.
  const field = page.locator('textarea.dz-words');
  const shown = page.locator('.dz-words-bold');
  await expect(field).toBeFocused();
  await expect(shown.locator('b')).toHaveText('fair');
  expect(await shown.boundingBox()).toEqual(await field.boundingBox());
  // The words that are written before it move nothing.
  await page.keyboard.press('Home');
  await page.keyboard.type('Our fair: ');
  await expect.poll(() => it().boldWords).toEqual([{ words: 'fair', nth: 2 }]);
  await page.keyboard.press('Control+Shift+ArrowRight');
  const bar = page.getByRole('toolbar', { name: 'Marked words' });
  await bar.getByRole('button', { name: 'Bold' }).click();
  await expect.poll(() => it().boldWords).toEqual([{ words: 'Spring' }, { words: 'fair', nth: 2 }]);
  await expect(shown.locator('b')).toHaveText(['Spring', 'fair']);
  await expect(field).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(shown).toHaveCount(0);
  await page.keyboard.press('Control+z');
  await expect.poll(() => it().boldWords).toEqual([{ words: 'fair', nth: 2 }]);
  // With the item picked it is for all of its words, and says that only some are bold.
  const bold = page
    .getByRole('toolbar', { name: 'Selection' })
    .getByRole('button', { name: 'Bold' });
  await expect(bold).toHaveAttribute('aria-pressed', 'mixed');
  await page.keyboard.press('Control+b');
  await expect.poll(() => it().bold).toBe(true);
  expect(it().boldWords).toBeUndefined();
  await expect(bold).toHaveAttribute('aria-pressed', 'true');
});

test('a word in a shape stays whole, and the shape stays in line', async ({ board, page }) => {
  await board.call('add_items', {
    items: [
      { id: 'd', type: 'shape', shape: 'diamond', text: '', x: 0, y: 0, width: 160, height: 100 },
    ],
  });
  await board.middle('d');
  await page.keyboard.type('Membership renewal?');
  await page.keyboard.press('Escape');
  await expect.poll(() => board.item('d')!.text).toBe('Membership renewal?');
  const { x, width } = board.item('d')!;
  expect(width!).toBeGreaterThan(200);
  expect(Math.abs(x! + width! / 2 - 80)).toBeLessThan(2);
});

test('words have a size and can be bold, from the bar, the keys and a corner', async ({
  board,
  page,
}) => {
  await board.tool('Text');
  await page.mouse.click(500, 300);
  await page.keyboard.type('Spring plan');
  await page.keyboard.press('Control+b');
  await page.keyboard.press('Escape');
  await expect.poll(() => board.items()[0]?.bold).toBe(true);
  const { id } = board.items()[0]!;
  const bar = page.getByRole('toolbar', { name: 'Selection' });
  await expect(bar.getByRole('button', { name: 'Bold' })).toHaveAttribute('aria-pressed', 'true');
  await bar.getByRole('button', { name: 'Text size, 16' }).click();
  await page.getByRole('menuitemradio', { name: /^Extra large/ }).click();
  await expect.poll(() => board.item(id)!.fontSize).toBe(64);
  // It gets wider, so that the words stay on one line.
  expect(board.item(id)!.height).toBeLessThan(100);
  await page.keyboard.press('Control+Shift+>');
  await expect.poll(() => board.item(id)!.fontSize).toBe(80);
  await page.keyboard.press('Control+b');
  await expect.poll(() => board.item(id)!.bold).toBeUndefined();

  // After a press on the toolbar the keys act on what is selected, and do not press the button again.
  await bar.getByRole('button', { name: 'Bold' }).click();
  await expect.poll(() => board.item(id)!.bold).toBe(true);
  const { x: was } = board.item(id)!;
  await page.keyboard.press('ArrowRight');
  await expect.poll(() => board.item(id)!.x).toBeGreaterThan(was!);
  await page.keyboard.press('ArrowLeft');
  await expect.poll(() => board.item(id)!.x).toBe(was);
  await page.keyboard.press('Control+b');
  await expect.poll(() => board.item(id)!.bold).toBeUndefined();

  // A corner makes the words larger with their box, and a side only gives them more or less room.
  const { width, height } = board.item(id)!;
  const corner = (await page.locator('[data-handle="se"]').boundingBox())!;
  const [x, y] = [corner.x + corner.width / 2, corner.y + corner.height / 2];
  await board.drag([x, y], [x - width! / 2, y - height! / 2]);
  await expect.poll(() => board.item(id)!.fontSize).toBeLessThan(48);
  const size = board.item(id)!.fontSize!;
  expect(size).toBeGreaterThan(34);
  const side = (await page.locator('[data-handle="e"]').boundingBox())!;
  await board.drag([side.x + 4, side.y + 8], [side.x - width! / 5, side.y + 8]);
  await expect.poll(() => board.item(id)!.height).toBeGreaterThan(size * 2);
  expect(board.item(id)!.fontSize).toBe(size);

  // A note goes back to words that fill it.
  await page.keyboard.press('Escape');
  await board.call('add_items', { items: [{ id: 'n', text: 'Hi', x: 0, y: 900, fontSize: 24 }] });
  await expect(page.getByText('2 items', { exact: true })).toBeVisible();
  await page.keyboard.press('Control+0');
  await board.middle('n');
  await bar.getByRole('button', { name: 'Text size, 24' }).click();
  await page.getByRole('menuitemradio', { name: /^Automatic/ }).click();
  await expect.poll(() => board.item('n')!.fontSize).toBeUndefined();
  await expect(bar.getByRole('button', { name: 'Text size, Auto' })).toBeVisible();
});

test('typing on one item writes in it, and letters are tools otherwise', async ({
  board,
  page,
}) => {
  await board.call('add_items', {
    items: [
      { id: 'a', text: 'Idea', x: 0, y: 0 },
      { id: 'b', x: 300, y: 0 },
    ],
  });
  await page.keyboard.press('Control+0');
  await board.middle('b');
  await page.keyboard.type('Share notes');
  await expect.poll(() => board.item('b')!.text).toBe('Share notes');
  await expect(page.getByRole('textbox', { name: 'Words of the sticky note' })).toBeFocused();
  await page.keyboard.press('Escape');
  // It goes on after the words that are there, and undoes as one.
  await board.middle('a');
  await page.keyboard.type('s 2');
  await expect.poll(() => board.item('a')!.text).toBe('Ideas 2');
  await page.keyboard.press('Escape');
  await page.keyboard.press('Control+z');
  await expect.poll(() => board.item('a')!.text).toBe('Idea');
  // An arrow that is selected gets its label.
  await board.call('connect', { arrows: [{ id: 'l', from: 'a', to: 'b' }] });
  const [x, y] = await board.middle('a');
  const [to] = await board.middle('b');
  await page.keyboard.press('Escape');
  await page.mouse.click((x + to) / 2, y);
  await page.keyboard.type('then rest');
  await expect.poll(() => board.item('l')!.text).toBe('then rest');
  await page.keyboard.press('Escape');
  // With several, or none, a letter is the tool it stands for.
  await page.keyboard.press('Control+a');
  await page.keyboard.press('s');
  const tools = page.getByRole('toolbar', { name: 'Tools' });
  const on = (name: string) =>
    expect(tools.getByRole('button', { name, exact: true })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
  await on('Shape');
  await page.keyboard.press('Escape');
  await page.keyboard.press('Escape');
  await page.keyboard.press('n');
  await on('Sticky note');
  expect(board.items()).toHaveLength(3);
  // One that was just drawn is selected, so it takes its words at once. A section is selected at its title.
  await page.keyboard.press('Escape');
  await page.keyboard.press('a');
  await board.drag([x, y], [x, y + 200]);
  await expect.poll(() => board.items().length).toBe(4);
  await page.keyboard.type('next');
  await expect.poll(() => board.items().map((i) => i.text)).toContain('next');
  await page.keyboard.press('Escape');
  await page.keyboard.press('Escape');
  await board.call('add_items', {
    items: [
      { id: 's', type: 'section', text: 'Not yet', x: -100, y: 400, width: 500, height: 300 },
    ],
  });
  await board.middle('s');
  await page.keyboard.type('2');
  await expect.poll(() => board.item('s')!.text).toBe('Not yet2');
});

test('what is pasted covers nothing, however often', async ({ board, page }) => {
  await board.call('add_items', {
    items: [
      { id: 'a', text: 'One', x: 0, y: 0 },
      { id: 'b', text: 'Two', x: 220, y: 0 },
    ],
  });
  await page.keyboard.press('Control+0');
  await page.mouse.move(...(await board.middle('a')));
  await page.keyboard.press('Control+c');
  for (let i = 3; i < 7; i++) {
    await page.keyboard.press('Control+v');
    await expect.poll(() => board.items().length).toBe(i);
  }
  const boxes = board.items().map(({ x, y }) => [x!, y!] as const);
  for (const [i, [x, y]] of boxes.entries())
    for (const [p, q] of boxes.slice(i + 1))
      expect(Math.abs(x - p) >= 200 || Math.abs(y - q) >= 200).toBe(true);

  // Near the edge of a section it goes in the section.
  await page.keyboard.press('Control+z');
  await expect(page.getByText('5 items')).toBeVisible();
  await board.call('add_items', {
    items: [{ id: 's', type: 'section', text: 'Free', x: 0, y: 900, width: 700, height: 500 }],
  });
  await expect(page.getByText('6 items')).toBeVisible();
  await board.middle('s');
  const edge = (await page.locator('.dz-picked[data-item="s"]').boundingBox())!;
  const had = new Set(board.items().map((i) => i.id));
  await page.mouse.move(edge.x + 30, edge.y + 200);
  await page.keyboard.press('Control+v');
  const added = () => board.items().find((i) => !had.has(i.id));
  await expect.poll(added).toMatchObject({ x: 20, width: 200 });
  expect(added()!.y).toBeGreaterThanOrEqual(920);
});

test('the board goes along with Claude, and stays while the person is at work', async ({
  board,
  page,
}) => {
  const zoom = async () => (await page.getByRole('button', { name: /^Zoom, / }).innerText()).trim();
  const inside = async (id: string) => {
    const [x, y] = await board.middle(id);
    return x > 0 && x < 1440 && y > 48 && y < 868;
  };
  const work = page.locator('.dz-claude');
  // It stays where the person is until they ask for it.
  await expect(page.getByRole('button', { name: 'Follow AI' })).toHaveCount(0);
  await board.call('add_items', { items: [{ id: 'early', text: 'Early', x: -9000, y: -3000 }] });
  await expect(
    page.getByRole('button', { name: /The AI changed something out of view/ }),
  ).toBeVisible();
  await page.keyboard.press('Shift+F');
  await expect.poll(() => inside('early')).toBe(true);
  await page.keyboard.press('Escape');
  await page.reload();
  await expect(page.getByText('1 item', { exact: true })).toBeVisible();
  // The first items are far from where the empty board is.
  await board.call('add_items', { items: [{ id: 'far', text: 'Far', x: 4000, y: 3000 }] });
  await expect(work).toBeVisible();
  await expect
    .poll(async () => {
      const b = (await work.boundingBox())!;
      return b.x > 0 && b.y > 48 && b.x + b.width < 1440 && b.y + b.height < 868;
    })
    .toBe(true);
  expect(await zoom()).toBe('100%');

  // The person looks around: the board stays, and offers to go there.
  expect(await inside('far')).toBe(true);
  await page.keyboard.press('Escape');
  await board.call('add_items', { items: [{ id: 'next', text: 'Next', x: 9000, y: 3000 }] });
  const away = page.getByRole('button', { name: /The AI changed something out of view/ });
  await expect(away).toBeVisible();
  await expect(work).toBeAttached();
  await away.click();
  await expect(away).toHaveCount(0);
  await expect.poll(async () => (await work.boundingBox())!.x).toBeLessThan(1440);

  // What was in view is not said to be missed when the person looks elsewhere.
  await page.keyboard.press('Shift+Tab');
  const [x, y] = await board.middle('next');
  await board.call('add_items', { items: [{ id: 'near', text: 'Near', x: 8700, y: 3000 }] });
  await expect.poll(() => board.item('near')).toBeTruthy();
  await page.mouse.move(x, y);
  await page.mouse.wheel(3000, 0);
  await page.waitForTimeout(200);
  await expect(away).toHaveCount(0);

  // Switched off, it stays also when nobody is busy.
  await page.keyboard.press('Escape');
  await page.keyboard.press('Shift+F');
  await page.waitForTimeout(600);
  await board.call('add_items', { items: [{ id: 'last', text: 'Last', x: -9000, y: 0 }] });
  await expect(away).toBeVisible();
  // The status bar offers it for as long as Claude is at work.
  await page.getByRole('button', { name: 'Follow AI' }).click();
  await expect(away).toHaveCount(0);
});

test('a suggested move is not in the way where the item was, and a tool ends commenting', async ({
  board,
  page,
}) => {
  await board.call('add_items', { items: [{ id: 'a', text: 'Plan', x: 0, y: 0 }] });
  await page.keyboard.press('Control+0');
  const [x, y] = await board.middle('a');
  await page.keyboard.press('Escape');
  await board.call('update_items', {
    mode: 'suggest',
    items: [{ id: 'a', x: 500, y: 0 }],
    reason: 'Later.',
  });
  await expect(page.getByText('1 suggestion', { exact: true })).toBeVisible();
  await page.mouse.click(x, y);
  await expect(board.picked).toHaveCount(0);

  // A comment on what is only suggested is about it.
  await board.call('add_items', {
    mode: 'suggest',
    reason: 'A gap.',
    items: [{ id: 'who', text: 'Who signs it off?', x: 0, y: 400 }],
  });
  await expect(page.getByText('2 suggestions', { exact: true })).toBeVisible();
  await page.keyboard.press('Control+0');
  await page.getByRole('button', { name: 'Go to the suggestion for Sticky note “Who' }).click();
  await page.keyboard.press('Escape');
  const mark = page.getByRole('button', { name: 'Go to the suggestion for Sticky note “Who' });
  const at = (await mark.boundingBox())!;
  await page.keyboard.press('c');
  await page.mouse.click(at.x - 60, at.y + 60);
  await expect(page.getByRole('dialog', { name: /comment on Sticky note “Who/ })).toBeVisible();
  await page.keyboard.press('Escape');

  await board.stage.focus();
  await page.keyboard.press('c');
  await board.tool('Sticky note');
  await page.mouse.click(1200, 150);
  await expect.poll(() => board.items().length).toBe(2);
});

/** Drop files on the page, as from a folder of the person's computer. */
const drop = (page: Page, files: { name: string; type: string; base64: string }[], at: number[]) =>
  page.evaluate(
    ({ files, at }) => {
      const data = new DataTransfer();
      for (const { name, type, base64 } of files) {
        const bytes = Uint8Array.from(atob(base64), (c) => c.charCodeAt(0));
        data.items.add(new File([bytes], name, { type }));
      }
      const [clientX, clientY] = at;
      const more = { bubbles: true, cancelable: true, dataTransfer: data, clientX, clientY };
      const on = document.elementFromPoint(clientX!, clientY!)!;
      on.dispatchEvent(new DragEvent('dragover', more));
      on.dispatchEvent(new DragEvent('drop', more));
    },
    { files, at },
  );
/** A picture of one colour. */
const picture = async (page: Page, w: number, h: number, color: string) => {
  const url = await page.evaluate(
    ({ w, h, color }) => {
      const sheet = document.createElement('canvas');
      [sheet.width, sheet.height] = [w, h];
      const pen = sheet.getContext('2d')!;
      pen.fillStyle = color;
      pen.fillRect(0, 0, w, h);
      return sheet.toDataURL('image/png');
    },
    { w, h, color },
  );
  return url.split(',')[1]!;
};
const colorAt = (page: Page, x: number, y: number) =>
  page.locator('.dz-sheet').evaluate(
    (el, { x, y }) => {
      const box = el.getBoundingClientRect();
      const pen = (el as HTMLCanvasElement).getContext('2d')!;
      return [...pen.getImageData(x - box.left, y - box.top, 1, 1).data].slice(0, 3);
    },
    { x, y },
  );

test('a dropped picture shows, and a video plays where it is', async ({ board, page }) => {
  await drop(
    page,
    [
      {
        name: 'team-photo.png',
        type: 'image/png',
        base64: await picture(page, 1000, 500, '#ff0000'),
      },
    ],
    [500, 300],
  );
  await expect.poll(() => board.items().length).toBe(1);
  const [photo] = board.items();
  expect(photo).toMatchObject({ type: 'image', width: 480, height: 240, alt: 'team photo' });
  expect(photo!.src).toMatch(/^assets\/.+\.png$/);
  await expect.poll(() => colorAt(page, 500, 300)).toEqual([255, 0, 0]);
  await expect(board.picked).toHaveCount(1);

  const clip = readFileSync(new URL('files/clip.webm', import.meta.url)).toString('base64');
  await drop(page, [{ name: 'clip.webm', type: 'video/webm', base64: clip }], [1000, 500]);
  await expect.poll(() => board.items().length).toBe(2);
  expect(board.items().find((i) => i.type === 'video')).toMatchObject({ width: 320, height: 180 });
  // A comment goes on it like on anything else.
  await page.keyboard.press('c');
  await page.mouse.click(1000, 500);
  await expect(page.getByRole('dialog', { name: /comment on Video/ })).toBeVisible();
  await page.keyboard.press('Escape');
  await page.getByRole('button', { name: 'Play clip' }).click();
  const video = page.locator('.dz-video');
  await expect
    .poll(() => video.evaluate((el) => (el as HTMLVideoElement).currentTime))
    .toBeGreaterThan(0.3);
  await page.keyboard.press('Escape');
  await expect(video).toHaveCount(0);
  expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);

  // What a board cannot show is said, and the rest comes in.
  await drop(
    page,
    [
      { name: 'notes.txt', type: 'text/plain', base64: btoa('Some words') },
      { name: 'talk.mp3', type: 'audio/mpeg', base64: btoa('ID3') },
      { name: 'b.png', type: 'image/png', base64: await picture(page, 40, 40, '#0000ff') },
    ],
    [300, 700],
  );
  await expect(page.getByText(/^notes\.txt was not added\. /)).toBeVisible();
  await expect.poll(() => board.items().length).toBe(3);
  await page.keyboard.press('Control+z');
  await expect.poll(() => board.items().length).toBe(2);
});

test('a picture pasted on another board takes its file along', async ({ board, page }) => {
  const base64 = await picture(page, 100, 100, '#00ff00');
  await drop(page, [{ name: 'a.png', type: 'image/png', base64 }], [500, 300]);
  await expect.poll(() => board.items().length).toBe(1);
  await page.context().grantPermissions(['clipboard-read', 'clipboard-write']);
  await board.stage.focus();
  await page.keyboard.press('Control+c');
  const made = await board.engine.call('open_board', { path: 'boards/other', title: 'Other' });
  await page.goto(/http:\/\/[^\s"\\)]+/.exec(made)![0]);
  await expect(page.getByText('Nothing is on this board yet.')).toBeVisible();
  await board.stage.focus();
  await page.keyboard.press('Control+v');
  await expect(page.getByText('1 item', { exact: true })).toBeVisible();
  await expect.poll(() => colorAt(page, 720, 458)).toEqual([0, 255, 0]);
  await expect.poll(() => board.engine.file('boards/other/board.jsonl')).toContain('assets/');
});

test('a right click on an item, on several and on the board', async ({ board, page }) => {
  await page.context().grantPermissions(['clipboard-read', 'clipboard-write']);
  const item = (name: string) => page.getByRole('menuitem', { name: new RegExp(`^${name}`) });
  const menu = (name: string) => page.getByRole('menu', { name, exact: true });
  const near = (a: number, b: number) => expect(Math.abs(a - b)).toBeLessThan(3);

  await page.mouse.click(400, 300, { button: 'right' });
  await expect(menu('Board')).toBeVisible();
  await expect(item('Export')).toBeVisible();
  const axe = new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa']);
  expect((await axe.analyze()).violations).toEqual([]);
  await item('Sticky note here').click();
  await expect(page.locator('input:focus, textarea:focus')).toBeVisible();
  await page.keyboard.type('Book the room');
  await page.keyboard.press('Escape');
  await expect.poll(() => board.items().map((i) => i.text)).toEqual(['Book the room']);
  const [x, y] = await board.middle(board.items()[0]!.id);
  near(x, 400);
  near(y, 300);

  // What is not selected yet is, and its menu has its own choices.
  await page.keyboard.press('Escape');
  await page.mouse.click(400, 300, { button: 'right' });
  await expect(menu('Selection')).toBeVisible();
  await expect(board.picked).toHaveCount(1);
  const choices = await page.getByRole('menuitem').allTextContents();
  expect(choices.length, choices.join(', ')).toBeLessThanOrEqual(12);
  await item('Color').hover();
  await expect(page.getByRole('menuitemradio', { name: 'Blue' })).toBeVisible();
  await page.getByRole('menuitemradio', { name: 'Blue' }).click();
  await expect.poll(() => board.items()[0]!.color).toBe('blue');

  // A press outside only closes it.
  await page.mouse.click(400, 300, { button: 'right' });
  await expect(menu('Selection')).toBeVisible();
  await page.mouse.click(900, 600);
  await expect(page.getByRole('menu')).toHaveCount(0);
  await expect(board.picked).toHaveCount(1);

  await page.mouse.click(400, 300, { button: 'right' });
  await item('Ask AI about the selection').click();
  await expect(page.getByRole('checkbox', { name: 'Send to the AI' })).toBeChecked();
  await expect(page.locator('blockquote')).toHaveText('Book the room');
  await page.keyboard.press('Escape');

  // Copied here and pasted there, as itself.
  await page.mouse.click(400, 300, { button: 'right' });
  await item('Copy').click();
  await expect(page.getByText('1 item copied.')).toBeAttached();
  await page.mouse.click(900, 300, { button: 'right' });
  await item('Paste here').click();
  await expect.poll(() => board.items().length).toBe(2);
  const [a, b] = board.items() as [Item, Item];
  expect(b).toMatchObject({ text: a.text, color: 'blue' });
  near(Math.abs(b.x! - a.x!), 500);

  // Both stay selected under a right click on one of them.
  await board.stage.focus();
  await page.keyboard.press('Control+a');
  await page.mouse.click(400, 300, { button: 'right' });
  await expect(board.picked).toHaveCount(2);
  await item('Cut').click();
  await expect.poll(() => board.items().length).toBe(0);
  await page.keyboard.press('Control+v');
  await expect.poll(() => board.items().length).toBe(2);

  await page.keyboard.press('Shift+F10');
  await expect(menu('Selection')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(board.stage).toBeFocused();
  await expect(board.picked).toHaveCount(2);

  // Words from elsewhere come as a note.
  await page.evaluate(() => navigator.clipboard.writeText('From an email'));
  await page.mouse.click(650, 600, { button: 'right' });
  await item('Paste here').click();
  await expect.poll(() => board.items().map((i) => i.text)).toContain('From an email');

  // So does a text that a copied note was pasted into, and not as that note alone.
  await page.evaluate(() => {
    const held = JSON.stringify({ board: 'boards/plan', items: [] }).replaceAll('"', '&quot;');
    const html = `<p>Before</p><div data-design-canvas="${held}">A note</div><p>After</p>`;
    const blob = (text: string, type: string) => new Blob([text], { type });
    const data = {
      'text/plain': blob('Before A note After', 'text/plain'),
      'text/html': blob(html, 'text/html'),
    };
    return navigator.clipboard.write([new ClipboardItem(data)]);
  });
  await page.mouse.click(1100, 600, { button: 'right' });
  await item('Paste here').click();
  await expect.poll(() => board.items().map((i) => i.text)).toContain('Before A note After');
});

test('a narrow window keeps the board, its tools and the menus in reach', async ({
  board,
  page,
}) => {
  for (const width of [1024, 768, 500]) {
    await page.setViewportSize({ width, height: 760 });
    await expect.poll(() => crowded(page), { message: `at ${width}` }).toEqual([]);
  }
  await page.setViewportSize({ width: 420, height: 760 });
  // A tool with kinds that had no room shows them once it is picked.
  await page.getByRole('button', { name: 'More tools' }).click();
  await page.getByRole('menuitem', { name: 'Sticker' }).click();
  await expect(page.getByRole('button', { name: 'Kinds of sticker' })).toBeVisible();
  expect(await crowded(page)).toEqual([]);
  await page.keyboard.press('Escape');
  await page.getByRole('button', { name: 'More tools' }).click();
  const chooser = page.waitForEvent('filechooser');
  await page.getByRole('menuitem', { name: 'Picture or video' }).click();
  await chooser;

  await reviewButton(page).click();
  const list = page.getByRole('complementary', { name: 'All comments' });
  await expect(list).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(list).toHaveCount(0);
  await expect(board.stage).toBeFocused();
  for (const theme of ['light', 'dark'] as const) {
    await dress(page, theme);
    await page.getByRole('button', { name: 'More', exact: true }).click();
    const { violations } = await new AxeBuilder({ page })
      .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'])
      .analyze();
    expect(violations.map((v) => `${theme}: ${v.id}`)).toEqual([]);
    await page.keyboard.press('Escape');
  }
});

test('in a narrow window, a reply from the menu of the list closes the list', async ({
  board,
  page,
}) => {
  await board.call('add_items', { items: [{ id: 'a', text: 'Plan', x: 0, y: 0 }] });
  await board.middle('a');
  await page.keyboard.press('Alt+m');
  await page.getByRole('textbox', { name: 'Comment' }).fill('Who owns this?');
  await page.keyboard.press('Control+Enter');
  await page.keyboard.press('Escape');
  await page.setViewportSize({ width: 600, height: 760 });
  await reviewButton(page).click();
  const list = page.getByRole('complementary', { name: 'All comments' });
  await list.getByText('Who owns this?').click({ button: 'right' });
  await page.getByRole('menuitem', { name: 'Reply' }).click();
  await expect(list).toHaveCount(0);
  await expect(page.getByRole('textbox', { name: 'Reply' })).toBeFocused();
});

test.describe('on a touch screen', () => {
  test.use({ hasTouch: true });

  test('a long press opens the menu of an item and leaves it in its place', async ({
    board,
    page,
  }) => {
    await page.mouse.click(400, 300, { button: 'right' });
    await page.getByRole('menuitem', { name: /^Sticky note here/ }).click();
    await expect(page.locator('textarea.dz-words')).toBeFocused();
    await page.keyboard.type('Book the room');
    await page.keyboard.press('Escape');
    await page.keyboard.press('Escape');
    await expect.poll(() => board.items().length).toBe(1);
    const { x, y } = board.items()[0]!;

    const finger = await touching(page);
    await finger('mousePressed', 400, 300);
    await finger('mouseMoved', 404, 303);
    await expect(page.getByRole('menu', { name: 'Selection', exact: true })).toBeVisible();
    await finger('mouseMoved', 440, 330);
    await finger('mouseReleased', 440, 330);
    await expect(page.getByRole('menu', { name: 'Selection', exact: true })).toBeVisible();
    expect(board.items()[0]).toMatchObject({ x, y });

    // A finger that goes further before that drags the item.
    await finger('mousePressed', 900, 600);
    await finger('mouseReleased', 900, 600);
    await expect(page.getByRole('menu')).toHaveCount(0);
    await finger('mousePressed', 400, 300);
    for (const by of [15, 40, 70, 100]) await finger('mouseMoved', 400 + by, 300);
    await finger('mouseReleased', 500, 300);
    await expect.poll(() => board.items()[0]!.x! - x!).toBeGreaterThan(80);
  });

  test('a short stroke of the pen is kept', async ({ board, page }) => {
    await board.tool('Pen');
    const finger = await touching(page);
    await finger('mousePressed', 400, 300);
    for (const by of [4, 8]) await finger('mouseMoved', 400 + by, 300 + by);
    await finger('mouseReleased', 408, 308);
    await expect.poll(() => board.items().map((i) => i.type)).toEqual(['stroke']);
  });
});

/** The colour of the board's sheet at a place in the window. */
const sheetAt = (page: Page, [x, y]: [number, number]) =>
  page.evaluate(
    ([x, y]) => {
      const sheet = document.querySelector<HTMLCanvasElement>('.dz-sheet')!;
      const r = sheet.getBoundingClientRect();
      const by = sheet.width / r.width;
      const at = [(x! - r.x) * by, (y! - r.y) * by] as const;
      const { data } = sheet.getContext('2d')!.getImageData(...at, 1, 1);
      return `#${[...data.slice(0, 3)].map((n) => n.toString(16).padStart(2, '0')).join('')}`;
    },
    [x, y],
  );

test('notes, shapes and sections keep their colors in dark', async ({ board, page }) => {
  await board.call('add_items', {
    items: [
      {
        id: 'part',
        type: 'section',
        text: 'Harbor day',
        color: 'yellow',
        x: -40,
        y: -80,
        width: 960,
        height: 560,
      },
      { id: 'y', text: 'Call the sailmaker', x: 0, y: 0 },
      { id: 'b', text: 'Book the pier', color: 'blue', x: 240, y: 0 },
      {
        id: 'w',
        type: 'shape',
        text: 'Open question',
        color: 'white',
        x: 480,
        y: 0,
        width: 200,
        height: 200,
      },
      { id: 'l', type: 'arrow', text: 'then', from: 'b', to: 'w' },
      {
        id: 'z-on',
        type: 'text',
        text: 'Tomas',
        x: 20,
        y: 150,
        width: 160,
        fontSize: 24,
        bold: true,
      },
      { id: 'off', type: 'text', text: 'Loose words', x: 0, y: 560, width: 300 },
      {
        id: 'green',
        type: 'text',
        text: 'Green words',
        color: 'green',
        x: 400,
        y: 300,
        width: 300,
      },
    ],
  });
  await page.keyboard.press('Control+0');
  const places = new Map<string, [number, number]>();
  for (const id of ['y', 'b', 'w']) {
    const [x, y] = await board.middle(id);
    places.set(id, [x, y + 30]);
  }
  await page.keyboard.press('Escape');
  for (const colorScheme of ['light', 'dark'] as const) {
    await dress(page, colorScheme);
    await expect.poll(() => sheetAt(page, places.get('y')!)).toBe('#ffe58f');
    await expect.poll(() => sheetAt(page, places.get('b')!)).toBe('#bcdaf8');
    await expect.poll(() => sheetAt(page, places.get('w')!)).toBe('#ffffff');
    // So does the section around them.
    const [x, y] = places.get('w')!;
    await expect.poll(() => sheetAt(page, [x, y + 100])).toBe('#fdf7e1');
  }
  // The words stay dark while they are written.
  await board.middle('y');
  await page.keyboard.press('Enter');
  await expect(page.locator('textarea.dz-words')).toHaveCSS('color', 'rgb(31, 30, 28)');
  await page.keyboard.press('Escape');
  await board.middle('z-on');
  await page.keyboard.press('Enter');
  await expect(page.locator('textarea.dz-words')).toHaveCSS('color', 'rgb(31, 30, 28)');
  await page.keyboard.press('Escape');
  await board.middle('off');
  await page.keyboard.press('Enter');
  await expect(page.locator('textarea.dz-words')).toHaveCSS('color', 'rgb(242, 241, 237)');
});

test('several notes are moved from between them, also in a section', async ({ board, page }) => {
  const row = [0, 1, 2].map((n) => ({ id: `n${n}`, text: `Note ${n}`, x: n * 260, y: 0 }));
  await board.call('add_items', {
    items: [{ id: 's', type: 'section', text: 'Row', x: -60, y: -80, width: 860, height: 360 }],
  });
  await board.call('add_items', { items: row });
  await page.keyboard.press('Control+0');
  const [a, y] = await board.middle('n0');
  const [b] = await board.middle('n1');
  await page.mouse.click(a, y);
  await page.keyboard.down('Shift');
  await page.mouse.click(b, y);
  await page.keyboard.up('Shift');
  const before = row.map(({ id }) => board.item(id)!);
  const gap = (a + b) / 2;
  await board.drag([gap, y], [gap, y + 60]);
  await expect.poll(() => board.item('n1')!.y).toBeGreaterThan(before[1]!.y! + 30);
  expect(board.item('n0')!.y).toBe(board.item('n1')!.y);
  expect(board.item('n2')!.y).toBe(before[2]!.y);
  expect(board.item('s')).toMatchObject({ x: -60, y: -80 });
  // Without a drag, a press there lets them go.
  const bar = page.getByRole('toolbar', { name: 'Selection' });
  await expect(bar).toBeVisible();
  await page.waitForTimeout(500);
  await page.mouse.click(gap, y + 60);
  await expect(bar).toHaveCount(0);
});

test('dragging with Alt makes a copy, and leaves the original', async ({ board, page }) => {
  await board.call('add_items', {
    items: [
      { id: 'a', text: 'One', x: 0, y: 0 },
      { id: 'b', text: 'Two', x: 300, y: 0 },
      { id: 'l', type: 'arrow', from: 'a', to: 'b' },
    ],
  });
  await page.keyboard.press('Control+0');
  const [x, y] = await board.middle('a');
  await page.keyboard.press('Control+a');
  await page.keyboard.down('Alt');
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x + 20, y + 100, { steps: 3 });
  await page.mouse.move(x + 20, y + 250, { steps: 3 });
  await expect(board.stage).toHaveAttribute('data-copies', 'true');
  await page.mouse.up();
  await page.keyboard.up('Alt');
  await expect.poll(() => board.items().length).toBe(6);
  expect(board.item('a')).toMatchObject({ x: 0, y: 0 });
  const copy = board.items().find((i) => i.text === 'One' && i.id !== 'a')!;
  expect(copy.y).toBeGreaterThan(200);
  // The arrow between them comes along, and one undo takes all of it away.
  const lines = board.items().filter((i) => i.type === 'arrow');
  expect(lines.some((i) => i.from!.item === copy.id)).toBe(true);
  await page.keyboard.press('Control+z');
  await expect.poll(() => board.items().length).toBe(3);
  // Brought back to where it was, it leaves nothing on top of the first one.
  await page.keyboard.press('Escape');
  await page.keyboard.down('Alt');
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x, y + 100, { steps: 3 });
  await page.mouse.move(x, y, { steps: 3 });
  await page.mouse.up();
  await page.keyboard.up('Alt');
  await expect(board.stage).not.toHaveAttribute('data-copies', 'true');
  expect(board.items()).toHaveLength(3);
  // Letting go of Alt before the mouse makes it a move after all.
  await page.keyboard.press('Escape');
  await page.keyboard.down('Alt');
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x, y + 200, { steps: 3 });
  await page.keyboard.up('Alt');
  await page.mouse.up();
  await expect.poll(() => board.item('a')!.y).toBeGreaterThan(100);
  expect(board.items()).toHaveLength(3);
});

test('duplicating goes on at the distance of the last copy', async ({ board, page }) => {
  await board.call('add_items', { items: [{ id: 'a', text: 'One', x: 0, y: 0 }] });
  await page.keyboard.press('Control+0');
  const [x, y] = await board.middle('a');
  await page.keyboard.down('Alt');
  await board.drag([x, y], [x + 250, y]);
  await page.keyboard.up('Alt');
  await expect.poll(() => board.items().length).toBe(2);
  const first = board.items().find((i) => i.id !== 'a')!;
  await page.keyboard.press('Control+d');
  await page.keyboard.press('Control+d');
  await expect.poll(() => board.items().length).toBe(4);
  const at = board.items().map((i) => i.x!);
  expect(at.sort((a, b) => a - b)).toEqual([0, 1, 2, 3].map((n) => n * first.x!));
  // Another one that is picked starts anew.
  await board.middle('a');
  await page.keyboard.press('Control+d');
  await expect.poll(() => board.items().map((i) => i.x)).toContain(40);
});

test('the mark of a comment keeps off the title of a section', async ({ board, page }) => {
  await board.call('add_items', {
    items: [
      { id: 's', type: 'section', text: 'Saturday morning', x: 0, y: 0, width: 640, height: 360 },
      { id: 'a', text: 'What', x: 40, y: 80 },
    ],
  });
  // The smaller it is, the more a mark covers.
  for (let i = 0; i < 3; i++) await page.keyboard.press('Control+-');
  const [x, y] = await board.middle('a');
  await page.keyboard.press('Escape');
  await page.keyboard.press('c');
  await page.mouse.click(x, y);
  await page.keyboard.type('Who opens?');
  await page.keyboard.press('Control+Enter');
  await expect(page.locator('.dz-pin')).toHaveCount(1);
  await page.keyboard.press('Escape');
  await board.middle('s');
  const pin = (await page.locator('.dz-pin').boundingBox())!;
  const mark = (await page.locator('.dz-picked[data-item="s"]').boundingBox())!;
  const zoom = mark.width / 640;
  const title = titleBox(board.item('s')!, { x: 0, y: 0, w: 640, h: 360 }, zoom)!;
  const at = { x: mark.x + title.x * zoom, y: mark.y + title.y * zoom };
  const over =
    pin.x < at.x + title.w * zoom - 2 &&
    pin.x + pin.width > at.x + 2 &&
    pin.y < at.y + title.h * zoom - 2 &&
    pin.y + pin.height > at.y + 2;
  expect({ over, zoom, pin, at }).toMatchObject({ over: false });
});

test('a board is read section by section, and says where each thing is', async ({
  board,
  page,
}) => {
  await board.call('add_items', {
    items: [
      { id: 's', type: 'section', text: 'Went well', x: 0, y: 0, width: 600, height: 600 },
      { id: 't', type: 'section', text: 'Go better', x: 700, y: 0, width: 600, height: 600 },
      { id: 'a', text: 'Tea', x: 40, y: 80 },
      { id: 'b', text: '', x: 300, y: 80 },
      { id: 'c', text: '', x: 40, y: 340 },
      { id: 'd', text: 'Rain', x: 740, y: 80 },
      { id: 'e', text: 'Loose', x: 0, y: 700 },
    ],
  });
  await expect(page.getByText('7 items', { exact: true })).toBeVisible();
  await board.stage.focus();
  for (const said of [
    'Section: Went well',
    'Sticky note: Tea, in Went well',
    'Sticky note, empty, 2 of 3 in Went well',
    'Sticky note, empty, 3 of 3 in Went well',
    'Section: Go better',
    'Sticky note: Rain, in Go better',
    'Sticky note: Loose',
  ]) {
    await page.keyboard.press('Tab');
    await expect(page.getByText(said, { exact: true })).toHaveCount(1);
  }
});

test('items are connected, made larger and moved with the keys', async ({ board, page }) => {
  await board.call('add_items', {
    items: [
      { id: 'a', text: 'One', x: 0, y: 0 },
      { id: 'b', text: 'Two', x: 300, y: 0 },
      { id: 'c', text: 'Three', x: 0, y: 300 },
    ],
  });
  await page.keyboard.press('Control+0');
  await board.middle('a');
  // As a person would find it: from the command menu.
  await page.keyboard.press('Control+k');
  await page.keyboard.type('connect');
  await page.keyboard.press('Enter');
  const target = page.locator('.dz-drop');
  await expect(target).toHaveCount(1);
  await expect(page.getByText(/^Press what the arrow goes to/).first()).toBeVisible();
  await page.keyboard.press('Tab');
  await page.keyboard.press('Enter');
  await expect
    .poll(() => board.items().find((i) => i.type === 'arrow'))
    .toMatchObject({ from: { item: 'a' }, to: { item: 'c' } });
  await expect(target).toHaveCount(0);
  await expect(page.getByText(/^Press what the arrow goes to/)).toHaveCount(0);

  // With an arrow key it is the nearest that way, and Escape draws none.
  await board.middle('c');
  await page.keyboard.press('Alt+l');
  await page.keyboard.press('ArrowRight');
  await page.keyboard.press('Escape');
  await expect(target).toHaveCount(0);
  await board.middle('b');
  await page.keyboard.press('Alt+l');
  await page.keyboard.press('ArrowLeft');
  await page.keyboard.press('Enter');
  await expect.poll(() => board.items().filter((i) => i.type === 'arrow').length).toBe(2);

  await board.middle('a');
  await page.keyboard.press('Control+ArrowRight');
  await page.keyboard.press('Control+Shift+ArrowRight');
  await page.keyboard.press('Control+Shift+ArrowDown');
  await page.keyboard.press('Control+ArrowUp');
  await expect.poll(() => board.item('a')).toMatchObject({ width: 211, height: 209, x: 0, y: 0 });
  await page.keyboard.press('ArrowRight');
  await page.keyboard.press('Shift+ArrowDown');
  await expect.poll(() => board.item('a')).toMatchObject({ x: 1, y: 10 });
});

test('the arrow tool draws from the only item there is', async ({ board, page }) => {
  await board.call('add_items', { items: [{ id: 'a', text: 'One', x: 0, y: 0 }] });
  await page.keyboard.press('Control+0');
  const [x, y] = await board.middle('a');
  await page.keyboard.press('a');
  await expect(page.locator('textarea.dz-words')).toHaveCount(1);
  await page.keyboard.press('Escape');
  await page.keyboard.press('Control+k');
  await page.keyboard.type('Arrow');
  await page.keyboard.press('Enter');
  // The menu hands the keyboard back before the command runs.
  const tool = page.getByRole('button', { name: 'Arrow', exact: true });
  await expect(tool).toHaveAttribute('aria-pressed', 'true');
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x + 300, y, { steps: 4 });
  await page.mouse.up();
  await expect
    .poll(() => board.items().find((i) => i.type === 'arrow'))
    .toMatchObject({ from: { item: 'a' }, to: { y: expect.any(Number) } });
});

test('a drawn line grows by its longer side, from where it is now', async ({ board, page }) => {
  await page.keyboard.press('Control+0');
  await page.keyboard.press('p');
  await page.mouse.move(500, 300);
  await page.mouse.down();
  await page.mouse.move(500, 400, { steps: 4 });
  await page.mouse.move(500, 500, { steps: 4 });
  await page.mouse.up();
  await expect.poll(() => board.items().length).toBe(1);
  const { id, height } = board.items()[0]!;
  await page.keyboard.press('Escape');
  await board.middle(id);
  await page.keyboard.press('Control+Shift+ArrowDown');
  await expect.poll(() => board.item(id)!.height).toBe(height! + 10);
  // Moved by someone else in between, it stays there.
  const left = async () => (await page.locator(`.dz-picked[data-item="${id}"]`).boundingBox())!.x;
  const [from, was] = [await left(), board.item(id)!.x!];
  await board.call('update_items', { items: [{ id, x: 140 }] });
  await expect.poll(left).toBeCloseTo(from + 140 - was, 0);
  await page.keyboard.press('Control+Shift+ArrowUp');
  await expect.poll(() => board.item(id)!.height).toBe(height);
  expect(board.item(id)).toMatchObject({ x: 140, width: 1 });
});

test('notes written near the corner of a section are in it', async ({ board, page }) => {
  await board.call('add_items', {
    items: [
      { id: 's', type: 'section', text: 'Open questions', x: 0, y: 0, width: 720, height: 560 },
    ],
  });
  await page.keyboard.press('Control+0');
  await board.middle('s');
  const s = (await page.locator('.dz-picked[data-item="s"]').boundingBox())!;
  await page.keyboard.press('Escape');
  await page.mouse.dblclick(s.x + 20, s.y + 70);
  await page.keyboard.type('Who sails?');
  await page.keyboard.press('Control+Enter');
  await page.keyboard.type('When?');
  await page.keyboard.press('Control+Enter');
  await page.keyboard.type('Where?');
  await page.keyboard.press('Escape');
  await expect.poll(() => board.items().filter((i) => i.type === 'note' && i.text).length).toBe(3);
  for (const { x, y, width, height } of board.items().filter((i) => i.type === 'note')) {
    expect(x!).toBeGreaterThanOrEqual(20);
    expect(y!).toBeGreaterThanOrEqual(60);
    expect(x! + width!).toBeLessThanOrEqual(700);
    expect(y! + height!).toBeLessThanOrEqual(540);
  }
});

test('an arrow let go just beside a note is attached to it', async ({ board, page }) => {
  await board.call('add_items', {
    items: [
      { id: 'a', text: 'One', x: 0, y: 0 },
      { id: 'b', text: 'Two', x: 400, y: 0 },
    ],
  });
  await page.keyboard.press('Control+0');
  const [x, y] = await board.middle('b');
  const from = await board.middle('a');
  await page.keyboard.press('Escape');
  await board.stage.focus();
  await page.keyboard.press('a');
  await page.mouse.move(...from);
  await page.mouse.down();
  await page.mouse.move(x - 160, y, { steps: 3 });
  await expect(page.locator('.dz-drop')).toHaveCount(0);
  await page.mouse.move(x - 108, y, { steps: 3 });
  await expect(page.locator('.dz-drop')).toHaveCount(1);
  await page.mouse.up();
  await expect
    .poll(() => board.items().find((i) => i.type === 'arrow'))
    .toMatchObject({ from: { item: 'a' }, to: { item: 'b' } });
});

test('the command menu finds colors, line styles, words and the clipboard', async ({
  board,
  page,
  context,
}) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  await board.call('add_items', {
    items: [
      { id: 'a', text: 'One', x: 0, y: 0 },
      { id: 'b', text: 'Two', x: 400, y: 0 },
      { id: 'l', type: 'arrow', from: 'a', to: 'b' },
    ],
  });
  await page.keyboard.press('Control+0');
  const run = async (words: string, finds: string) => {
    await page.keyboard.press('Control+k');
    await page.getByPlaceholder('Search commands').fill(words);
    const first = page.getByRole('option').first();
    await expect(first).toContainText(finds);
    await expect(first).not.toHaveAttribute('aria-disabled', 'true');
    await page.keyboard.press('Enter');
    await expect(page.getByRole('dialog')).toHaveCount(0);
  };
  await board.middle('a');
  await run('green', 'Color: green');
  await expect.poll(() => board.item('a')!.color).toBe('green');
  await run('copy', 'Copy');
  await expect(page.getByText('1 item copied.')).toHaveCount(1);
  await run('paste', 'Paste');
  await expect.poll(() => board.items().length).toBe(4);
  // The arrow comes after the first of its two ends.
  await board.middle('a');
  await page.keyboard.press('Tab');
  await run('curved', 'Curved line');
  await expect.poll(() => board.item('l')!.route).toBe('curved');
  await board.middle('a');
  await run('edit words', 'Edit the words');
  await expect(page.locator('textarea.dz-words')).toBeFocused();
  // Over words being written, Cut is not about the whole note.
  await page.keyboard.press('Control+k');
  await page.getByPlaceholder('Search commands').fill('cut');
  await expect(page.getByRole('option', { name: /^Cut/ })).toHaveAttribute('aria-disabled', 'true');
  await page.keyboard.press('Escape');
  await page.keyboard.press('Escape');
  await page.keyboard.press('Control+/');
  const sheet = page.getByRole('dialog', { name: 'Keyboard shortcuts' });
  for (const name of ['Cut', 'Copy', 'Paste', 'Edit the words'])
    await expect(sheet.getByText(name, { exact: true })).toHaveCount(1);
});

test('templates can be found again', async ({ board, page }) => {
  await page.getByRole('button', { name: 'Close' }).click();
  await page.getByRole('button', { name: 'Show the templates' }).click();
  await page.getByRole('button', { name: /^Retro/ }).click();
  await expect.poll(() => board.items().length).toBeGreaterThan(3);
  const right = Math.max(...board.items().map((i) => (i.x ?? 0) + (i.width ?? 0)));
  const had = new Set(board.items().map((i) => i.id));
  await page.keyboard.press('Control+k');
  await page.keyboard.type('template road');
  await expect(page.getByRole('option').first()).toContainText('Template: roadmap');
  await page.keyboard.press('Enter');
  const added = () => board.items().filter((i) => !had.has(i.id) && i.type !== 'arrow');
  await expect.poll(() => added().length).toBeGreaterThan(3);
  // Beside what was there.
  expect(Math.min(...added().map((i) => i.x!))).toBeGreaterThan(right);
});

test('undo of a template shows again what was in view', async ({ board, page }) => {
  await board.call('add_items', {
    items: [
      { id: 'a', type: 'note', text: 'Tides', x: 0, y: 0 },
      { id: 'b', type: 'note', text: 'Boats', x: 300, y: 0 },
    ],
  });
  await expect(page.getByText('2 items', { exact: true })).toBeVisible();
  await page.locator('#dz-stage').focus();
  await page.keyboard.press('Control+0');
  const zoom = page.getByRole('button', { name: /^Zoom, / });
  const before = await zoom.innerText();
  await page.keyboard.press('Control+k');
  await page.keyboard.type('template retro');
  await expect(page.getByRole('option').first()).toContainText('Template: retro');
  await page.keyboard.press('Enter');
  await expect.poll(() => board.items().length).toBeGreaterThan(5);
  const there = await zoom.innerText();
  expect(there).not.toBe(before);
  await page.keyboard.press('Control+z');
  await expect.poll(() => board.items().length).toBe(2);
  await expect(zoom).toHaveText(before);
  // And the way forward goes to it again.
  await page.keyboard.press('Control+Shift+z');
  await expect.poll(() => board.items().length).toBeGreaterThan(5);
  await expect(zoom).toHaveText(there);
  // One of its notes that comes back leaves the view alone.
  await page.keyboard.press('Escape');
  await page.keyboard.press('Control+=');
  await expect(zoom).not.toHaveText(there);
  const near = await zoom.innerText();
  const all = board.items().length;
  await page.keyboard.press('Tab');
  await page.keyboard.press('Delete');
  await expect.poll(() => board.items().length).toBeLessThan(all);
  const kept = await zoom.innerText();
  await page.keyboard.press('Control+z');
  await expect.poll(() => board.items().length).toBe(all);
  await expect(zoom).toHaveText(kept);
  expect(kept).toBe(near);
});

test('a note dragged onto the title of a section goes below it', async ({ board, page }) => {
  await board.call('add_items', {
    items: [
      { id: 's', type: 'section', text: 'Open questions', x: 0, y: 0, width: 720, height: 560 },
      { id: 'a', text: 'Who sails?', x: 300, y: 300 },
    ],
  });
  await page.keyboard.press('Control+0');
  const [x, y] = await board.middle('a');
  await board.drag([x, y], [x - 270, y - 290]);
  await expect.poll(() => board.item('a')).toMatchObject({ y: 60 });
  expect(board.item('a')!.x).toBeLessThan(60);
  // Held in its row with Shift, it stays in it.
  await board.call('update_items', { items: [{ id: 'a', x: 400, y: 10 }] });
  await expect.poll(() => board.item('a')!.y).toBe(10);
  const [p, q] = await board.middle('a');
  await page.keyboard.down('Shift');
  await page.mouse.move(p, q);
  await page.mouse.down();
  await page.mouse.move(p - 300, q, { steps: 4 });
  await page.mouse.up();
  await page.keyboard.up('Shift');
  expect(board.item('a')!.y).toBe(10);
});

test('a wide picture pasted on a full section covers no title', async ({ board, page }) => {
  const at = [20, 240, 460].flatMap((x) => [80, 300].map((y) => ({ x, y })));
  await board.call('add_items', {
    items: [
      { id: 's', type: 'section', text: 'Open questions', x: 0, y: 0, width: 680, height: 520 },
      ...at.map((to, i) => ({ id: `n${i}`, text: `Note ${i}`, ...to })),
    ],
  });
  await page.keyboard.press('Control+0');
  const [x, y] = await board.middle('n0');
  await page.keyboard.press('Escape');
  await expect(page.getByText('Saved', { exact: true })).toBeVisible();
  await page.mouse.move(x, y);
  await paste(page, [{ name: 'Bar.png', type: 'image/png', bytes: png(320, 40) }]);
  const picture = () => board.items().find((i) => i.type === 'image');
  await expect.poll(picture).toBeTruthy();
  const { x: left, y: top, width, height } = picture()!;
  const onTitle = left! < 200 && left! + width! > 40 && top! < 50 && top! + height! > 18;
  expect(onTitle, JSON.stringify(picture())).toBe(false);
});

test('words pasted in a section with little more room than a note go in it', async ({
  board,
  page,
}) => {
  await board.call('add_items', {
    items: [
      { id: 's', type: 'section', text: 'Open questions', x: 0, y: 0, width: 300, height: 250 },
    ],
  });
  await page.keyboard.press('Control+0');
  const [x, y] = await board.middle('s');
  await page.keyboard.press('Escape');
  await expect(page.getByText('Saved', { exact: true })).toBeVisible();
  await page.mouse.move(x, y);
  await pasteWords(page, 'Who sails?');
  const note = () => board.items().find((i) => i.type === 'note');
  await expect.poll(note).toBeTruthy();
  const { x: left, y: top, width, height } = note()!;
  expect(left).toBeGreaterThanOrEqual(0);
  expect(top).toBeGreaterThanOrEqual(0);
  expect(left! + width!).toBeLessThanOrEqual(300);
  expect(top! + height!).toBeLessThanOrEqual(250);
});

test('that something is locked is said beside its toolbar, until it is unlocked', async ({
  board,
  page,
}) => {
  await board.call('add_items', {
    items: [
      { id: 's', type: 'section', text: 'Open questions', x: 0, y: 0, width: 280, height: 320 },
      { id: 'a', text: 'Prize', x: 40, y: 80 },
    ],
  });
  await page.keyboard.press('Control+0');
  const [x, y] = await board.middle('a');
  // Low enough for its toolbar, which leaves the title free, to be where such words are.
  await page.mouse.move(x, y);
  await page.mouse.wheel(0, y - 625);
  await page.keyboard.press('Control+Shift+l');
  await expect.poll(() => board.item('a')!.locked).toBe(true);
  const note = page.locator('.dz-notice');
  const bar = page.getByRole('toolbar', { name: 'Selection' });
  await expect.poll(async () => (await bar.boundingBox())!.y).toBeGreaterThan(720);
  await page.keyboard.press('Delete');
  await expect(note).toContainText('It is locked');
  await expect
    .poll(async () => {
      const [a, b] = [(await note.boundingBox())!, (await bar.boundingBox())!];
      return (
        a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height
      );
    })
    .toBe(false);
  await page.keyboard.press('Control+Shift+l');
  await expect.poll(() => board.item('a')!.locked).toBeUndefined();
  await expect(note).toHaveCount(0);
});

test('the small tools of an item cover none of its neighbors', async ({ board, page }) => {
  await board.call('add_items', {
    items: [
      { id: 'a', text: 'One', x: 0, y: 0 },
      { id: 'b', text: 'Two', x: 220, y: 0 },
      { id: 'l', type: 'arrow', from: 'a', to: 'b' },
    ],
  });
  await page.keyboard.press('Control+0');
  const [x, y] = await board.middle('b');
  await board.middle('a');
  const left = x - 100;
  const dot = (await page.locator('[data-connect="right"]').boundingBox())!;
  expect(dot.x + dot.width).toBeLessThanOrEqual(left);
  // The arrow comes after the first of its two ends.
  await board.middle('a');
  await page.keyboard.press('Tab');
  const bar = (await page.locator('.dz-floating').boundingBox())!;
  expect(bar.y + bar.height <= y - 100 || bar.y >= y + 100).toBe(true);
});

test('an item on a picture keeps its dots, and Control keeps an arrow loose', async ({
  board,
  page,
}) => {
  await board.call('add_items', {
    items: [
      { id: 'under', type: 'shape', x: 0, y: 0, width: 600, height: 400 },
      { id: 'z', text: 'On it', x: 200, y: 100 },
    ],
  });
  await page.keyboard.press('Control+0');
  const [x, y] = await board.middle('under');
  await board.middle('z');
  await expect(page.locator('.dz-connect')).toHaveCount(4);
  await page.keyboard.press('Escape');
  await page.keyboard.press('a');
  await page.keyboard.down('Control');
  await board.drag([x + 310, y], [x + 400, y]);
  await page.keyboard.up('Control');
  await expect.poll(() => board.items().find((i) => i.type === 'arrow')).toBeDefined();
  expect(board.items().find((i) => i.type === 'arrow')!.from!.item).toBeUndefined();
});

test('the top bar of a board keeps Export while there is room for it', async ({ page, board }) => {
  await page.setViewportSize({ width: 720, height: 760 });
  await expect(page.getByRole('button', { name: 'Export', exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: 'More', exact: true })).toBeHidden();
  await page.setViewportSize({ width: 500, height: 760 });
  await expect(page.getByRole('button', { name: 'Export', exact: true })).toBeVisible();
  await expect(board.page.locator('.dz-title-name')).toHaveText('Launch plan');
  await expect.poll(() => crowded(page)).toEqual([]);
});

test('a comment on a board says where it stands with Claude', async ({ page, board }) => {
  await page.keyboard.press('c');
  await page.mouse.click(200, 700);
  await page.keyboard.type('What is missing here? @claude');
  await page.keyboard.press('Control+Enter');
  const status = page.locator('.dz-thread-waits');
  await expect(status).toHaveText('Waiting for the AI.');
  await expect
    .poll(() => board.call('get_feedback', {}).then((said) => said.includes('What is missing')))
    .toBe(true);
  await expect(status).toHaveText('The AI has seen this.');
});

test('an arrow shows the color it is drawn in, and keeps the dots off it', async ({
  board,
  page,
}) => {
  await board.call('add_items', {
    items: [
      { id: 'a', text: 'One', x: 0, y: 0 },
      { id: 'b', text: 'Two', x: 400, y: 0 },
      { id: 'l', type: 'arrow', from: 'a', to: 'b' },
    ],
  });
  await page.keyboard.press('Control+0');
  const [, y] = await board.middle('a');
  const dot = page.locator('[data-connect="right"]');
  await expect.poll(async () => (await dot.boundingBox())!.y).toBeGreaterThan(y + 10);
  await page.keyboard.press('ArrowDown');
  await expect.poll(() => board.item('a')!.y).toBe(1);
  expect((await dot.boundingBox())!.y).toBeGreaterThan(y + 10);
  // An arrow from it still starts at that side.
  const from = (await dot.boundingBox())!;
  await board.drag([from.x + 5, from.y + 5], [from.x + 60, y + 250]);
  await expect.poll(() => board.items().length).toBe(4);
  const added = board.items().find((i) => i.type === 'arrow' && i.id !== 'l')!;
  expect(added.from).toMatchObject({ item: 'a', side: 'right' });

  await page.getByRole('button', { name: 'Color, black' }).click();
  const automatic = page.getByRole('menuitemradio', { name: 'Automatic Black' });
  await expect(automatic).toBeChecked();
  await expect(automatic.locator('.dz-dot')).toHaveCSS('background-color', 'rgb(31, 30, 28)');
  await page.getByRole('menuitemradio', { name: 'Red' }).click();
  await expect.poll(() => board.item(added.id)!.color).toBe('red');

  await page.keyboard.press('Escape');
  await page.mouse.click(300, 700, { button: 'right' });
  await expect(page.getByRole('menuitem').first()).toHaveText(/^Undo/);
  await page.getByRole('menuitem', { name: /^Undo/ }).click();
  await expect.poll(() => board.item(added.id)!.color).toBeUndefined();
});

test('words from the right start there, and the bar leaves the titles in view', async ({
  board,
  page,
}) => {
  await board.call('add_items', {
    items: [
      { id: 's', type: 'section', text: 'Before the day', x: 0, y: 0, width: 1100, height: 280 },
      { id: 'a', type: 'shape', text: 'Pick a date', x: 60, y: 90, width: 200, height: 100 },
      { id: 'b', type: 'shape', text: 'Book it', x: 640, y: 90, width: 200, height: 100 },
      { id: 't', type: 'section', text: 'أسئلة مفتوحة', x: 360, y: 320, width: 400, height: 640 },
      { id: 'n', type: 'note', text: 'مرحبا بكم', x: 460, y: 400, width: 200, height: 200 },
      { id: 'there', type: 'arrow', from: 'a', to: 'b', text: 'Yes' },
      { id: 'back', type: 'arrow', from: 'b', to: 'a', text: 'No', route: 'curved', dashed: true },
    ],
  });
  // What is not on the page yet cannot be brought into view.
  await expect(page.getByText('7 items')).toBeVisible();
  await page.keyboard.press('Escape');
  await board.stage.focus();
  await page.keyboard.press('Shift+1');
  await expect(page.getByText('100%')).toHaveCount(0);
  await page.keyboard.press('Control+a');
  const bar = page.locator('.dz-floating');
  await expect(bar).toBeVisible();
  const over = (await bar.boundingBox())!;
  for (const id of ['a', 'b', 'n']) {
    const b = (await page.locator(`.dz-picked[data-item="${id}"]`).boundingBox())!;
    expect(over.y + over.height <= b.y || over.y >= b.y + b.height, id).toBe(true);
  }
  // The title is at the top of its section.
  const top = (await page.locator('.dz-picked[data-item="s"]').boundingBox())!.y;
  expect(over.y + over.height <= top + 8 || over.y >= top + 30).toBe(true);

  await board.middle('n');
  await page.keyboard.press('Enter');
  await expect(page.locator('textarea.dz-words')).toHaveAttribute('dir', 'rtl');
  await page.locator('textarea.dz-words').fill('Welcome');
  await expect(page.locator('textarea.dz-words')).toHaveAttribute('dir', 'ltr');
});

test('words typed when the engine is cut off are put back and saved', async ({ board, page }) => {
  const says = page.locator('.dc-connection');
  const saved = () => board.items().map((i) => i.text);
  await page.mouse.dblclick(160, 160);
  const field = page.locator('textarea.dz-words');
  await page.keyboard.type('Bake the plum tart on Thursday and ', { delay: 20 });
  // It says so until the words are in the file, and not only in the engine.
  await expect(says).toHaveText('Saving');
  const again = await board.engine.crash();
  await page.keyboard.type('bring it to the fair', { delay: 20 });
  await expect(says).toHaveText('Offline');
  const engine = await again();
  await expect(says).toHaveText('Saved', { timeout: 15_000 });
  const all = 'Bake the plum tart on Thursday and bring it to the fair';
  expect(saved()).toEqual([all]);
  await expect(field).toHaveValue(all);
  await expect(field).toBeFocused();
  await expect(page.locator('.dz-notice')).toHaveCount(0);
  await engine.stop();
});

test('words typed while the canvas is stopped are still in the note once it is left', async ({
  board,
  page,
}) => {
  await page.mouse.dblclick(160, 160);
  await page.keyboard.type('Call');
  await expect.poll(() => board.items()[0]?.text).toBe('Call');
  const { x, y, width, height } = (await page.locator('textarea.dz-words').boundingBox())!;
  const clip = { x, y, width, height };
  const again = await board.engine.crash();
  await page.keyboard.type(' the printer on Monday');
  await expect(page.locator('.dc-connection')).toHaveText('Offline');
  await page.keyboard.press('Escape');
  await expect(page.locator('textarea.dz-words')).toHaveCount(0);
  const look = () => page.screenshot({ clip });
  const stopped = await look();
  const engine = await again();
  await expect(page.locator('.dc-connection')).toHaveText('Saved', { timeout: 15_000 });
  expect(board.items()[0]!.text).toBe('Call the printer on Monday');
  await expect.poll(async () => (await look()).equals(stopped)).toBe(true);
  await engine.stop();
});

test('all files stay away while the canvas is stopped, and a lost undo is told once', async ({
  board,
  page,
}) => {
  await page.mouse.dblclick(160, 160);
  await page.keyboard.type('Call');
  await page.keyboard.press('Escape');
  await expect.poll(() => board.items()[0]?.text).toBe('Call');
  await expect(page.locator('.dc-connection')).toHaveText('Saved');
  const at = page.url();
  const again = await board.engine.crash();
  await expect(page.locator('.dc-connection')).toHaveText('Offline');
  await page.getByRole('link', { name: 'All files' }).click();
  await expect(page.locator('.dz-notes')).toContainText('all files cannot open now');
  expect(page.url()).toBe(at);
  const engine = await again();
  await expect(page.locator('.dc-connection')).toHaveText('Saved', { timeout: 15_000 });
  await page.locator('#dz-stage').focus();
  await page.keyboard.press('Control+z');
  await expect(page.locator('.dz-notes')).toContainText('cannot be undone here');
  await expect(page.getByRole('button', { name: 'Undo' })).toBeDisabled();
  expect(board.items()).toHaveLength(1);
  await engine.stop();
});

test('the titles of sections can be read however small the board is', async ({ board, page }) => {
  await board.call('add_items', {
    items: [
      { id: 'wins', type: 'section', x: 0, y: 0, width: 520, height: 400, text: 'Quick wins' },
      { id: 'long', type: 'section', x: 600, y: 0, width: 520, height: 400, text: LONG },
    ],
  });
  await expect(page.getByText('2 items')).toBeVisible();
  // What is written on the canvas, with its size on the screen.
  await page.evaluate(() => {
    const drawn = ((window as unknown as { drawn: Map<string, number> }).drawn = new Map());
    const { fillText } = CanvasRenderingContext2D.prototype;
    CanvasRenderingContext2D.prototype.fillText = function (text, ...at) {
      const size = parseFloat(/([\d.]+)px/.exec(this.font)![1]!);
      drawn.set(text, (size * this.getTransform().a) / devicePixelRatio);
      fillText.call(this, text, ...at);
    };
  });
  const drawn = () =>
    page.evaluate(() => [...(window as unknown as { drawn: Map<string, number> }).drawn]);
  // One longer than its section keeps the form of its letters, and ends in dots.
  await page.keyboard.press('Control+0');
  await expect
    .poll(async () => (await drawn()).some(([text]) => /^What the first .+…$/.test(text)))
    .toBe(true);
  // All of it can be seen while it is written.
  await board.middle('long');
  await page.keyboard.press('Control+0');
  await page.keyboard.press('Enter');
  const field = page.locator('textarea.dz-words');
  await expect(field).toHaveValue(LONG);
  expect(await field.evaluate((e) => [e.scrollWidth - e.clientWidth, e.scrollHeight])).toEqual([
    0,
    await field.evaluate((e) => e.clientHeight),
  ]);
  await page.keyboard.press('Escape');
  await page.keyboard.press('Escape');
  const zoom = page.getByRole('button', { name: /^Zoom, / });
  const zoomed = async () => parseInt((await zoom.textContent())!);
  await page.mouse.move(400, 400);
  // One step at a time, since a section has no room for its title at the least zoom.
  for (let was = await zoomed(); was > 20; was = await zoomed()) {
    await page.keyboard.press('Control+-');
    await expect.poll(zoomed).toBeLessThan(was);
  }
  await expect
    .poll(async () => (await drawn()).find(([text]) => text === 'Quick wins')?.[1])
    .toBeCloseTo(12);
  // One that is too long ends in dots, at the same size.
  const cut = (await drawn()).filter(([text]) => /^What .+…$/.test(text)).at(-1)!;
  expect(cut[1]).toBeCloseTo(12);
  // The title is what a press on it picks, also where it goes over the edge of its section.
  const [x, y] = await board.middle('wins');
  const { height } = (await page.locator('.dz-picked[data-item="wins"]').boundingBox())!;
  await page.keyboard.press('Escape');
  await expect(board.picked).toHaveCount(0);
  await page.mouse.click(x - 20, y - height / 2 - 1);
  await expect(page.locator('.dz-picked[data-item="wins"]')).toHaveCount(1);
});

test('a board says Saving while somebody types without a pause', async ({ board, page }) => {
  await page.mouse.dblclick(160, 160);
  const says = page.locator('.dc-connection');
  const typing = page.keyboard.type('Nobody pauses here, not even for a moment. '.repeat(2), {
    delay: 40,
  });
  await expect.poll(() => board.items()[0]?.text ?? '').toContain('Nobody');
  await expect(says).toHaveText('Saving');
  await typing;
  await expect(says).toHaveText('Saved');
  expect(board.items()[0]!.text).toMatch(/moment\. $/);
});

test('Ctrl+F finds words on the board and goes from match to match', async ({ board, page }) => {
  await board.call('add_items', {
    items: [
      { id: 'one', type: 'note', x: 0, y: 0, text: 'Bring the Café list' },
      { id: 'two', type: 'note', x: 300, y: 0, text: 'Tables' },
      { id: 'far', type: 'note', x: 6000, y: 4000, text: 'Call the cafe' },
      { id: 'plan', type: 'section', x: 0, y: 1000, width: 800, height: 400, text: 'Cafe plan' },
    ],
  });
  await expect(page.getByText('4 items')).toBeVisible();
  await board.stage.focus();
  await page.keyboard.press('Shift+1');
  await page.keyboard.press('Control+f');
  const bar = page.getByRole('search');
  await expect(bar.getByRole('searchbox')).toBeFocused();
  await page.keyboard.type('cafe');
  await expect(bar.getByRole('status')).toHaveText('1 of 3');
  const picked = async (id: string) => {
    await expect(board.picked).toHaveAttribute('data-item', id);
    const [box, over] = [(await board.picked.boundingBox())!, (await bar.boundingBox())!];
    const room = page.viewportSize()!;
    expect(box.x >= 0 && box.x < room.width && box.y > 0 && box.y < room.height).toBe(true);
    expect(
      box.x >= over.x + over.width || box.y >= over.y + over.height || box.x + 40 < over.x,
    ).toBe(true);
    // Large enough to read, also when all of the board was in view before.
    expect(box.width).toBeGreaterThan(90);
  };
  await picked('one');
  await page.keyboard.press('Enter');
  await picked('plan');
  await page.keyboard.press('F3');
  await picked('far');
  await page.keyboard.press('Enter');
  await picked('one');
  await page.keyboard.press('Shift+Enter');
  await picked('far');
  expect((await new AxeBuilder({ page }).include('.dz-find').analyze()).violations).toEqual([]);
  await bar.getByRole('searchbox').fill('nowhere');
  await expect(bar.getByRole('status')).toHaveText('No matches');
  await bar.getByRole('searchbox').fill('call');
  await expect(bar.getByRole('status')).toHaveText('1 of 1');
  // The keyboard goes back to the board, with the match selected.
  await page.keyboard.press('Escape');
  await expect(bar).toHaveCount(0);
  await expect(board.stage).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(page.locator('textarea.dz-words')).toHaveValue('Call the cafe');
  // Asked for again it still has the last words, also from a note being written.
  await page.keyboard.press('Control+f');
  await expect(bar.getByRole('searchbox')).toHaveValue('call');
  await expect(page.locator('textarea.dz-words')).toHaveCount(0);
});

test('the command menu of a board knows the words of other apps', async ({ board, page }) => {
  await page.mouse.dblclick(160, 160);
  await page.keyboard.type('Anything');
  await page.keyboard.press('Escape');
  await expect(board.picked).toHaveCount(1);
  await page.keyboard.press('Control+k');
  for (const [typed, title] of [
    ['frame', 'Section'],
    ['clone', 'Duplicate'],
    ['print', 'Export'],
    ['save as', 'Export'],
    ['hotkeys', 'Keyboard shortcuts'],
    ['search', 'Find'],
  ] as const) {
    await page.getByRole('combobox').fill(typed);
    await expect(page.getByRole('option').first(), typed).toContainText(title);
  }
});

/** Who commits, whatever this machine's own settings are. */
const ADA = [
  ['user.name', 'Ada Osei'],
  ['user.email', 'ada@studio.example'],
  ['commit.gpgsign', 'false'],
].flatMap(([key, value]) => ['-c', `${key}=${value}`]);

/** The first picture of a board takes a while on a busy machine. */
const DRAWN = { timeout: 15_000 };

test('Ctrl+Z goes on past the words that are being written', async ({ board, page }) => {
  await board.tool('Sticky note');
  await page.mouse.click(400, 400);
  await page.keyboard.type('One');
  await page.keyboard.press('Control+Enter');
  await expect(page.locator('textarea.dz-words')).toHaveValue('');
  await page.keyboard.type('Two');
  const texts = () =>
    board
      .items()
      .map((i) => i.text ?? '')
      .sort();
  await expect.poll(texts).toEqual(['One', 'Two']);
  await page.keyboard.press('Control+z');
  await expect.poll(texts).toEqual(['', 'One']);
  await page.keyboard.press('Control+z');
  await expect.poll(texts).toEqual(['One']);
  // One time too many loses nothing.
  await page.keyboard.press('Control+Shift+z');
  await page.keyboard.press('Control+Shift+z');
  await expect.poll(texts).toEqual(['One', 'Two']);
});

test('a board has its versions, and one comes back in a step that can be undone', async ({
  board,
  page,
}) => {
  await board.call('add_items', {
    items: [
      { id: 'tea', type: 'note', text: 'Tea' },
      { id: 'cake', type: 'note', text: 'Cake' },
    ],
  });
  await expect.poll(() => board.items().length).toBe(2);
  await page.keyboard.press('Shift+H');
  const panel = page.getByRole('complementary', { name: 'Version history' });
  await expect(panel).toContainText('no versions');
  const git = (...args: string[]) =>
    execFileSync('git', [...ADA, ...args], { cwd: board.engine.root });
  git('init', '-q', '.');
  git('add', PATH);
  git('commit', '-q', '-m', 'Plan the tea');
  // The new version shows by itself.
  await expect(panel.getByRole('listitem', { name: 'Plan the tea' })).toBeVisible(DRAWN);
  await board.stage.focus();
  await page.keyboard.press('Control+a');
  await page.keyboard.press('Delete');
  await expect.poll(() => board.items().length).toBe(0);
  await expect(panel).toContainText('Not in a version yet: 2 removed');
  const version = panel.getByRole('listitem', { name: 'Plan the tea' });
  await expect(version).toContainText('Ada Osei');
  await expect(version).toContainText('2 added');
  await expect
    .poll(() => version.locator('img').evaluate((i: HTMLImageElement) => i.naturalWidth), DRAWN)
    .toBeGreaterThan(20);

  await version.getByRole('button', { name: /^Plan the tea/ }).click();
  const dialog = page.getByRole('dialog', { name: /^The board now, and in Plan the tea/ });
  await expect(dialog.getByRole('img', { name: /^The board in/ })).toBeVisible(DRAWN);
  await expect(dialog).toContainText('Nothing was on the board.');
  for (const scheme of ['light', 'dark'] as const) {
    await dress(page, scheme);
    const { violations } = await new AxeBuilder({ page }).analyze();
    expect(violations.map((v) => `${v.id}: ${v.nodes[0]?.html}`)).toEqual([]);
  }
  // The button is off while it works, and the panel has the keyboard after it.
  await dialog.getByRole('button', { name: 'Bring back' }).press('Enter');
  await expect.poll(() => board.items().length).toBe(2);
  await expect(dialog).toHaveCount(0);
  await expect(panel.locator(':focus')).toHaveCount(1);
  await expect(page.getByText('The board is as it was in “Plan the tea”.')).toBeVisible();
  await expect(panel).toContainText('The same as the newest version');
  await page.getByRole('button', { name: 'Undo', exact: true }).last().click();
  await expect.poll(() => board.items().length).toBe(0);
  // The comments take its place.
  await page.keyboard.press('Shift+H');
  await expect(panel).toHaveCount(0);
});

test('a version brings the title back, and says when it cannot be drawn or brought back', async ({
  board,
  page,
}) => {
  await board.call('add_items', { items: [{ id: 'tea', type: 'note', text: 'Tea' }] });
  await expect.poll(() => board.items().length).toBe(1);
  const git = (...args: string[]) =>
    execFileSync('git', [...ADA, ...args], { cwd: board.engine.root });
  git('init', '-q', '.');
  git('add', PATH);
  git('commit', '-q', '-m', 'Plan the tea');
  const name = page.locator('.dz-title-name');
  const was = (await name.innerText()).trim();
  await name.click();
  await page.locator('.dz-title-field input').fill('A party');
  await page.keyboard.press('Enter');
  await expect(name).toHaveText('A party');
  await board.stage.focus();
  await page.keyboard.press('Shift+H');
  const panel = page.getByRole('complementary', { name: 'Version history' });
  await expect(panel).toContainText('Not in a version yet: another title');

  await page.route('**/board/picture?*', (route) => route.fulfill({ status: 500 }));
  const version = panel.getByRole('listitem', { name: 'Plan the tea' });
  const compare = version.getByRole('button', { name: /^Plan the tea/ });
  await compare.click();
  const dialog = page.getByRole('dialog', { name: /^The board now, and in Plan the tea/ });
  await expect(dialog.getByText('The board could not be drawn.')).toHaveCount(2);
  await page.unroute('**/board/picture?*');
  await dialog.getByRole('button', { name: 'Try again' }).first().click();
  await expect(dialog.getByText('The board could not be drawn.')).toHaveCount(1);
  await dialog.getByRole('button', { name: 'Try again' }).click();
  await expect(dialog.getByRole('img')).toHaveCount(2);
  await expect(dialog.getByText('could not be drawn')).toHaveCount(0);

  await page.route('**/board/bring-back', (route) => route.fulfill({ status: 500 }));
  await dialog.getByRole('button', { name: 'Bring back' }).click();
  await expect(dialog).toHaveCount(0);
  await expect(page.getByText('That version could not be brought back.')).toBeVisible();
  await expect(name).toHaveText('A party');
  await page.unroute('**/board/bring-back');
  await compare.click();
  await dialog.getByRole('button', { name: 'Bring back' }).click();
  await expect(name).toHaveText(was);
  await page.getByRole('button', { name: 'Undo', exact: true }).last().click();
  await expect(name).toHaveText('A party');
});

test('the toolbar of what is picked stays beside the comments in a narrow window', async ({
  board,
  page,
}) => {
  await board.call('add_items', {
    items: [
      { id: 'a', text: 'Left', x: 0, y: 0 },
      { id: 'b', text: 'Right', x: 900, y: 0 },
    ],
  });
  await resized(page, 720, 760);
  await page.keyboard.press('Shift+1');
  await board.middle('b');
  const bar = page.getByRole('toolbar', { name: 'Selection' });
  await expect(bar).toBeVisible();
  await page.keyboard.press('Control+Alt+c');
  const panel = page.locator('[data-over="comments"]');
  await expect(panel).toBeVisible();
  await expect
    .poll(async () => {
      const [a, b] = [(await bar.boundingBox())!, (await panel.boundingBox())!];
      // With all its buttons it is a little wider than what is left, so its end may lie under them.
      return a.x >= 0 && (a.x <= 9 || a.x + a.width <= b.x);
    })
    .toBe(true);
});

test('a flow and sections of notes in one go are grids that can be read', async ({
  board,
  page,
}) => {
  const notes = (section: string) =>
    Array.from({ length: 9 }, (_, n) => ({ type: 'note', in: section, text: `Idea ${n + 1}` }));
  await board.call('add_items', {
    items: [
      { id: 'ask', type: 'shape', text: 'Ask' },
      { id: 'book', type: 'shape', text: 'Book' },
      { type: 'arrow', from: 'ask', to: 'book' },
      ...['Berths', 'Fuel', 'Noise'].flatMap((text) => {
        const id = text.toLowerCase();
        return [{ id, type: 'section', text }, ...notes(id)];
      }),
    ],
  });
  await expect.poll(() => board.items().length).toBe(33);
  for (const id of ['berths', 'fuel', 'noise']) {
    const { width, height } = board.item(id)!;
    expect(width! / height!).toBeGreaterThan(1);
  }
  await page.reload();
  const zoom = page.getByRole('button', { name: /^Zoom, / });
  await expect.poll(async () => parseInt((await zoom.textContent())!)).toBeGreaterThan(30);
});

test('a space typed first on a selected note is kept', async ({ board, page }) => {
  await board.call('add_items', { items: [{ id: 'n', type: 'note', text: 'Tea' }] });
  await board.middle('n');
  await page.keyboard.type(' And cake');
  await page.keyboard.press('Escape');
  await expect.poll(() => board.item('n')!.text).toBe('Tea And cake');
  // Held to move the board, it is no word.
  const [x, y] = await board.middle('n');
  await page.keyboard.down(' ');
  await board.drag([x, y], [x + 60, y]);
  await page.keyboard.up(' ');
  await page.keyboard.type('s');
  await page.keyboard.press('Escape');
  await expect.poll(() => board.item('n')!.text).toBe('Tea And cakes');
  // Nor is one before the wheel turned, but one before a key that a letter takes is.
  await page.keyboard.press(' ');
  await page.mouse.wheel(0, 20);
  await page.keyboard.type('x');
  await page.keyboard.press('Escape');
  await expect.poll(() => board.item('n')!.text).toBe('Tea And cakesx');
  await page.keyboard.press(' ');
  await page.keyboard.press('AltGraph');
  await page.keyboard.type('y');
  await page.keyboard.press('Escape');
  await expect.poll(() => board.item('n')!.text).toBe('Tea And cakesx y');
});

test('a note that lies on another of its color has an edge', async ({ board, page }) => {
  await board.call('add_items', {
    items: [
      { id: 'a', type: 'note', x: 0, y: 0, text: 'Under' },
      { id: 'b', type: 'note', x: 100, y: 100, text: 'Over' },
    ],
  });
  await expect(page.getByText('2 items')).toBeVisible();
  await board.stage.focus();
  await page.keyboard.press('Control+Shift+0');
  const [x, y] = await board.middle('b');
  await page.keyboard.press('Escape');
  // Across the left edge of the one above, where both have the same fill.
  const shades = () =>
    page.evaluate(
      ([x, y]) => {
        const canvas = document.querySelector<HTMLCanvasElement>('#dz-stage canvas')!;
        const box = canvas.getBoundingClientRect();
        const by = canvas.width / box.width;
        const at = [(x! - 105 - box.left) * by, (y! - 40 - box.top) * by, 10 * by, 1] as const;
        const { data } = canvas.getContext('2d')!.getImageData(...at);
        return new Set(Array.from({ length: data.length / 4 }, (_, i) => data[4 * i + 2])).size;
      },
      [x, y],
    );
  await expect.poll(shades).toBeGreaterThan(1);
});

test('on a busy board the toolbar never lies on the note it is about', async ({ board, page }) => {
  const rows = [0, 1].flatMap((row) =>
    [0, 1, 2, 3, 4, 5, 6].map((n) => ({
      id: `n${row}-${n}`,
      text: `Note ${n}`,
      x: n * 240,
      y: row * 240,
      width: 200,
      height: 200,
    })),
  );
  await board.call('add_items', {
    items: [
      ...rows,
      { id: 'low', text: 'Low in the window', x: 520, y: 420, width: 200, height: 200 },
    ],
  });
  await page.keyboard.press('Shift+1');
  await board.middle('low');
  const bar = page.getByRole('toolbar', { name: 'Selection' });
  const box = async (at: Locator) => (await at.boundingBox())!;
  const clear = async (id: string) => {
    const [a, b] = [await box(bar), await box(page.locator(`.dz-picked[data-item="${id}"]`))];
    return (
      a.x + a.width <= b.x || b.x + b.width <= a.x || a.y + a.height <= b.y || b.y + b.height <= a.y
    );
  };
  await expect.poll(() => clear('low')).toBe(true);
  if (process.env.SHOTS) await page.screenshot({ path: '/tmp/low.png' });
  // In the middle of the others there is no free room, and it covers one of those.
  await board.middle('n1-3');
  if (process.env.SHOTS) await page.screenshot({ path: '/tmp/mid.png' });
  await expect.poll(() => clear('n1-3')).toBe(true);
  // Zoomed to, there is room for it above.
  await page.keyboard.press('Control+k');
  await page.keyboard.type('zoom to selection');
  await page.keyboard.press('Enter');
  if (process.env.SHOTS) await page.waitForTimeout(500);
  if (process.env.SHOTS) await page.screenshot({ path: '/tmp/near.png' });
  await expect.poll(() => clear('n1-3')).toBe(true);
});

test('a link to an item opens the board on it', async ({ board, page }) => {
  await board.call('add_items', {
    items: [
      { id: 'a', text: 'A', x: 0, y: 0 },
      { id: 'far', text: 'Far away', x: 9000, y: 6000 },
    ],
  });
  await page.goto(`${board.url}&at=far`);
  await expect(board.picked).toHaveAttribute('data-item', 'far');
  await expect(board.picked).toBeInViewport();
  await expect(page.getByText('100%')).toBeVisible();
  expect(page.url()).not.toContain('at=');
});

test('things on a board are grouped, move as one, and come apart', async ({ board, page }) => {
  await board.call('add_items', {
    items: [
      { id: 'a', text: 'One', x: 0, y: 0 },
      { id: 'b', text: 'Two', x: 260, y: 0 },
      { id: 'c', text: 'Three', x: 520, y: 0 },
    ],
  });
  const [ax, ay] = await board.middle('a');
  const [bx] = await board.middle('b');
  await page.mouse.click(ax, ay);
  await page.keyboard.down('Shift');
  await page.mouse.click(bx, ay);
  await page.keyboard.up('Shift');
  await page.keyboard.press('Control+g');
  await expect.poll(() => board.item('a')?.group).toBeTruthy();
  expect(board.item('b')!.group).toBe(board.item('a')!.group);
  expect(board.item('c')!.group).toBeUndefined();

  // One of them brings the other.
  await page.keyboard.press('Escape');
  await board.drag([ax, ay], [ax, ay + 150]);
  await expect(board.picked).toHaveCount(2);
  await expect.poll(() => board.item('b')!.y).toBeGreaterThan(50);
  expect(board.item('a')!.y).toBe(board.item('b')!.y);
  expect(board.item('c')!.y).toBe(0);

  // A copy is a group of its own.
  await page.keyboard.press('Control+d');
  await expect.poll(() => board.items().length).toBe(5);
  const copies = board.items().filter((i) => !['a', 'b', 'c'].includes(i.id));
  expect(new Set(copies.map((i) => i.group)).size).toBe(1);
  expect(copies[0]!.group).not.toBe(board.item('a')!.group);
  await page.keyboard.press('Control+z');
  await expect.poll(() => board.items().length).toBe(3);

  // A double click gets at one of them.
  await page.mouse.dblclick(ax, ay + 150);
  await expect(page.getByRole('textbox', { name: /words/i })).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(board.picked).toHaveCount(1);
  await page.keyboard.press('Escape');
  await page.mouse.click(ax, ay + 150);
  await expect(board.picked).toHaveCount(2);
  await page.keyboard.press('Control+Shift+g');
  await expect.poll(() => board.item('a')!.group).toBeUndefined();
});

test('what is locked stays, lets the rest be picked over it, and is unlocked again', async ({
  board,
  page,
}) => {
  await board.call('add_items', {
    items: [
      { id: 'back', type: 'shape', x: 0, y: 0, width: 800, height: 500 },
      { id: 'on', text: 'Note', x: 500, y: 250 },
    ],
  });
  const [nx, ny] = await board.middle('on');
  await page.keyboard.press('Escape');
  await page.keyboard.press('Control+0');
  const edge = (await page.locator('.dz-sheet').boundingBox())!;
  expect(edge.width).toBeGreaterThan(0);
  const [bx, by] = await board.middle('back');
  await page.keyboard.press('Control+Shift+l');
  await expect.poll(() => board.item('back')!.locked).toBe(true);

  // The bar has nothing that would change it, and neither do the keys.
  const bar = page.getByRole('toolbar', { name: 'Selection' });
  await expect(bar.getByRole('button', { name: 'Unlock' })).toBeVisible();
  await expect(bar.getByRole('button', { name: 'Delete' })).toHaveCount(0);
  await page.keyboard.press('Delete');
  await expect(page.getByText('It is locked, so it stays as it is.')).toBeVisible();
  await page.keyboard.press('ArrowRight');
  await page.keyboard.press('Escape');

  // A drag that starts on it picks what lies there.
  expect(nx).toBeGreaterThan(0);
  expect(ny).toBeGreaterThan(0);
  await board.drag([bx - 150, by - 100], [bx + 350, by + 220]);
  await expect(board.picked).toHaveCount(1);
  await expect(page.locator('.dz-picked[data-item="on"]')).toHaveCount(1);
  expect(board.item('back')).toMatchObject({ x: 0, y: 0 });

  // A press on it finds it, to unlock it.
  await page.mouse.click(bx - 150, by - 100);
  await expect(page.locator('.dz-picked[data-item="back"]')).toHaveCount(1);
  await page.keyboard.down('Shift');
  await page.mouse.click(bx - 150, by - 100);
  await expect(board.picked).toHaveCount(0);
  await page.mouse.click(bx - 150, by - 100);
  await page.keyboard.up('Shift');
  await expect(board.picked).toHaveCount(1);
  await bar.getByRole('button', { name: 'Unlock' }).click();
  await expect.poll(() => board.item('back')!.locked).toBeUndefined();
  await page.keyboard.press('Delete');
  await expect.poll(() => board.item('back')).toBeUndefined();
});

test('several things get larger together by a corner, with their words', async ({
  board,
  page,
}) => {
  await board.call('add_items', {
    items: [
      { id: 'a', type: 'shape', x: 0, y: 0, width: 200, height: 100, text: 'One' },
      { id: 'b', text: 'Two', x: 260, y: 160, width: 120, height: 120 },
    ],
  });
  await board.middle('a');
  await page.keyboard.press('Control+a');
  const corner = page.locator('.dz-handle[data-handle="se"]');
  const from = (await corner.boundingBox())!;
  const all = (await page.locator('.dz-picked-all').boundingBox())!;
  const [x, y] = [from.x + from.width / 2, from.y + from.height / 2];
  await board.drag([x, y], [x + all.width / 2, y + all.height / 2]);
  await expect.poll(() => board.item('a')!.width).toBeGreaterThan(280);
  const [a, b] = [board.item('a')!, board.item('b')!];
  const by = a.width! / 200;
  expect([a.x, a.y]).toEqual([0, 0]);
  expect(Math.abs(b.x! - 260 * by)).toBeLessThan(2);
  expect(Math.abs(b.width! - 120 * by)).toBeLessThan(2);
  expect(Math.abs(a.fontSize! - 16 * by)).toBeLessThan(0.2);
  expect(b.fontSize).toBeUndefined();
  await page.keyboard.press('Control+z');
  await expect.poll(() => board.item('a')!.width).toBe(200);
  expect(board.item('a')!.fontSize).toBeUndefined();
});

test('words that do not fit end with a sign that there are more', async ({ board, page }) => {
  await page.evaluate(() => {
    const drawn: { words: string; from: number; to: number }[] = [];
    const { fillText } = CanvasRenderingContext2D.prototype;
    CanvasRenderingContext2D.prototype.fillText = function (words, x, y, ...rest) {
      const from = this.textAlign === 'center' ? x - this.measureText(words).width / 2 : x;
      drawn.push({ words, from, to: from + this.measureText(words).width });
      return fillText.call(this, words, x, y, ...rest);
    };
    Object.assign(window, { drawn });
  });
  const drawn = () =>
    page.evaluate(
      () => (window as unknown as { drawn: { words: string; from: number; to: number }[] }).drawn,
    );
  await board.call('add_items', { items: [{ id: 'a', text: 'One', x: 0, y: 0 }] });
  await expect.poll(async () => (await drawn()).some((d) => d.words === 'One')).toBe(true);
  await expect.poll(() => board.item('a')).toBeDefined();
  const [head, line] = board.engine.file(`${PATH}/board.jsonl`).trim().split('\n');
  /** Make it a note of these words with room for three lines. */
  const put = async (text: string, more = {}) => {
    const item = { ...(JSON.parse(line!) as object), text, width: 200, height: 113, ...more };
    board.engine.put(`${PATH}/board.jsonl`, `${head}\n${JSON.stringify(item)}\n`);
    const [first] = text.split(/[ \n]/);
    await expect
      .poll(async () => (await drawn()).some((d) => d.words.trim().startsWith(first!)))
      .toBe(true);
    // As it is drawn after the last change.
    await page.waitForTimeout(300);
    const all = await drawn();
    const last = all.findLastIndex((d) => d.words.trim().startsWith(first!));
    return all.slice(last);
  };
  const size = { fontSize: 20 };
  expect((await put('Alpha\nb\nc', size)).some((d) => d.words.includes('…'))).toBe(false);
  // The rest comes after an empty line.
  expect((await put('Bravo\nb\nc\n\nMore', size)).some((d) => d.words.includes('…'))).toBe(true);
  // With a bold word, the sign is within the note too.
  const bold = await put('Charlie wwwwwwwwwwwwww wwwwwwwwwwwwwww wwwwwwwwwwwwwww', {
    ...size,
    boldWords: [{ words: 'Charlie' }],
  });
  expect(bold.some((d) => d.words.includes('…'))).toBe(true);
  const left = Math.min(...bold.map((d) => d.from));
  expect(Math.max(...bold.map((d) => d.to)) - left).toBeLessThanOrEqual(169);
});

test('a press on one of a locked group picks them all, and unlock frees them', async ({
  board,
  page,
}) => {
  await board.call('add_items', {
    items: ['a', 'b', 'c'].map((id, i) => ({ id, text: id, x: i * 260, y: 0 })),
  });
  const [x, y] = await board.middle('b');
  await page.keyboard.press('Control+a');
  await page.keyboard.press('Control+g');
  await page.keyboard.press('Control+Shift+l');
  await expect.poll(() => board.item('c')!.locked).toBe(true);
  await page.keyboard.press('Escape');
  await expect(board.picked).toHaveCount(0);
  await page.mouse.click(x, y);
  await expect(board.picked).toHaveCount(3);
  await page
    .getByRole('toolbar', { name: 'Selection' })
    .getByRole('button', { name: 'Unlock' })
    .click();
  for (const id of ['a', 'b', 'c']) await expect.poll(() => board.item(id)!.locked).toBeUndefined();
});

test('what is locked in a section is not cut with it', async ({ board, page }) => {
  await board.call('add_items', {
    items: [
      { id: 's', type: 'section', x: 0, y: 0, width: 600, height: 400, text: 'Plan' },
      { id: 'held', text: 'Ours', x: 40, y: 80 },
      { id: 'free', text: 'Theirs', x: 300, y: 80 },
    ],
  });
  const [x, y] = await board.middle('held');
  await page.keyboard.press('Escape');
  await page.mouse.click(x, y);
  await page.keyboard.press('Control+Shift+l');
  await expect.poll(() => board.item('held')!.locked).toBe(true);
  await page.keyboard.press('Escape');
  await page.keyboard.press('Control+a');
  await expect(page.locator('.dz-picked[data-item="s"]')).toHaveCount(1);
  await page.keyboard.press('Control+x');
  await expect.poll(() => board.items().map((i) => i.id)).toEqual(['held']);
});

test('undo in words takes back a run of typing, and words from elsewhere leave the caret', async ({
  board,
  page,
}) => {
  await board.call('add_items', {
    items: [{ id: 'one', type: 'note', x: 0, y: 0, text: 'First' }],
  });
  await page.keyboard.press('Control+0');
  await board.middle('one');
  await page.keyboard.press('Enter');
  const field = page.getByRole('textbox', { name: 'Words of the sticky note' });
  await expect(field).toBeFocused();
  await page.keyboard.press('End');
  await page.keyboard.type(' of many words');
  await expect(field).toHaveValue('First of many words');
  await page.keyboard.press('Control+z');
  await expect(field).toHaveValue('First');
  await page.keyboard.press('Control+Shift+z');
  await expect(field).toHaveValue('First of many words');
  await field.evaluate((el: HTMLTextAreaElement) => el.setSelectionRange(5, 5));
  const other = await page.context().newPage();
  await other.goto(page.url());
  await other.locator('.dz-stage').focus();
  await other.keyboard.press('Tab');
  await expect(other.locator('.dz-picked[data-item="one"]')).toBeVisible();
  await other.keyboard.press('Enter');
  await expect(other.getByRole('textbox', { name: 'Words of the sticky note' })).toBeFocused();
  await other.keyboard.press('Control+Home');
  await other.keyboard.type('The ');
  await expect(field).toHaveValue('The First of many words');
  expect(await field.evaluate((el: HTMLTextAreaElement) => el.selectionStart)).toBe(9);
});

test('a comment on a board that is not sent is there again after a reload', async ({
  board,
  page,
}) => {
  const field = page.getByRole('textbox', { name: 'Comment' });
  await board.stage.focus();
  await page.keyboard.press('c');
  await page.mouse.click(500, 300);
  await field.fill('Half a thought');
  page.on('dialog', (dialog) => void dialog.accept());
  await page.reload();
  await page.getByRole('button', { name: /^Your comment on .* is not sent/ }).click();
  await expect(field).toHaveValue('Half a thought');
});

test('cells and lines from elsewhere become notes in rows, in one step', async ({
  board,
  page,
}) => {
  const paste = (text: string) =>
    page.evaluate((text) => {
      const data = new DataTransfer();
      data.setData('text/plain', text);
      document.dispatchEvent(new ClipboardEvent('paste', { clipboardData: data, bubbles: true }));
    }, text);
  await board.stage.focus();
  await paste('Desk\t120\nLamp\t40');
  await expect.poll(() => board.items().length).toBe(4);
  const at = (text: string) => board.items().find((i) => i.text === text)!;
  expect(at('Desk').y).toBe(at('120').y);
  expect(at('Desk').x).toBe(at('Lamp').x);
  expect(at('Lamp').y).toBeGreaterThan(at('Desk').y!);
  await page.keyboard.press('Control+z');
  await expect.poll(() => board.items().length).toBe(0);
  // Low on the board they come into view, clear of the tools.
  await page.mouse.click(720, 700);
  await paste('Desk\t120\nLamp\t40\nRug\t90');
  await expect(board.picked).toHaveCount(6);
  const tools = (await page.getByRole('toolbar', { name: 'Tools' }).boundingBox())!;
  const lowest = async () =>
    Math.max(
      ...(await board.picked.evaluateAll((all) =>
        all.map((e) => e.getBoundingClientRect().bottom),
      )),
    );
  await expect.poll(lowest).toBeLessThan(tools.y);
});

test('a web address in a note opens from its menu and with Ctrl', async ({ board, page }) => {
  await board.call('add_items', {
    items: [{ id: 'one', text: 'See https://shop.example/a', x: 0, y: 0 }],
  });
  await page.keyboard.press('Control+0');
  await page.context().route('https://shop.example/**', (route) => route.fulfill({ body: 'Shop' }));
  const middle = await board.middle('one');
  const opened = async (act: () => Promise<void>) => {
    const [shop] = await Promise.all([page.context().waitForEvent('page'), act()]);
    await shop.waitForURL('https://shop.example/a');
    await shop.close();
  };
  await opened(async () => {
    await page.keyboard.down('Control');
    await page.mouse.click(...middle);
    await page.keyboard.up('Control');
  });
  await opened(async () => {
    await page.mouse.click(...middle, { button: 'right' });
    await page.getByRole('menuitem', { name: 'More', exact: true }).click();
    await page.getByRole('menuitem', { name: 'Open shop.example' }).click();
  });
});

test('two quick presses on a template only start with it', async ({ board, page }) => {
  await page.getByRole('button', { name: /^Brainstorm/ }).dblclick();
  await expect.poll(() => board.items().length).toBeGreaterThan(3);
  const { length } = board.items();
  await page.waitForTimeout(300);
  await expect(page.locator('textarea.dz-words')).toHaveCount(0);
  expect(board.items()).toHaveLength(length);
});

test('a drawing is seen with forced colors', async ({ board, page }) => {
  await board.call('add_items', {
    items: [{ id: 'l', type: 'arrow', from: { x: 0, y: 0 }, to: { x: 400, y: 0 } }],
  });
  for (const colorScheme of ['light', 'dark'] as const) {
    await page.emulateMedia({ colorScheme, forcedColors: 'active' });
    await page.reload();
    await expect(page.getByText('1 item')).toBeVisible();
    await page.keyboard.press('Shift+1');
    const contrast = () =>
      page.locator('.dz-sheet').evaluate((el: HTMLCanvasElement) => {
        const { data } = el.getContext('2d')!.getImageData(0, 0, el.width, el.height);
        let [least, most] = [765, 0];
        for (let i = 0; i < data.length; i += 4) {
          const sum = data[i]! + data[i + 1]! + data[i + 2]!;
          least = Math.min(least, sum);
          most = Math.max(most, sum);
        }
        return most - least;
      });
    // In the dark it is a gray that is also seen on what stays light.
    await expect.poll(contrast).toBeGreaterThan(colorScheme === 'dark' ? 300 : 600);
  }
});

test('an arrow on a section is seen with dark forced colors', async ({ board, page }) => {
  await board.call('add_items', {
    items: [
      { id: 's', type: 'section', text: 'Flow', x: 0, y: 0, width: 600, height: 300 },
      { id: 'l', type: 'arrow', from: { x: 100, y: 150 }, to: { x: 500, y: 150 } },
    ],
  });
  await page.emulateMedia({ colorScheme: 'dark', forcedColors: 'active' });
  await page.reload();
  await expect(page.getByText('2 items')).toBeVisible();
  await page.keyboard.press('Shift+1');
  // Down through the middle: the board, the section and the arrow on it.
  const least = () =>
    page.locator('.dz-sheet').evaluate((el: HTMLCanvasElement) => {
      const { data } = el
        .getContext('2d')!
        .getImageData(Math.round(el.width / 2), Math.round(el.height / 2) - 60, 1, 120);
      return Math.min(...Array.from({ length: 120 }, (_, i) => data[4 * i]!));
    });
  await expect.poll(least).toBeLessThan(140);
});

test('a note that Claude removes while somebody writes in it comes back with the words', async ({
  board,
  page,
}) => {
  await board.call('add_items', {
    items: [
      { id: 'a', text: 'Idea', x: 0, y: 0 },
      { id: 'b', text: 'Next', x: 400, y: 0 },
      { id: 'line', type: 'arrow', from: 'a', to: 'b' },
    ],
  });
  await board.middle('a');
  await page.keyboard.press('Enter');
  const field = page.locator('textarea.dz-words');
  await page.keyboard.press('End');
  await page.keyboard.type(' one');
  await expect.poll(() => board.item('a')!.text).toBe('Idea one');
  await board.call('update_items', { remove: ['a'], mode: 'direct' });
  await expect(page.locator('.dz-notice')).toContainText('so it is back');
  await expect(field).toBeFocused();
  await page.keyboard.type(' two');
  await expect(field).toHaveValue('Idea one two');
  await expect.poll(() => board.item('a')?.text).toBe('Idea one two');
  expect(board.item('line')).toMatchObject({ from: { item: 'a' }, to: { item: 'b' } });
});

for (const more of ['', ' two'])
  test(`words that Claude writes over while somebody types${more} stay theirs, and undo has the others`, async ({
    board,
    page,
  }) => {
    await board.call('add_items', { items: [{ id: 'a', text: 'Idea', x: 0, y: 0 }] });
    await board.middle('a');
    await page.keyboard.press('Enter');
    await page.keyboard.press('End');
    await page.keyboard.type(' one');
    await expect.poll(() => board.item('a')!.text).toBe('Idea one');
    await board.call('update_items', {
      items: [{ id: 'a', text: 'From Claude' }],
      mode: 'direct',
    });
    // Nothing on the page tells that the change came, so this gives it time to.
    await page.waitForTimeout(500);
    await expect(page.locator('textarea.dz-words')).toHaveValue('Idea one');
    if (more) await page.keyboard.type(more);
    await page.keyboard.press('Escape');
    await expect(page.locator('.dz-notice')).toContainText('Yours are there now.');
    await expect.poll(() => board.item('a')!.text).toBe(`Idea one${more}`);
    await page.locator('.dz-notice').getByRole('button', { name: 'Undo' }).click();
    await expect.poll(() => board.item('a')!.text).toBe('From Claude');
  });

test('a note with words on the title of a section is not written over', async ({ board, page }) => {
  await board.call('add_items', {
    items: [
      { id: 's', type: 'section', text: 'WWWWWWWWWW', x: 0, y: 0, width: 600, height: 400 },
      { id: 'n', type: 'note', text: '.', x: 30, y: 4, width: 200, height: 200 },
    ],
  });
  await page.keyboard.press('Control+0');
  const [x, y] = await board.middle('n');
  await page.keyboard.press('Escape');
  await page.mouse.move(0, 0);
  const zone = { x: x - 60, y: y - 85, width: 140, height: 40 };
  const [words, blank] = [await page.screenshot({ clip: zone }), { x: x - 60, y: y + 40 }];
  const same = await page.screenshot({ clip: { ...zone, ...blank } });
  expect(words.equals(same)).toBe(true);
});

test('the label of an arrow is kept when what it was on is removed meanwhile', async ({
  board,
  page,
}) => {
  await board.call('add_items', {
    items: [
      { id: 'a', text: 'Idea', x: 0, y: 0 },
      { id: 'b', text: 'Next', x: 500, y: 0 },
      { id: 'line', type: 'arrow', from: 'a', to: 'b' },
    ],
  });
  const [a, b] = [await board.middle('a'), await board.middle('b')];
  await page.mouse.dblclick((a[0] + b[0]) / 2, a[1]);
  await expect(page.locator('textarea.dz-words')).toBeFocused();
  await page.keyboard.type('then');
  await expect.poll(() => board.item('line')!.text).toBe('then');
  await board.call('update_items', { remove: ['a'], mode: 'direct' });
  await expect(page.locator('.dz-notice')).toContainText('so it is back');
  await page.keyboard.type(' this');
  await expect.poll(() => board.item('line')?.text).toBe('then this');
  expect(board.item('line')!.to).toMatchObject({ item: 'b' });
  expect(board.item('line')!.from).not.toHaveProperty('item');
});

test('a note that is gone when the canvas is back is there again, and still being written in', async ({
  board,
  page,
}) => {
  await board.call('add_items', {
    items: [
      { id: 'a', text: 'Idea', x: 0, y: 0 },
      { id: 'b', text: 'Next', x: 500, y: 0 },
    ],
  });
  await board.middle('a');
  await page.keyboard.press('Enter');
  await page.keyboard.press('End');
  await page.keyboard.type(' one');
  await expect(page.locator('.dc-connection')).toHaveText('Saved');
  const again = await board.engine.crash();
  await page.keyboard.type(' two');
  await expect(page.locator('.dc-connection')).toHaveText('Offline');
  const file = `${PATH}/board.jsonl`;
  const lines = board.engine.file(file).split('\n');
  board.engine.put(file, lines.filter((line) => !line.includes('"id":"a"')).join('\n'));
  const engine = await again();
  await expect(page.locator('.dc-connection')).toHaveText('Saved', { timeout: 15_000 });
  const field = page.locator('textarea.dz-words');
  await expect(field).toHaveValue('Idea one two');
  await expect(field).toBeFocused();
  await page.keyboard.type(' three');
  await expect.poll(() => board.item('a')?.text).toBe('Idea one two three');
  await engine.stop();
});

test('words that were rewritten are still theirs when the canvas goes away before they are done', async ({
  board,
  page,
}) => {
  await board.call('add_items', { items: [{ id: 'a', text: 'Idea', x: 0, y: 0 }] });
  await board.middle('a');
  await page.keyboard.press('Enter');
  await page.keyboard.press('End');
  await page.keyboard.type(' one');
  await expect.poll(() => board.item('a')!.text).toBe('Idea one');
  await board.call('update_items', { items: [{ id: 'a', text: 'From Claude' }], mode: 'direct' });
  await expect.poll(() => board.item('a')!.text).toBe('From Claude');
  await expect(page.locator('.dc-connection')).toHaveText('Saved');
  const again = await board.engine.crash();
  await expect(page.locator('.dc-connection')).toHaveText('Offline');
  await page.keyboard.press('Escape');
  const engine = await again();
  await expect(page.locator('.dc-connection')).toHaveText('Saved', { timeout: 15_000 });
  await expect(page.locator('.dz-notice')).toContainText('Yours are there now.');
  await expect.poll(() => board.item('a')!.text).toBe('Idea one');
  await engine.stop();
});

test('words that were rewritten stay in the open note when the canvas comes back', async ({
  board,
  page,
}) => {
  await board.call('add_items', { items: [{ id: 'a', text: 'Idea', x: 0, y: 0 }] });
  await board.middle('a');
  await page.keyboard.press('Enter');
  await page.keyboard.press('End');
  await page.keyboard.type(' one');
  await expect.poll(() => board.item('a')!.text).toBe('Idea one');
  await board.call('update_items', { items: [{ id: 'a', text: 'From Claude' }], mode: 'direct' });
  await expect.poll(() => board.item('a')!.text).toBe('From Claude');
  await expect(page.locator('.dc-connection')).toHaveText('Saved');
  const again = await board.engine.crash();
  await expect(page.locator('.dc-connection')).toHaveText('Offline');
  const engine = await again();
  await expect(page.locator('.dc-connection')).toHaveText('Saved', { timeout: 15_000 });
  await expect(page.locator('textarea.dz-words')).toHaveValue('Idea one');
  await page.keyboard.press('Escape');
  await expect.poll(() => board.item('a')!.text).toBe('Idea one');
  await engine.stop();
});

test('the code of a drawing is pasted as a picture on a board', async ({ board, page }) => {
  await board.stage.focus();
  await pasteWords(page, DRAWING);
  await expect.poll(() => board.items()).toMatchObject([{ type: 'image' }]);
  await expect.poll(() => colorAt(page, 720, 458)).toEqual([0, 255, 0]);
});

test('the mark on what AI did goes along with it', async ({ board, page }) => {
  const at = { x: 200, y: 200 };
  await board.call('add_items', { items: [{ id: 'near', text: 'Near', ...at }] });
  const mark = page.locator('.dz-claude');
  await expect(mark).toBeVisible();
  // It fades in, and is read once it is still.
  const left = async () => (await mark.boundingBox())!.x - (await board.middle('near'))[0];
  const was = await left();
  await page.keyboard.press('Shift+ArrowRight');
  await page.keyboard.press('Shift+ArrowRight');
  await expect.poll(() => board.items()[0]!.x).toBeGreaterThan(at.x);
  await expect.poll(async () => Math.abs((await left()) - was)).toBeLessThan(2);
});

test('a diamond keeps its form while its words are written', async ({ board, page }) => {
  await board.call('add_items', {
    items: [{ id: 'q', type: 'shape', shape: 'diamond', x: 0, y: 0, width: 200, height: 100 }],
  });
  await board.middle('q');
  await page.keyboard.press('Enter');
  await page.keyboard.type('Is the van large enough for all nine wheels and the slate boards?');
  await page.keyboard.press('Escape');
  await expect.poll(() => board.items()[0]!.height).toBeGreaterThan(200);
  const { width, height } = board.items()[0]!;
  expect(height).toBeLessThanOrEqual(width!);
});

test('nothing leads to what Claude did once that is taken back', async ({ board, page }) => {
  const away = page.getByRole('button', { name: /The AI changed something out of view/ });
  await board.call('add_items', { items: [{ id: 'far', text: 'Far', x: 9000, y: 3000 }] });
  await expect(away).toBeVisible();
  await expect(page.locator('.dz-claude')).toBeAttached();
  await page.keyboard.press('Alt+z');
  await expect.poll(() => board.items().length).toBe(0);
  await expect(away).toHaveCount(0);
  await expect(page.locator('.dz-claude')).toHaveCount(0);
});

test('a note with a suggestion is still written in and dragged', async ({ board, page }) => {
  await board.call('add_items', { items: [{ id: 'a', text: 'Plan', x: 0, y: 0 }] });
  await page.keyboard.press('Control+0');
  const suggest = (text: string) =>
    board.call('update_items', { mode: 'suggest', items: [{ id: 'a', text }], reason: 'Clearer.' });
  await suggest('The plan');
  await expect(page.getByText('1 suggestion', { exact: true })).toBeVisible();
  const [x, y] = await board.middle('a');
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x + 60, y + 40, { steps: 4 });
  await page.mouse.up();
  await expect.poll(() => board.item('a')!.x).toBeGreaterThan(20);
  expect(board.item('a')!.text).toBe('Plan');

  await page.keyboard.press('Escape');
  await page.mouse.dblclick(x + 60, y + 40);
  await page.keyboard.press('End');
  await page.keyboard.type(' B');
  await page.keyboard.press('Escape');
  await expect.poll(() => board.item('a')!.text).toBe('Plan B');
});

test('a section that is drawn around notes has its title above them', async ({ board, page }) => {
  await board.call('add_items', { items: [{ id: 'a', text: 'Plan', x: 0, y: 0 }] });
  await page.keyboard.press('Control+0');
  const [x, y] = await board.middle('a');
  const { width = 0, height = 0 } = board.item('a')!;
  await board.tool('Section');
  await page.mouse.move(x - width / 2 - 40, y - height / 2 - 24);
  await page.mouse.down();
  await page.mouse.move(x + width / 2 + 40, y + height / 2 + 30, { steps: 4 });
  await page.mouse.up();
  await expect.poll(() => board.items().length).toBe(2);
  const section = board.items().find((i) => i.type === 'section')!;
  expect(board.item('a')!.y! - section.y!).toBe(60);
  // Its foot is where it was drawn.
  expect(section.y! + section.height!).toBeCloseTo(board.item('a')!.y! + height + 30, -1);
});

test('one of a group that has a suggestion is dragged with the group', async ({ board, page }) => {
  await board.call('add_items', {
    items: [
      { id: 'a', text: 'Plan', x: 0, y: 0 },
      { id: 'b', text: 'Do', x: 300, y: 0 },
    ],
  });
  await page.keyboard.press('Control+0');
  await expect(async () => {
    await page.keyboard.press('Control+a');
    await page.keyboard.press('Control+g');
    expect(board.item('b')!.group).toBeTruthy();
  }).toPass();
  await page.keyboard.press('Escape');
  await board.call('update_items', {
    mode: 'suggest',
    items: [{ id: 'a', text: 'The plan' }],
    reason: 'Clearer.',
  });
  await expect(page.getByText('1 suggestion', { exact: true })).toBeVisible();
  const [x, y] = await board.middle('a');
  await page.keyboard.press('Escape');
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x + 60, y + 40, { steps: 4 });
  await page.mouse.up();
  await expect.poll(() => board.item('a')!.x).toBeGreaterThan(20);
  expect(board.item('b')!.x! - board.item('a')!.x!).toBe(300);
});

test('a note that is dropped on a shape or on another note lies on top', async ({
  board,
  page,
}) => {
  await board.call('add_items', {
    items: [
      { id: 'n', text: 'Plan', x: 0, y: 0 },
      { id: 's', type: 'shape', x: 400, y: -100, width: 400, height: 400 },
    ],
  });
  await page.keyboard.press('Control+0');
  const z = (id: string) => board.item(id)!.z ?? 0;
  const drag = async (dx: number) => {
    const [x, y] = await board.middle('n');
    await page.mouse.move(x, y);
    await page.mouse.down();
    await page.mouse.move(x + dx, y, { steps: 5 });
    await page.mouse.up();
  };
  await page.mouse.click(...(await board.middle('s')));
  await page.keyboard.press('Control+Alt+BracketRight');
  const was = z('s');
  await drag(480);
  await expect.poll(() => board.item('n')!.x).toBeGreaterThan(300);
  expect(z('n') > z('s') || (z('n') === z('s') && 'n' > 's')).toBe(true);
  expect(z('s')).toBe(was);
});

test('undo of a delete picks what came back', async ({ board, page }) => {
  await board.call('add_items', {
    items: [
      { id: 'a', text: 'Plan', x: 0, y: 0 },
      { id: 'b', text: 'Do', x: 300, y: 0 },
      { id: 'l', type: 'arrow', from: 'a', to: 'b' },
    ],
  });
  await page.keyboard.press('Control+0');
  await page.mouse.click(...(await board.middle('b')));
  await page.keyboard.press('Delete');
  await expect.poll(() => board.items().length).toBe(1);
  await page.keyboard.press('Control+z');
  await expect.poll(() => board.items().length).toBe(3);
  const x = board.item('b')!.x!;
  await page.keyboard.press('ArrowRight');
  await expect.poll(() => board.item('b')!.x).toBeGreaterThan(x);
  expect(board.item('a')!.x).toBe(0);
});

test('a note in the hand stays there while Claude moves it', async ({ board, page }) => {
  await board.call('add_items', { items: [{ id: 'a', text: 'One', x: 0, y: 0 }] });
  await page.keyboard.press('Control+0');
  const [x, y] = await board.middle('a');
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x + 40, y + 30, { steps: 3 });
  const note = page.locator('.dz-picked[data-item="a"]');
  const held = (await note.boundingBox())!;
  await board.call('update_items', { items: [{ id: 'a', x: 900, y: 700 }] });
  await expect.poll(() => board.item('a')).toMatchObject({ x: 900, y: 700 });
  await page.mouse.move(x + 41, y + 30);
  const away = async () => Math.abs((await note.boundingBox())!.x - held.x);
  await expect.poll(away).toBeLessThan(12);
  await page.mouse.up();
  await expect.poll(away).toBeLessThan(12);
  await expect.poll(() => (board.item('a') as { x: number }).x).toBeLessThan(100);
});

test('the outline under the pointer goes when the board moves by itself', async ({
  board,
  page,
}) => {
  await board.call('add_items', {
    items: [
      { id: 'a', text: 'Near', x: 0, y: 0 },
      { id: 'b', text: 'Far away', x: 6000, y: 0 },
    ],
  });
  const [x, y] = await board.middle('a');
  await page.keyboard.press('Escape');
  await page.mouse.move(x + 20, y);
  await page.mouse.move(x, y);
  const over = page.locator('.dz-hovered');
  await expect(over).toHaveCount(1);
  await page.keyboard.press('Control+f');
  await page.keyboard.type('Far');
  await page.keyboard.press('Enter');
  await expect(over).toHaveCount(0);
});

test('what a press would select is outlined, and an arrow has a glow', async ({ board, page }) => {
  await board.call('add_items', {
    items: [
      { id: 'a', text: 'One', x: 0, y: 0, group: 'both' },
      { id: 'b', text: 'Two', x: 300, y: 0, group: 'both' },
      { id: 'c', text: 'Three', x: 0, y: 400 },
      { id: 'd', text: 'Four', x: 600, y: 400 },
      { id: 'l', type: 'arrow', from: 'c', to: 'd' },
    ],
  });
  await page.keyboard.press('Shift+1');
  const over = page.locator('.dz-hovered');
  const at: Record<string, [number, number]> = {};
  // The first time through can move the view.
  for (const id of ['a', 'c', 'd']) await board.middle(id);
  await page.waitForTimeout(500);
  for (const id of ['a', 'c', 'd']) at[id] = await board.middle(id);
  await page.keyboard.press('Escape');
  await page.mouse.move(...at.c!);
  await expect(over).toHaveCount(1);
  await expect(over).toHaveAttribute('data-item', 'c');
  await page.mouse.move(...at.a!);
  await expect(over).toHaveCount(2);
  // What is selected has its own outline.
  await page.mouse.click(...at.a!);
  await expect(over).toHaveCount(0);
  await expect(page.locator('.dz-picked[data-item]')).toHaveCount(2);

  const [c, d] = [at.c!, at.d!];
  const [x, y] = [(c[0] + d[0]) / 2, c[1]];
  await page.mouse.move(x, y - 60);
  const plain = await colorAt(page, x, y + 3);
  await page.mouse.move(x, y);
  await expect.poll(() => colorAt(page, x, y + 3)).not.toEqual(plain);
  const near = await colorAt(page, x, y + 3);
  await page.mouse.click(x, y);
  await page.mouse.move(x, y - 60);
  await expect.poll(() => colorAt(page, x, y + 3)).not.toEqual(plain);
  expect(await colorAt(page, x, y + 3)).not.toEqual(near);
  // Another tool selects nothing.
  await page.keyboard.press('Escape');
  await page.keyboard.press('n');
  await page.mouse.move(...at.c!);
  await expect(over).toHaveCount(0);
});

test('Shift and F10 on a button of the bars open the menu that a right click opens there', async ({
  board,
  page,
}) => {
  await board.stage.focus();
  await page.keyboard.press('n');
  await page.mouse.click(500, 300);
  await page.keyboard.type('A note');
  await page.keyboard.press('Escape');
  await page.keyboard.press('Escape');
  for (const name of ['View', 'Export', 'Select']) {
    const button = page.getByRole('button', { name, exact: true });
    await button.focus();
    await page.keyboard.press('Shift+F10');
    await expect(page.getByRole('menu', { name: 'This page', exact: true })).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(page.getByRole('menu')).toHaveCount(0);
    await expect(button).toBeFocused();
  }
  // A link keeps the menu of the browser.
  await page.locator('.dz-top a[href]').first().focus();
  await page.keyboard.press('Shift+F10');
  await page.waitForTimeout(200);
  await expect(page.getByRole('menu')).toHaveCount(0);
});

test('a step back selects what it brought, also when one before took a part of that', async ({
  board,
  page,
}) => {
  const add = async (n: number, words: string) => {
    await page.keyboard.press('Escape');
    await page.mouse.dblclick(200 + n * 260, 300);
    await page.keyboard.type(words);
    await page.keyboard.press('Escape');
    await expect.poll(() => board.items().map((i) => i.text)).toContain(words);
  };
  const left = (...all: string[]) =>
    expect
      .poll(() =>
        board
          .items()
          .map((i) => i.text)
          .sort(),
      )
      .toEqual(all);
  await add(0, 'A');
  await add(2, 'C');
  await page.keyboard.press('Delete');
  await left('A');
  await add(1, 'B');
  await page.keyboard.press('Control+a');
  await page.keyboard.press('Delete');
  await left();
  await page.keyboard.press('Control+z');
  await left('A', 'B');
  await page.keyboard.press('Control+z');
  await left('A');
  await page.keyboard.press('Control+z');
  await left('A', 'C');
  await page.keyboard.press('Delete');
  await left('A');
});

test('each step forward selects what it brought back', async ({ board, page }) => {
  for (const [n, words] of ['One', 'Two', 'Three'].entries()) {
    await page.keyboard.press('Escape');
    await page.keyboard.press('Escape');
    await page.mouse.dblclick(200 + n * 260, 300);
    await page.keyboard.type(words);
    await page.keyboard.press('Escape');
    await expect.poll(() => board.items().map((i) => i.text)).toContain(words);
  }
  await page.keyboard.press('Escape');
  for (const left of [2, 1, 0]) {
    await page.keyboard.press('Control+z');
    await expect.poll(() => board.items().length).toBe(left);
  }
  for (const there of [1, 2, 3]) {
    await page.keyboard.press('Control+Shift+z');
    await expect.poll(() => board.items().length).toBe(there);
  }
  await page.keyboard.press('Delete');
  await expect
    .poll(() =>
      board
        .items()
        .map((i) => i.text)
        .sort(),
    )
    .toEqual(['One', 'Two']);
});

/** A full section with a note suggested in it, and where a place on the board is in the window. */
async function withSuggested(board: Board, page: Page) {
  await board.call('add_items', {
    items: [
      { id: 's', type: 'section', text: 'Stalls', x: 0, y: 0, width: 520, height: 320 },
      { id: 'a', text: 'Plants', x: 40, y: 80 },
      { id: 'b', text: 'Mugs', x: 280, y: 80 },
    ],
  });
  await board.call('add_items', {
    mode: 'suggest',
    reason: 'Nobody has it yet.',
    items: [{ id: 'c', text: 'Rain plan', in: 's' }],
  });
  await expect(page.getByText('1 suggestion', { exact: true })).toBeVisible();
  await page.keyboard.press('Control+0');
  const [x, y] = await board.middle('a');
  await page.keyboard.press('Escape');
  return (bx: number, by: number): [number, number] => [x + bx - 140, y + by - 180];
}
const boxed = (item: Item) => ({ x: item.x!, y: item.y!, w: item.width!, h: item.height! });
const acceptOne = async (page: Page) => {
  await page.getByRole('button', { name: 'Accept', exact: true }).last().click();
  await expect(page.locator('.dc-review-bar')).toHaveCount(0);
};

test('the next note goes beside what is suggested, and the section has room for both', async ({
  board,
  page,
}) => {
  const at = await withSuggested(board, page);
  await page.mouse.click(...at(380, 180));
  await page.keyboard.press('Control+Enter');
  await page.keyboard.type('Ask Joan');
  await page.keyboard.press('Escape');
  await expect.poll(() => board.items().length).toBe(4);
  await acceptOne(page);
  await expect.poll(() => board.items().length).toBe(5);
  const [s, c] = [boxed(board.item('s')!), boxed(board.item('c')!)];
  const own = boxed(board.items().find((i) => i.text === 'Ask Joan')!);
  expect(meets(own, c)).toBe(false);
  for (const b of [own, c]) expect(holds(s, b)).toBe(true);
});

test('what is put in the room that a section shows for a suggestion stays in it', async ({
  board,
  page,
}) => {
  const at = await withSuggested(board, page);
  await board.drag(at(140, 180), at(380, 400));
  await expect.poll(() => board.item('s')!.height).toBeGreaterThan(400);
  await page.keyboard.press('Escape');
  await acceptOne(page);
  await expect.poll(() => board.items().length).toBe(4);
  const s = boxed(board.item('s')!);
  for (const id of ['a', 'b', 'c']) expect(holds(s, boxed(board.item(id)!))).toBe(true);
  for (let i = 0; i < 2; i++) await page.keyboard.press('Control+z');
  await expect.poll(() => board.item('s')!.height).toBe(320);
});

test('a suggestion goes along with the section that it is in', async ({ board, page }) => {
  const at = await withSuggested(board, page);
  const mark = page.getByRole('button', { name: /Go to the suggestion for/ });
  const before = (await mark.boundingBox())!;
  await board.drag(at(60, 34), at(260, 94));
  await expect.poll(() => board.item('s')!.x).toBeGreaterThan(150);
  const [dx, dy] = [board.item('s')!.x!, board.item('s')!.y!];
  await expect.poll(async () => Math.round((await mark.boundingBox())!.x - before.x)).toBe(dx);
  await page.keyboard.press('Escape');
  await acceptOne(page);
  await expect.poll(() => board.items().length).toBe(4);
  const [s, c] = [boxed(board.item('s')!), boxed(board.item('c')!)];
  expect(holds(s, c)).toBe(true);
  expect(c.x).toBe(dx + 40);
  // Both steps back, the note is suggested again where it was.
  for (let i = 0; i < 2; i++) await page.keyboard.press('Control+z');
  await expect.poll(() => board.item('s')!.x).toBe(0);
  await expect.poll(async () => Math.round((await mark.boundingBox())!.y - before.y)).toBe(0);
  expect(dy).toBeGreaterThan(0);
});

test('a note that other words are suggested for is still picked by a press', async ({
  board,
  page,
}) => {
  await board.call('add_items', {
    items: [
      { id: 'a', text: 'Borrow twelve crates', x: 0, y: 0 },
      { id: 'b', text: 'Mugs', x: 300, y: 0 },
    ],
  });
  await board.call('update_items', {
    mode: 'suggest',
    reason: 'Shorter.',
    items: [{ id: 'a', text: 'Borrow crates' }],
  });
  await expect(page.getByText('1 suggestion', { exact: true })).toBeVisible();
  await page.keyboard.press('Control+0');
  const [x, y] = await board.middle('a');
  await page.keyboard.press('Escape');
  await page.mouse.click(x, y);
  await expect(board.picked).toHaveCount(1);
  await expect(page.getByRole('article')).toContainText('Shorter.');
  await page.keyboard.press('ArrowRight');
  await expect.poll(() => board.item('a')!.x).toBe(1);
  await page.mouse.click(x + 300, y);
  await page.keyboard.down('Shift');
  await page.mouse.click(x, y);
  await page.keyboard.up('Shift');
  await expect(board.picked).toHaveCount(2);
  await page.mouse.click(x, y + 300);
  await expect(board.picked).toHaveCount(0);

  await page.mouse.click(x, y, { button: 'right' });
  const menu = page.getByRole('menu', { name: 'Selection' });
  await expect(menu.getByRole('menuitem', { name: 'Duplicate' })).toBeVisible();
  expect(await menu.getByRole('menuitem').count()).toBeLessThanOrEqual(12);
  await menu.getByRole('menuitem', { name: 'Suggestion' }).hover();
  await page.getByRole('menuitem', { name: 'Accept the suggestion' }).click();
  await expect.poll(() => board.item('a')!.text).toBe('Borrow crates');
  await page.keyboard.press('Delete');
  await expect.poll(() => board.items().map((i) => i.id)).toEqual(['b']);
});

test('the comment tool is marked in the dock, and its line covers no button', async ({
  board,
  page,
}) => {
  await withSuggested(board, page);
  const bar = page.locator('.dc-review-bar');
  const tool = (name: string) => page.locator('.dz-dock').getByRole('button', { name });
  await expect(bar).toBeVisible();
  await tool('Comment').click();
  await expect(page.locator('.dz-aiming')).toBeVisible();
  await expect(bar).toBeHidden();
  await expect(tool('Comment')).toHaveAttribute('aria-pressed', 'true');
  await expect(tool('Select')).toHaveAttribute('aria-pressed', 'false');
  await page.keyboard.press('v');
  await expect(tool('Select')).toHaveAttribute('aria-pressed', 'true');
  await expect(bar).toBeVisible();
  // The same key stops it.
  await page.keyboard.press('c');
  await expect(tool('Comment')).toHaveAttribute('aria-pressed', 'true');
  await page.keyboard.press('c');
  await expect(tool('Comment')).toHaveAttribute('aria-pressed', 'false');
});

test('find looks in what is suggested too', async ({ board, page }) => {
  await withSuggested(board, page);
  await page.keyboard.press('Control+f');
  await page.keyboard.type('Rain');
  await expect(page.getByRole('article')).toContainText('Nobody has it yet.');
  await expect(page.locator('.dz-find')).toContainText('1 of 1');
});

test('in a window at 400% a board opens at a size to read', async ({ board, page }) => {
  await withSuggested(board, page);
  await board.call('add_items', { items: [{ id: 'far', text: 'Far away', x: 4000, y: 2400 }] });
  await page.setViewportSize({ width: 360, height: 225 });
  await page.reload();
  const zoom = page.locator('.dz-bottom').getByText(/^\d+%$/);
  await expect(zoom).toHaveText(/^([5-9]\d|1\d\d)%$/);
  const [bar, dock] = [page.locator('.dc-review-bar'), page.locator('.dz-dock')];
  const [one, two] = [(await bar.boundingBox())!, (await dock.boundingBox())!];
  // Beside the bar and over the tools, the board shows.
  expect(one.width).toBeLessThan(100);
  expect(one.height).toBeLessThan(40);
  expect(one.y + one.height).toBeLessThan(two.y);
  // The tools make way for what a comment waits for.
  await page.keyboard.press('c');
  await expect(page.getByText('Press an item, or drag around an area.')).toBeVisible();
  await expect(dock).toBeHidden();
  await page.keyboard.press('Escape');
  await page.getByRole('button', { name: 'Next suggestion' }).click();
  await expect(page.getByRole('article')).toContainText('Nobody has it yet.');
  await expect(dock).toBeHidden();
  await page.getByRole('article').getByRole('button', { name: 'Accept' }).click();
  await expect.poll(() => board.item('c')?.text).toBe('Rain plan');
  await expect(dock).toBeVisible();
});

test('a card and its menu are about what is picked', async ({ board, page }) => {
  await board.call('add_items', {
    items: [
      { id: 'a', text: 'Plan', x: 0, y: 0 },
      { id: 'b', text: 'Do', x: 400, y: 0 },
      { id: 'c', text: 'Rest', x: 400, y: 400 },
      { id: 'l', type: 'arrow', from: 'a', to: 'b' },
    ],
  });
  await board.call('update_items', {
    mode: 'suggest',
    reason: 'Clearer.',
    items: [
      { id: 'a', text: 'The plan' },
      { id: 'l', to: 'c' },
    ],
  });
  await expect(page.getByText('2 suggestions', { exact: true })).toBeVisible();
  await page.keyboard.press('Control+0');
  const [x, y] = await board.middle('a');
  await page.keyboard.press('Escape');
  await page.mouse.click(x, y);
  await expect(page.getByRole('article')).toBeVisible();
  await page.keyboard.press('Tab');
  await expect(page.getByRole('article')).toHaveCount(0);

  // An arrow that would go elsewhere is not picked where it would be.
  await page.getByRole('button', { name: /Go to the suggestion for Arrow/ }).click();
  await expect(page.getByRole('article')).toBeVisible();
  await page.keyboard.press('Delete');
  await expect.poll(() => board.items().length).toBe(4);
});

test('a section that is moved past a suggestion with the keys leaves it there', async ({
  board,
  page,
}) => {
  await board.call('add_items', {
    items: [{ id: 's', type: 'section', text: 'Stalls', x: 0, y: 0, width: 300, height: 300 }],
  });
  await board.call('add_items', {
    mode: 'suggest',
    reason: 'A gap.',
    items: [{ id: 'n', text: 'Loose', x: 320, y: 60 }],
  });
  const mark = page.getByRole('button', { name: /Go to the suggestion for/ });
  await expect(mark).toBeVisible();
  await page.keyboard.press('Control+0');
  await board.middle('s');
  const before = (await mark.boundingBox())!;
  for (let i = 0; i < 25; i++) await page.keyboard.press('Shift+ArrowRight');
  await expect.poll(() => board.item('s')!.x).toBeGreaterThan(190);
  expect((await mark.boundingBox())!.x).toBeCloseTo(before.x, 0);
});

test('any character that is typed on a note is kept, and a long thought covers nothing', async ({
  board,
  page,
}) => {
  await board.call('add_items', {
    items: [
      { id: 's', type: 'section', text: 'Went well', x: -40, y: -80, width: 280, height: 540 },
      { id: 'a', x: 0, y: 0 },
      { id: 'b', text: 'Under it', x: 0, y: 220 },
      { id: 'c', type: 'shape', x: 400, y: 0 },
    ],
  });
  await page.keyboard.press('Control+0');
  const words = async (id: string, text: string) => {
    await board.middle(id);
    await page.keyboard.type(text);
    await expect.poll(() => board.item(id)!.text).toBe(text);
    await page.keyboard.press('Escape');
    await page.keyboard.press('Control+z');
    await expect.poll(() => board.item(id)!.text ?? '').toBe('');
    await page.keyboard.press('Escape');
  };
  for (const text of ['$40 each', '(maybe) later', '- bring towels', '#3 is broken'])
    await words('a', text);
  await words('c', '"quoted"');

  const size = () => {
    const { width, height } = board.item('a')!;
    return [width, height];
  };
  const was = size();
  await board.middle('a');
  const long =
    'Nobody had told the parents that the car park closes at four, so forty families stood at a locked gate with wet children and we had to find the caretaker, who was at a birthday';
  await page.keyboard.type(long);
  await expect.poll(() => board.item('a')!.text).toBe(long);
  expect(size()).toEqual(was);
  expect(board.item('b')).toMatchObject({ y: 220 });
  // Past the smallest letters it gets lower, and what is under it makes room, in the section too.
  await page.keyboard.insertText(` ${long}`.repeat(5));
  await expect.poll(() => board.item('a')!.height).toBeGreaterThan(220);
  const foot = (id: string) => board.item(id)!.y! + board.item(id)!.height!;
  await expect.poll(() => board.item('b')!.y! - foot('a')).toBe(20);
  expect(foot('s')).toBeGreaterThan(foot('b'));
  await page.keyboard.press('Escape');
  await page.keyboard.press('Control+z');
  await expect.poll(() => [...size(), board.item('b')!.y]).toEqual([...was, 220]);
});

test('undo keeps the view where an arrow that comes back is in it', async ({ board, page }) => {
  await board.call('add_items', {
    items: [
      { id: 'a', text: 'One', x: 0, y: 0 },
      { id: 'b', text: 'Two', x: 400, y: 0 },
      { id: 'far', text: 'Far', x: 3000, y: 2000 },
    ],
  });
  await board.call('connect', { arrows: [{ id: 'l', from: 'a', to: 'b' }] });
  await page.keyboard.press('Control+0');
  const [x, y] = await board.middle('a');
  const [to] = await board.middle('b');
  await page.keyboard.press('Escape');
  await page.mouse.click((x + to) / 2, y);
  const zoom = page.getByRole('button', { name: /^Zoom,/ });
  const was = await zoom.getAttribute('aria-label');
  await page.keyboard.press('Delete');
  await expect.poll(() => board.item('l')).toBeUndefined();
  await page.keyboard.press('Control+z');
  await expect.poll(() => board.item('l')).toBeDefined();
  await expect(zoom).toHaveAttribute('aria-label', was!);
  expect(await board.middle('b')).toEqual([to, y]);
});

test('a new note goes beside what is suggested, however it is made', async ({ board, page }) => {
  await board.call('add_items', { items: [{ id: 'a', text: 'Plants', x: 0, y: 0 }] });
  await board.call('add_items', {
    mode: 'suggest',
    reason: 'Nobody has it yet.',
    items: [{ id: 'c', text: 'Rain plan', x: 240, y: 0 }],
  });
  await expect(page.getByText('1 suggestion', { exact: true })).toBeVisible();
  await page.keyboard.press('Control+0');
  const [x, y] = await board.middle('a');
  await page.keyboard.press('Escape');
  const c = { x: 240, y: 0, w: 200, h: 200 };
  const own = (text: string) => board.items().find((i) => i.text === text);
  for (const [words, start] of [
    ['Biscuits', () => page.mouse.dblclick(x + 240, y + 190)],
    [
      'Tea',
      async () => {
        await page.keyboard.press('n');
        await page.mouse.click(x + 400, y - 150);
      },
    ],
  ] as const) {
    await start();
    await page.keyboard.type(words);
    await page.keyboard.press('Escape');
    await page.keyboard.press('Escape');
    await expect.poll(() => own(words)).toBeTruthy();
    expect(meets(boxed(own(words)!), c)).toBe(false);
  }
});

test('the Insert menu has each shape and sticker in one press, with the keys too', async ({
  board,
  page,
}) => {
  await board.call('add_items', { items: [{ id: 'a', text: 'Plants', x: 0, y: 0 }] });
  const stage = (await page.locator('#dz-stage').boundingBox())!;
  const insert = page.getByRole('button', { name: 'Insert', exact: true });
  const tile = (name: string) => page.getByRole('menuitemradio', { name, exact: true });
  await insert.click();
  const found = await new AxeBuilder({ page }).include('.dc-menu').analyze();
  expect(found.violations).toEqual([]);
  await tile('Diamond').click();
  await expect(page.locator('#dz-stage')).toBeFocused();
  await page.mouse.click(stage.x + 200, stage.y + 500);
  await expect.poll(() => board.items().map((i) => i.shape)).toContain('diamond');
  await page.keyboard.press('Escape');
  await page.keyboard.press('Escape');

  // Down from the last row of the shapes to the stickers, and up again.
  await insert.focus();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('menuitem', { name: 'Sticky note' })).toBeFocused();
  await tile('Hexagon').focus();
  await page.keyboard.press('ArrowDown');
  await expect(tile('Thumbs up')).toBeFocused();
  await page.keyboard.press('ArrowUp');
  await expect(tile('Cylinder')).toBeFocused();
  await page.keyboard.press('Escape');

  // And by its name.
  await page.keyboard.press('Control+k');
  await page.keyboard.type('sticker star');
  await expect(page.getByRole('option').first()).toContainText('Sticker: star');
  await page.keyboard.press('Enter');
  // The command runs once its menu has given the keys back.
  await expect(page.getByRole('button', { name: 'Sticker', exact: true })).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  await page.mouse.click(stage.x + 200, stage.y + 200);
  await expect.poll(() => board.items().some((i) => i.type === 'sticker')).toBe(true);
});

test('a note that is put in a full section stays in it', async ({ board, page }) => {
  await board.call('add_items', {
    items: [
      { id: 's', type: 'section', text: 'Stalls', x: 0, y: 0, width: 520, height: 320 },
      { id: 'a', text: 'Plants', x: 40, y: 80 },
    ],
  });
  await board.call('add_items', {
    mode: 'suggest',
    reason: 'Nobody has it yet.',
    items: [{ id: 'c', text: 'Rain plan', x: 280, y: 80 }],
  });
  await expect(page.getByText('1 suggestion', { exact: true })).toBeVisible();
  await page.keyboard.press('Control+0');
  const [x, y] = await board.middle('a');
  await page.keyboard.press('Escape');
  await page.keyboard.press('n');
  await page.mouse.click(x + 240, y);
  await page.keyboard.type('Mugs');
  await page.keyboard.press('Escape');
  const own = () => board.items().find((i) => i.text === 'Mugs');
  await expect.poll(own).toBeTruthy();
  expect(holds(boxed(board.item('s')!), boxed(own()!))).toBe(true);
});

/** Paste `text` where the keyboard is, as copied from a page that has it as `html`. */
const pasteRich = (page: Page, text: string, html = '') =>
  page.evaluate(
    ([text, html]) => {
      const data = new DataTransfer();
      data.setData('text/plain', text!);
      if (html) data.setData('text/html', html);
      const to = document.activeElement ?? document;
      to.dispatchEvent(
        new ClipboardEvent('paste', { clipboardData: data, bubbles: true, cancelable: true }),
      );
    },
    [text, html],
  );

test('bold words are still bold when they are pasted on a board, and in a note', async ({
  board,
  page,
}) => {
  await board.stage.focus();
  await pasteRich(page, 'Meet at ten sharp', '<p>Meet at <b>ten</b> sharp</p>');
  await expect.poll(() => board.items()[0]).toMatchObject({ boldWords: [{ words: 'ten' }] });
  await page.keyboard.press('Control+z');
  await expect.poll(() => board.items().length).toBe(0);

  // Each line of a list has its own.
  await pasteRich(
    page,
    'Buy felt\nCall Dana',
    '<ul><li>Buy <b>felt</b></li><li>Call Dana</li></ul>',
  );
  await expect.poll(() => board.items().length).toBe(2);
  const at = (text: string) => board.items().find((i) => i.text === text)!;
  expect(at('Buy felt').boldWords).toEqual([{ words: 'felt' }]);
  expect(at('Call Dana').boldWords).toBeUndefined();
  await page.keyboard.press('Control+z');
  await expect.poll(() => board.items().length).toBe(0);

  await board.call('add_items', { items: [{ id: 'a', text: 'Now:', x: 0, y: 0 }] });
  await page.keyboard.press('Control+0');
  await board.middle('a');
  await page.keyboard.press('Enter');
  const field = page.locator('textarea.dz-words');
  await expect(field).toBeFocused();
  await page.keyboard.press('Control+End');
  await page.keyboard.type(' ');
  await pasteRich(page, 'ten sharp', '<b>ten</b> sharp');
  await expect.poll(() => at('Now: ten sharp')?.boldWords).toEqual([{ words: 'ten' }]);

  // Copied from there, they are bold where they go next.
  const copied = await field.evaluate((el: HTMLTextAreaElement) => {
    el.select();
    const data = new DataTransfer();
    el.dispatchEvent(
      new ClipboardEvent('copy', { clipboardData: data, bubbles: true, cancelable: true }),
    );
    return [data.getData('text/plain'), data.getData('text/html')];
  });
  expect(copied[0]).toBe('Now: ten sharp');
  expect(copied[1]).toContain('Now: <b>ten</b> sharp');
});

test('a link that is pasted on a board keeps its address in words', async ({ board, page }) => {
  // The file has them by their ids, which are made up.
  const texts = () => board.items().map((i) => i.text);
  await board.stage.focus();
  await pasteRich(
    page,
    'Read the guide',
    '<a href="https://guide.example/felt">Read the guide</a>',
  );
  const words = 'Read the guide\nhttps://guide.example/felt';
  await expect.poll(() => board.items()[0]?.text).toBe(words);
  await pasteRich(
    page,
    'guide.example/felt',
    '<a href="https://guide.example/felt">guide.example/felt</a>',
  );
  await expect.poll(texts).toContain('guide.example/felt');

  // In the middle of open words it is not run into what comes after it.
  await page.keyboard.press('Enter');
  await expect(page.locator('textarea.dz-words')).toBeFocused();
  await page.keyboard.press('Control+Home');
  await pasteRich(page, 'See this', '<a href="https://guide.example/brim">See this</a>');
  await expect.poll(texts).toContain('See this\nhttps://guide.example/brim\nguide.example/felt');
});

test('a long list becomes notes, and one that is too long says why it is not', async ({
  board,
  page,
}) => {
  const lines = (n: number) => Array.from({ length: n }, (_, i) => `Order ${i + 1}`).join('\n');
  await board.stage.focus();
  await pasteRich(page, lines(300));
  await expect.poll(() => board.items().length).toBe(300);
  await page.keyboard.press('Control+z');
  await expect.poll(() => board.items().length).toBe(0);
  await pasteRich(page, lines(1001));
  await expect(page.getByText('a paste makes at most 1,000 notes')).toBeVisible();
  await expect.poll(() => board.items().length).toBe(1);
});

test('the card of a suggestion leaves the next one free where there is room beside', async ({
  board,
  page,
}) => {
  await board.call('add_items', {
    mode: 'suggest',
    reason: 'Still open.',
    items: [
      { id: 'one', text: 'Who cuts the brims?', x: 0, y: 0 },
      { id: 'two', text: 'Who sews the bands?', x: 0, y: 260 },
    ],
  });
  await expect(page.getByText('2 suggestions', { exact: true })).toBeVisible();
  await page.keyboard.press('Control+0');
  await page
    .getByRole('button', { name: 'Go to the suggestion for Sticky note “Who cuts' })
    .click();
  const card = page.getByRole('article', { name: /Who cuts/ });
  await expect(card).toBeVisible();
  const below = page.getByRole('button', {
    name: 'Go to the suggestion for Sticky note “Who sews',
  });
  await expect
    .poll(async () => {
      const [a, b] = [(await card.boundingBox())!, (await below.boundingBox())!];
      return (
        a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height
      );
    })
    .toBe(false);
});

test('a suggestion that is accepted out of view comes into view', async ({ board, page }) => {
  await board.call('add_items', {
    mode: 'suggest',
    reason: 'Still open.',
    items: [{ id: 'far', text: 'Far away', x: 9000, y: 9000 }],
  });
  await expect(page.getByText('1 suggestion', { exact: true })).toBeVisible();
  const mark = page.getByRole('button', { name: 'Go to the suggestion for Sticky note “Far' });
  await expect(mark).toHaveCount(0);
  await page.getByRole('button', { name: 'Accept', exact: true }).last().click();
  await expect.poll(() => board.items().length).toBe(1);
  // Taking it back shows its mark again, where the view is now.
  await page.keyboard.press('Control+z');
  await expect(mark).toBeInViewport();
});

test('in a small window Find stands beside the bar over the note that it found', async ({
  board,
  page,
}) => {
  const items = [
    ['a', 'Who greets newcomers?', 0, 0],
    ['b', 'What if two hosts are ill?', 0, 240],
    ['c', 'Can children come along?', 240, 240],
  ].map(([id, text, x, y]) => ({ id, type: 'note', text, x, y }));
  await board.call('add_items', { items });
  await resized(page, 720, 450);
  await page.keyboard.press('Control+f');
  await page.keyboard.type('host');
  const [find, bar] = [page.locator('.dz-find'), page.locator('.dz-floating')];
  await expect(bar).toBeVisible();
  const box = async (what: Locator): Promise<Box> => {
    const b = (await what.boundingBox())!;
    return { x: b.x, y: b.y, w: b.width, h: b.height };
  };
  await expect.poll(async () => meets(await box(find), await box(bar))).toBe(false);
});

// Rows and columns, on the real engine: what is one more or one less is in the artboard's file.
import { expect, type Page } from '@playwright/test';
import type { Canvas } from './canvas';
import { DESIGN, test, type Engine } from './engine';

const DESK = `import { Badge, Screen, Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@kit';

const boats = [
  { id: 'b-1', name: 'Saltmarsh', berth: 'A1', state: 'Booked' },
  { id: 'b-2', name: 'Grey Heron', berth: 'B4', state: 'Free' },
  { id: 'b-3', name: 'North Wind', berth: 'C2', state: 'Free' },
];

export default function Desk() {
  return (
    <Screen style={{ width: 720, padding: 24, gap: 24 }}>
      <Table label="Boats">
        <TableHeader>
          <TableRow>
            <TableHead>Boat</TableHead>
            <TableHead>Berth</TableHead>
            <TableHead>State</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {boats.map((boat) => (
            <TableRow key={boat.id}>
              <TableCell>{boat.name}</TableCell>
              <TableCell>{boat.berth}</TableCell>
              <TableCell>
                <Badge>{boat.state}</Badge>
              </TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
      <Table label="Hours">
        <TableHeader>
          <TableRow>
            <TableHead>Day</TableHead>
            <TableHead>Open</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          <TableRow>
            <TableCell>Monday</TableCell>
            <TableCell>9 to 5</TableCell>
          </TableRow>
          <TableRow>
            <TableCell>Tuesday</TableCell>
            <TableCell>9 to 6</TableCell>
          </TableRow>
          <TableRow>
            <TableCell colSpan={2}>Closed on holidays</TableCell>
          </TableRow>
        </TableBody>
      </Table>
      {boats.filter((boat) => boat.state === 'Free').map((boat) => <p key={boat.id}>{boat.name} is free</p>)}
    </Screen>
  );
}
`;

const setUp = async (engine: Engine, source = DESK) => {
  await engine.call('add_artboard', {
    artboards: [{ name: 'Desk', width: 720, height: 700, source }],
  });
};
const has = (engine: Engine, text: string | RegExp) =>
  expect.poll(() => engine.source('desk')).toMatch(text);
const count = (engine: Engine, text: string, n: number) =>
  expect.poll(() => engine.source('desk').split(text).length - 1).toBe(n);

/** Press on some words of the artboard: once for the row, and with Ctrl for the cell. */
async function press(canvas: Canvas, words: string, how?: 'right' | 'cell' | 'more') {
  const at = canvas.frame('Desk').getByText(words, { exact: true }).first();
  await expect(at).toBeVisible();
  const box = await at.evaluate((e) => {
    const { x, y, width, height } = e.getBoundingClientRect();
    return { x: x + Math.min(width / 2, 12), y: y + height / 2 };
  });
  const keys =
    how === 'cell' ? (['ControlOrMeta'] as const) : how === 'more' ? (['Shift'] as const) : [];
  await canvas.click('Desk', box.x, box.y, [...keys], how === 'right' ? 'right' : 'left');
}
async function choose(page: Page, name: string) {
  await page.getByRole('menuitem', { name: 'Table' }).click();
  await page.getByRole('menuitem', { name, exact: true }).click();
}
const saved = (page: Page) => expect(page.getByText('Saved', { exact: true })).toBeVisible();

test('one row of a list is copied, deleted, cut and pasted back', async ({
  engine,
  canvas,
  page,
}) => {
  await setUp(engine);
  await press(canvas, 'Grey Heron');
  await page.keyboard.press('Control+d');
  await count(engine, 'Grey Heron', 2);
  await has(engine, /id: 'b-2', name: 'Grey Heron'[^}]+\}, \{ id: 'b-4', name: 'Grey Heron'/);
  // The copy is picked, and goes again.
  await page.keyboard.press('Delete');
  await count(engine, 'Grey Heron', 1);
  await has(engine, /id: 'b-2'/);

  await press(canvas, 'Saltmarsh');
  await page.keyboard.press('Control+x');
  await count(engine, 'Saltmarsh', 0);
  await press(canvas, 'North Wind');
  await page.keyboard.press('Control+v');
  await has(engine, /North Wind[^}]+\}, \{ id: 'b-1', name: 'Saltmarsh'[^}]+\}, \];/);
  await page.keyboard.press('Control+z');
  await count(engine, 'Saltmarsh', 0);
  await saved(page);
});

test('what only code can change says so, and offers Claude', async ({ engine, canvas, page }) => {
  await setUp(engine);
  const before = engine.source('desk');
  await press(canvas, 'Grey Heron is free');
  await page.keyboard.press('Control+d');
  const note = page.getByText('Code decides where this is and how often');
  await expect(note).toBeVisible();
  await expect(page.getByRole('button', { name: 'Ask AI' }).last()).toBeVisible();
  await page.keyboard.press('Delete');
  await expect(note).toBeVisible();
  await expect(canvas.picked).toHaveCount(1);
  expect(engine.source('desk')).toBe(before);
});

test('a column goes in and out of every row, with words of its own in each', async ({
  engine,
  canvas,
  page,
}) => {
  await setUp(engine);
  await press(canvas, 'B4', 'right');
  await choose(page, 'Insert column right');
  await has(engine, /Berth<\/TableHead>\s*<TableHead>Column<\/TableHead>\s*<TableHead>State/);
  await has(engine, /\{boat.berth\}<\/TableCell>\s*<TableCell>\{boat.column\}<\/TableCell>/);
  // The new cell of that row is picked, and Enter writes in it.
  await expect(page.getByRole('treeitem', { name: 'Table cell', selected: true })).toBeVisible();
  await page.keyboard.press('Enter');
  await page.keyboard.type('Two nights');
  await page.keyboard.press('Escape');
  await has(engine, /name: 'Grey Heron', berth: 'B4', state: 'Free', column: 'Two nights'/);
  await count(engine, "column: ''", 2);

  await press(canvas, 'Berth', 'right');
  await choose(page, 'Delete column');
  await count(engine, 'boat.berth', 0);
  await count(engine, '<TableHead>', 5);
  await saved(page);

  // A copy of a cell is a copy of its column, whose words are its own.
  await press(canvas, 'Saltmarsh', 'cell');
  await page.keyboard.press('Control+d');
  await count(engine, '<TableHead>Boat</TableHead>', 2);
  await has(engine, /column2: 'Saltmarsh'/);
});

test('a table that is written out gets rows and columns', async ({ engine, canvas, page }) => {
  await setUp(engine);
  await press(canvas, '9 to 5', 'right');
  await choose(page, 'Insert column left');
  await count(engine, '<TableCell></TableCell>', 2);
  // An empty cell takes words.
  await expect(page.getByRole('treeitem', { name: 'Table cell', selected: true })).toBeVisible();
  await page.keyboard.press('Enter');
  await page.keyboard.type('Early');
  await page.keyboard.press('Escape');
  await count(engine, '<TableCell>Early</TableCell>', 1);
  await press(canvas, 'Early', 'cell');
  await page.keyboard.press('Delete');
  await count(engine, '<TableCell></TableCell>', 2);
  await has(engine, /colSpan=\{3\}/);
  await press(canvas, 'Monday', 'right');
  await choose(page, 'Insert row below');
  await count(engine, '<TableCell></TableCell>', 5);
  await press(canvas, 'Tuesday', 'right');
  await choose(page, 'Delete row');
  await count(engine, 'Tuesday', 0);
  // Under the titles is the first row of the others.
  await press(canvas, 'Day', 'right');
  await page.getByRole('menuitem', { name: 'Table' }).click();
  await expect(page.getByRole('menuitem', { name: 'Insert row above' })).toHaveCount(0);
  await page.getByRole('menuitem', { name: 'Insert row below' }).click();
  await has(engine, /<TableBody>\s*<TableRow>\s*<TableCell><\/TableCell>/);

  // Delete takes the words of a cell and not the cell.
  await press(canvas, 'Monday', 'cell');
  await page.keyboard.press('Delete');
  await count(engine, 'Monday', 0);
  await count(engine, '<TableCell></TableCell>', 8);
  await page.keyboard.press('Delete');
  await expect(page.getByText('This cell is empty.')).toBeVisible();
});

test('a row that is put in below the edge makes the artboard higher, and shows while it is typed', async ({
  engine,
  canvas,
  page,
}) => {
  await setUp(engine);
  const { design, frame } = {
    design: engine.manifest(),
    frame: page.locator('iframe[title="Desk"]'),
  };
  const boards = design.artboards as { id: string; height: number }[];
  const desk = boards.find((a) => a.id === 'desk')!;
  // Its edge goes through the last table.
  const row = (await canvas
    .frame('Desk')
    .getByText('Tuesday')
    .evaluate((el) => {
      return el.closest('tr')!.getBoundingClientRect().bottom;
    })) as number;
  desk.height = Math.round(row + 4);
  engine.put(`${DESIGN}/canvas.json`, JSON.stringify(design));
  await expect
    .poll(async () => frame.evaluate((el) => (el as HTMLElement).offsetHeight))
    .toBe(desk.height);
  await press(canvas, 'Tuesday', 'right');
  await choose(page, 'Insert row below');
  // The caret stands where the first letter will be.
  const open = canvas.frame('Desk').locator('[data-dc-retyping]');
  await expect(open).toHaveText('');
  const place = () =>
    open.evaluate((el) => {
      const { top, height } = el.getBoundingClientRect();
      return { middle: top + height / 2, height };
    });
  const empty = await place();
  expect(empty.height).toBeGreaterThan(10);
  await page.keyboard.type('W');
  await expect(open).toHaveText('W');
  expect(Math.abs((await place()).middle - empty.middle)).toBeLessThan(2);
  await page.keyboard.type('ednesday');
  const typed = canvas.frame('Desk').getByText('Wednesday');
  await expect(typed).toBeVisible();
  const inside = () =>
    typed.evaluate(
      (el) => el.getBoundingClientRect().bottom <= el.ownerDocument.defaultView!.innerHeight,
    );
  await expect.poll(inside).toBe(true);
  await page.keyboard.press('Escape');
  await count(engine, 'Wednesday', 1);
  expect(await inside()).toBe(true);
  // However many more there are, the last one shows.
  for (const day of ['Thursday', 'Friday', 'Saturday', 'Sunday', 'Monthly', 'Last']) {
    await page.getByRole('menuitem', { name: 'Table', exact: true }).waitFor({ state: 'hidden' });
    await page.keyboard.press('Control+k');
    await page.keyboard.type('insert row below');
    await page.keyboard.press('Enter');
    await expect(page.locator('[data-live]')).toHaveCount(1);
    await page.keyboard.type(day);
    await expect(canvas.frame('Desk').getByText(day)).toBeVisible();
    await expect
      .poll(() =>
        canvas
          .frame('Desk')
          .getByText(day)
          .evaluate(
            (el) => el.getBoundingClientRect().bottom <= el.ownerDocument.defaultView!.innerHeight,
          ),
      )
      .toBe(true);
    await page.keyboard.press('Escape');
    await count(engine, day, 1);
  }
  const high = () =>
    (engine.manifest().artboards as { id: string; height: number }[]).find((a) => a.id === 'desk')!
      .height;
  await expect.poll(high).toBeGreaterThan(desk.height + 7 * 20);
  await expect(page.locator('.dz-edge')).toHaveCount(0);
});

test('words that go below the edge of the artboard show while they are typed', async ({
  engine,
  canvas,
  page,
}) => {
  await setUp(engine);
  const design = engine.manifest();
  const frame = page.locator('iframe[title="Desk"]');
  const desk = (design.artboards as { id: string; height: number }[]).find((a) => a.id === 'desk')!;
  const row = await canvas
    .frame('Desk')
    .getByText('Tuesday')
    .evaluate((el) => el.closest('tr')!.getBoundingClientRect().bottom);
  desk.height = Math.round(row + 4);
  engine.put(`${DESIGN}/canvas.json`, JSON.stringify(design));
  const shown = () => frame.evaluate((el) => (el as HTMLElement).offsetHeight);
  await expect.poll(shown).toBe(desk.height);
  const type = async () => {
    await press(canvas, 'Tuesday', 'cell');
    await page.keyboard.press('Enter');
    await expect(canvas.frame('Desk').locator('[data-dc-retyping]')).toHaveCount(1);
    await page.keyboard.press('End');
    await page.keyboard.type(' and every other day of the week that has a van'.repeat(3));
    await expect(page.locator('.dz-edge')).toHaveCount(1);
    await page.keyboard.press('Escape');
    await count(engine, 'every other day', 3);
    await expect(page.locator('.dz-edge')).toHaveCount(1);
  };
  await type();
  // The artboard itself is as high as it was.
  await page.keyboard.press('Escape');
  await page.keyboard.press('Escape');
  await expect(page.locator('.dz-edge')).toHaveCount(0);
  await expect.poll(shown).toBe(desk.height);
  await page.keyboard.press('Control+z');
  await count(engine, 'every other day', 0);
  // One that is fitted while more shows is as high as what it holds, and no higher.
  await type();
  await page.keyboard.press('Control+k');
  await page.keyboard.type('fit height');
  await page.keyboard.press('Enter');
  const high = () =>
    (engine.manifest().artboards as { id: string; height: number }[]).find((a) => a.id === 'desk')!
      .height;
  await expect.poll(high).toBeGreaterThan(desk.height);
  const last = await canvas
    .frame('Desk')
    .getByText('North Wind is free')
    .evaluate((el) => el.getBoundingClientRect().bottom);
  expect(Math.abs(high() - last - 24)).toBeLessThan(20);
  await expect(page.locator('.dz-edge')).toHaveCount(0);
});

test('the command menu finds the columns of a table', async ({ engine, canvas, page }) => {
  await setUp(engine);
  await press(canvas, 'Monday');
  await page.keyboard.press('Control+k');
  await page.keyboard.type('add column');
  await expect(page.getByRole('option', { name: 'Insert column right' })).toBeVisible();
  await page.getByRole('option', { name: 'Insert column right' }).click();
  await count(engine, '<TableHead>Column</TableHead>', 1);
});

test('all rows that are cut go back into the list they came from', async ({
  engine,
  canvas,
  page,
}) => {
  await setUp(engine);
  await press(canvas, 'Saltmarsh');
  await page.keyboard.press('Control+x');
  await count(engine, 'Saltmarsh', 0);
  await press(canvas, 'Grey Heron');
  await page.keyboard.press('Delete');
  await count(engine, 'Grey Heron', 0);
  await press(canvas, 'North Wind');
  await page.keyboard.press('Control+x');
  await has(engine, /const boats = \[\s*\]/);
  await page.keyboard.press('Control+v');
  await has(engine, /const boats = \[\s*\{ id: 'b-3', name: 'North Wind'[^}]+\},?\s*\]/);
  await expect(canvas.frame('Desk').getByText('North Wind', { exact: true })).toBeVisible();
});

test('a row that is cut goes back into its list after the page is opened again', async ({
  engine,
  canvas,
  page,
}) => {
  await setUp(engine);
  await press(canvas, 'Saltmarsh');
  await page.keyboard.press('Control+x');
  await count(engine, 'Saltmarsh', 0);
  await page.reload();
  await press(canvas, 'Grey Heron');
  await page.keyboard.press('Control+v');
  await has(engine, /name: 'Grey Heron'[^}]+\},\s*\{ id: 'b-1', name: 'Saltmarsh'/);
});

test('a cell over all columns does not take the table with it, and new rows look like the others', async ({
  engine,
  canvas,
  page,
}) => {
  await setUp(engine);
  await press(canvas, 'Closed on holidays', 'right');
  await page.getByRole('menuitem', { name: 'Table' }).click();
  await expect(page.getByRole('menuitem', { name: 'Delete row' })).toBeVisible();
  await expect(page.getByRole('menuitem', { name: 'Delete column' })).toHaveCount(0);
  await page.getByRole('menuitem', { name: 'Insert row below' }).click();
  await count(engine, '<TableCell colSpan={2}></TableCell>', 1);
});

test('a new row of a list is empty, above and below', async ({ engine, canvas, page }) => {
  await setUp(engine);
  await press(canvas, 'Grey Heron', 'right');
  await choose(page, 'Insert row below');
  await has(
    engine,
    /name: 'Grey Heron', berth: 'B4', state: 'Free' \},\s*\{[^}]*name: '', berth: '', state: '' \}/,
  );
  await press(canvas, 'Saltmarsh', 'right');
  await choose(page, 'Insert row above');
  await has(
    engine,
    /boats = \[\s*\{[^}]*name: '', berth: '', state: '' \},\s*\{[^}]*name: 'Saltmarsh', berth: 'A1'/,
  );
  await page.keyboard.press('Control+z');
  await page.keyboard.press('Control+z');
  await count(engine, "name: ''", 0);
  await count(engine, 'Saltmarsh', 1);
});

const SHARED = DESK.replace(
  'const boats',
  "const HOME = 'Quay One';\nconst TONES = { Booked: { tone: 'info' }, Free: { tone: 'success' } } as const;\nconst boats",
).replaceAll(/berth: '[^']+'/g, 'berth: HOME');

test('a new row leaves the words that other rows share', async ({ engine, canvas, page }) => {
  await setUp(engine, SHARED);
  await press(canvas, 'Grey Heron', 'right');
  await choose(page, 'Insert row below');
  await has(engine, /\{[^}]*name: '', berth: HOME, state: '' \}/);
  await expect(canvas.frame('Desk').getByText('Quay One')).toHaveCount(4);
  expect(engine.source('desk')).toContain("const HOME = 'Quay One'");
  await page.keyboard.press('Control+z');
  await count(engine, "name: ''", 0);
  await expect(canvas.frame('Desk').getByText('Quay One')).toHaveCount(3);
});

test('a new row is a copy where the code cannot do without its words', async ({
  engine,
  canvas,
  page,
}) => {
  await setUp(engine, SHARED.replace('<Badge>', '<Badge tone={TONES[boat.state].tone}>'));
  await press(canvas, 'Grey Heron', 'right');
  await choose(page, 'Insert row below');
  await count(engine, "name: 'Grey Heron', berth: HOME, state: 'Free'", 2);
  await expect(canvas.frame('Desk').getByText('Grey Heron', { exact: true })).toHaveCount(2);
  await page.keyboard.press('Control+z');
  await count(engine, "name: 'Grey Heron'", 1);
});

test('a right click on a table that is not picked is about the row under it', async ({
  engine,
  canvas,
  page,
}) => {
  await setUp(engine);
  await press(canvas, 'Grey Heron');
  await page.keyboard.press('Escape');
  await page.keyboard.press('Escape');
  await page.keyboard.press('Escape');
  await page.keyboard.press('Escape');
  await expect(page.getByRole('treeitem', { selected: true })).toHaveCount(0);
  await press(canvas, 'Grey Heron', 'right');
  await choose(page, 'Delete row');
  await count(engine, 'Grey Heron', 0);
  await count(engine, 'Saltmarsh', 1);
  // The table stays picked, and a click on it is about the row under that one.
  await press(canvas, 'A1', 'right');
  await choose(page, 'Delete column');
  await count(engine, 'boat.berth', 0);
  // Once the keyboard goes on to what holds it, no row is meant any more.
  await press(canvas, 'Saltmarsh', 'right');
  await page.keyboard.press('Escape');
  await expect(page.getByRole('menu')).toHaveCount(0);
  await page.keyboard.press('Escape');
  await page.keyboard.press('Control+k');
  await page.getByRole('combobox').fill('Delete row');
  await expect(page.getByRole('option', { name: 'Delete row' })).toBeDisabled();
});

test('Tab gives the keyboard back when the next cell cannot be opened', async ({
  engine,
  canvas,
  page,
}) => {
  await setUp(engine);
  await press(canvas, 'Monday');
  for (let i = 0; i < 3; i++) await page.keyboard.press('Enter');
  await expect(canvas.frame('Desk').locator('[contenteditable]')).toBeFocused();
  await engine.stop();
  await expect(page.getByText(/^The canvas (has )?stopped/).first()).toBeVisible();
  await page.keyboard.type('Sunday');
  await page.keyboard.press('Tab');
  await expect(page.locator('#dz-stage, #dz-stage :focus').first()).toBeVisible();
  await expect.poll(() => page.evaluate(() => document.activeElement?.tagName)).not.toBe('IFRAME');
});

/** The same with its rows in sample data. */
const SAMPLED = DESK.replace('const boats = [', 'export const samples = { usual: [')
  .replace('\n];', '\n] };')
  .replace('Desk() {', 'Desk({ sample = samples.usual }) {')
  .replaceAll('boats.', 'sample.');

for (const [name, near, next, was, all] of [
  [
    'of a list',
    'Grey Heron',
    'B4',
    /name: 'Beacon hour again', berth: 'C9'/,
    "name: 'Beacon hour'",
  ],
  [
    'of sample data',
    'Grey Heron',
    'B4',
    /name: 'Beacon hour again', berth: 'C9'/,
    "name: 'Beacon hour'",
  ],
  [
    'in the code',
    'Monday',
    '9 to 5',
    /<TableCell>Beacon hour again<\/TableCell>\s*<TableCell>C9<\/TableCell>/,
    '>Beacon hour<',
  ],
] as const)
  for (const pause of [0, 700])
    test(`words typed in a cell ${name} stay, and are there on the way back after ${pause} ms`, async ({
      engine,
      canvas,
      page,
    }) => {
      await setUp(engine, name === 'of sample data' ? SAMPLED : DESK);
      await press(canvas, near, 'cell');
      await page.keyboard.press('Enter');
      const open = canvas.frame('Desk').locator('[contenteditable]');
      await expect(open).toHaveText(near);
      await page.keyboard.press('Control+a');
      await page.keyboard.type('Beacon hour');
      await page.keyboard.press('Tab');
      await expect(open).toHaveText(next);
      await expect(canvas.frame('Desk').getByText('Beacon hour')).toBeVisible();
      if (pause) await expect.poll(() => engine.source('desk')).toContain(all);
      await page.waitForTimeout(pause);
      await expect(canvas.frame('Desk').getByText('Beacon hour')).toBeVisible();
      await page.keyboard.press('Control+a');
      await page.keyboard.type('C9');
      await page.keyboard.press('Shift+Tab');
      if (pause) await expect(open).toHaveText('Beacon hour');
      else await expect(open).toContainText('Beacon hour');
      await expect(canvas.frame('Desk').getByText('C9')).toBeVisible();
      await page.keyboard.press('End');
      await page.keyboard.type(' again');
      await page.keyboard.press('Escape');
      await expect.poll(() => engine.source('desk')).toMatch(was);
      await expect(
        canvas.frame('Desk').getByText('Beacon hour again', { exact: true }),
      ).toBeVisible();
    });

test('Claude is told which one of a list a comment is about', async ({ engine, canvas, page }) => {
  await setUp(engine);
  await press(canvas, 'B4', 'cell');
  const which = { n: 2, of: 3, words: 'B4', row: 'Grey Heron B4 Free' };
  await expect
    .poll(async () => JSON.parse(await engine.call('get_selection', {})) as unknown)
    .toMatchObject({ structuredContent: { selection: { copies: [which] } } });
  await page.keyboard.press('Alt+Shift+a');
  await page.keyboard.type('Make only this one red');
  await page.keyboard.press('Control+Enter');
  await expect(page.locator('blockquote').first()).toHaveText('B4');
  await expect
    .poll(async () => await engine.call('get_feedback', {}))
    .toMatch(/"copies":\s*\[\s*\{[^}]*"row":\s*"Grey Heron B4 Free"/);
});

test('Claude is told when the list of what is picked changes, and nothing of copies when all are', async ({
  engine,
  canvas,
}) => {
  await setUp(engine);
  await press(canvas, 'Grey Heron');
  const told = async () => {
    const answer = JSON.parse(await engine.call('get_selection', {})) as {
      structuredContent: { selection: { copies?: { words: string; of: number }[] } };
    };
    return answer.structuredContent.selection.copies;
  };
  await expect.poll(told).toMatchObject([{ words: 'Grey Heron B4 Free', n: 2, of: 3 }]);
  engine.add(
    'artboards/desk.tsx',
    DESK.replace("'Grey Heron'", "'Red Knot'").replace(
      '\n];',
      "\n  { id: 'b-4', name: 'Tern', berth: 'D1', state: 'Free' },\n];",
    ),
  );
  await expect.poll(told).toMatchObject([{ words: 'Red Knot B4 Free', n: 2, of: 4 }]);
  await press(canvas, 'Saltmarsh', 'more');
  await expect.poll(async () => (await told())?.length).toBe(2);
  await press(canvas, 'North Wind', 'more');
  await press(canvas, 'Tern', 'more');
  await expect.poll(told).toBeUndefined();
});

test('a comment that is not sent still knows which one it is about once the page is back', async ({
  engine,
  canvas,
  page,
}) => {
  await setUp(engine);
  await press(canvas, 'B4', 'cell');
  await page.keyboard.press('Alt+Shift+a');
  await page.keyboard.type('Make only this one red');
  await page.keyboard.press('Escape');
  const field = page.getByRole('textbox', { name: 'Comment' });
  await expect(field).toHaveCount(0);
  // With another table above it, what goes by its place in the code has another name.
  const table = /<Table label="Hours">[\s\S]*?<\/Table>/.exec(DESK)![0];
  engine.add(
    'artboards/desk.tsx',
    DESK.replace('<Table label="Boats">', `${table}\n      <Table label="Boats">`),
  );
  await expect(canvas.frame('Desk').getByText('Closed on holidays')).toHaveCount(2);
  await page.waitForTimeout(500);
  await page.reload();
  await page.getByRole('button', { name: /^Your comment on .* is not sent/ }).click();
  await expect(field).toHaveValue('Make only this one red');
  await field.focus();
  await page.keyboard.press('Control+Enter');
  await expect
    .poll(async () => await engine.call('get_feedback', {}))
    .toMatch(/"row":\s*"Grey Heron B4 Free"/);
});

test('a comment on a row stays with it when the list changes, and says when it is gone', async ({
  engine,
  canvas,
  page,
}) => {
  await setUp(engine);
  await press(canvas, 'Grey Heron', 'cell');
  await page.keyboard.press('Alt+Shift+a');
  await page.keyboard.type('Is this the blue one?');
  await page.keyboard.press('Control+Enter');
  await saved(page);
  await page.keyboard.press('Escape');
  const pin = page.locator('.dz-pin');
  await expect(pin).toHaveCount(1);
  /** How far the pin is from the top of a row, in pixels. */
  const from = async (words: string) => {
    const cell = canvas.frame('Desk').getByRole('cell', { name: words, exact: true });
    const y = await cell.evaluate((e) => e.getBoundingClientRect().y);
    const at = (await pin.boundingBox())!;
    return Math.abs(at.y + at.height / 2 - (await canvas.at('Desk', 0, y))[1]);
  };
  await expect.poll(() => from('Grey Heron')).toBeLessThan(26);
  engine.add('artboards/desk.tsx', DESK.replace(/ {2}\{ id: 'b-1'.*\n/, ''));
  await expect(canvas.frame('Desk').getByText('Saltmarsh')).toHaveCount(0);
  await expect.poll(() => from('Grey Heron')).toBeLessThan(26);
  engine.add('artboards/desk.tsx', DESK.replace(/ {2}\{ id: 'b-[13]'.*\n/g, ''));
  await expect(canvas.frame('Desk').getByText('North Wind')).toHaveCount(0);
  await expect.poll(() => from('Grey Heron')).toBeLessThan(26);
  await expect(pin).not.toHaveAttribute('data-detached');
  engine.add('artboards/desk.tsx', DESK.replace(/ {2}\{ id: 'b-2'.*\n/, ''));
  await expect(canvas.frame('Desk').getByText('Grey Heron')).toHaveCount(0);
  await pin.click();
  await expect(page.getByText('What this was on is gone.')).toBeVisible();
});

test('a list that is scrolled while words in it are typed stays there', async ({
  engine,
  canvas,
  page,
}) => {
  await engine.call('add_artboard', {
    artboards: [
      {
        name: 'Desk',
        width: 400,
        height: 300,
        source: `export default function Desk() {
  return (
    <div style={{ height: 300, overflow: 'auto' }}>
      <p style={{ height: 60, margin: 0 }}>Early</p>
      <p style={{ height: 60, margin: 0 }}>Later</p>
      <div style={{ height: 900 }} />
    </div>
  );
}
`,
      },
    ],
  });
  await press(canvas, 'Later', 'cell');
  await page.keyboard.press('Enter');
  const words = canvas.frame('Desk').locator('[contenteditable]');
  await expect(words).toBeFocused();
  await page.keyboard.type('Much later');
  const list = canvas.frame('Desk').locator('div').filter({ hasText: 'Early' }).last();
  await list.evaluate((el) => el.scrollTo(0, 40));
  await page.waitForTimeout(100);
  await page.keyboard.press('Escape');
  await has(engine, 'Much later');
  await expect(words).toHaveCount(0);
  expect(await list.evaluate((el) => el.scrollTop)).toBe(40);
});

test('an artboard does not scroll to words that are typed over its edge', async ({
  engine,
  canvas,
  page,
}) => {
  await engine.call('add_artboard', {
    artboards: [
      {
        name: 'Edge',
        width: 400,
        height: 300,
        source: `export default function Edge() {
  return (
    <div style={{ position: 'relative', height: '100%' }}>
      <p style={{ position: 'absolute', left: 300, top: 270, margin: 0, whiteSpace: 'nowrap' }}>Late words</p>
    </div>
  );
}
`,
      },
    ],
  });
  const words = canvas.frame('Edge').getByText('Late words');
  await expect(words).toBeVisible();
  await canvas.click('Edge', 320, 280);
  await page.keyboard.press('Enter');
  await expect(canvas.frame('Edge').locator('[contenteditable]')).toBeFocused();
  await page.keyboard.press('End');
  await page.keyboard.type(' that go on far over the edge of the artboard', { delay: 20 });
  const scrolled = () =>
    canvas
      .frame('Edge')
      .locator('body')
      .evaluate(() => {
        const all = [document.documentElement, ...document.querySelectorAll('*')];
        return all.reduce((sum, el) => sum + el.scrollLeft + el.scrollTop, 0);
      });
  expect(await scrolled()).toBe(0);
  await page.keyboard.press('Escape');
  await expect.poll(() => engine.source('edge')).toContain('over the edge of the artboard');
  expect(await scrolled()).toBe(0);
});

test('words opened again at once have what was just typed in them', async ({
  engine,
  canvas,
  page,
}) => {
  await setUp(engine);
  await press(canvas, 'Grey Heron', 'cell');
  await page.keyboard.press('Enter');
  const open = canvas.frame('Desk').locator('[contenteditable]');
  await expect(open).toHaveText('Grey Heron');
  await page.keyboard.press('Control+a');
  await page.keyboard.type('Beacon hour');
  await page.keyboard.press('Escape');
  await page.keyboard.press('Enter');
  await page.keyboard.press('End');
  await expect(open).toHaveText('Beacon hour');
  await page.keyboard.press('End');
  await page.keyboard.type(' again');
  await page.keyboard.press('Escape');
  await count(engine, 'Beacon hour again', 1);
});

test('Shift+Tab goes back as many cells as it is pressed, however fast', async ({
  engine,
  canvas,
  page,
}) => {
  await setUp(engine);
  await press(canvas, 'Grey Heron', 'cell');
  await page.keyboard.press('Enter');
  const open = canvas.frame('Desk').locator('[contenteditable]');
  await expect(open).toHaveText('Grey Heron');
  await page.keyboard.press('Tab');
  await expect(open).toHaveText('B4');
  await page.keyboard.press('Tab');
  await expect(open).not.toHaveText('B4');
  await page.keyboard.press('Control+a');
  await page.keyboard.type('Afloat');
  await page.keyboard.press('Shift+Tab');
  await page.keyboard.press('Shift+Tab');
  await expect(open).toHaveText('Grey Heron');
  await expect(canvas.frame('Desk').getByText('Afloat')).toBeVisible();
});

test('a click elsewhere right after Shift+Tab is where the person stays', async ({
  engine,
  canvas,
  page,
}) => {
  await setUp(engine);
  await press(canvas, 'Grey Heron', 'cell');
  await page.keyboard.press('Enter');
  const open = canvas.frame('Desk').locator('[contenteditable]');
  await expect(open).toHaveText('Grey Heron');
  await page.keyboard.press('Tab');
  await expect(open).toHaveText('B4');
  await page.keyboard.press('Control+a');
  await page.keyboard.type('C9');
  // Writing them takes a while.
  await page.keyboard.press('Shift+Tab');
  await canvas.label('Desk').click();
  await count(engine, "'C9'", 1);
  await page.waitForTimeout(800);
  await expect(open).toHaveCount(0);
  await expect(canvas.label('Desk')).toHaveAttribute('aria-pressed', 'true');
});

test('words that open after the person went elsewhere close again', async ({
  engine,
  canvas,
  page,
}) => {
  await setUp(engine);
  await press(canvas, 'Grey Heron', 'cell');
  // The artboard hears of everything a moment later than the browser tells it who has the keyboard.
  await page.evaluate(() => {
    const post = MessagePort.prototype.postMessage;
    MessagePort.prototype.postMessage = function (this: MessagePort, ...said: [never]) {
      setTimeout(() => post.apply(this, said), 300);
    };
  });
  await page.keyboard.press('Enter');
  await canvas.label('Desk').click();
  await page.waitForTimeout(1200);
  await expect(canvas.frame('Desk').locator('[contenteditable]')).toHaveCount(0);
  await expect(canvas.label('Desk')).toHaveAttribute('aria-pressed', 'true');
});

test('words typed before stay on show when a cell after them is emptied', async ({
  engine,
  canvas,
  page,
}) => {
  await setUp(engine);
  await press(canvas, 'Grey Heron', 'cell');
  await page.keyboard.press('Enter');
  const open = canvas.frame('Desk').locator('[contenteditable]');
  await expect(open).toHaveText('Grey Heron');
  await page.keyboard.press('Control+a');
  // Whether the old words were on show again at any moment.
  await canvas
    .frame('Desk')
    .locator('body')
    .evaluate((body) => {
      const seen = () => body.textContent!.includes('Beacon hour');
      let had = false;
      new MutationObserver(() => {
        had ||= seen();
        if (had && !seen()) body.dataset.flashed = 'yes';
      }).observe(body, { subtree: true, childList: true, characterData: true });
    });
  await page.keyboard.type('Beacon hour');
  await page.keyboard.press('Tab');
  await expect(open).toHaveText('B4');
  await page.keyboard.press('Control+a');
  await page.keyboard.press('Backspace');
  await page.keyboard.press('Escape');
  await count(engine, 'Beacon hour', 1);
  await expect(canvas.frame('Desk').getByText('B4', { exact: true })).toBeVisible();
  await expect(canvas.frame('Desk').locator('body')).not.toHaveAttribute('data-flashed');
});

for (const [name, near, has] of [
  ['of a list', 'Grey Heron', /name: 'Raku', berth: 'D7', state: 'New' \}/],
  ['in the code', 'Monday', /<TableCell>Raku<\/TableCell>\s*<TableCell>D7<\/TableCell>/],
] as const)
  test(`a new row ${name} takes words at once, and Tab goes on`, async ({
    engine,
    canvas,
    page,
  }) => {
    await setUp(engine);
    await press(canvas, near, 'right');
    await choose(page, 'Insert row below');
    await page.keyboard.type('Raku');
    await page.keyboard.press('Tab');
    await page.keyboard.type('D7');
    await page.keyboard.press('Tab');
    if (name === 'of a list') await page.keyboard.type('New');
    await page.keyboard.press('Escape');
    await expect.poll(() => engine.source('desk').replace(/\s+/g, ' ').slice(130)).toMatch(has);
    // The way back marks the words of the cell before.
    await press(canvas, 'D7', 'cell');
    await page.keyboard.press('Enter');
    await page.keyboard.press('Shift+Tab');
    await page.keyboard.type('Glaze');
    await page.keyboard.press('Escape');
    await count(engine, 'Raku', 0);
    await count(engine, 'Glaze', 1);
  });

test('a table that is empty with its sample data says how to get a row', async ({
  engine,
  canvas,
  page,
}) => {
  await setUp(engine, SAMPLED.replace('] };', '], none: [] };'));
  await expect(canvas.frame('Desk').getByText('Saltmarsh')).toBeVisible();
  await canvas.label('Desk').click();
  await canvas.choose('Shows', 'None');
  await expect(canvas.frame('Desk').getByText('Saltmarsh')).toHaveCount(0);
  await press(canvas, 'Berth', 'right');
  await page.getByRole('menuitem', { name: 'Table' }).click();
  await expect(page.getByRole('menuitem', { name: 'Insert row below' })).toBeVisible();
  await expect(page.getByRole('menuitem', { name: 'Delete row' })).toHaveCount(0);
  await page.getByRole('menuitem', { name: 'Insert row below' }).click();
  await expect(
    page.getByText('The sample data “None” has no rows. Choose other sample data to add one.'),
  ).toBeVisible();
});

const WEEK = `import { Card, Screen, Stack, Table, TableBody, TableCell, TableRow, Text } from '@kit';

export const samples = {
  week: [
    { name: 'Grey Heron', owner: 'Linus', berth: 'B4' },
    { name: 'North Wind', owner: 'Grace', berth: 'C2' },
  ],
  few: [{ name: 'Saltmarsh', owner: 'Ada', berth: 'A1' }],
};

export default function Desk({ sample = samples.week }) {
  return (
    <Screen style={{ width: 720, padding: 24 }}>
      <Card>
        <Table label="Boats">
          <TableBody>
            {sample.map((boat) => (
              <TableRow key={boat.name}>
                <TableCell>
                  <Text weight="medium">{boat.name}</Text>
                  <Text size="sm">{boat.owner}</Text>
                </TableCell>
                <TableCell>{boat.berth}</TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </Card>
    </Screen>
  );
}
`;

test('every text of a new row can be reached, also the second line of a cell', async ({
  engine,
  canvas,
  page,
}) => {
  await setUp(engine, WEEK);
  await press(canvas, 'Grey Heron', 'right');
  await choose(page, 'Insert row below');
  const open = canvas.frame('Desk').locator('[data-dc-retyping]');
  await expect(open).toBeVisible();
  await page.keyboard.type('Curlew');
  await page.keyboard.press('Tab');
  await page.keyboard.type('Maya');
  await page.keyboard.press('Tab');
  await page.keyboard.type('D9');
  // And back again, to the last line of the cell before.
  await page.keyboard.press('Shift+Tab');
  await expect(open).toHaveText('Maya');
  await page.keyboard.press('Escape');
  await has(engine, /name: 'Curlew', owner: 'Maya', berth: 'D9'/);

  // Left empty, both have room to press on.
  await press(canvas, 'North Wind', 'right');
  await choose(page, 'Insert row below');
  await expect(open).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(open).toHaveCount(0);
  const cell = canvas.frame('Desk').locator('tbody tr').nth(3).locator('td').first();
  // Measured once the row is drawn without the words that were open in it.
  const middle = async () =>
    cell.evaluate((e) => {
      const { x, y, height } = e.getBoundingClientRect();
      return { x: x + 40, y: y + height / 2 };
    });
  let at = await middle();
  await expect
    .poll(
      async () => {
        const was = at.y;
        at = await middle();
        return at.y - was;
      },
      { intervals: [250] },
    )
    .toBe(0);
  const [x, y] = await canvas.at('Desk', at.x, at.y + 9);
  await expect
    .poll(async () => {
      await page.mouse.dblclick(x, y);
      return open.count();
    })
    .toBe(1);
  await page.keyboard.type('Priya');
  await page.keyboard.press('Escape');
  await has(engine, /name: '', owner: 'Priya', berth: ''/);
});

test('from the layers, the words of the picked row are opened', async ({
  engine,
  canvas,
  page,
}) => {
  await setUp(engine, WEEK);
  await press(canvas, 'North Wind', 'cell');
  await expect(canvas.picked).toHaveCount(1);
  await page.getByRole('treeitem', { name: 'Text' }).nth(1).click();
  await page.keyboard.press('Enter');
  await expect(canvas.frame('Desk').locator('[data-dc-retyping]')).toHaveText('Grace');
});

test('a table goes to another artboard with the rows it shows', async ({
  engine,
  canvas,
  page,
}) => {
  await setUp(engine, WEEK);
  await engine.call('add_artboard', { artboards: [{ name: 'Blank', width: 720, height: 400 }] });
  await press(canvas, 'Grey Heron');
  await canvas.label('Desk').click();
  await page.keyboard.press('Shift+2');
  await canvas.layers.getByRole('treeitem', { name: 'Card' }).first().click();
  await page.keyboard.press('ControlOrMeta+c');
  await canvas.layers.getByRole('treeitem', { name: 'Blank' }).first().click();
  await page.keyboard.press('ControlOrMeta+v');
  const there = () => engine.source('blank');
  await expect.poll(there).toMatch(/const sample = \[\s*\{ name: 'Grey Heron'/);
  expect(there()).not.toContain('Saltmarsh');
  await expect(canvas.frame('Blank').getByText('North Wind')).toBeVisible();
});

test('from right to left, the left of a column is on the left', async ({
  engine,
  canvas,
  page,
}) => {
  await setUp(engine, DESK.replace('<Screen ', '<Screen dir="rtl" '));
  await press(canvas, 'Berth', 'right');
  await choose(page, 'Insert column left');
  await has(engine, /Berth<\/TableHead>\s*<TableHead>Column<\/TableHead>\s*<TableHead>State/);
});

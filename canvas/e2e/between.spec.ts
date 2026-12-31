// Between a design and a board, and the hand on a line, a size and a full artboard.
import { readFileSync } from 'node:fs';
import { expect } from '@playwright/test';
import type { Canvas } from './canvas';
import { test } from './engine';

const PATH = 'boards/plan';

const add = (
  engine: { call: (name: string, args: object) => Promise<string> },
  name: string,
  body: string,
  more: object = {},
) =>
  engine.call('add_artboard', {
    artboards: [
      {
        name,
        kind: 'screen',
        x: 3000,
        y: 0,
        width: 390,
        height: 600,
        source: `import { Card, CardContent, Text } from '@kit';\nexport default () => ${body};\n`,
        ...more,
      },
    ],
  });

/** The board that the page shows, as its file has it. */
const items = (engine: { file: (path: string) => string }) =>
  engine
    .file(`${PATH}/board.jsonl`)
    .split('\n')
    .filter(Boolean)
    .map((l) => JSON.parse(l) as Record<string, string & number>);

const zoomTo = async ({ page }: Canvas, name: string) => {
  await page.locator(`iframe[title="${name}"]`).waitFor();
  await page.keyboard.press('Control+0');
  await page.getByRole('button', { name: `${name}, artboard` }).click();
  await page.keyboard.press('Shift+2');
};

/** The engine draws the picture first, which takes its time while other tests run. */
const DRAWN = { timeout: 20_000 };

test('a card and an artboard that are pasted on a board are pictures of them', async ({
  engine,
  canvas,
  page,
}) => {
  await page.context().grantPermissions(['clipboard-read', 'clipboard-write']);
  const card = `<div style={{ padding: 20 }}><Card style={{ width: 300 }}><CardContent><Text>Two crates of oranges</Text><Text>One of pears</Text></CardContent></Card></div>`;
  await add(engine, 'Stops', card);
  const design = page.url();
  const made = await engine.call('open_board', { path: PATH, title: 'Plan' });
  const board = /http:[^\s"\\)]+/.exec(made)![0];
  await zoomTo(canvas, 'Stops');
  const box = await canvas.frame('Stops').getByText('Two crates').boundingBox();
  await page.mouse.click(box!.x + 40, box!.y - 12);
  await page.keyboard.press('Control+c');
  await page.goto(board);
  await expect(page.getByText('Saved', { exact: true })).toBeVisible();
  await page.mouse.click(1200, 300);
  await page.keyboard.press('Control+v');
  await expect.poll(() => items(engine).filter((i) => i.type === 'image'), DRAWN).toHaveLength(1);
  const [picture] = items(engine).filter((i) => i.type === 'image');
  expect(picture).toMatchObject({ alt: 'Card', width: 300 });
  expect(picture!.height).toBeGreaterThan(50);
  expect(engine.at(`${PATH}/${picture!.src}`)).toBeTruthy();
  expect(items(engine).some((i) => i.type === 'note')).toBe(false);

  await page.goto(design);
  await zoomTo(canvas, 'Stops');
  await page.waitForTimeout(300);
  await page.keyboard.press('Control+c');
  await page.goto(board);
  await expect(page.getByText('Saved', { exact: true })).toBeVisible();
  await page.mouse.click(1200, 300);
  await page.keyboard.press('Control+v');
  await expect.poll(() => items(engine).filter((i) => i.type === 'image'), DRAWN).toHaveLength(2);
  const whole = items(engine).find((i) => i.alt === 'Stops')!;
  expect(whole.width! / whole.height!).toBeCloseTo(390 / 600, 1);
  // One step takes it away.
  await page.keyboard.press('Control+z');
  await expect.poll(() => items(engine).filter((i) => i.type === 'image'), DRAWN).toHaveLength(1);
});

test('what is pasted on a board is what was seen, each of several and sharp', async ({
  engine,
  canvas,
  page,
}) => {
  await page.context().grantPermissions(['clipboard-read', 'clipboard-write']);
  await add(engine, 'Shelf', '', {
    source: `import { Card, CardHeader, CardTitle } from '@kit';
export const samples = { full: { wide: 100 }, empty: { wide: 40 } };
const all = ['Rye', 'Oats', 'Peas'];
export default ({ sample = samples.full }) => (
  <div style={{ padding: 20 }}>
    <h1 style={{ margin: 0 }}>Seeds</h1>
    <div data-name="Meter" style={{ height: 20, width: sample.wide, background: '#0a0' }} />
    {all.map((name) => (
      <Card key={name} style={{ width: 200, marginTop: 10 }}>
        <CardHeader>
          <CardTitle>{name}</CardTitle>
        </CardHeader>
      </Card>
    ))}
    <div data-name="Deep" style={{ marginTop: 700, height: 100, width: 300, background: '#00a' }} />
  </div>
);
`,
  });
  const design = page.url();
  const made = await engine.call('open_board', { path: PATH, title: 'Plan' });
  const board = /http:[^\s"\\)]+/.exec(made)![0];
  const pictures = () => items(engine).filter((i) => i.type === 'image');
  const layer = (name: string) => page.getByRole('treeitem', { name }).first();
  const paste = async () => {
    await page.keyboard.press('Control+c');
    await page.goto(board);
    await expect(page.getByText('Saved', { exact: true })).toBeVisible();
    await page.mouse.click(1200, 300);
    await page.keyboard.press('Control+v');
  };
  await zoomTo(canvas, 'Shelf');
  await page.waitForTimeout(300);
  const cards = canvas
    .frame('Shelf')
    .locator('h1 ~ div')
    .filter({ hasText: /^(Rye|Peas)$/ });
  for (const [i, keys] of [[], ['Shift']].entries()) {
    const box = (await cards.nth(i).boundingBox())!;
    for (const key of keys) await page.keyboard.down(key);
    await page.mouse.click(box.x + box.width - 12, box.y + box.height - 6);
    for (const key of keys) await page.keyboard.up(key);
  }
  await expect(canvas.picked).toHaveCount(2);
  await paste();
  await expect.poll(pictures, DRAWN).toHaveLength(2);

  // Below the edge, where the whole artboard would be too small to read.
  await page.goto(design);
  await zoomTo(canvas, 'Shelf');
  await layer('Shelf').click();
  for (let i = 0; i < 3; i++) await page.keyboard.press('ArrowRight');
  await layer('Deep').click();
  await paste();
  await expect.poll(pictures, DRAWN).toHaveLength(3);
  const deep = pictures().find((i) => i.alt === 'Deep')!;
  const png = readFileSync(engine.at(`${PATH}/${deep.src}`));
  expect(png.readUInt32BE(16)).toBeGreaterThanOrEqual(300);
});

test('the words of a board are copied in the order they are read', async ({ engine, page }) => {
  await page.context().grantPermissions(['clipboard-read', 'clipboard-write']);
  const made = await engine.call('open_board', { path: PATH, title: 'Plan' });
  await engine.call('add_items', {
    path: PATH,
    items: [
      { id: 'c', type: 'note', text: 'Third', x: 600, y: 0, width: 200, height: 200 },
      { id: 'b', type: 'note', text: 'Second', x: 300, y: 10, width: 200, height: 200 },
      { id: 'a', type: 'note', text: 'First', x: 0, y: 0, width: 200, height: 200 },
    ],
  });
  await page.goto(/http:[^\s"\\)]+/.exec(made)![0]);
  await expect.poll(() => items(engine).filter((i) => i.type === 'note')).toHaveLength(3);
  await expect(page.getByText('3 items', { exact: true })).toBeVisible();
  await expect(page.getByText('Saved', { exact: true })).toBeVisible();
  await page.mouse.click(200, 700);
  await page.keyboard.press('Control+a');
  await page.keyboard.press('Control+c');
  await expect
    .poll(() => page.evaluate(() => navigator.clipboard.readText()))
    .toBe('First\nSecond\nThird');
});

test('each end of a line can be dragged anywhere', async ({ engine, canvas, page }) => {
  await add(engine, 'Rule', `<div style={{ position: 'relative', height: 600 }} />`);
  await zoomTo(canvas, 'Rule');
  const frame = () => page.locator('iframe[title="Rule"]').boundingBox();
  await expect.poll(async () => (await frame())!.width).toBeGreaterThan(300);
  await page.waitForTimeout(400);
  const at = (await frame())!;
  const scale = at.width / 390;
  const [x, y] = [at.x + 60 * scale, at.y + 400 * scale];
  await page.keyboard.press('l');
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x + 200 * scale, y, { steps: 5 });
  await page.mouse.up();
  const ends = page.locator('.dz-handle');
  await expect(ends).toHaveCount(2);
  await expect.poll(() => engine.source('rule')).toContain('L206 6');
  // Its color shows as such, since it has no words.
  const color = page
    .getByRole('toolbar', { name: 'Selection' })
    .getByRole('button', { name: /^Color/ });
  await expect(color.locator('.dz-swatch')).toBeVisible();
  const end = (await ends.nth(1).boundingBox())!;
  await page.mouse.move(end.x + 4, end.y + 4);
  await page.mouse.down();
  await page.mouse.move(end.x + 4, end.y + 4 - 100 * scale, { steps: 6 });
  await expect(page.locator('.dz-said')).toHaveText(/^22\d px, 2[67]°$/);
  await page.mouse.up();
  await expect.poll(() => engine.source('rule')).toMatch(/d="M6 10\d(\.\d)?L206(\.\d)? 6(\.\d)?"/);
  await expect(ends).toHaveCount(2);
  const [one, two] = [(await ends.nth(0).boundingBox())!, (await ends.nth(1).boundingBox())!];
  expect(Math.abs(one.y - two.y - 100 * scale)).toBeLessThan(4);
  // Shift holds it level again, and one step takes that back.
  await page.mouse.move(two.x + 4, two.y + 4);
  await page.mouse.down();
  await page.keyboard.down('Shift');
  await page.mouse.move(two.x + 10, one.y - 6, { steps: 6 });
  await expect(page.locator('.dz-said')).toHaveText(/ 0°$/);
  await page.mouse.up();
  await page.keyboard.up('Shift');
  await expect.poll(() => engine.source('rule')).toMatch(/d="M6 6L\S+ 6"/);
  await page.keyboard.press('Control+z');
  await expect.poll(() => engine.source('rule')).toMatch(/d="M6 10\d/);
});

test('the size beside a handle is the one that it has, and the handle is on the side that moves', async ({
  engine,
  canvas,
  page,
}) => {
  const heading = (words: string) => `<h1 style={{ margin: 0, fontSize: 28 }}>${words}</h1>`;
  await add(
    engine,
    'Left',
    `<div style={{ padding: 20 }}>${heading('Where the van is now')}</div>`,
  );
  await add(
    engine,
    'Right',
    `<div dir="rtl" style={{ padding: 20 }}>${heading('איפה המשאית עכשיו')}</div>`,
    { x: 3500 },
  );
  for (const [name, side, way] of [
    ['Left', 'e', -1],
    ['Right', 'w', 1],
  ] as const) {
    await zoomTo(canvas, name);
    const words = canvas.frame(name).locator('h1');
    await page.waitForTimeout(400);
    const box = (await words.boundingBox())!;
    await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
    await expect(page.locator('.dz-handle')).toHaveCount(3);
    const handle = (await page.locator(`[data-handle="${side}"]`).boundingBox())!;
    const [x, y] = [handle.x + 4, handle.y + 4];
    await page.mouse.move(x, y);
    await page.mouse.down();
    await page.keyboard.down('Control');
    const by = box.width * 0.55 * way;
    await page.mouse.move(x + by, y, { steps: 6 });
    await expect
      .poll(async () => (await words.boundingBox())!.height)
      .toBeGreaterThan(box.height * 1.5);
    const now = (await words.boundingBox())!;
    const moved = side === 'e' ? now.x + now.width : now.x;
    expect(Math.abs(moved - x - by)).toBeLessThan(5);
    const high = await words.evaluate((el) => Math.round(el.getBoundingClientRect().height));
    await expect(page.locator('.dz-said')).toHaveText(new RegExp(`× ${high}$`));
    await page.mouse.up();
    await page.keyboard.up('Control');
    await page.keyboard.press('Escape');
    await page.keyboard.press('Escape');
  }
});

test('what is as high as its artboard does not make it higher', async ({
  engine,
  canvas,
  page,
}) => {
  await add(
    engine,
    'Panel',
    `<div style={{ position: 'relative', height: '100%' }}><div style={{ position: 'absolute', inset: 24, background: '#ddd' }} /></div>`,
  );
  await zoomTo(canvas, 'Panel');
  await page.keyboard.press('i');
  await page.getByRole('button', { name: 'Button', exact: true }).click();
  await expect.poll(() => engine.source('panel')).toMatch(/<Button[^>]*(top|style)/);
  await page.waitForTimeout(600);
  const all = engine.manifest().artboards as { name: string; height: number }[];
  expect(all.find((a) => a.name === 'Panel')!.height).toBe(600);
  await expect(canvas.frame('Panel').getByRole('button')).toBeVisible();
  const box = (await canvas.frame('Panel').getByRole('button').boundingBox())!;
  const frame = (await page.locator('iframe[title="Panel"]').boundingBox())!;
  expect(box.y + box.height).toBeLessThan(frame.y + frame.height);
});

test('what goes into the layout of a full artboard makes it higher, as one step', async ({
  engine,
  canvas,
  page,
}) => {
  const rows = [0, 1, 2, 3].map(
    (n) => `<p style={{ height: 140, margin: 0, flexShrink: 0 }}>Row ${n}</p>`,
  );
  const column = `<div style={{ display: 'flex', flexDirection: 'column', gap: 10, minHeight: '100%' }}>${rows.join('')}</div>`;
  await add(engine, 'Trip', column);
  await zoomTo(canvas, 'Trip');
  const high = () =>
    (engine.manifest().artboards as { name: string; height: number }[]).find(
      (a) => a.name === 'Trip',
    )!.height;
  const said = page.getByText(/^Trip is now \d+ pixels high/);

  await canvas.frame('Trip').getByText('Row 3').click();
  await page.keyboard.press('Control+d');
  await expect(canvas.frame('Trip').getByText('Row 3')).toHaveCount(2);
  await expect.poll(high).toBe(740);
  await expect(said).toBeVisible();
  await page.keyboard.press('Control+z');
  await expect.poll(high).toBe(600);
  await expect(canvas.frame('Trip').getByText('Row 3')).toHaveCount(1);

  await page.context().grantPermissions(['clipboard-read', 'clipboard-write']);
  await canvas.frame('Trip').getByText('Row 3').click();
  await page.keyboard.press('Control+c');
  await page.keyboard.press('Control+v');
  await expect.poll(high).toBe(740);
  await page.keyboard.press('Control+z');
  await expect.poll(high).toBe(600);

  // A picture has its height only once its file is there.
  await page.route('**/*.png*', async (route) => {
    await new Promise((done) => setTimeout(done, 600));
    await route.continue();
  });
  await canvas.frame('Trip').getByText('Row 3').click();
  const picture = readFileSync('../assets/icon.png').toString('base64');
  await page.evaluate((base64) => {
    const bytes = Uint8Array.from(atob(base64), (c) => c.charCodeAt(0));
    const data = new DataTransfer();
    data.items.add(new File([bytes], 'photo.png', { type: 'image/png' }));
    document.body.dispatchEvent(
      new ClipboardEvent('paste', { clipboardData: data, bubbles: true, cancelable: true }),
    );
  }, picture);
  await expect(canvas.frame('Trip').locator('img')).toHaveCount(1);
  await expect.poll(high).toBeGreaterThan(800);
  await page.keyboard.press('Control+z');
  await expect.poll(high).toBe(600);

  await canvas.frame('Trip').getByText('Row 3').click();
  await page.keyboard.press('i');
  await page.getByRole('button', { name: 'Button', exact: true }).click();
  await expect.poll(high).toBeGreaterThan(600);
  await page.keyboard.press('Control+z');
  await expect.poll(high).toBe(600);
  expect(engine.source('trip')).not.toContain('<Button');
});

test('one more item of a list makes a full artboard higher, and so does a copy that is dragged', async ({
  engine,
  canvas,
  page,
}) => {
  const list = `<ul style={{ margin: 0, padding: 0 }}>{['Bern', 'Chur', 'Zug', 'Biel'].map((name) => <li key={name} style={{ height: 150, listStyle: 'none' }}>{name}</li>)}</ul>`;
  await add(engine, 'Towns', list);
  const high = (name: string) =>
    (engine.manifest().artboards as { name: string; height: number }[]).find(
      (a) => a.name === name,
    )!.height;
  await zoomTo(canvas, 'Towns');
  await canvas.frame('Towns').getByText('Biel').click();
  await page.keyboard.press('Control+d');
  await expect(canvas.frame('Towns').getByText('Biel')).toHaveCount(2);
  await expect.poll(() => high('Towns')).toBe(750);
  await page.keyboard.press('Control+d');
  await expect.poll(() => high('Towns')).toBe(900);
  await page.keyboard.press('Control+z');
  await expect.poll(() => high('Towns')).toBe(750);
  await page.keyboard.press('Control+z');
  await expect.poll(() => high('Towns')).toBe(600);
  await expect(canvas.frame('Towns').getByText('Biel')).toHaveCount(1);

  const rows = [0, 1, 2, 3].map((n) => `<p style={{ height: 150, margin: 0 }}>Row ${n}</p>`);
  const column = `<div style={{ display: 'flex', flexDirection: 'column' }}>${rows.join('')}</div>`;
  await add(engine, 'Rows', column, { x: 4000 });
  await zoomTo(canvas, 'Rows');
  await canvas.frame('Rows').getByText('Row 0').click();
  const box = (await canvas.picked.boundingBox())!;
  const x = box.x + box.width / 2;
  await page.keyboard.down('Alt');
  await page.mouse.move(x, box.y + box.height / 2);
  await page.mouse.down();
  await page.mouse.move(x, box.y + box.height * 1.4, { steps: 4 });
  await page.mouse.move(x, box.y + box.height * 2.1, { steps: 4 });
  await page.mouse.up();
  await page.keyboard.up('Alt');
  await expect(canvas.frame('Rows').getByText('Row 0')).toHaveCount(2);
  await expect.poll(() => high('Rows')).toBe(750);
});

test('copies made one right after the other all show, and an undo in between is kept', async ({
  engine,
  canvas,
  page,
}) => {
  const rows = [0, 1, 2, 3].map((n) => `<p style={{ height: 150, margin: 0 }}>Row ${n}</p>`);
  await add(engine, 'Rows', `<div>${rows.join('')}</div>`);
  await zoomTo(canvas, 'Rows');
  const high = () =>
    (engine.manifest().artboards as { name: string; height: number }[]).find(
      (a) => a.name === 'Rows',
    )!.height;
  await canvas.frame('Rows').getByText('Row 3').click();
  await page.keyboard.press('Control+d');
  await page.keyboard.press('Control+d');
  await expect.poll(high).toBe(900);
  await page.keyboard.press('Control+z');
  await page.keyboard.press('Control+z');
  await expect.poll(high).toBe(600);
  await expect(canvas.frame('Rows').getByText('Row 3')).toHaveCount(1);
  // The last copy is the one that goes, also while it is still worked out.
  await canvas.frame('Rows').getByText('Row 1').click();
  await page.keyboard.press('Control+d');
  await page.keyboard.press('Control+d');
  await page.keyboard.press('Control+z');
  await expect(canvas.frame('Rows').getByText('Row 1')).toHaveCount(2);
  await page.waitForTimeout(500);
  await expect(canvas.frame('Rows').getByText('Row 1')).toHaveCount(2);
  await expect.poll(high).toBe(750);
  await page.keyboard.press('Control+z');
  await expect(canvas.frame('Rows').getByText('Row 1')).toHaveCount(1);
  await page.waitForTimeout(500);
  await canvas.frame('Rows').getByText('Row 3').click();
  await page.keyboard.press('Control+d');
  await page.keyboard.press('Control+z');
  await expect(canvas.frame('Rows').getByText('Row 3')).toHaveCount(1);
  await page.waitForTimeout(2500);
  expect(high()).toBe(600);
  await expect(page.getByText(/^Rows is now/)).toBeHidden();
});

test('what is pasted on a long artboard comes into view', async ({ engine, canvas, page }) => {
  await page.context().grantPermissions(['clipboard-read', 'clipboard-write']);
  const rows = Array.from({ length: 10 }, (_, n) => `<p style={{ height: 120 }}>Row ${n}</p>`);
  await add(engine, 'Long', `<div>${rows.join('')}</div>`, { height: 1800 });
  await page.locator('iframe[title="Long"]').waitFor();
  await zoomTo(canvas, 'Long');
  await page.keyboard.press('Control+0');
  await page.getByRole('button', { name: 'Long, artboard' }).click();
  await page.evaluate(() => navigator.clipboard.writeText('Bring a coat'));
  await page.keyboard.press('Control+v');
  const pasted = canvas.frame('Long').getByText('Bring a coat');
  await expect(pasted).toBeVisible();
  const { height } = page.viewportSize()!;
  await expect
    .poll(async () => {
      const box = await canvas.picked.boundingBox();
      return !!box && box.y > 40 && box.y + box.height < height;
    })
    .toBe(true);
});

test('a copy of an item of a long list comes into view', async ({ engine, canvas, page }) => {
  await page.context().grantPermissions(['clipboard-read', 'clipboard-write']);
  const names = Array.from({ length: 8 }, (_, n) => `'Stop ${n}'`);
  const list = `<ul style={{ margin: 0, padding: 0 }}>{[${names.join(', ')}].map((name) => <li key={name} style={{ height: 200 }}>{name}</li>)}</ul>`;
  await add(engine, 'Route', list, { height: 2000 });
  await zoomTo(canvas, 'Route');
  await canvas.click('Route', 20, 210);
  await expect(canvas.picked).toHaveCount(1);
  await page.keyboard.press('Control+0');
  await page.keyboard.press('Control+c');
  await page.keyboard.press('Control+v');
  const first = canvas.frame('Route').getByText('Stop 1');
  await expect(first).toHaveCount(2);
  const { height } = page.viewportSize()!;
  const seen = async () => {
    const box = await canvas.picked.boundingBox();
    return !!box && box.y > 40 && box.y + box.height < height;
  };
  await expect.poll(seen).toBe(true);
  for (let i = 0; i < 4; i++) {
    await page.keyboard.press('Control+d');
    await expect(first).toHaveCount(3 + i);
    await expect.poll(seen).toBe(true);
  }
});

test('an artboard whose content is always as high as it keeps its height', async ({
  engine,
  canvas,
  page,
}) => {
  const full = `<div><p style={{ height: 80, margin: 0 }}>Top</p><div style={{ height: '100vh' }}>Rest</div></div>`;
  await add(engine, 'Window', full);
  await zoomTo(canvas, 'Window');
  await canvas.frame('Window').getByText('Top').click();
  await page.keyboard.press('Control+d');
  await expect(canvas.frame('Window').getByText('Top')).toHaveCount(2);
  await expect(page.getByText(/^The height of Window stays as it was/)).toBeVisible();
  const { artboards } = engine.manifest() as { artboards: { name: string; height: number }[] };
  expect(artboards.find((a) => a.name === 'Window')!.height).toBe(600);
});

test('a component that finds no room goes below the rest, and the artboard gets higher', async ({
  engine,
  canvas,
  page,
}) => {
  const full = [0, 200, 400].map(
    (top) =>
      `<div style={{ position: 'absolute', left: 10, top: ${top + 5}, width: 370, height: 180, background: '#ddd' }}>Part</div>`,
  );
  await add(
    engine,
    'Full',
    `<div style={{ position: 'relative', height: 600 }}>${full.join('')}</div>`,
  );
  await zoomTo(canvas, 'Full');
  await page.keyboard.press('i');
  await page.getByRole('button', { name: 'Button', exact: true }).click();
  const high = () =>
    (engine.manifest().artboards as { name: string; height: number }[]).find(
      (a) => a.name === 'Full',
    )!.height;
  await expect.poll(high).toBeGreaterThan(620);
  await expect(page.getByText(/^Full is now \d+ pixels high/)).toBeVisible();
  await expect
    .poll(() => /top: (\d+),?\s*\}\}[^]*>\s*Button/.exec(engine.source('full'))?.[1])
    .toBeTruthy();
  await page.keyboard.press('Control+z');
  await expect.poll(high).toBe(600);
  expect(engine.source('full')).not.toContain('<Button');
});

test('a poster stays one when it is pasted, and so do its variants when they are presented', async ({
  engine,
  canvas,
  page,
}) => {
  await page.context().grantPermissions(['clipboard-read', 'clipboard-write']);
  const size = { width: 834, height: 1112 };
  await add(engine, 'Fair', '<Text>Saturday</Text>', { kind: 'visual', ...size });
  await add(engine, 'Fair, blue', '<Text>Sunday</Text>', {
    ...{ kind: 'variant', of: 'fair', x: 4000 },
    ...size,
  });
  type Board = { name: string; kind?: string };
  const boards = () => Object.values(engine.manifest().artboards as Record<string, Board>);
  await zoomTo(canvas, 'Fair');
  await page.keyboard.press('Control+c');
  await page.keyboard.press('Control+v');
  await expect.poll(() => boards().map((a) => a.name)).toContain('Fair copy');
  expect(boards().find((a) => a.name === 'Fair copy')!.kind).toBe('visual');

  for (const name of ['Fair copy', 'Fair, blue']) {
    await canvas.layers.getByRole('treeitem', { name }).first().click();
    await page.keyboard.press('Control+Shift+Enter');
    const device = page.locator('.dz-device');
    await expect(device, name).toHaveAttribute('data-device', 'none');
    // The browser takes the Escape that leaves the full screen for itself.
    await page.evaluate(() => document.exitFullscreen().catch(() => {}));
    await page.keyboard.press('Escape');
    await expect(device).toHaveCount(0);
  }
});

test('the button to present has all its corners', async ({ canvas, page }) => {
  await expect(canvas.label('Inbox')).toBeVisible();
  const present = page.getByRole('button', { name: 'Present', exact: true });
  const corners = await present.evaluate((e) => getComputedStyle(e).borderRadius);
  expect(corners).toMatch(/^[1-9]\d*px$/);
});

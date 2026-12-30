import type { Page } from '@playwright/test';
import type * as Y from 'yjs';
import { expect, test, type Canvas } from './canvas';

const MOD = 'ControlOrMeta';
/** Where a box is in the code, by the start of its style. */
const at = (left: number, top: number) => `left: ${left}, top: ${top}`;

test.beforeEach(async ({ page }) => {
  await page.context().grantPermissions(['clipboard-read', 'clipboard-write']);
});

test('a copy goes beside its original, and undo takes it back', async ({ canvas, page }) => {
  await canvas.open();
  await canvas.click('Launch poster', 100, 300);
  await page.keyboard.press(`${MOD}+c`);
  await page.keyboard.press(`${MOD}+v`);
  await canvas.writes('poster', at(64, 256));
  await expect(canvas.picked).toHaveCount(1);
  await page.keyboard.press(`${MOD}+v`);
  await canvas.writes('poster', at(80, 272));
  await page.keyboard.press(`${MOD}+z`);
  await page.keyboard.press(`${MOD}+z`);
  await expect.poll(() => canvas.source('poster')).not.toContain(at(64, 256));
});

test('what is cut goes into another artboard, with what it imports', async ({ canvas, page }) => {
  await canvas.open();
  const phone = canvas.frame('Inbox, phone');
  await phone.getByText('Leon Fischer').waitFor();
  await canvas.layers.getByText('Inbox, phone', { exact: true }).click();
  await canvas.layers.getByText('Inbox, phone', { exact: true }).press('ArrowRight');
  await canvas.layers.getByText('See all').click();
  await page.keyboard.press(`${MOD}+x`);
  await expect.poll(() => canvas.source('inbox-phone')).not.toContain('See all');
  await canvas.layers.getByText('Launch poster', { exact: true }).click();
  await page.keyboard.press(`${MOD}+v`);
  await canvas.writes('poster', "import { Button } from '@kit'");
  await canvas.writes('poster', /<Button [^>]*position: 'absolute'[^>]*> ?See all/);
  await expect(canvas.frame('Launch poster').getByText('See all')).toBeVisible();
});

test('what depends on the code around it says so', async ({ canvas, page }) => {
  await canvas.open();
  await canvas.layers.getByText('Inbox', { exact: true }).click();
  await canvas.layers.getByText('Inbox', { exact: true }).press('ArrowRight');
  await canvas.layers.getByRole('treeitem', { name: 'Stack' }).nth(1).click();
  await page.keyboard.press(`${MOD}+c`);
  await canvas.layers.getByText('Launch poster', { exact: true }).click();
  const before = canvas.source('poster');
  await page.keyboard.press(`${MOD}+v`);
  await expect(page.getByText(/gets its content from the artboard it is on/)).toBeVisible();
  expect(canvas.source('poster')).toBe(before);
});

test('words from elsewhere come in clean', async ({ canvas, page }) => {
  await canvas.open();
  await page.evaluate(() =>
    navigator.clipboard.writeText(
      'Bring\u00a0a "coat"  \r\n\r\n\r\n\r\n{and} a hat می\u200cخواهم\u200b\r\n',
    ),
  );
  await canvas.click('Launch poster', 600, 420);
  await page.keyboard.press(`${MOD}+v`);
  const words = canvas.frame('Launch poster').getByText('Bring a');
  await expect(words).toHaveText('Bring a "coat"\n\n{and} a hat می\u200cخواهم');
  await expect(canvas.picked).toHaveCount(1);
});

test('the menu copies and pastes at the place of the click', async ({ canvas, page }) => {
  await canvas.open();
  const item = (name: string) => page.getByRole('menuitem', { name });
  const right = async (x: number, y: number) => {
    const p = await canvas.at('Launch poster', x, y);
    await page.mouse.click(...p, { button: 'right' });
  };
  await right(100, 300);
  await expect(page.getByRole('menuitem').first()).toHaveText(/^Cut/);
  await item('Copy').click();
  await right(500, 60);
  await item('Paste here').click();
  await canvas.writes('poster', /left: (43[89]|44[0-2]), top: (-?[0-2]),/);
});

test('an artboard is copied, and goes after its original', async ({ canvas, page }) => {
  await canvas.open();
  await canvas.label('Launch poster').click();
  await page.keyboard.press(`${MOD}+c`);
  await page.keyboard.press(`${MOD}+v`);
  await expect(canvas.label('Launch poster copy')).toBeVisible();
  expect(canvas.source('poster-2')).toBe(canvas.source('poster'));
  await page.keyboard.press(`${MOD}+x`);
  await expect(canvas.label('Launch poster copy')).toHaveCount(0);
  await page.keyboard.press(`${MOD}+v`);
  await expect(canvas.label('Launch poster copy')).toBeVisible();
  // Another has a name of its own.
  await canvas.label('Launch poster').first().click();
  await page.keyboard.press(`${MOD}+d`);
  await expect(canvas.label('Launch poster copy 2')).toBeVisible();
});

test('something drawn over a title goes behind it, and back', async ({ canvas, page }) => {
  await canvas.open();
  // The title stands in the flow, so it is under whatever is drawn on it.
  await canvas.label('Inbox').click();
  await page.keyboard.press('r');
  await canvas.drag('Inbox', [30, 20], [330, 90]);
  await canvas.writes('inbox', 'borderRadius');
  const title = canvas.frame('Inbox').locator('h1');
  const seen = () =>
    title.evaluate((el) => {
      const r = el.getBoundingClientRect();
      return document.elementFromPoint(r.x + 5, r.y + r.height / 2) === el;
    });
  expect(await seen()).toBe(false);
  await page.keyboard.press(`${MOD}+Alt+[`);
  await canvas.writes('inbox', 'zIndex: -1');
  await expect.poll(seen).toBe(true);
  // A press there picks the title now.
  await page.keyboard.press('Escape');
  await canvas.click('Inbox', 60, 50);
  await expect(canvas.bar.getByRole('button', { name: 'Edit the words' })).toBeVisible();
  await canvas.layers.getByText('Rectangle').click();
  await page.keyboard.press(`${MOD}+]`);
  await expect.poll(seen).toBe(false);
  expect(canvas.source('inbox')).not.toContain('zIndex');
});

test('a group is picked and dragged as one, and a double click goes in', async ({
  canvas,
  page,
}) => {
  await canvas.open();
  await canvas.click('Launch poster', 100, 300);
  await canvas.click('Launch poster', 260, 290, ['Shift']);
  await page.keyboard.press(`${MOD}+g`);
  await canvas.writes('poster', 'left: 48, top: 240, width: 272');
  await page.keyboard.press('Escape');
  await canvas.drag('Launch poster', [100, 300], [100, 400]);
  await canvas.writes('poster', 'left: 48, top: 340, width: 272');
  const box = async () => Math.round((await canvas.picked.boundingBox())!.width);
  const whole = await box();
  const [x, y] = await canvas.at('Launch poster', 100, 400);
  await page.mouse.dblclick(x, y);
  await expect.poll(box).toBeLessThan(whole);
  // Inside now: the one beside it is a press away, and Escape goes back out.
  await canvas.click('Launch poster', 260, 390);
  expect(await box()).toBeLessThan(whole);
  await page.keyboard.press('Escape');
  await expect.poll(box).toBe(whole);
});

test('layers are dragged to another place, and undo brings them back', async ({ canvas, page }) => {
  await canvas.open();
  await canvas.layers.getByText('Launch poster', { exact: true }).click();
  await canvas.layers.getByText('Launch poster', { exact: true }).press('ArrowRight');
  const row = (name: string) => canvas.layers.getByRole('treeitem', { name }).first();
  const from = (await row('One inbox for every').boundingBox())!;
  const to = (await row('Requests, sorted').boundingBox())!;
  await page.mouse.move(from.x + 60, from.y + 14);
  await page.mouse.down();
  await page.mouse.move(to.x + 60, to.y + 20, { steps: 3 });
  await page.mouse.move(to.x + 60, to.y + 3);
  await expect(row('Requests, sorted')).toHaveAttribute('data-drop', 'before');
  await page.mouse.up();
  await canvas.writes('poster', /One inbox.*Requests, sorted/);
  await expect(canvas.picked).toHaveCount(0);
  await page.keyboard.press(`${MOD}+z`);
  await canvas.writes('poster', /Requests, sorted.*One inbox/);
});

test('layers and artboards move by keys, and the keyboard stays with them', async ({
  canvas,
  page,
}) => {
  await canvas.open();
  const row = (name: string) => canvas.layers.getByRole('treeitem', { name }).first();
  await row('Launch poster').focus();
  await page.keyboard.press('ArrowRight');
  await row('Requests, sorted').focus();
  await page.keyboard.press('Alt+ArrowDown');
  await canvas.writes('poster', /One inbox.*Requests, sorted/);
  await expect(row('Requests, sorted')).toBeFocused();

  const names = () => canvas.layers.locator('[aria-level="1"]').allInnerTexts();
  const before = await names();
  await row('Launch poster').focus();
  await page.keyboard.press('Alt+ArrowUp');
  await expect.poll(names).not.toEqual(before);
  await expect(row('Launch poster')).toBeFocused();
});

test('artboards in another order still show what is on them', async ({ canvas, page }) => {
  await canvas.open();
  const row = (name: string) => canvas.layers.getByRole('treeitem', { name }).first();
  const shown = async () => {
    await expect(canvas.frame('Launch poster').locator('h1')).toBeVisible();
    await expect(canvas.frame('Inbox, phone').getByText('Leon Fischer')).toBeVisible();
    await expect(canvas.frame('Inbox').getByText('Leon Fischer')).toBeVisible();
  };
  await shown();
  const names = () => canvas.layers.locator('[aria-level="1"]').allInnerTexts();
  const before = await names();
  // What is marked in a page goes when it loads again.
  const frames = page.locator('iframe[title]');
  const count = await frames.count();
  for (let i = 0; i < count; i++)
    await frames
      .nth(i)
      .contentFrame()
      .locator('body')
      .evaluate((body) => body.setAttribute('data-same', ''));
  const same = async () => {
    for (let i = 0; i < count; i++)
      await expect(frames.nth(i).contentFrame().locator('body')).toHaveAttribute('data-same');
  };
  await row('Launch poster').focus();
  await page.keyboard.press('Alt+ArrowUp');
  await expect.poll(names).not.toEqual(before);
  await shown();
  await same();
  await page.keyboard.press(`${MOD}+z`);
  await expect.poll(names).toEqual(before);
  await shown();
  await same();
});

test('a line of text stays one line at the edge and in a group', async ({ canvas, page }) => {
  await canvas.open();
  const poster = canvas.frame('Launch poster');
  await poster.locator('h1').waitFor();
  await page.keyboard.press('t');
  await page.mouse.click(...(await canvas.at('Launch poster', 60, 420)));
  await page.keyboard.type('A quiet line of seven short words');
  await page.keyboard.press('Escape');
  const text = poster.getByText('A quiet line of seven short words');
  const size = () =>
    text.evaluate((el) => (el instanceof HTMLElement ? [el.offsetWidth, el.offsetHeight] : []));
  await canvas.writes('poster', /A quiet line of seven short words/);
  const was = await size();
  // Its right edge is the right edge of the group.
  await canvas.click('Launch poster', 100, 418);
  await canvas.click('Launch poster', 100, 270, ['Shift']);
  await expect(canvas.picked).toHaveCount(2);
  await page.keyboard.press(`${MOD}+g`);
  await expect(canvas.picked).toHaveCount(1);
  await canvas.writes('poster', /max-content/);
  await expect.poll(size).toEqual(was);
  await page.keyboard.press(`${MOD}+z`);
  await expect.poll(() => canvas.source('poster')).not.toContain('max-content');
  await page.keyboard.press('Escape');

  // Where there is room it needs none, and goes on breaking at the edge when it gets longer.
  await canvas.click('Launch poster', 100, 418);
  await page.keyboard.press('ArrowRight');
  await canvas.writes('poster', /left: 61, top: 406/);
  expect(canvas.source('poster')).not.toContain('max-content');
  await page.keyboard.press('Escape');

  const [x, y] = await canvas.at('Launch poster', 100, 418);
  const [to] = await canvas.at('Launch poster', 560, 418);
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(to, y, { steps: 6 });
  expect(await size()).toEqual(was);
  await page.mouse.up();
  await canvas.writes('poster', /max-content/);
  await expect.poll(size).toEqual(was);
  // In the panel its width is a number, as for everything else.
  await expect(page.getByRole('textbox', { name: 'Width' })).toHaveAttribute(
    'placeholder',
    String(was[0]),
  );
});

test('the layers add an artboard after the open one', async ({ canvas, page }) => {
  await canvas.open();
  await canvas.label('Inbox').click();
  await page.getByRole('button', { name: 'Add an artboard' }).click();
  await expect(canvas.label('Artboard')).toBeVisible();
  const names = canvas.layers.locator('[aria-level="1"] .dz-layer-name');
  await expect(names.nth(1)).toHaveText('Artboard');
});

/** Give an artboard other code, as Claude would. */
function rewrite(canvas: Canvas, id: string, inside: string, imports = '') {
  const text = canvas.studio.doc.getMap('sources').get(id) as Y.Text;
  canvas.studio.doc.transact(() => {
    text.delete(0, text.length);
    text.insert(0, `${imports}export default function Made() {\n  return (\n${inside}\n  );\n}\n`);
  });
}
/** Paste what another design would have put in the clipboard. */
const pasteOwn = (page: Page, own: unknown) =>
  page.evaluate((held) => {
    const box = document.createElement('div');
    box.setAttribute('data-design-canvas', JSON.stringify(held));
    box.append('Copied');
    const data = new DataTransfer();
    data.setData('text/html', box.outerHTML);
    data.setData('text/plain', 'Copied');
    document.dispatchEvent(new ClipboardEvent('paste', { clipboardData: data, bubbles: true }));
  }, own);

test('a paste from the layers goes beside the layer, whatever is elsewhere', async ({
  canvas,
  page,
}) => {
  await canvas.open();
  await canvas.click('Launch poster', 100, 300);
  await page.keyboard.press(`${MOD}+c`);
  const before = canvas.source('inbox');
  await canvas.layers.getByText('Launch poster', { exact: true }).click({ button: 'right' });
  await page.getByRole('menuitem', { name: /^Paste/ }).click();
  await canvas.writes('poster', at(64, 256));
  expect(canvas.source('inbox')).toBe(before);
});

test('a layer that was let go of elsewhere is not dragged', async ({ canvas, page }) => {
  await canvas.open();
  const names = () => canvas.layers.locator('[aria-level="1"]').allInnerTexts();
  const before = await names();
  const row = canvas.layers.getByRole('treeitem', { name: 'Inbox, phone' });
  const box = (await row.boundingBox())!;
  await page.mouse.move(box.x + box.width - 1, box.y + 14);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width + 200, box.y + 14);
  await page.mouse.up();
  await page.mouse.move(box.x + 60, box.y - 20, { steps: 4 });
  await expect(canvas.layers).not.toHaveAttribute('data-dragging');
  await page.mouse.down();
  await page.mouse.up();
  expect(await names()).toEqual(before);
});

test('what is as wide as its artboard stays so when it is copied', async ({ canvas, page }) => {
  await canvas.open();
  rewrite(
    canvas,
    'poster',
    `<div style={{ position: 'relative', height: '100%' }}>
      <div style={{ position: 'absolute', inset: 0, background: 'var(--color-accent-soft)' }} />
      <p style={{ position: 'absolute', left: 0, right: 0, bottom: 0, margin: 0 }}>Banner</p>
    </div>`,
  );
  await canvas.frame('Launch poster').getByText('Banner').waitFor();
  await canvas.click('Launch poster', 20, 470);
  await page.keyboard.press(`${MOD}+c`);
  await page.keyboard.press(`${MOD}+v`);
  await canvas.writes('poster', /left: 16, margin: 0, top: \d+, width: 640 \}\}> ?Banner/);
  await canvas.click('Launch poster', 20, 20);
  await page.keyboard.press(`${MOD}+c`);
  await page.keyboard.press(`${MOD}+v`);
  await canvas.writes(
    'poster',
    /<div style=\{\{ [^}]*left: 16, top: 16, width: 640, height: 480 \}\}/,
  );
});

test('elements of another design bring the files they show, and no others', async ({
  canvas,
  page,
}) => {
  await canvas.open();
  const asked: string[] = [];
  // The first is here already as another picture, so it gets the name that the second has there.
  await page.route('**/api/design/asset?**', (route) => {
    const url = new URL(route.request().url());
    if (route.request().method() === 'GET') {
      if (url.searchParams.get('design') !== 'designs/other') return route.continue();
      asked.push(url.searchParams.get('src')!);
      return route.fulfill({ contentType: 'image/png', body: 'x' });
    }
    const name = url.searchParams.get('name') === 'lunch.jpg' ? 'lunch-2.jpg' : 'lunch-3.jpg';
    return route.fulfill({ json: { src: `assets/${name}`, kind: 'image', width: 1, height: 1 } });
  });
  const source = `import a from '../assets/lunch.jpg';
import b from '../assets/lunch-2.jpg';
import big from '../assets/big.mp4';

export default function Other() {
  return (
    <div>
      <img src={a} alt="A" />
      <img src={b} alt="B" />
      <video src={big} />
    </div>
  );
}
`;
  const box = { x: 0, y: 0, w: 40, h: 40 };
  const element = (id: string) => ({ id, free: false, box, at: { x: 0, y: 0 } });
  const elements = [element('n0.0'), element('n0.1')];
  await canvas.label('Launch poster').click();
  await pasteOwn(page, { design: 'designs/other', artboard: 'team', source, elements });
  await canvas.writes('poster', "import a from '../assets/lunch-2.jpg'");
  await canvas.writes('poster', "import b from '../assets/lunch-3.jpg'");
  expect(asked.sort()).toEqual(['assets/lunch-2.jpg', 'assets/lunch.jpg']);
  expect(canvas.source('poster')).not.toContain('big');
});

test('variants that come along belong to the copy of their artboard', async ({ canvas, page }) => {
  await canvas.open();
  const source = 'export default function Home() {\n  return <h1>Home</h1>;\n}\n';
  const board = { kind: 'screen', x: 0, y: 0, width: 200, height: 100 };
  const long = 'a'.repeat(64);
  await pasteOwn(page, {
    design: 'designs/other',
    artboards: [
      { board: { ...board, id: 'inbox', name: 'Home' }, source, tweaks: {} },
      {
        board: { ...board, id: 'inbox-b', name: 'Home B', x: 300, kind: 'variant', of: 'inbox' },
        source,
        tweaks: {},
      },
      { board: { ...board, id: long, name: 'Long', x: 600 }, source, tweaks: {} },
    ],
  });
  await expect(canvas.label('Home B')).toBeVisible();
  expect(canvas.artboard('inbox-b')).toMatchObject({ of: 'inbox-2', kind: 'variant' });
  await pasteOwn(page, {
    design: 'designs/other',
    artboards: [{ board: { ...board, id: long, name: 'Long' }, source, tweaks: {} }],
  });
  await expect.poll(() => canvas.artboard(`${'a'.repeat(56)}-2`)).not.toBeNull();
});

test('a layer gets a name of its own, by the mouse, the key and the menu', async ({
  canvas,
  page,
}) => {
  const row = (name: string) => canvas.layers.getByRole('treeitem', { name });
  const field = canvas.layers.getByRole('textbox', { name: 'Layer name' });
  await canvas.layers.locator('[data-row="poster"] .dz-fold').click();
  const first = canvas.layers.locator('[data-row^="poster/"]').first();
  await first.dblclick();
  await expect(field).toBeFocused();
  await page.keyboard.type('Whole poster');
  await page.keyboard.press('Enter');
  await canvas.writes('poster', 'data-name="Whole poster"');
  await expect(row('Whole poster')).toBeFocused();

  await page.keyboard.press('F2');
  await page.keyboard.type('Never mind');
  await page.keyboard.press('Escape');
  await expect(row('Whole poster')).toBeFocused();
  await row('Whole poster').click({ button: 'right' });
  await page.getByRole('menuitem', { name: 'More' }).click();
  await page.getByRole('menuitem', { name: /^Rename/ }).click();
  await expect(field).toBeFocused();
  await expect(field).toHaveValue('Whole poster');
  // Nothing takes the name back.
  await field.fill('');
  await page.keyboard.press('Enter');
  await expect.poll(() => canvas.source('poster')).not.toContain('data-name');

  // Something new before it takes its place in the code, and not the name that is being typed.
  await row('Requests, sorted').click();
  await page.keyboard.press('F2');
  await expect(field).toBeFocused();
  await page.keyboard.type('Big ');
  const text = canvas.studio.doc.getMap('sources').get('poster') as Y.Text;
  canvas.studio.doc.transact(() => {
    text.insert(text.toString().indexOf('<h1'), '<h1>Before</h1>\n      ');
  });
  await expect(row('Before')).toBeVisible();
  await expect(field).toHaveValue('Big ');
  await page.keyboard.type('words');
  await page.keyboard.press('Enter');
  await canvas.writes('poster', /<h1>Before<\/h1>\s*<h1[^>]*data-name="Big words"/);

  // On the canvas the same key opens the layers.
  await canvas.click('Launch poster', 100, 60);
  await page.keyboard.press('Control+Shift+Backslash');
  await page.keyboard.press('F2');
  await expect(field).toBeFocused();
});

test('undo of a copy picks what was copied, and never the artboard', async ({ canvas, page }) => {
  await canvas.open();
  await canvas.click('Launch poster', 100, 300);
  const was = await canvas.picked.getAttribute('data-element');
  const before = canvas.source('poster');
  await page.keyboard.press(`${MOD}+d`);
  await expect.poll(() => canvas.source('poster')).not.toBe(before);
  await expect(canvas.picked).not.toHaveAttribute('data-element', was!);
  await page.keyboard.press(`${MOD}+z`);
  await expect.poll(() => canvas.source('poster')).toBe(before);
  await expect(canvas.picked).toHaveAttribute('data-element', was!);

  // After a paste nothing was picked on it before.
  await page.keyboard.press('Escape');
  await page.keyboard.press('Escape');
  await page.keyboard.press('Escape');
  await expect(canvas.picked).toHaveCount(0);
  await canvas.label('Launch poster').click();
  await page.keyboard.press('i');
  await page
    .getByRole('dialog', { name: 'Insert' })
    .getByRole('button', { name: 'Button', exact: true })
    .click();
  await expect(canvas.picked).toHaveCount(1);
  await page.keyboard.press(`${MOD}+z`);
  await expect.poll(() => canvas.source('poster')).toBe(before);
  await expect(canvas.picked).toHaveCount(0);
});

test('words that are still marked elsewhere are not what is copied from the canvas', async ({
  canvas,
  page,
}) => {
  await page.context().grantPermissions(['clipboard-read', 'clipboard-write']);
  await canvas.open();
  await canvas.properties.evaluate((el) => {
    const range = document.createRange();
    range.selectNodeContents(el);
    getSelection()!.removeAllRanges();
    getSelection()!.addRange(range);
  });
  await canvas.click('Launch poster', 100, 300);
  const many = () => canvas.source('poster').split('width: 120').length;
  const before = many();
  await page.keyboard.press(`${MOD}+c`);
  await page.keyboard.press(`${MOD}+v`);
  await expect.poll(many).toBe(before + 1);
});

test('Escape works before the canvas was pressed, and after a menu of the top bar', async ({
  canvas,
  page,
}) => {
  await expect(canvas.stage).toBeVisible();
  await canvas.open();
  await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
  await page.keyboard.press(`${MOD}+a`);
  const picked = page.locator(
    '.dz-label [aria-pressed="true"], .dz-label-name[aria-pressed="true"]',
  );
  await expect(picked.first()).toBeVisible();
  await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
  await page.keyboard.press('Escape');
  await expect(picked).toHaveCount(0);

  await page.keyboard.press('r');
  const tool = page.locator('.dz-dock [aria-pressed="true"], .dz-dock [aria-checked="true"]');
  const held = await tool.first().getAttribute('aria-label');
  await page.getByRole('button', { name: 'View', exact: true }).click();
  await expect(page.getByRole('menu')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('menu')).toHaveCount(0);
  await page.keyboard.press('Escape');
  await expect(tool.first()).not.toHaveAttribute('aria-label', held!);
});

test('the size menu of an artboard marks the size it has', async ({ canvas, page }) => {
  await canvas.label('Inbox, phone').click();
  await canvas.properties.getByRole('button', { name: /^(Phone|Common sizes)/ }).click();
  await page.getByRole('menuitemradio', { name: /^Phone/ }).click();
  await expect(page.getByRole('menu')).toHaveCount(0);
  await canvas.properties.getByRole('button', { name: /^Phone/ }).click();
  await expect(page.getByRole('menuitemradio', { name: /^Phone/ })).toBeChecked();
  await expect(page.getByRole('menuitemradio', { checked: true })).toHaveCount(1);
});

test('undo of a delete picks what came back', async ({ canvas, page }) => {
  await canvas.open();
  await canvas.click('Launch poster', 100, 300);
  await expect(canvas.picked).toHaveCount(1);
  await page.keyboard.press('Delete');
  await expect.poll(() => canvas.source('poster')).not.toContain('top: 240');
  await page.keyboard.press('Control+z');
  await canvas.writes('poster', 'top: 240');
  await expect(canvas.picked).toHaveCount(1);
  await page.keyboard.press('ArrowRight');
  await canvas.writes('poster', 'left: 49, top: 240');

  // Undo of something else that comes to the same code picks nothing.
  for (let i = 0; i < 3; i++) await page.keyboard.press('Escape');
  await expect(canvas.picked).toHaveCount(0);
  await page.keyboard.press('Control+z');
  await canvas.writes('poster', 'left: 48, top: 240');
  await expect(canvas.picked).toHaveCount(0);
});

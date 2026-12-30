// What a hand does without thinking: dragging what is picked, copying with Alt, deleting twice.
import type * as Y from 'yjs';
import { expect, test, type Canvas } from './canvas';

const CARD = `<div style={{ position: 'relative', height: '100%' }}>
      <div style={{ position: 'absolute', left: 40, top: 40, width: 300, height: 200 }}>
        <h2 style={{ margin: 0 }}>Cut by hand</h2>
        <p>Every sail</p>
      </div>
    </div>`;

async function card(canvas: Canvas) {
  const text = canvas.studio.doc.getMap('sources').get('poster') as Y.Text;
  canvas.studio.doc.transact(() => {
    text.delete(0, text.length);
    text.insert(0, `export default function Made() {\n  return (\n    ${CARD}\n  );\n}\n`);
  });
  await canvas.frame('Launch poster').getByText('Cut by hand').waitFor();
  await canvas.page.waitForTimeout(100);
}
const count = (canvas: Canvas, id: string, what: RegExp) => canvas.source(id).match(what)?.length;

test('what is picked is dragged by whatever is in it, and a double click goes inside', async ({
  canvas,
  page,
}) => {
  await card(canvas);
  await canvas.click('Launch poster', 300, 220);
  await expect(canvas.picked).toHaveAttribute('data-element', 'n0.0');
  await canvas.drag('Launch poster', [80, 55], [180, 155]);
  await canvas.writes('poster', 'left: 140, top: 140');
  await expect(canvas.picked).toHaveAttribute('data-element', 'n0.0');
  // A press keeps all of it, and a double click picks the title.
  await canvas.click('Launch poster', 180, 155);
  await expect(canvas.picked).toHaveAttribute('data-element', 'n0.0');
  await page.waitForTimeout(600);
  await page.mouse.dblclick(...(await canvas.at('Launch poster', 180, 155)));
  await expect(canvas.picked).toHaveAttribute('data-element', 'n0.0.0');
  // Now the title is what a drag is about.
  await canvas.drag('Launch poster', [180, 155], [180, 240]);
  await canvas.writes('poster', /Every sail.*Cut by hand/);
});

test('a double click on words in what is open opens them', async ({ canvas, page }) => {
  await card(canvas);
  // Inside the box, at its other words.
  await page.mouse.dblclick(...(await canvas.at('Launch poster', 80, 105)));
  await expect(canvas.picked).toHaveAttribute('data-element', 'n0.0.1');
  await page.waitForTimeout(600);
  await page.mouse.dblclick(...(await canvas.at('Launch poster', 80, 55)));
  await expect(canvas.frame('Launch poster').locator('h2')).toBeFocused();
});

test('a second Delete does nothing, and what is pasted goes back where it was', async ({
  canvas,
  page,
}) => {
  await canvas.click('Launch poster', 100, 300);
  await page.keyboard.press('Delete');
  await page.keyboard.press('Delete');
  await expect(canvas.frame('Launch poster').locator('div[style*="accent)"]')).toHaveCount(0);
  await page.keyboard.press('Delete');
  await expect(canvas.label('Launch poster')).toBeVisible();
  await expect(canvas.label('Launch poster')).toHaveAttribute('aria-pressed', 'false');
  // The canvas has the keyboard.
  expect(await page.evaluate(() => !!document.activeElement?.closest('#dz-stage'))).toBe(true);
  // What comes back is drawn so late that the person has cut something elsewhere by then.
  let drawn = () => {};
  const late = new Promise<void>((resolve) => (drawn = resolve));
  await page.route('**/api/design/compile*', async (route) => {
    if (!route.request().postData()?.includes('poster')) return route.continue();
    await late;
    await route.continue();
  });
  await page.keyboard.press('Control+z');
  await canvas.writes('poster', 'left: 48, top: 240');

  await canvas.click('Inbox, phone', 187, 300);
  await page.context().grantPermissions(['clipboard-read', 'clipboard-write']);
  await page.keyboard.press('Control+x');
  await expect.poll(() => canvas.source('inbox-phone')).not.toContain('See all');
  drawn();
  await expect(canvas.frame('Launch poster').locator('div[style*="accent)"]')).toHaveCount(1);
  await page.keyboard.press('Control+v');
  await canvas.writes('inbox-phone', 'See all');

  // The keyboard stays on the canvas after an artboard is gone too.
  await canvas.label('Launch poster').click();
  await page.keyboard.press('Delete');
  await expect(canvas.label('Launch poster')).toHaveCount(0);
  await page.keyboard.press('Delete');
  await expect(canvas.label('Inbox, phone')).toBeVisible();
  expect(await page.evaluate(() => document.activeElement?.id)).toBe('dz-stage');
});

test('Alt drags a copy, and the original stays where it is', async ({ canvas, page }) => {
  const frame = canvas.frame('Launch poster');
  const boxes = frame.locator('div[style*="accent)"]');
  await page.keyboard.down('Alt');
  await canvas.drag('Launch poster', [100, 300], [160, 400], true);
  await expect(boxes).toHaveCount(2);
  // The key counts as it is, also while the pointer rests.
  await page.keyboard.up('Alt');
  await expect(boxes).toHaveCount(1);
  await page.keyboard.down('Alt');
  await expect(boxes).toHaveCount(2);
  await page.mouse.up();
  await page.keyboard.up('Alt');
  await canvas.writes('poster', /left: 48, top: 240.*left: 1\d\d, top: 3\d\d/);
  await expect(canvas.picked).toHaveAttribute('data-element', 'n0.3');
  await expect(boxes).toHaveCount(2);
  await page.keyboard.press('Control+z');
  await expect(boxes).toHaveCount(1);
  expect(canvas.source('poster')).toContain('left: 48, top: 240');
});

test('duplicating goes on at the distance of the last copy', async ({ canvas, page }) => {
  await page.keyboard.down('Alt');
  await canvas.drag('Launch poster', [100, 300], [160, 340]);
  await page.keyboard.up('Alt');
  const boxes = canvas.frame('Launch poster').locator('div[style*="accent)"]');
  await expect(boxes).toHaveCount(2);
  await expect(canvas.picked).toHaveAttribute('data-element', 'n0.3');
  await page.keyboard.press('Control+d');
  await expect(boxes).toHaveCount(3);
  const lefts = () =>
    boxes.evaluateAll((all) => all.map((e) => parseInt((e as HTMLElement).style.left)));
  const [a, b, c] = (await lefts()).sort((a, b) => a - b) as [number, number, number];
  expect(b - a).toBeGreaterThan(30);
  expect(c - b).toBe(b - a);
});

test('Escape gives up a copy that is dragged', async ({ canvas, page }) => {
  const before = canvas.source('poster');
  await page.keyboard.down('Alt');
  await canvas.drag('Launch poster', [100, 300], [160, 400], true);
  await page.keyboard.up('Alt');
  await page.keyboard.down('Alt');
  await page.keyboard.press('Escape');
  await page.keyboard.up('Alt');
  await page.mouse.up();
  await expect(canvas.frame('Launch poster').locator('div[style*="accent)"]')).toHaveCount(1);
  expect(canvas.source('poster')).toBe(before);
});

test('Alt copies in the flow, where the line shows', async ({ canvas, page }) => {
  const buttons = canvas.frame('Inbox, phone').getByText('See all');
  const was = (await buttons.first().boundingBox())!;
  await page.keyboard.down('Alt');
  await canvas.drag('Inbox, phone', [187, 300], [187, 60], true);
  await expect(buttons).toHaveCount(2);
  // What stays has not moved.
  const stays = (await buttons.first().boundingBox())!;
  expect(Math.abs(stays.y - was.y)).toBeLessThan(1);
  await page.mouse.up();
  await page.keyboard.up('Alt');
  await canvas.writes('inbox-phone', /See all.*Maya Okafor.*See all/);
  expect(count(canvas, 'inbox-phone', /See all/g)).toBe(2);
});

test('Alt drags a copy of an artboard', async ({ canvas, page }) => {
  const box = (await canvas.label('Launch poster').boundingBox())!;
  await page.keyboard.down('Alt');
  await page.mouse.move(box.x + 10, box.y + 6);
  await page.mouse.down();
  await page.mouse.move(box.x + 420, box.y + 6, { steps: 4 });
  await expect(page.locator('[data-copy]')).toHaveCount(1);
  await page.mouse.up();
  await page.keyboard.up('Alt');
  await expect(canvas.label('Launch poster copy')).toHaveAttribute('aria-pressed', 'true');
  expect(canvas.artboard('poster')).toMatchObject({ x: 0, y: 740 });
  expect(canvas.artboard('poster-2')!.x).toBeGreaterThan(640);
});

test('Alt without a drag shows distances', async ({ canvas, page }) => {
  await canvas.click('Launch poster', 100, 300);
  await page.keyboard.down('Alt');
  await expect(page.locator('.dz-guide[data-kind="gap"]').first()).toBeVisible();
  await page.keyboard.up('Alt');
});

test('the heading of the layers stays when the list is scrolled', async ({ canvas, page }) => {
  await page.setViewportSize({ width: 1280, height: 420 });
  await canvas.layers.getByRole('treeitem', { name: 'Launch poster' }).focus();
  await page.keyboard.press('ArrowRight');
  await canvas.layers.getByRole('treeitem', { name: 'Inbox, phone' }).focus();
  await page.keyboard.press('ArrowRight');
  const list = page.getByRole('navigation', { name: 'Layers' });
  await list.evaluate((el) => el.scrollTo(0, el.scrollHeight));
  expect(await list.evaluate((el) => el.scrollTop)).toBeGreaterThan(0);
  const add = page.getByRole('button', { name: 'Add an artboard' });
  const head = (await add.boundingBox())!;
  expect(head.y).toBeGreaterThan((await list.boundingBox())!.y);
  // A row that the keyboard goes to is not under it.
  await page.keyboard.press('Home');
  await expect(canvas.layers.getByRole('treeitem').first()).toBeFocused();
  const first = (await canvas.layers.getByRole('treeitem').first().boundingBox())!;
  expect(first.y).toBeGreaterThanOrEqual(head.y + head.height - 2);
  await add.click();
  await expect(canvas.label('Artboard')).toBeVisible();
});

test('every choice in the menu of an artboard has an icon', async ({ canvas, page }) => {
  await canvas.label('Launch poster').click({ button: 'right' });
  const all = page.getByRole('menuitem');
  await expect(all.first()).toBeVisible();
  const bare = await all.evaluateAll((els) =>
    els.filter((el) => !el.querySelector('.dc-menu-icon svg')).map((el) => el.textContent),
  );
  expect(bare).toEqual([]);
  expect(await all.count()).toBeLessThanOrEqual(15);
});

test('a copy does not stick to what is dragged, and a slip makes none', async ({
  canvas,
  page,
}) => {
  const [x, y] = await canvas.at('Launch poster', 100, 300);
  const box = canvas.frame('Launch poster').locator('div[style*="accent)"]');
  await page.keyboard.down('Alt');
  await page.mouse.move(x, y);
  await page.mouse.down();
  // Slowly, so that the frame says where it is in between. Away from the lines of the other things.
  let last = 0;
  for (let i = 1; i <= 20; i++) {
    await page.mouse.move(x, y + 30 + i);
    await page.waitForTimeout(30);
    const now = (await box.nth(1).boundingBox())!.y;
    expect(now).toBeGreaterThanOrEqual(last);
    last = now;
  }
  // It is where the pointer is, but for lining up, in the artboard's own pixels.
  const zoom =
    (await canvas.at('Launch poster', 0, 100))[1] - (await canvas.at('Launch poster', 0, 0))[1];
  const top = await box.nth(1).evaluate((el) => parseFloat((el as HTMLElement).style.top));
  expect(Math.abs(top - 240 - (50 * 100) / zoom)).toBeLessThan(12);
  await page.keyboard.press('Escape');
  await page.mouse.up();

  const label = (await canvas.label('Launch poster').boundingBox())!;
  await page.mouse.move(label.x + 10, label.y + 6);
  await page.mouse.down();
  await page.mouse.move(label.x + 10, label.y + 10);
  await page.mouse.up();
  await page.keyboard.up('Alt');
  await page.waitForTimeout(200);
  await expect(canvas.label('Launch poster copy')).toHaveCount(0);
});

test('what is added after a delete goes on that artboard, until something else is selected', async ({
  canvas,
  page,
}) => {
  await page.context().grantPermissions(['clipboard-read', 'clipboard-write']);
  await page.evaluate(() => navigator.clipboard.writeText('Pasted'));
  await canvas.click('Launch poster', 100, 300);
  await page.keyboard.press('Delete');
  await expect(canvas.frame('Launch poster').locator('div[style*="accent)"]')).toHaveCount(0);
  await page.keyboard.press('r');
  await page.keyboard.press('Enter');
  await expect(canvas.picked).toHaveCount(1);
  await expect(canvas.label('Launch poster')).toHaveAttribute('aria-pressed', 'true');

  await page.keyboard.press('Delete');
  await expect(canvas.picked).toHaveCount(0);
  const before = canvas.source('poster');
  // Escape, and nothing is open any more: the paste goes to the middle of the window.
  await page.keyboard.press('Escape');
  await page.keyboard.press('Control+v');
  await expect(
    canvas.picked.or(page.getByText('Pick the artboard to paste into first.')),
  ).toBeVisible();
  expect(canvas.source('poster')).not.toContain('Pasted');
  expect(before).not.toContain('Pasted');

  await canvas.click('Inbox, phone', 187, 300);
  await page.keyboard.press('Delete');
  await expect.poll(() => canvas.source('inbox-phone')).not.toContain('See all');
  await page.getByRole('button', { name: 'Add an artboard' }).click();
  await expect(canvas.label('Artboard')).toBeVisible();
  expect(canvas.artboard('artboard')).toMatchObject({ width: 375, height: 640 });
});

test('the bars are gray while words are typed, but for the mark of the AI', async ({
  canvas,
  page,
}) => {
  const [x, y] = await canvas.at('Launch poster', 100, 70);
  await page.mouse.dblclick(x, y);
  await expect(canvas.frame('Launch poster').locator('[contenteditable]')).toBeFocused();
  const filter = (at: string) => page.locator(at).evaluate((el) => getComputedStyle(el).filter);
  await expect.poll(() => filter('.dz-title')).toBe('grayscale(1)');
  expect(await filter('.dc-topbar-actions')).toBe('none');
});

test('a press while typing goes to what is under it, and drags it', async ({ canvas, page }) => {
  const [x, y] = await canvas.at('Launch poster', 100, 70);
  const typing = canvas.frame('Launch poster').locator('[contenteditable]');
  await page.mouse.dblclick(x, y);
  await expect(typing).toBeFocused();
  await page.keyboard.press('End');
  await page.keyboard.type(' well');
  // A press in the words only moves the cursor.
  await canvas.click('Launch poster', 60, 70);
  await expect(typing).toBeFocused();
  await canvas.click('Launch poster', 100, 300);
  await expect(typing).toHaveCount(0);
  await expect(canvas.picked).toHaveAttribute('data-element', 'n0.2');
  await canvas.writes('poster', 'Requests, sorted well');

  // The keyboard is the canvas's.
  await page.keyboard.press('ArrowRight');
  await canvas.writes('poster', 'left: 49, top: 240');

  await page.mouse.dblclick(x, y);
  await expect(typing).toBeFocused();
  await page.keyboard.press('End');
  await page.keyboard.type(' now');
  await canvas.drag('Launch poster', [260, 290], [260, 390], true);
  // The words are written meanwhile, and what is dragged stays at the pointer.
  await canvas.writes('poster', 'sorted well now');
  const text = canvas.studio.doc.getMap('sources').get('poster') as Y.Text;
  const at = text.toString().indexOf('One inbox');
  canvas.studio.doc.transact(() => {
    text.delete(at, 3);
    text.insert(at, 'An');
  });
  await expect(canvas.frame('Launch poster').getByText('An inbox for')).toBeVisible();
  await page.waitForTimeout(200);
  const box = canvas.frame('Launch poster').locator('div > div').nth(2);
  const top = () => box.evaluate((el) => parseFloat(getComputedStyle(el).top));
  expect(Math.abs((await top()) - 348)).toBeLessThan(12);
  await page.mouse.up();
  await canvas.writes('poster', /left: 200, top: 3[45]\d/);
  await expect(canvas.picked).toHaveAttribute('data-element', 'n0.3');

  // An empty part of the artboard ends it too, and picks the artboard.
  await page.mouse.dblclick(x, y);
  await expect(typing).toBeFocused();
  await canvas.click('Launch poster', 600, 440);
  await expect(typing).toHaveCount(0);
  await expect(canvas.picked).toHaveCount(0);
  await expect(canvas.label('Launch poster')).toHaveAttribute('aria-pressed', 'true');
});

test('several things get another size together, and undo is one step', async ({ canvas, page }) => {
  await canvas.click('Launch poster', 100, 300);
  await canvas.click('Launch poster', 480, 300, ['Shift']);
  await expect(canvas.picked).toHaveCount(2);
  const before = canvas.source('poster');
  // From 492 by 120 to twice that, each way from the corner that stays.
  const handle = page.locator('[data-handle="nw"]');
  const from = (await handle.boundingBox())!;
  const [ax, ay] = [from.x + from.width / 2, from.y + from.height / 2];
  const [zx] = await canvas.at('Launch poster', 100, 0);
  const [ox] = await canvas.at('Launch poster', 0, 0);
  const zoom = (zx - ox) / 100;
  await page.keyboard.down('Control');
  await page.mouse.move(ax, ay);
  await page.mouse.down();
  await page.mouse.move(ax - 20 * zoom, ay - 60 * zoom, { steps: 4 });
  await page.mouse.move(ax - 24 * zoom, ay - 120 * zoom, { steps: 4 });
  await page.mouse.up();
  await page.keyboard.up('Control');
  await canvas.writes(
    'poster',
    /left: 2[345], top: 1(19|20|21), width: 12[567], height: 2(39|40|41)/,
  );
  await canvas.writes(
    'poster',
    /left: 41[3-7], top: 1(59|60|61), width: 12[567], height: (199|200|201)/,
  );
  await expect(canvas.picked).toHaveCount(2);
  await page.keyboard.press('Control+z');
  await expect.poll(() => canvas.source('poster')).toBe(before);
});

test('the bar says when several things have not the same color', async ({ canvas }) => {
  await canvas.click('Launch poster', 100, 300);
  await canvas.click('Launch poster', 480, 300, ['Shift']);
  const fill = canvas.bar.getByRole('button', { name: 'Fill: Mixed' });
  await expect(fill).toBeVisible();
  await expect(fill.locator('.dz-swatch')).toHaveCSS(
    'background-image',
    /linear-gradient\(90deg, (.+) 0%, \1 50%, (?!\1)(.+) 50%, \2 100%\)/,
  );
  if (process.env.SHOTS) await canvas.page.screenshot({ path: '/tmp/mixed.png' });
});

test('no menu of what is picked is long', async ({ canvas, page }) => {
  const choices = async () => {
    const all = await page.getByRole('menu').getByRole('menuitem').allTextContents();
    expect(all.length).toBeGreaterThan(5);
    expect(all.length, all.join(', ')).toBeLessThanOrEqual(12);
    await page.keyboard.press('Escape');
    await expect(page.getByRole('menu')).toHaveCount(0);
  };
  const right = async (x: number, y: number) =>
    page.mouse.click(...(await canvas.at('Launch poster', x, y)), { button: 'right' });
  canvas.link('inbox', 'poster');
  await right(100, 70);
  await choices();
  await right(100, 300);
  await choices();
  await canvas.click('Launch poster', 480, 300, ['Shift']);
  await right(100, 300);
  await choices();
  canvas.suggest('poster', 'Calmer.', (s) => s.replace('left: 48', 'left: 80'));
  await expect(canvas.card('Launch poster')).toBeVisible();
  await canvas.label('Launch poster').click({ button: 'right' });
  await choices();
});

test('the keys that present work after a choice from a list', async ({ canvas, page }) => {
  await canvas.click('Launch poster', 100, 300);
  await canvas.field('Corners').click();
  await page.getByRole('menuitemradio').nth(1).click();
  await expect(canvas.field('Corners')).toBeFocused();
  await page.keyboard.press('Control+Shift+Enter');
  await expect(page.getByRole('menu')).toHaveCount(0);
  await expect(page.locator('.dz-dock')).toHaveCount(0);
});

test('words that wrap while they are typed stay open, and what they move is found', async ({
  canvas,
  page,
}) => {
  const text = canvas.studio.doc.getMap('sources').get('poster') as Y.Text;
  canvas.studio.doc.transact(() => {
    text.delete(0, text.length);
    text.insert(
      0,
      `export default function Made() {
  return (
    <div style={{ padding: 40, width: 300 }}>
      <p style={{ margin: 0, lineHeight: '30px' }}>Short</p>
      <h2 style={{ margin: 0, lineHeight: '30px' }}>Second</h2>
      <h3 style={{ margin: 0, lineHeight: '30px' }}>Third</h3>
    </div>
  );
}
`,
    );
  });
  const frame = canvas.frame('Launch poster');
  await expect(frame.getByText('Third')).toBeVisible();
  await page.waitForTimeout(100);
  await page.mouse.dblclick(...(await canvas.at('Launch poster', 60, 55)));
  const typing = frame.locator('[contenteditable]');
  await expect(typing).toBeFocused();
  await page.keyboard.press('End');
  const long = ' words that go on until there are two lines';
  await page.keyboard.type(long);
  await expect.poll(async () => typing.evaluate((el) => el.clientHeight)).toBe(60);
  // The words are written by now, and the frame still has the code from before.
  await canvas.writes('poster', long);
  await page.waitForTimeout(300);
  await canvas.click('Launch poster', 60, 85);
  await expect(typing).toBeFocused();
  // The second one is where the third one was.
  await canvas.click('Launch poster', 60, 115);
  await expect(typing).toHaveCount(0);
  await expect(canvas.picked).toHaveAttribute('data-element', 'n0.1');
});

/** An artboard on which things lie freely, with a card of the kit. */
const FREE = `import { Button, Card, Stack } from '@kit';

export default function Made() {
  return (
    <div style={{ position: 'relative', height: '100%' }}>
      <Card style={{ position: 'absolute', left: 40, top: 40, width: 300 }}>
        <Stack gap={3}>
          <strong>Every sail</strong>
          <Button>Order one</Button>
        </Stack>
      </Card>
      <p style={{ position: 'absolute', left: 40, top: 300, margin: 0 }}>Below</p>
    </div>
  );
}
`;
async function put(canvas: Canvas, code: string, shows: string) {
  const text = canvas.studio.doc.getMap('sources').get('poster') as Y.Text;
  canvas.studio.doc.transact(() => {
    text.delete(0, text.length);
    text.insert(0, code);
  });
  await canvas.frame('Launch poster').getByText(shows).waitFor();
  await canvas.page.waitForTimeout(100);
}

test('a card is dragged as one by its title, and a double click goes inside', async ({
  canvas,
  page,
}) => {
  await put(canvas, FREE, 'Every sail');
  await canvas.drag('Launch poster', [90, 68], [140, 68]);
  await expect(canvas.picked).toHaveAttribute('data-element', 'n0.0');
  await canvas.writes('poster', /<Card style=\{\{ position: 'absolute', left: (8|9)\d, top: 40/);

  // Inside, then into the words.
  await page.waitForTimeout(600);
  const at = await canvas.at('Launch poster', 140, 68);
  await page.mouse.dblclick(...at);
  await expect(canvas.picked).toHaveAttribute('data-element', 'n0.0.0.0');
  await page.waitForTimeout(600);
  await page.mouse.dblclick(...at);
  await expect(canvas.frame('Launch poster').locator('[contenteditable]')).toBeFocused();
  await page.keyboard.press('Escape');

  // With Control the thing itself is picked at once, and after something else the card is one again.
  await canvas.click('Launch poster', 60, 310);
  await expect(canvas.picked).toHaveAttribute('data-element', 'n0.1');
  await page.keyboard.down('Control');
  await page.mouse.click(...at);
  await page.keyboard.up('Control');
  await expect(canvas.picked).toHaveAttribute('data-element', 'n0.0.0.0');
  await canvas.click('Launch poster', 60, 310);
  await page.mouse.click(...at);
  await expect(canvas.picked).toHaveAttribute('data-element', 'n0.0');
});

test('Enter makes a new line that stays, and Escape or a press outside ends', async ({
  canvas,
  page,
}) => {
  await put(canvas, FREE, 'Below');
  const words = canvas.frame('Launch poster').getByText('Below');
  const typing = canvas.frame('Launch poster').locator('[contenteditable]');
  const one = await words.evaluate((el) => el.getBoundingClientRect().height);
  await page.mouse.dblclick(...(await canvas.at('Launch poster', 60, 310)));
  await expect(typing).toBeFocused();
  await page.keyboard.press('End');
  await page.keyboard.press('Enter');
  await page.keyboard.type('Second line, water, welcome');
  await expect(typing).toBeFocused();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await page.keyboard.press('Shift+Enter');
  await page.keyboard.press('Enter');
  await page.keyboard.type('Fourth');
  await page.keyboard.press('Escape');
  await canvas.writes('poster', /whiteSpace: 'pre-line' \}\}/);
  await canvas.writes('poster', String.raw`{'Below\nSecond line, water, welcome\n\nFourth'}`);
  await expect(typing).toHaveCount(0);
  await expect
    .poll(() => words.evaluate((el) => el.getBoundingClientRect().height))
    .toBeCloseTo(4 * one, 0);
  await expect(canvas.label('Launch poster')).toBeFocused();

  // Opened again they are lines still. As one line, the style goes too.
  await page.mouse.dblclick(...(await canvas.at('Launch poster', 60, 310)));
  await expect(typing).toBeFocused();
  expect(await typing.evaluate((el) => el.textContent)).toContain('Below\nSecond');
  await page.keyboard.press('Control+a');
  await page.keyboard.type('One');
  await canvas.click('Launch poster', 500, 400);
  await expect(typing).toHaveCount(0);
  await canvas.writes('poster', /margin: 0 \}\} ?> ?One ?<\/p>/);
});

test('what an element said of its spaces comes back with one line', async ({ canvas, page }) => {
  const label = FREE.replace('margin: 0 }}>Below', "margin: 0, whiteSpace: 'nowrap' }}>Below");
  const typing = canvas.frame('Launch poster').locator('[contenteditable]');
  await put(canvas, label, 'Below');
  await page.mouse.dblclick(...(await canvas.at('Launch poster', 60, 310)));
  await expect(typing).toBeFocused();
  await page.keyboard.press('End');
  await page.keyboard.press('Enter');
  await page.keyboard.type('x');
  await canvas.writes('poster', "whiteSpace: 'pre' }}");
  await page.keyboard.press('Backspace');
  await page.keyboard.press('Backspace');
  await page.keyboard.type(' it');
  await page.keyboard.press('Escape');
  await canvas.writes('poster', /whiteSpace: 'nowrap' \}\} ?>\s*Below it/);

  // A style that was there for one line stays.
  await put(canvas, label.replace('nowrap', 'pre-line'), 'Below');
  await page.mouse.dblclick(...(await canvas.at('Launch poster', 60, 310)));
  await expect(typing).toBeFocused();
  await page.keyboard.press('End');
  await page.keyboard.type(' it');
  await page.keyboard.press('Escape');
  await canvas.writes('poster', /whiteSpace: 'pre-line' \}\} ?>\s*Below it/);
});

test('the command menu starts with what is selected', async ({ canvas, page }) => {
  const first = page.getByRole('option').first();
  const headings = page.locator('[cmdk-group-heading]');
  await page.keyboard.press('Control+k');
  await expect(headings.first()).toHaveText('Insert');
  await page.keyboard.press('Escape');
  await canvas.click('Launch poster', 100, 300);
  await page.keyboard.press('Control+k');
  await expect(headings.first()).toHaveText('Selection');
  await expect(first).toContainText('Ask AI about the selection');
  await expect(first).not.toHaveAttribute('aria-disabled', 'true');
  // Each once.
  await expect(page.getByRole('option', { name: /^Duplicate/ })).toHaveCount(1);
  await page.getByRole('option', { name: /^Duplicate/ }).click();
  await canvas.writes('poster', 'left: 64, top: 256');
});

test('no marks of distances are left once a copy is dropped', async ({ canvas, page }) => {
  await canvas.click('Launch poster', 100, 300);
  await page.keyboard.down('Alt');
  await canvas.drag('Launch poster', [100, 300], [160, 400], true);
  for (const [x, y] of [
    [150, 380],
    [100, 380],
    [100, 420],
    [160, 330],
  ] as const) {
    const at = await canvas.at('Launch poster', x, y);
    await page.mouse.move(...at, { steps: 8 });
  }
  await page.mouse.up();
  await page.keyboard.up('Alt');
  await page.mouse.move(5, 5);
  await expect(page.locator('.dz-guide')).toHaveCount(0);
});

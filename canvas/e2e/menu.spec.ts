// The menu of a right click on a design: what it is about, and what it does.
import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Canvas } from './canvas';
import { touching } from './touch';
import { reviewButton } from './bar';

const menu = (canvas: Canvas, name: string) => canvas.page.getByRole('menu', { name, exact: true });
const item = (canvas: Canvas, name: string) =>
  canvas.page.getByRole('menuitem', { name: new RegExp(`^${name}`) });
async function rightClick(canvas: Canvas, artboard: string, x: number, y: number) {
  const [cx, cy] = await canvas.at(artboard, x, y);
  await canvas.page.mouse.click(cx, cy, { button: 'right' });
}
/** A place on the canvas with nothing on it. */
async function nowhere(canvas: Canvas): Promise<[number, number]> {
  const box = (await canvas.stage.boundingBox())!;
  return [box.x + 24, box.y + 24];
}

test('a right click on an element selects it and says what can be done', async ({
  canvas,
  page,
}) => {
  await rightClick(canvas, 'Launch poster', 100, 300);
  await expect(menu(canvas, 'Element')).toBeVisible();
  await expect(canvas.picked).toHaveCount(1);
  const { violations } = await new AxeBuilder({ page })
    .exclude('iframe')
    .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'])
    .analyze();
  expect(violations).toEqual([]);
  if (process.env.SHOTS) await page.screenshot({ path: '/tmp/menu-element.png' });

  // It closes with Escape, and the keyboard goes on where it was.
  await page.keyboard.press('Escape');
  await expect(menu(canvas, 'Element')).toHaveCount(0);
  await expect(canvas.picked).toHaveCount(1);
  await page.keyboard.press('ArrowRight');
  await canvas.writes('poster', 'left: 49, top: 240');
  await page.keyboard.press('Control+z');
  await canvas.writes('poster', 'left: 48, top: 240');

  await rightClick(canvas, 'Launch poster', 100, 300);
  // A right click elsewhere moves the menu there.
  await rightClick(canvas, 'Launch poster', 70, 70);
  await expect(canvas.picked).toHaveAttribute('data-element', 'n0.0');
  await page.waitForTimeout(100);
  await expect(menu(canvas, 'Element')).toBeVisible();
  await item(canvas, 'Duplicate').click();
  await canvas.writes('poster', 'left: 64, top: 64');
});

test('around the canvas a right click has the menu of the page', async ({ canvas, page }) => {
  const own = menu(canvas, 'This page');
  const layers = page.getByRole('navigation', { name: 'Layers' });
  const { height } = (await layers.boundingBox())!;
  for (const [place, position] of [
    [layers, { x: 60, y: height - 20 }],
    [page.locator('.dz-top'), { x: 500, y: 10 }],
    [page.locator('.dz-bottom'), { x: 500, y: 10 }],
    [page.locator('.dz-properties'), { x: 60, y: 10 }],
    [page.locator('.dz-dock-tool').first(), { x: 10, y: 10 }],
  ] as const) {
    await place.click({ button: 'right', position });
    await expect(own).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(own).toHaveCount(0);
  }
  await layers.click({ button: 'right', position: { x: 60, y: height - 20 } });
  if (process.env.SHOTS) await page.screenshot({ path: '/tmp/menu-page.png' });
  await item(canvas, 'Ask AI').click();
  await expect(page.getByRole('textbox', { name: /AI|comment/i })).toBeFocused();

  // A field keeps the browser's own.
  const theirs = page.evaluate(
    () =>
      new Promise((done) =>
        addEventListener('contextmenu', (e) => done(!e.defaultPrevented), { once: true }),
      ),
  );
  await page.getByRole('textbox', { name: /AI|comment/i }).click({ button: 'right' });
  expect(await theirs).toBe(true);
  await expect(page.getByRole('menu')).toHaveCount(0);
});

test('the menu opens at the pointer, with reduced motion too', async ({ canvas, page }) => {
  for (const reducedMotion of ['no-preference', 'reduce'] as const) {
    await page.emulateMedia({ reducedMotion });
    await rightClick(canvas, 'Launch poster', 100, 100);
    const [x, y] = await canvas.at('Launch poster', 100, 100);
    // To its right, and moved up only as far as it needs to fit.
    const place = async () => (await menu(canvas, 'Element').boundingBox())!;
    // It gets its place a moment after it is on the page.
    await expect.poll(async () => Math.abs((await place()).x - x)).toBeLessThan(6);
    const box = await place();
    expect(box.y).toBeGreaterThan(100);
    expect(box.y).toBeLessThan(y + 2);
    await page.keyboard.press('Escape');
    await expect(page.getByRole('menu')).toHaveCount(0);
  }
});

test('a right click on one of several keeps them all', async ({ canvas, page }) => {
  await canvas.click('Launch poster', 480, 300);
  await canvas.click('Launch poster', 260, 270, ['Shift']);
  await expect(canvas.picked).toHaveCount(2);
  await rightClick(canvas, 'Launch poster', 480, 300);
  await expect(canvas.picked).toHaveCount(2);
  await item(canvas, 'Align').hover();
  await expect(item(canvas, 'Align left')).toBeVisible();
  await expect(item(canvas, 'Even gaps')).toHaveCount(0);
  if (process.env.SHOTS) await page.screenshot({ path: '/tmp/menu-align.png' });
  await page.keyboard.press('Escape');
  await expect(page.getByRole('menu')).toHaveCount(0);
  await rightClick(canvas, 'Launch poster', 480, 300);
  await item(canvas, 'Group').click();
  await expect(canvas.picked).toHaveCount(1);
});

test('words open for typing from the menu', async ({ canvas, page }) => {
  await rightClick(canvas, 'Launch poster', 100, 100);
  await item(canvas, 'Edit the words').click();
  await expect(canvas.frame('Launch poster').locator('[contenteditable]')).toBeFocused();
  await page.keyboard.type('Hello');
  await page.keyboard.press('Escape');
  await canvas.writes('poster', 'Hello');
});

test('an artboard is renamed, linked and played from the menu', async ({ canvas, page }) => {
  await canvas.label('Inbox, phone').click({ button: 'right' });
  await expect(menu(canvas, 'Artboard')).toBeVisible();
  if (process.env.SHOTS) await page.screenshot({ path: '/tmp/menu-artboard.png' });
  await item(canvas, 'Rename').click();
  await expect(page.locator('input:focus, textarea:focus')).toBeVisible();
  await page.keyboard.type('Small inbox');
  await page.keyboard.press('Enter');
  await expect(canvas.label('Small inbox')).toBeVisible();

  await canvas.label('Small inbox').click({ button: 'right' });
  await item(canvas, 'Prototype').hover();
  await page.getByRole('menuitemradio', { name: 'Launch poster' }).click();
  const flows = () =>
    [...canvas.studio.doc.getMap('flows').values()].map((v) => JSON.parse(String(v)) as object);
  await expect.poll(flows).toHaveLength(1);
  expect(flows()[0]).toMatchObject({ to: 'poster', trigger: 'click' });

  // The line of the link has a menu of its own.
  await page.keyboard.press('Shift+L');
  await page.locator('button[data-link]').click({ button: 'right' });
  await expect(menu(canvas, 'Link')).toBeVisible();
  await item(canvas, 'Delete').click();
  await expect.poll(flows).toHaveLength(0);

  await canvas.label('Small inbox').click({ button: 'right' });
  await item(canvas, 'Prototype').hover();
  await item(canvas, 'Play from the artboard').click();
  await expect(page.getByRole('menu')).toHaveCount(0);
  await expect(page.locator('.dz-dock')).toHaveCount(0);
});

test('the canvas puts things where the click was', async ({ canvas, page }) => {
  const [x, y] = await nowhere(canvas);
  await page.mouse.click(x, y, { button: 'right' });
  await expect(menu(canvas, 'Canvas')).toBeVisible();
  if (process.env.SHOTS) await page.screenshot({ path: '/tmp/menu-canvas.png' });
  await item(canvas, 'Sticky note here').click();
  await expect(page.locator('input:focus, textarea:focus')).toBeVisible();
  await page.keyboard.type('Ask the team');
  await page.keyboard.press('Escape');
  const note = page.locator('[data-note]');
  await expect(note).toHaveText('Ask the team');
  const box = (await note.boundingBox())!;
  expect(Math.abs(box.x - x)).toBeLessThan(2);
  expect(Math.abs(box.y - y)).toBeLessThan(2);

  // The keyboard opens the menu of the note it is on, and gives the note back.
  await expect(note).toBeFocused();
  await page.keyboard.press('Shift+F10');
  await expect(menu(canvas, 'Sticky note')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(note).toBeFocused();
  await note.click({ button: 'right' });
  await expect(menu(canvas, 'Sticky note')).toBeVisible();
  await item(canvas, 'Delete').click();
  await expect(note).toHaveCount(0);

  await page.mouse.click(x, y, { button: 'right' });
  await item(canvas, 'Comment here').click();
  await expect(page.getByRole('dialog').getByRole('textbox')).toBeFocused();
});

test('a picture is pasted where the click was', async ({ canvas, page }) => {
  await page.context().grantPermissions(['clipboard-read', 'clipboard-write']);
  const [x, y] = await nowhere(canvas);
  await page.evaluate(async () => {
    const sheet = new OffscreenCanvas(40, 40);
    sheet.getContext('2d')!.fillRect(0, 0, 40, 40);
    const png = await sheet.convertToBlob({ type: 'image/png' });
    await navigator.clipboard.write([new ClipboardItem({ 'image/png': png })]);
  });
  await page.mouse.click(x, y, { button: 'right' });
  await item(canvas, 'Paste here').click();
  await expect(page.locator('[data-reference]')).toHaveCount(1);
  await page.locator('[data-reference]').click({ button: 'right' });
  await expect(menu(canvas, 'Reference')).toBeVisible();
  await item(canvas, 'Delete').click();
  await expect(page.locator('[data-reference]')).toHaveCount(0);
});

test('the hand that slips after the press chooses nothing', async ({ canvas, page }) => {
  const [x, y] = await canvas.at('Launch poster', 100, 300);
  await page.mouse.move(x, y);
  await page.mouse.down({ button: 'right' });
  await expect(menu(canvas, 'Element')).toBeAttached();
  await page.mouse.move(x + 20, y + 12);
  await page.mouse.up({ button: 'right' });
  await expect(menu(canvas, 'Element')).toBeVisible();
});

test('a note from the menu ends placing a comment', async ({ canvas, page }) => {
  const [x, y] = await nowhere(canvas);
  await page.keyboard.press('c');
  await expect(canvas.stage).toHaveAttribute('data-aiming');
  await page.mouse.click(x, y, { button: 'right' });
  await item(canvas, 'Sticky note here').click();
  await expect(page.locator('[data-note] textarea')).toBeFocused();
  await expect(canvas.stage).not.toHaveAttribute('data-aiming');
});

test('a suggestion is accepted from the menu of its artboard', async ({ canvas }) => {
  canvas.suggest('poster', 'A calmer title.', (s) => s.replace('left: 48', 'left: 80'));
  await expect(canvas.card('Launch poster')).toBeVisible();
  await canvas.label('Launch poster').click({ button: 'right' });
  await item(canvas, 'Suggestion').hover();
  await item(canvas, 'Accept the suggestion').click();
  await canvas.writes('poster', 'left: 80');
  expect(canvas.suggestions).toEqual([]);
});

test('layers have the menu too, and Shift and F10 opens it with the keyboard', async ({
  canvas,
  page,
}) => {
  await canvas.layers.getByRole('treeitem', { name: 'Launch poster' }).click({ button: 'right' });
  await expect(menu(canvas, 'Artboard')).toBeVisible();
  await expect(canvas.label('Launch poster')).toHaveAttribute('aria-pressed', 'true');
  await page.keyboard.press('Escape');
  await expect(page.getByRole('menu')).toHaveCount(0);
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('Shift+F10');
  await expect(page.getByRole('menu')).toHaveCount(1);
  await page.keyboard.press('Escape');

  // With nothing picked, it is about the name that has the focus.
  await page.mouse.click(...(await nowhere(canvas)));
  await expect(canvas.label('Launch poster')).toHaveAttribute('aria-pressed', 'false');
  await canvas.label('Launch poster').focus();
  await page.keyboard.press('Shift+F10');
  await expect(menu(canvas, 'Artboard')).toBeVisible();
  await page.keyboard.press('Escape');

  await canvas.click('Launch poster', 100, 300);
  await page.keyboard.press('Shift+F10');
  await expect(menu(canvas, 'Element')).toBeVisible();
  const [box, picked] = [
    (await menu(canvas, 'Element').boundingBox())!,
    (await canvas.picked.boundingBox())!,
  ];
  expect(Math.abs(box.x - picked.x)).toBeLessThan(40);
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('End');
  await expect(item(canvas, 'Delete')).toBeFocused();
  await page.keyboard.press('Enter');
  await expect.poll(() => canvas.source('poster')).not.toContain('left: 48, top: 240');
});

test('a menu asked for as another one goes stays open', async ({ canvas, page }) => {
  await canvas.click('Launch poster', 100, 300);
  await page.keyboard.press('Shift+F10');
  await expect(item(canvas, 'Delete')).toBeVisible();
  // Both keys before the page has got to anything else, as when it is busy.
  await page.evaluate(() => {
    const press = (key: string, shiftKey = false) =>
      document.activeElement!.dispatchEvent(
        new KeyboardEvent('keydown', { key, code: key, shiftKey, bubbles: true, cancelable: true }),
      );
    press('Escape');
    return new Promise<void>((done) =>
      queueMicrotask(() => {
        document
          .getElementById('dz-stage')!
          .dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true }));
        done();
      }),
    );
  });
  await page.waitForTimeout(300);
  await expect(menu(canvas, 'Element')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('menu')).toHaveCount(0);
  await expect(canvas.label('Launch poster')).toBeFocused();
});

test('fields and a design that is played keep the browser’s own menu', async ({ canvas, page }) => {
  const own = () =>
    page.evaluate(
      () =>
        new Promise<boolean>((done) =>
          addEventListener('contextmenu', (e) => setTimeout(() => done(!e.defaultPrevented)), {
            once: true,
          }),
        ),
    );
  await canvas.label('Launch poster').dblclick();
  let browsers = own();
  await page.getByRole('textbox', { name: 'Artboard name' }).click({ button: 'right' });
  expect(await browsers).toBe(true);
  await expect(page.getByRole('menu')).toHaveCount(0);
  await page.keyboard.press('Escape');

  await canvas.label('Launch poster').click();
  await page.keyboard.press('Alt+Enter');
  await expect(page.locator('.dz-dock')).toHaveCount(0);
  browsers = own();
  await page.mouse.click(...(await nowhere(canvas)), { button: 'right' });
  expect(await browsers).toBe(true);
  await expect(page.getByRole('menu')).toHaveCount(0);
});

test('a press outside the menu only closes it', async ({ canvas, page }) => {
  await rightClick(canvas, 'Launch poster', 480, 300);
  await expect(canvas.picked).toHaveCount(1);
  const id = (await canvas.picked.getAttribute('data-element'))!;
  await expect(menu(canvas, 'Element')).toBeVisible();
  await canvas.click('Launch poster', 100, 100);
  await expect(page.getByRole('menu')).toHaveCount(0);
  await expect(canvas.picked).toHaveAttribute('data-element', id);
  // The keyboard is back, and the next press is one like any other.
  await expect(canvas.label('Launch poster')).toBeFocused();
  await canvas.click('Launch poster', 100, 100);
  await expect(canvas.picked).not.toHaveAttribute('data-element', id);

  // A button outside is not pressed either, by the first press.
  const comments = reviewButton(page);
  await rightClick(canvas, 'Launch poster', 480, 300);
  await expect(menu(canvas, 'Element')).toBeVisible();
  await comments.click();
  await expect(page.getByRole('menu')).toHaveCount(0);
  await expect(comments).toHaveAttribute('aria-expanded', 'false');
  await comments.click();
  await expect(comments).toHaveAttribute('aria-expanded', 'true');
});

/** What was said last, as the studio has it. */
const said = (canvas: Canvas) =>
  [...canvas.studio.doc.getMap<string>('comments').values()]
    .map((c) => JSON.parse(c) as { body: string; toClaude?: boolean; createdAt: string })
    .sort((a, b) => a.createdAt.localeCompare(b.createdAt))
    .at(-1);

test('a question from the menu goes to Claude, whatever comments do', async ({ canvas, page }) => {
  const goes = page.getByRole('checkbox', { name: 'Send to the AI' });
  await rightClick(canvas, 'Launch poster', 100, 100);
  await item(canvas, 'Comment on the selection').click();
  await goes.uncheck();
  await page.keyboard.press('Escape');

  await rightClick(canvas, 'Launch poster', 100, 100);
  await item(canvas, 'Ask AI').click();
  await expect(page.getByRole('textbox', { name: 'Comment' })).toBeFocused();
  await expect(goes).toBeChecked();
  await page.keyboard.type('Shorter, please');
  await page.keyboard.press('Control+Enter');
  await expect.poll(() => said(canvas)).toMatchObject({ body: 'Shorter, please', toClaude: true });

  await page.keyboard.press('Escape');
  await rightClick(canvas, 'Launch poster', 480, 300);
  await item(canvas, 'Comment on the selection').click();
  await expect(goes).not.toBeChecked();
});

test('a question about a suggestion is about its artboard, wherever that is', async ({
  canvas,
  page,
}) => {
  const board = { name: 'Extra', x: 2400, y: 0, width: 400, height: 300 };
  canvas.suggest('extra', 'One more.', () => 'export default () => <h1>Extra</h1>;', board);
  // The key does nothing before the suggestion has come.
  await expect(page.getByText('1 suggestion', { exact: true })).toBeVisible();
  await page.keyboard.press(']');
  await expect(canvas.card('Extra')).toBeVisible();
  // Away from it, so that it is not in the middle.
  const box = (await canvas.stage.boundingBox())!;
  await page.mouse.move(box.x + 200, box.y + 200);
  await page.mouse.wheel(0, -700);
  await page.keyboard.press('Shift+F10');
  await expect(menu(canvas, 'Suggestion')).toBeVisible();
  await item(canvas, 'Ask AI').click();
  await expect(page.getByRole('dialog', { name: 'New comment on Extra' })).toBeVisible();
});

test('a comment has a menu, on its pin and in the list', async ({ canvas, page }) => {
  await rightClick(canvas, 'Launch poster', 100, 100);
  await item(canvas, 'Ask AI').click();
  await expect(page.getByRole('dialog').getByRole('textbox')).toBeFocused();
  await page.keyboard.type('Shorter, please');
  await page.keyboard.press('Control+Enter');
  await expect.poll(() => said(canvas)?.body).toBe('Shorter, please');
  await page.keyboard.press('Escape');

  const pin = page.locator('.dz-pin[data-thread]');
  const card = page.getByRole('dialog', { name: /^Comments on/ });
  await expect(card).toHaveCount(0);
  await pin.click({ button: 'right' });
  await expect(menu(canvas, 'Comment')).toBeVisible();
  const { violations } = await new AxeBuilder({ page })
    .exclude('iframe')
    .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'])
    .analyze();
  expect(violations).toEqual([]);
  if (process.env.SHOTS) await page.screenshot({ path: '/tmp/menu-comment.png' });
  await item(canvas, 'Reply').click();
  await expect(card.getByRole('textbox', { name: 'Reply' })).toBeFocused();
  await page.keyboard.type('And in blue');
  await page.keyboard.press('Control+Enter');
  await expect.poll(() => said(canvas)?.body).toBe('And in blue');
  await card.focus();
  await page.keyboard.press('Escape');

  // Deleting asks first, since there is no way back from it.
  await expect(card).toHaveCount(0);
  await pin.focus();
  await page.keyboard.press('Shift+F10');
  await item(canvas, 'Delete the thread').click();
  await page.getByRole('button', { name: 'Keep it' }).click();
  await expect(page.getByRole('alertdialog')).toHaveCount(0);
  await page.keyboard.press('Escape');

  await page.keyboard.press('Control+Alt+c');
  const row = page.getByRole('complementary', { name: 'All comments' }).getByRole('listitem');
  await row.click({ button: 'right' });
  await item(canvas, 'Resolve').click();
  await expect(pin).toHaveCount(0);
  await page.getByRole('button', { name: 'Resolved', exact: true }).click();
  await row.click({ button: 'right' });
  await item(canvas, 'Reopen').click();
  await expect(pin).toHaveCount(1);
  // The buttons above the list have no menu of their own, so it is the one of the page, as for a right click.
  await page.getByRole('button', { name: 'Close the list' }).focus();
  await page.keyboard.press('Shift+F10');
  await expect(menu(canvas, 'This page')).toBeVisible();
  await page.keyboard.press('Escape');

  await pin.click({ button: 'right' });
  await item(canvas, 'Delete the thread').click();
  await page.getByRole('alertdialog').getByRole('button', { name: 'Delete' }).click();
  await expect(pin).toHaveCount(0);
  // The next thread does not ask the same.
  await rightClick(canvas, 'Launch poster', 100, 100);
  await item(canvas, 'Ask AI').click();
  await expect(page.getByRole('dialog').getByRole('textbox')).toBeFocused();
  await page.keyboard.type('Something else');
  await page.keyboard.press('Control+Enter');
  await expect(card).toContainText('Something else');
  await expect(page.getByRole('alertdialog')).toHaveCount(0);
});

test.describe('on a touch screen', () => {
  test.use({ hasTouch: true });

  test('a long press opens the menu, and a tap chooses from it', async ({ canvas, page }) => {
    const finger = await touching(page);
    const [x, y] = await canvas.at('Launch poster', 100, 300);
    const before = canvas.source('poster');
    await finger('mousePressed', x, y);
    // No finger is quite still.
    await finger('mouseMoved', x + 4, y + 3);
    await expect(menu(canvas, 'Element')).toBeVisible();
    // Sliding on afterwards drags nothing.
    await finger('mouseMoved', x + 40, y + 30);
    await finger('mouseReleased', x + 40, y + 30);
    await page.waitForTimeout(300);
    await expect(menu(canvas, 'Element')).toBeVisible();
    await expect(canvas.picked).toHaveCount(1);
    expect(canvas.source('poster')).toBe(before);

    const box = (await item(canvas, 'Duplicate').boundingBox())!;
    await finger('mousePressed', box.x + 40, box.y + 12);
    await finger('mouseReleased', box.x + 40, box.y + 12);
    await expect(page.getByRole('menu')).toHaveCount(0);
    await canvas.writes('poster', 'left: 64, top: 256');
  });
});

test('Shift and F10 on a button of the bars open the menu that a right click opens there', async ({
  canvas,
  page,
}) => {
  await canvas.stage.focus();
  for (const name of ['View', 'Export', 'Select']) {
    const button = page.getByRole('button', { name, exact: true });
    await button.focus();
    await page.keyboard.press('Shift+F10');
    await expect(page.getByRole('menu', { name: 'This page', exact: true })).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(page.getByRole('menu')).toHaveCount(0);
    await expect(button).toBeFocused();
  }
  // Chosen from the command menu it is about what is picked, whatever had the keyboard.
  await canvas.click('Launch poster', 100, 300);
  await page.getByRole('button', { name: 'View', exact: true }).focus();
  await page.keyboard.press('Control+k');
  await page.keyboard.type('Menu for what is selected');
  await page.keyboard.press('Enter');
  await expect(menu(canvas, 'Element')).toBeVisible();
  await page.keyboard.press('Escape');
  // A link keeps the menu of the browser.
  await page.locator('.dz-top a[href]').first().focus();
  await page.keyboard.press('Shift+F10');
  await page.waitForTimeout(200);
  await expect(page.getByRole('menu')).toHaveCount(0);
});

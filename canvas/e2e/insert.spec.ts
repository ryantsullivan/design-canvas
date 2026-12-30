// Putting things on an artboard by hand: components of the kit, a background, and pictures that lie on
// the canvas.
import AxeBuilder from '@axe-core/playwright';
import type { Page } from '@playwright/test';
import type { Text } from 'yjs';
import type { Canvas } from './canvas';
import { expect, test } from './canvas';
import { SKETCH, drop } from './files';

const insert = (page: Page) => page.getByRole('button', { name: 'Insert', exact: true });
const panel = (page: Page) => page.getByRole('dialog', { name: 'Insert' });
const card = (page: Page) => page.getByRole('button', { name: 'Reference Team sketch.png' });
const cards = (canvas: Canvas) => canvas.studio.doc.getMap('references').size;

test('a component is inserted from the top bar, picked, and taken back in one step', async ({
  canvas,
  page,
}) => {
  const before = canvas.source('inbox-phone');
  await canvas.label('Inbox, phone').click();
  await insert(page).click();
  await expect(panel(page).getByRole('region', { name: 'Actions' })).toBeVisible();
  await panel(page).getByRole('button', { name: 'Button', exact: true }).click();
  await expect(panel(page)).toHaveCount(0);
  await canvas.writes('inbox-phone', 'Save changes</Button>');
  await expect(canvas.frame('Inbox, phone').getByText('Save changes')).toBeVisible();
  await expect(canvas.picked).toHaveCount(1);
  await expect(canvas.properties.getByRole('heading', { name: 'Button' })).toBeVisible();
  await page.keyboard.press('Control+z');
  await expect.poll(() => canvas.source('inbox-phone')).toBe(before);
});

test('what is inserted with nothing selected is selected', async ({ canvas, page }) => {
  await canvas.stage.focus();
  await page.keyboard.press('Escape');
  await expect(canvas.picked).toHaveCount(0);
  await insert(page).click();
  await panel(page).getByRole('button', { name: 'Button', exact: true }).click();
  await expect(panel(page)).toHaveCount(0);
  await expect(canvas.picked).toHaveCount(1);
  await expect(canvas.properties.getByRole('heading', { name: 'Button' })).toBeVisible();
});

test('Escape in the panel gives the keyboard back to what is selected', async ({
  canvas,
  page,
}) => {
  await canvas.click('Launch poster', 100, 300);
  await expect(canvas.picked).toHaveCount(1);
  await page.keyboard.press('i');
  await expect(panel(page).getByRole('searchbox')).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(panel(page)).toHaveCount(0);
  const before = canvas.source('poster');
  await page.keyboard.press('ArrowDown');
  await expect.poll(() => canvas.source('poster')).not.toBe(before);
});

test('a key pressed after something was inserted does not go where the keyboard was before', async ({
  canvas,
  page,
}) => {
  await canvas.click('Launch poster', 100, 300);
  const row = page.getByRole('treeitem', { selected: true });
  await row.focus();
  await page.keyboard.press('i');
  await expect(panel(page).getByRole('searchbox')).toBeFocused();
  await page.keyboard.type('button');
  await page.keyboard.press('Enter');
  await expect(panel(page)).toHaveCount(0);
  await canvas.writes('poster', '<Button');
  await page.evaluate(() => (document.activeElement as HTMLElement).blur());
  await page.keyboard.press('ArrowLeft');
  await expect(page.getByRole('treeitem').and(page.locator(':focus'))).toHaveCount(0);
});

test('the keyboard alone finds a component and inserts it', async ({ canvas, page }) => {
  await canvas.label('Launch poster').click();
  await page.keyboard.press('i');
  const search = panel(page).getByRole('searchbox', { name: 'Search components' });
  await expect(search).toBeFocused();
  await page.keyboard.press('ArrowDown');
  await expect(panel(page).getByRole('button', { name: /^Picture or file/ })).toBeFocused();
  await page.keyboard.press('ArrowDown');
  await expect(panel(page).getByRole('button', { name: 'Button', exact: true })).toBeFocused();
  await page.keyboard.press('ArrowUp');
  await page.keyboard.press('ArrowUp');
  await expect(search).toBeFocused();
  await search.fill('spaceship');
  await expect(panel(page).getByRole('status')).toHaveText('No component goes by that name.');
  await search.fill('cards');
  await page.keyboard.press('Enter');
  await canvas.writes('poster', /<Card style=\{\{ width: 320, position: 'absolute'/);
  // The keyboard is back on the canvas.
  await expect(canvas.picked).toHaveCount(1);
  await page.keyboard.press('Control+z');
  await expect.poll(() => canvas.source('poster')).not.toContain('<Card');
});

test('a component is dragged to where it goes', async ({ canvas, page }) => {
  await insert(page).click();
  const [x, y] = await canvas.at('Launch poster', 300, 150);
  const tile = (await panel(page)
    .getByRole('button', { name: 'Button', exact: true })
    .boundingBox())!;
  await page.mouse.move(tile.x + 30, tile.y + 30);
  await page.mouse.down();
  await page.mouse.move(x - 40, y - 20, { steps: 6 });
  await page.mouse.move(x, y, { steps: 4 });
  await expect(page.getByText('Drop to add to Launch poster.')).toBeVisible();
  await page.mouse.up();
  // Its middle is where it was let go. How wide its words are differs a little between browsers.
  await canvas.writes(
    'poster',
    /<Button style=\{\{ position: 'absolute', left: 2[2-4]\d, top: 1[23]\d \}\}>Save changes/,
  );
  await expect(panel(page)).toHaveCount(0);
  await expect(page.locator('.dz-dropping')).toHaveCount(0);
});

test('components are in the command menu and the right-click menu', async ({ canvas, page }) => {
  await canvas.label('Inbox, phone').click();
  await page.keyboard.press('Control+k');
  await page.keyboard.type('button');
  await page.getByRole('option', { name: 'Insert button' }).click();
  await canvas.writes('inbox-phone', 'Save changes</Button>');
  await canvas.label('Launch poster').click({ button: 'right' });
  await page.getByRole('menuitem', { name: 'More', exact: true }).hover();
  await page.getByRole('menuitem', { name: /^Insert a component/ }).click();
  await expect(panel(page)).toBeVisible();
});

test('an artboard gets a background from the kit, and gives it up again', async ({
  canvas,
  page,
}) => {
  await canvas.label('Launch poster').click();
  const field = canvas.field('Color', canvas.properties.locator('[data-field="background"]'));
  await expect(field).toBeVisible();
  const before = canvas.source('poster');
  await canvas.label('Launch poster').click({ button: 'right' });
  await page.getByRole('menuitem', { name: 'Set the background color' }).click();
  await page
    .getByRole('menuitemradio', { name: /^Accent/ })
    .first()
    .click();
  await canvas.writes('poster', /background(Color)?: 'var\(--color-accent/);
  await expect(field).toHaveAccessibleName(/^Color: Accent/);
  // The artboard is still what is picked.
  await expect(canvas.label('Launch poster')).toHaveAttribute('aria-pressed', 'true');
  await expect(canvas.picked).toHaveCount(0);
  await page.keyboard.press('Control+z');
  await expect.poll(() => canvas.source('poster')).toBe(before);
});

test('a picture that lies on the canvas goes onto an artboard, and its card with it', async ({
  canvas,
  page,
}) => {
  const before = canvas.source('poster');
  await drop(page, await canvas.at('Launch poster', 900, 200), [SKETCH]);
  await expect(card(page)).toBeVisible();
  const box = (await card(page).boundingBox())!;
  const [x, y] = await canvas.at('Launch poster', 500, 200);
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down();
  await page.mouse.move(x, y, { steps: 6 });
  await expect(page.getByText('Drop to add to Launch poster.')).toBeVisible();
  await page.mouse.up();
  await canvas.writes('poster', /position: 'absolute', left: 4[56]\d, top: 1[67]\d, width: 80/);
  await expect(card(page)).toHaveCount(0);
  // One step takes it off the artboard and lays the card back where it was.
  await page.keyboard.press('Control+z');
  await expect(card(page)).toBeVisible();
  await expect.poll(() => canvas.source('poster')).toBe(before);

  await card(page).click();
  await canvas.properties.getByRole('button', { name: 'Put on an artboard' }).click();
  await expect.poll(() => cards(canvas)).toBe(0);
  await expect(canvas.picked).toHaveCount(1);
});

test('Alt keeps a card off an artboard, also when it is pressed last', async ({ canvas, page }) => {
  const before = canvas.source('poster');
  await drop(page, await canvas.at('Launch poster', 900, 200), [SKETCH]);
  await expect(card(page)).toBeVisible();
  const box = (await card(page).boundingBox())!;
  const [x, y] = await canvas.at('Launch poster', 300, 200);
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down();
  await page.mouse.move(x, y, { steps: 6 });
  await expect(page.getByText('Drop to add to Launch poster.')).toBeVisible();
  await page.keyboard.down('Alt');
  await page.mouse.up();
  await page.keyboard.up('Alt');
  await expect(page.locator('.dz-dropping')).toHaveCount(0);
  expect([cards(canvas), canvas.source('poster')]).toEqual([1, before]);
});

test('a search for a picture leads to the files of the person', async ({ canvas, page }) => {
  await canvas.label('Launch poster').click();
  const chooser = page.waitForEvent('filechooser');
  await page.keyboard.press('i');
  await panel(page).getByRole('searchbox').fill('image');
  await expect(panel(page).getByRole('status')).toHaveCount(0);
  await page.keyboard.press('Enter');
  await (
    await chooser
  ).setFiles([{ name: SKETCH.name, mimeType: SKETCH.type, buffer: SKETCH.bytes }]);
  await canvas.writes('poster', "from '../assets/team-sketch.png';");
});

test('a card is never left behind an artboard', async ({ canvas, page }) => {
  await drop(page, await canvas.at('Launch poster', 900, 200), [SKETCH]);
  await expect(card(page)).toBeVisible();
  const box = (await card(page).boundingBox())!;
  const [x, y] = await canvas.at('Launch poster', 300, 200);
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down();
  await page.keyboard.down('Alt');
  await page.mouse.move(x, y, { steps: 6 });
  await page.mouse.up();
  await page.keyboard.up('Alt');
  await expect.poll(() => cards(canvas)).toBe(1);
  await card(page).click({ trial: true });
});

test('the kit shows its components without making a design', async ({ canvas, page }) => {
  await canvas.label('Inbox, phone').click();
  await page.keyboard.press('Control+k');
  await page.keyboard.type('Show the kit');
  await page.keyboard.press('Enter');
  await canvas.kit.getByRole('button', { name: 'See every component' }).click();
  await expect(panel(page)).toBeVisible();
  await expect(canvas.kit.getByRole('button', { name: 'Make a design of the kit' })).toBeVisible();
});

test('the panel is easy to read and to reach, in light and dark', async ({ canvas, page }) => {
  await canvas.label('Launch poster').click();
  for (const colorScheme of ['light', 'dark'] as const) {
    await page.emulateMedia({ colorScheme });
    await page.keyboard.press('i');
    await expect(panel(page)).toBeVisible();
    const { violations } = await new AxeBuilder({ page })
      .include('.dz-insert')
      .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'])
      .analyze();
    expect(violations.flatMap((v) => v.nodes.map((n) => `${v.id}: ${n.html}`))).toEqual([]);
    await page.keyboard.press('Escape');
    await expect(panel(page)).toHaveCount(0);
  }
});

/** The boxes of the elements on an artboard that match, in the artboard's own pixels. */
const boxesOn = (canvas: Canvas, name: string, what: string) =>
  canvas
    .frame(name)
    .locator(what)
    .evaluateAll((all) =>
      all.map((el) => {
        const { x, y, width: w, height: h } = el.getBoundingClientRect();
        return { x, y, w, h };
      }),
    );

test('things inserted one after another stand below each other', async ({ canvas, page }) => {
  await page.context().grantPermissions(['clipboard-read', 'clipboard-write']);
  const text = canvas.studio.doc.getMap('sources').get('poster') as Text;
  const empty =
    'export default function Made() {\n  return <div style={{ height: "100%" }}></div>;\n}\n';
  text.delete(0, text.length);
  text.insert(0, empty);
  await expect(canvas.frame('Launch poster').locator('h1')).toHaveCount(0);
  await canvas.label('Launch poster').click();
  for (let i = 0; i < 3; i++) {
    await insert(page).click();
    await panel(page).getByRole('button', { name: 'Button', exact: true }).click();
    await expect(canvas.frame('Launch poster').locator('button')).toHaveCount(i + 1);
    await expect(canvas.picked).toHaveCount(1);
  }
  const apart = async () => {
    const all = await boxesOn(canvas, 'Launch poster', 'button');
    // Each below the last, in the middle.
    return all.every(
      (b, i) =>
        Math.abs(b.x + b.w / 2 - 320) <= 1 &&
        (i === 0 || b.y >= all[i - 1]!.y + all[i - 1]!.h + 15),
    );
  };
  await expect.poll(apart).toBe(true);

  // Words from the clipboard find their own place too, also the same ones twice.
  await page.evaluate(() => navigator.clipboard.writeText('Pasted words'));
  await page.keyboard.press('Control+v');
  await expect(canvas.frame('Launch poster').getByText('Pasted words')).toHaveCount(1);
  await page.keyboard.press('Control+v');
  await expect(canvas.frame('Launch poster').getByText('Pasted words')).toHaveCount(2);
  await expect
    .poll(async () => {
      const all = await boxesOn(canvas, 'Launch poster', '[data-dc-id^="n0."]');
      const over = all.some((a, i) =>
        all.some(
          (b, k) =>
            k > i && a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y,
        ),
      );
      return [all.length, over];
    })
    .toEqual([5, false]);

  // A line that is wider than half of the artboard stands in the middle too.
  await page.evaluate(() =>
    navigator.clipboard.writeText('Thirty-eight letters make a wide line.'),
  );
  await page.keyboard.press('Control+v');
  const line = () => boxesOn(canvas, 'Launch poster', '[data-dc-id^="n0."]');
  await expect
    .poll(async () => {
      const last = (await line()).at(-1)!;
      return [last.h < 40, Math.abs(last.x + last.w / 2 - 320) <= 1];
    })
    .toEqual([true, true]);

  // Finding the place is no step of its own.
  for (let i = 0; i < 6; i++) await page.keyboard.press('Control+z');
  await expect.poll(() => canvas.source('poster')).toBe(empty.replace(/\s+/g, ' '));
});

test('what a component is for shows in the one tooltip of the canvas', async ({ canvas, page }) => {
  await insert(page).click();
  const tip = page.locator('#dz-hint');
  const tile = (name: string) => panel(page).getByRole('button', { name, exact: true });
  await expect(tile('Button')).toBeVisible();
  // Nothing on the page has one of the browser's own.
  await expect(page.locator('[title]:not(iframe)')).toHaveCount(0);
  await tile('Button').hover();
  await expect(tip).toBeVisible();
  const first = await tip.textContent();
  await expect(tile('Button')).toHaveAccessibleDescription(first!);
  if (process.env.SHOTS) await page.screenshot({ path: '/tmp/hint.png' });
  // The next one comes at once, and there is one at a time.
  await tile('Card').hover();
  await expect(tip).toHaveCount(1);
  await expect(tip).not.toHaveText(first!);
  await expect(tile('Button')).not.toHaveAttribute('aria-describedby');
  await page.mouse.move(5, 5);
  await expect(tip).toHaveCount(0);

  // The keyboard has it too, and Escape takes it away.
  await page.keyboard.press('Tab');
  await panel(page).getByRole('searchbox').focus();
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('ArrowDown');
  await expect(tile('Button')).toBeFocused();
  await expect(tip).toHaveText(first!);
  await page.keyboard.press('Escape');
  await expect(tip).toHaveCount(0);

  await canvas.label('Launch poster').hover();
  await page.getByRole('button', { name: 'Play from Launch poster' }).hover();
  await expect(tip).toContainText('Play from here');
  await expect(tip.locator('kbd').first()).toBeVisible();
});

test('opened again at once, the panel has the keyboard and Escape closes it', async ({
  canvas,
  page,
}) => {
  await canvas.label('Launch poster').click();
  await page.keyboard.press('i');
  await expect(panel(page)).toBeVisible();
  // Both keys come before anything that the page put off as it closed.
  const again = () =>
    page.evaluate(async () => {
      const press = (key: string) =>
        (document.activeElement ?? document.body).dispatchEvent(
          new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }),
        );
      press('Escape');
      const there = () => document.querySelector('.dz-insert');
      for (let i = 0; i < 1000 && there(); i += 1) await null;
      if (there()) throw new Error('It is put off to close it.');
      press('i');
    });
  // It hears Escape a moment after it shows.
  await expect(again).toPass();
  await expect(panel(page)).toBeVisible();
  await page.waitForTimeout(200);
  await expect(panel(page).getByRole('searchbox')).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(panel(page)).toHaveCount(0);
});

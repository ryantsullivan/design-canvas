// Outlines, colors that the kit does not have, and other files in a picture.
import AxeBuilder from '@axe-core/playwright';
import type { Page } from '@playwright/test';
import type { Canvas } from './canvas';
import { expect, test } from './canvas';
import { SKETCH, TALL, drop } from './files';

/** The box of the poster, which has a fill and nothing else. */
const box = (canvas: Canvas) => canvas.click('Launch poster', 100, 300);
const mixer = (page: Page, of: string) =>
  page.getByRole('dialog', { name: `Another color for ${of}` });

test('a shape gets an outline, thicker and dashed, and loses it again', async ({
  canvas,
  page,
}) => {
  await box(canvas);
  await expect(canvas.field('Outline')).toHaveText('None');
  await expect(canvas.properties.getByRole('textbox', { name: 'Outline thickness' })).toHaveCount(
    0,
  );
  await canvas.choose('Outline', 'Danger');
  await canvas.writes('poster', "border: '1px solid var(--color-danger)'");
  await expect(canvas.field('Outline')).toHaveText('Danger');
  const thick = canvas.properties.getByRole('textbox', { name: 'Outline thickness' });
  await thick.fill('3');
  await thick.press('Enter');
  await canvas.writes('poster', "border: '3px solid var(--color-danger)'");
  await canvas.choose('Line', 'Dashed');
  await canvas.writes('poster', "border: '3px dashed var(--color-danger)'");
  await canvas.field('Outline').click();
  await page.getByRole('menuitemradio', { name: 'None', exact: true }).click();
  await expect.poll(() => canvas.source('poster')).not.toContain('border:');
});

test('several outlines take one color and keep the rest of their own', async ({ canvas, page }) => {
  await box(canvas);
  await canvas.choose('Outline', 'Danger');
  await canvas.choose('Line', 'Dashed');
  await canvas.writes('poster', "border: '1px dashed var(--color-danger)'");
  await canvas.click('Launch poster', 100, 300);
  await canvas.click('Launch poster', 250, 290, ['Shift']);
  await expect(canvas.picked).toHaveCount(2);
  await expect(canvas.field('Outline')).toHaveText('Mixed');
  await canvas.choose('Outline', 'Success');
  await canvas.writes('poster', "border: '1px dashed var(--color-success)'");
  await canvas.writes('poster', "border: '1px solid var(--color-success)'");
  // One color for fills that differ, also the one that the mixer opens with.
  await canvas.field('Fill').click();
  await page.getByRole('menuitem', { name: 'Another color' }).click();
  await mixer(page, 'fill').getByRole('textbox', { name: 'Color code' }).press('Enter');
  await expect.poll(() => canvas.source('poster').match(/background: '#000000'/g)?.length).toBe(2);
});

test('each color is in a list once', async ({ canvas, page }) => {
  await box(canvas);
  for (const list of ['Fill', 'Outline']) {
    await canvas.field(list).click();
    const looks = await page
      .locator('[role=menuitemradio] .dz-swatch')
      .evaluateAll((all) => all.map((el) => getComputedStyle(el).backgroundColor));
    expect(looks.length).toBeGreaterThan(5);
    expect(new Set(looks).size).toBe(looks.length);
    await page.keyboard.press('Escape');
  }
});

test('another color is mixed, shows at once and says that it is not in the kit', async ({
  canvas,
  page,
}) => {
  const before = canvas.source('poster');
  await box(canvas);
  await canvas.field('Fill').click();
  await page.getByRole('menuitem', { name: 'Another color' }).click();
  const open = mixer(page, 'fill');
  const code = open.getByRole('textbox', { name: 'Color code' });
  await expect(code).toBeFocused();
  // It opens at the field that it is for.
  const [here, field] = [(await open.boundingBox())!, (await canvas.field('Fill').boundingBox())!];
  expect(Math.abs(here.x + here.width - field.x - field.width)).toBeLessThan(12);
  await expect(open.getByRole('status')).toContainText('in the kit');
  const { violations } = await new AxeBuilder({ page }).include('.dz-mixer').analyze();
  expect(violations).toEqual([]);

  // Typed, it shows before it is written, and Escape takes it off again.
  const shown = canvas.frame('Launch poster').locator('[style*="rgb(18, 52, 86)"]');
  await code.fill('123456');
  await expect(open.getByRole('status')).toContainText('not in the kit');
  await expect(shown).toHaveCount(1);
  expect(canvas.source('poster')).toBe(before);
  await page.keyboard.press('Escape');
  await expect(open).toHaveCount(0);
  await expect(shown).toHaveCount(0);
  const fill = canvas.frame('Launch poster').locator('[style*="left: 48px"][style*="height"]');
  await expect(fill).toHaveAttribute('style', /background: var\(--color-accent\)/);
  await expect(canvas.field('Fill')).toBeFocused();
  expect(canvas.source('poster')).toBe(before);

  await page.keyboard.press('Enter');
  await page.getByRole('menuitem', { name: 'Another color' }).click();
  await code.fill('#123456');
  await code.press('Enter');
  await canvas.writes('poster', /background(Color)?: '#123456'/);
  await expect(open).toHaveCount(0);
  await expect(canvas.field('Fill')).toBeFocused();
  await expect(canvas.field('Fill')).toContainText('#123456');
  await page.keyboard.press('Control+z');
  await expect.poll(() => canvas.source('poster')).toBe(before);

  // A press elsewhere keeps what was typed, on what it was typed for, with how clear it is.
  await canvas.field('Fill').click();
  await page.getByRole('menuitem', { name: 'Another color' }).click();
  await code.fill('#12345680');
  await canvas.click('Launch poster', 480, 300);
  await canvas.writes('poster', /left: 48, top: 240[^}]*background: '#12345680'/);
  expect(canvas.source('poster')).toContain("background: 'var(--color-chart-3)'");
  await expect(open).toHaveCount(0);
});

test('a color is mixed by hand, with the pointer and with the arrow keys', async ({
  canvas,
  page,
}) => {
  await box(canvas);
  await canvas.field('Outline').click();
  await page.getByRole('menuitem', { name: 'Another color' }).click();
  const open = mixer(page, 'outline');
  const code = open.getByRole('textbox', { name: 'Color code' });
  await code.fill('#cc0000');
  const area = (await open.getByRole('slider', { name: 'Shade' }).boundingBox())!;
  await page.mouse.move(area.x + area.width - 1, area.y + 5);
  await page.mouse.down();
  await page.mouse.move(area.x + area.width + 40, area.y - 40, { steps: 3 });
  await page.mouse.up();
  await canvas.writes('poster', "border: '1px solid #ff0000'");
  await open.getByRole('slider', { name: 'Shade' }).press('Shift+ArrowDown');
  await canvas.writes('poster', "border: '1px solid #e60000'");
  await open.getByRole('slider', { name: 'Hue' }).press('ArrowRight');
  await canvas.writes('poster', "border: '1px solid #e60400'");
  // It stays open for the next try.
  await expect(open).toBeVisible();
});

test('another color can be chosen from the toolbar, for words as well', async ({
  canvas,
  page,
}) => {
  await canvas.click('Launch poster', 150, 125);
  const button = canvas.bar.getByRole('button', { name: /^Color: / });
  await button.click();
  await page.getByRole('menuitem', { name: 'Another color' }).click();
  const code = mixer(page, 'color').getByRole('textbox', { name: 'Color code' });
  await code.fill('#123456');
  await code.press('Enter');
  await canvas.writes('poster', "color: '#123456'");
  // The keyboard goes on with what is selected, as it does after a color of the kit.
  await expect(button).not.toBeFocused();
});

test('a picture is replaced from its properties, the toolbar and the right-click menu', async ({
  canvas,
  page,
}) => {
  await drop(page, await canvas.at('Launch poster', 500, 200), [SKETCH]);
  await canvas.writes('poster', 'src={picture1}');
  const img = canvas.frame('Launch poster').locator('img');
  await expect(img).toHaveJSProperty('naturalWidth', 80);
  await expect(canvas.properties.getByRole('textbox', { name: 'Height' })).toHaveAttribute(
    'placeholder',
    '60',
  );
  const [left] = /left: \d+, top: \d+(?=, width: 80)/.exec(canvas.source('poster'))!;
  const choose = async (press: () => Promise<void>, given: typeof SKETCH) => {
    const chooser = page.waitForEvent('filechooser');
    await press();
    const { name, type: mimeType, bytes: buffer } = given;
    const got = await chooser;
    expect(got.isMultiple()).toBe(false);
    await got.setFiles({ name, mimeType, buffer });
  };

  await choose(
    () => canvas.properties.getByRole('button', { name: 'Replace picture' }).click(),
    TALL,
  );
  await canvas.writes('poster', "from '../assets/tall.png';");
  await expect(img).toHaveJSProperty('naturalWidth', 40);
  // It keeps its place and its size, and stays picked.
  await canvas.writes('poster', new RegExp(`${left}, width: 80, height: 60, objectFit: 'cover'`));
  await expect(canvas.picked).toHaveCount(1);

  await choose(() => canvas.bar.getByRole('button', { name: 'Replace picture' }).click(), SKETCH);
  await expect(img).toHaveJSProperty('naturalWidth', 80);
  const [x, y] = await canvas.at('Launch poster', 500, 200);
  await page.mouse.click(x, y, { button: 'right' });
  await choose(() => page.getByRole('menuitem', { name: 'Replace the picture' }).click(), TALL);
  await expect(img).toHaveJSProperty('naturalWidth', 40);
  await page.keyboard.press('Control+z');
  await expect(img).toHaveJSProperty('naturalWidth', 80);
});

test('a heading has one row for its size', async ({ canvas }) => {
  await canvas.click('Launch poster', 150, 125);
  await expect(canvas.properties.getByText('Size', { exact: true })).toHaveCount(1);
});

test('the search for components is emptied by a button of its own', async ({ canvas, page }) => {
  await canvas.stage.focus();
  await page.getByRole('button', { name: 'Insert', exact: true }).click();
  const field = page.getByRole('searchbox', { name: 'Search components' });
  await expect(page.getByRole('button', { name: 'Clear the search' })).toHaveCount(0);
  await field.fill('butt');
  await expect(page.getByRole('button', { name: /^Button/ })).toBeVisible();
  await page.getByRole('button', { name: 'Clear the search' }).click();
  await expect(field).toHaveValue('');
  await expect(field).toBeFocused();
});

test('the size of several that differ is mixed', async ({ canvas, page }) => {
  const size = (name: string) => canvas.properties.getByRole('textbox', { name });
  await canvas.click('Launch poster', 150, 70);
  await canvas.click('Launch poster', 100, 125, ['Shift']);
  await expect(canvas.picked).toHaveCount(2);
  await expect(size('Height')).toHaveAttribute('placeholder', 'Mixed');
  await expect(size('Width')).toHaveAttribute('placeholder', 'Mixed');
  await expect(size('Left')).toHaveValue('48');
  await size('Height').fill('60');
  await page.keyboard.press('Enter');
  await expect(size('Height')).toHaveValue('60');
});

test('the align buttons for several artboards keep to the margin of the panel', async ({
  canvas,
  page,
}) => {
  await page.keyboard.press('Control+a');
  const row = canvas.properties.getByRole('group', { name: 'Align' });
  await expect(row).toBeVisible();
  const [a, panel] = [(await row.boundingBox())!, (await canvas.properties.boundingBox())!];
  expect(a.x - panel.x).toBeGreaterThanOrEqual(8);
  expect(panel.x + panel.width - a.x - a.width).toBeGreaterThanOrEqual(8);
  if (process.env.SHOTS) await page.screenshot({ path: '/tmp/several.png' });
});

// Text sizes and spaces that the kit does not have, and what the command menu finds for artboards.
import AxeBuilder from '@axe-core/playwright';
import { expect, test } from './canvas';

test('text takes any size, from the properties and typed into the list', async ({
  canvas,
  page,
}) => {
  await canvas.click('Launch poster', 150, 125);
  await canvas.field('Size').click();
  await page.getByRole('menuitem', { name: 'Another size' }).click();
  const open = page.getByRole('dialog', { name: 'Another size' });
  const field = open.getByRole('textbox', { name: 'Size in pixels' });
  await expect(field).toBeFocused();
  // Not while it is still coming in, when it is paler.
  await page.waitForFunction(() => document.getAnimations().length === 0);
  const { violations } = await new AxeBuilder({ page }).include('.dz-another').analyze();
  expect(violations).toEqual([]);
  const words = canvas.frame('Launch poster').getByText('One inbox for every approval');
  const before = canvas.source('poster');
  await field.fill('41');
  await expect(open.getByRole('status')).toContainText('not in the kit');
  await expect(words).toHaveCSS('font-size', '41px');
  await page.keyboard.press('Escape');
  await expect(words).not.toHaveCSS('font-size', '41px');
  await expect(canvas.field('Size')).toBeFocused();
  expect(canvas.source('poster')).toBe(before);

  // Typed at once into the open list, all of it counts.
  await page.keyboard.press('Enter');
  await expect(page.getByRole('menuitem', { name: 'Another size' })).toBeVisible();
  await page.keyboard.type('72');
  await page.keyboard.press('Enter');
  await canvas.writes('poster', 'fontSize: 72');
  await expect(canvas.field('Size')).toHaveText(/72 px\s*Off kit/);
  await expect(open).toHaveCount(0);
  // Also when the pointer opened it, and then the rest can be typed in the field.
  await canvas.field('Size').click();
  await page.keyboard.type('9');
  await expect(open).toBeVisible();
  await page.keyboard.type('6');
  await expect(words).toHaveCSS('font-size', '96px');
  await page.keyboard.press('Enter');
  await canvas.writes('poster', 'fontSize: 96');
});

test('the bar takes any size too, and a size of the kit goes by its name', async ({
  canvas,
  page,
}) => {
  await canvas.click('Launch poster', 150, 125);
  const button = canvas.bar.getByRole('button', { name: /^Text size: / });
  const field = page.getByRole('textbox', { name: 'Size in pixels' });
  await button.click();
  await page.getByRole('menuitem', { name: 'Another size' }).click();
  await field.fill('72');
  await field.press('ArrowUp');
  await field.press('Enter');
  await canvas.writes('poster', 'fontSize: 73');
  await expect(button).toHaveAccessibleName('Text size: 73 px, not from the kit');
  await button.click();
  await page.getByRole('menuitem', { name: 'Another size' }).click();
  await field.fill('17');
  // A press elsewhere keeps it, on what it was typed for.
  await canvas.click('Launch poster', 100, 300);
  await canvas.writes('poster', "fontSize: 'var(--size-body)'");
});

test('spaces say what they are in pixels and take a number', async ({ canvas, page }) => {
  await canvas.layers.getByRole('treeitem', { name: /^Inbox, phone/ }).press('ArrowRight');
  await canvas.layers.getByRole('treeitem', { level: 2 }).first().click();
  await expect(canvas.field('Gap')).toHaveText(/16 px\s*Step 4/);
  await canvas.field('Gap').click();
  await page.getByRole('menuitemradio', { name: /^24 px/ }).click();
  await canvas.writes('inbox-phone', /<Stack gap=\{\d\} padding=\{4\}/);
  await canvas.field('Gap').click();
  await page.getByRole('menuitem', { name: 'Another space' }).click();
  await page.getByRole('textbox', { name: 'Space in pixels' }).fill('10');
  await page.keyboard.press('Enter');
  await canvas.writes('inbox-phone', 'gap: 10');
  await expect(canvas.field('Gap')).toHaveText(/10 px\s*Off kit/);
  await page.keyboard.press('Control+z');
  await expect(canvas.field('Gap')).toHaveText(/24 px/);
});

test('the command menu finds artboards and printing by everyday words', async ({
  canvas,
  page,
}) => {
  await canvas.stage.focus();
  const search = page.getByRole('combobox');
  const first = page.getByRole('option').first();
  for (const [word, title] of [
    ['frame', /Artboard|artboard/],
    ['new', /Artboard|artboard|Text|Rectangle/],
    ['print', /^Export the design/],
    ['spacing', /^Set the (gap|padding|letter spacing)/],
    ['add phone', /^Add a phone artboard/],
  ] as const) {
    await page.keyboard.press('Control+k');
    await search.fill(word);
    await expect(first).toHaveAccessibleName(title);
    if (word !== 'add phone') await page.keyboard.press('Escape');
  }
  await page.keyboard.press('Enter');
  await expect(page.getByRole('button', { name: 'Phone, artboard, 390 by 844' })).toBeVisible();
  const phone = () =>
    [...canvas.studio.doc.getMap<string>('artboards').values()]
      .map((a) => JSON.parse(a) as { name: string; width: number; height: number })
      .find((a) => a.name.startsWith('Phone'));
  await expect.poll(phone).toMatchObject({ width: 390, height: 844 });
});

test('a number can be a sum, and what is neither is said', async ({ canvas, page }) => {
  await canvas.click('Launch poster', 100, 300);
  const left = canvas.properties.getByRole('textbox', { name: 'Left' });
  await left.fill('300+26');
  await page.keyboard.press('Enter');
  await canvas.writes('poster', 'left: 326');
  await expect(left).toHaveValue('326');
  await left.fill('50%');
  await page.keyboard.press('Enter');
  await expect(
    page.getByText('“50%” was not understood. Type a number, or a sum such as 300+26.'),
  ).toBeVisible();
  await expect(left).toHaveValue('326');
});

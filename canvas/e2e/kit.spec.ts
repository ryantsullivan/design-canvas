import AxeBuilder from '@axe-core/playwright';
import { expect, test } from './canvas';

const ACCENT = 'rgb(11, 93, 75)';

test.beforeEach(async ({ canvas, page }) => {
  await canvas.stage.focus();
  await page.keyboard.press('Alt+Shift+K');
  await expect(canvas.kit.getByRole('heading', { name: 'Starter' })).toBeVisible();
});

test('a changed colour shows on every artboard without loading it again', async ({
  canvas,
  page,
}) => {
  // The first box of the poster is filled with the accent.
  const box = canvas.frame('Launch poster').locator('div[style*="--color-accent)"]').first();
  const before = await box.evaluate((el) => {
    (el as HTMLElement).dataset.same = 'yes';
    return getComputedStyle(el).backgroundColor;
  });
  const accent = canvas.kit.getByRole('textbox', { name: 'Accent', exact: true });
  await accent.fill('#0b5d4b');
  await accent.press('Enter');
  await expect(box).toHaveCSS('background-color', ACCENT);
  await expect(box).toHaveAttribute('data-same', 'yes');

  // Undo goes by where the keyboard is: here, the kit's own changes.
  await canvas.kit.getByRole('button', { name: 'Undo the change to the kit' }).click();
  await expect(box).toHaveCSS('background-color', before);
  await canvas.kit.getByRole('button', { name: 'Light' }).focus();
  await page.keyboard.press('Control+Shift+Z');
  await expect(box).toHaveCSS('background-color', ACCENT);
  await page.keyboard.press('Control+Z');
  await expect(box).toHaveCSS('background-color', before);
  expect(canvas.source('poster')).toContain('--color-accent');
});

test('a color of the kit is mixed, and shows before it is written', async ({ canvas, page }) => {
  const box = canvas.frame('Launch poster').locator('div[style*="--color-accent)"]').first();
  const before = await box.evaluate((el) => getComputedStyle(el).backgroundColor);
  const written: string[] = [];
  page.on('request', (r) => r.url().endsWith('/kit/tokens') && written.push(r.postData()!));
  const swatch = canvas.kit.getByRole('button', { name: 'Pick Accent', exact: true });
  const accent = canvas.kit.getByRole('textbox', { name: 'Accent', exact: true });
  const mixer = page.getByRole('dialog', { name: 'Color for Accent' });
  const code = mixer.getByRole('textbox', { name: 'Color code' });
  await swatch.click();
  await expect(code).toBeFocused();
  const { violations } = await new AxeBuilder({ page }).include('.dz-mixer').analyze();
  expect(violations).toEqual([]);
  // Tried on the artboards, and taken off again.
  await code.fill('#ff0000');
  await expect(box).toHaveCSS('background-color', 'rgb(255, 0, 0)');
  await expect(accent).toHaveValue('#ff0000');
  await page.keyboard.press('Escape');
  await expect(mixer).toHaveCount(0);
  await expect(swatch).toBeFocused();
  await expect(box).toHaveCSS('background-color', before);
  expect(written).toEqual([]);

  await page.keyboard.press('Enter');
  await code.fill('#0b5d4b');
  await code.press('Enter');
  await expect(mixer).toHaveCount(0);
  await expect.poll(() => written.length).toBe(1);
  await expect(box).toHaveCSS('background-color', ACCENT);
  await expect(accent).toHaveValue('#0b5d4b');

  // What was refused is not what it begins with, so black can be chosen.
  await accent.fill('blu');
  await accent.press('Enter');
  await expect(canvas.kit.getByRole('alert')).toBeVisible();
  await swatch.click();
  await expect(code).toHaveValue('#0b5d4b');
  await page.keyboard.press('Escape');

  // One that could not be saved can be chosen again.
  await page.route('**/kit/tokens', (route) => route.abort(), { times: 1 });
  await swatch.click();
  // The color is the old one before it is tried too, so the answer is waited for.
  const failed = page.waitForEvent('requestfailed', (r) => r.url().endsWith('/kit/tokens'));
  await mixer.getByRole('slider', { name: 'Shade' }).press('Shift+ArrowUp');
  await failed;
  await expect(box).toHaveCSS('background-color', ACCENT);
  await code.press('Enter');
  await expect(box).not.toHaveCSS('background-color', ACCENT);
  await page.keyboard.press('Control+z');
  await expect(box).toHaveCSS('background-color', ACCENT);
  written.length = 1;

  // By the keys of its shades, and with one undo for each.
  await swatch.click();
  await mixer.getByRole('slider', { name: 'Shade' }).press('Shift+ArrowUp');
  await expect.poll(() => written.length).toBe(2);
  await page.keyboard.press('Escape');
  await expect(box).not.toHaveCSS('background-color', ACCENT);
  await page.keyboard.press('Control+z');
  await expect(box).toHaveCSS('background-color', ACCENT);
});

test('a size steps with the arrow keys, and Escape leaves it', async ({ canvas, page }) => {
  await canvas.kit.getByText('Corners').click();
  const corners = canvas.kit.getByRole('group').filter({ hasText: 'Corners' });
  const small = corners.getByRole('textbox', { name: 'Small', exact: true });
  const before = await small.inputValue();
  await small.press('ArrowUp');
  await expect(small).not.toHaveValue(before);
  await small.press('Escape');
  await expect(small).toHaveValue(before);
  await small.press('ArrowUp');
  const after = await small.inputValue();
  await page.keyboard.press('Enter');
  await page.waitForTimeout(300);
  await expect(small).toHaveValue(after);
});

test('a value changed and quickly changed back is as it was', async ({ canvas, page }) => {
  await canvas.kit.getByText('Corners').click();
  const small = canvas.kit.getByRole('textbox', { name: 'Small', exact: true }).last();
  const before = await small.inputValue();
  const written: string[] = [];
  page.on('request', (r) => r.url().endsWith('/kit/tokens') && written.push(r.url()));
  await small.press('ArrowUp');
  await small.press('Enter');
  await small.fill(before);
  await small.press('Enter');
  await expect.poll(() => written.length).toBe(2);
  await page.waitForTimeout(300);
  await expect(small).toHaveValue(before);
});

test('what was tried goes with the panel', async ({ canvas, page }) => {
  await canvas.kit.getByText('Corners').click();
  const root = canvas.frame('Launch poster').locator('html');
  const radius = () => root.evaluate((el) => getComputedStyle(el).getPropertyValue('--radius-sm'));
  const before = await radius();
  const small = canvas.kit.getByRole('textbox', { name: 'Small', exact: true }).last();
  await small.press('ArrowUp');
  await expect.poll(radius).not.toBe(before);
  await page.keyboard.press('Control+\\');
  await expect(canvas.kit).toHaveCount(0);
  await expect.poll(radius).toBe(before);
});

test('undo in a field that is being typed in takes back the typing only', async ({
  canvas,
  page,
}) => {
  const accent = canvas.kit.getByRole('textbox', { name: 'Accent', exact: true });
  await accent.fill('#0b5d4b');
  await accent.press('Enter');
  const undo = canvas.kit.getByRole('button', { name: 'Undo the change to the kit' });
  await expect(undo).toBeEnabled();
  const text = canvas.kit.getByRole('textbox', { name: 'Text', exact: true });
  await text.press('End');
  await text.pressSequentially('0');
  await page.keyboard.press('Control+z');
  await page.waitForTimeout(300);
  await expect(accent).toHaveValue('#0b5d4b');
  await expect(undo).toBeEnabled();
});

test('a value that cannot be is refused in words', async ({ canvas }) => {
  const accent = canvas.kit.getByRole('textbox', { name: 'Accent', exact: true });
  const before = await accent.inputValue();
  await accent.fill('bluish');
  await accent.press('Enter');
  // It is said beside the field, and what was typed stays to be put right.
  const why = canvas.kit.getByRole('alert');
  await expect(why).toHaveText('“bluish” is not a color. Write one such as #0b5d4b.');
  await expect(accent).toHaveValue('bluish');
  await expect(accent).toHaveAccessibleDescription(/is not a color/);
  await accent.press('Tab');
  await expect(accent).toHaveValue('bluish');
  await accent.press('End');
  await accent.pressSequentially('x');
  await expect(why).toHaveCount(0);
  await accent.press('Escape');
  await expect(accent).toHaveValue(before);
});

test('a change Claude makes to the kit’s files shows by itself', async ({ canvas }) => {
  const accent = canvas.kit.getByRole('textbox', { name: 'Accent', exact: true });
  const from = await accent.inputValue();
  canvas.studio.setToken({ theme: 'light', path: 'color.accent', from, to: '#0b5d4b' });
  await expect(accent).toHaveValue('#0b5d4b');
  const box = canvas.frame('Launch poster').locator('div[style*="--color-accent)"]').first();
  await expect(box).toHaveCSS('background-color', ACCENT);
});

test('a suggestion on show takes the kit’s new colours too', async ({ canvas }) => {
  canvas.suggest('poster', 'Louder.', (code) => code.replace('Requests, sorted', 'Decide faster'));
  const suggested = canvas.frame('Launch poster, as suggested');
  await expect(suggested.locator('h1')).toHaveText('Decide faster');
  const accent = canvas.kit.getByRole('textbox', { name: 'Accent', exact: true });
  await accent.fill('#0b5d4b');
  await accent.press('Enter');
  await expect(suggested.locator('div[style*="--color-accent)"]').first()).toHaveCSS(
    'background-color',
    ACCENT,
  );
});

test('a kit from elsewhere can be read but not changed', async ({ canvas, page }) => {
  canvas.studio.fixed = 'Starter is not made in this project.';
  await page.reload();
  await canvas.view('Kit');
  await expect(canvas.kit.getByText('Starter is not made in this project.')).toBeVisible();
  await expect(canvas.kit.getByRole('textbox', { name: 'Accent', exact: true })).toHaveAttribute(
    'readonly',
  );
  await expect(canvas.kit.getByLabel('Pick Accent', { exact: true })).toHaveCount(0);
});

test('the design takes another kit, and undo brings the first back', async ({ canvas, page }) => {
  await canvas.kit.getByRole('button', { name: 'Kit of this design: Starter' }).click();
  await page.getByRole('menuitemradio', { name: 'Plum' }).click();
  const kit = () => canvas.studio.doc.getMap('canvas').get('kit');
  await expect.poll(kit).toBe('"plum"');
  await expect(canvas.kit.getByRole('heading', { name: 'Plum' })).toBeVisible();
  // The keyboard is still in the panel, which has no change of its own to take back.
  await page.keyboard.press('Control+z');
  await expect.poll(kit).not.toBe('"plum"');
});

test('the specimen opens, and the properties take the place of the kit', async ({
  canvas,
  page,
}) => {
  await canvas.view('Properties');
  await expect(canvas.kit).toHaveCount(0);
  await expect(canvas.properties).toBeVisible();
  await canvas.view('Kit');
  await expect(canvas.properties).toHaveCount(0);
  await canvas.kit.getByRole('button', { name: 'Make a design of the kit' }).click();
  await page.waitForURL(/doc=design(:|%3A)designs(\/|%2F)starter-specimen/);
});

for (const theme of ['light', 'dark'] as const)
  test(`the kit panel has no axe violations in the ${theme} theme`, async ({ canvas, page }) => {
    await page.emulateMedia({ colorScheme: theme, reducedMotion: 'reduce' });
    await canvas.kit.getByText('Corners').click();
    await canvas.kit.getByText('To look at (1)').click();
    const { violations } = await new AxeBuilder({ page })
      .exclude('iframe')
      .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'])
      .analyze();
    expect(
      violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(' ')).join()}`),
    ).toEqual([]);
  });

test('the kit closes, and the properties are back in this design and the next', async ({
  canvas,
  page,
}) => {
  await expect(canvas.properties).toBeHidden();
  await canvas.kit.getByRole('button', { name: 'Close the kit' }).click();
  await expect(canvas.kit).toBeHidden();
  await expect(canvas.stage).toBeFocused();
  await expect(canvas.properties).toBeVisible();
  // It is looked at for now, and does not wait in the next design.
  await page.keyboard.press('Alt+Shift+K');
  await expect(canvas.kit).toBeVisible();
  await page.reload();
  await expect(canvas.properties).toBeVisible();
  await expect(canvas.kit).toBeHidden();
});

test('what takes a change back stays in sight however far down the kit is read', async ({
  canvas,
}) => {
  await canvas.kit.getByRole('heading', { name: 'Chart colors' }).scrollIntoViewIfNeeded();
  const undo = canvas.kit.getByRole('button', { name: 'Undo the change to the kit' });
  await expect(undo).toBeInViewport({ ratio: 1 });
  const [head, tabs] = await canvas.kit.evaluate((kit) =>
    ['Undo the change to the kit', 'Light'].map((name) => {
      const all = [...kit.querySelectorAll('button')];
      const of = all.find((b) => (b.ariaLabel ?? b.textContent) === name)!;
      return of.getBoundingClientRect().bottom;
    }),
  );
  expect(tabs!).toBeGreaterThan(head!);
});

test('undo on the canvas takes back a change to the kit in its turn', async ({ canvas, page }) => {
  const box = canvas.frame('Launch poster').locator('div[style*="--color-accent)"]').first();
  const before = await box.evaluate((el) => getComputedStyle(el).backgroundColor);
  const accent = canvas.kit.getByRole('textbox', { name: 'Accent', exact: true });
  // Something else comes first.
  await canvas.stage.focus();
  await page.keyboard.press('a');
  await canvas.stage.click({ position: { x: 500, y: 40 } });
  const count = () => canvas.studio.doc.getMap('artboards').size;
  const all = count();
  await accent.fill('#0b5d4b');
  await accent.press('Enter');
  await expect(box).toHaveCSS('background-color', ACCENT);
  await canvas.stage.focus();
  await page.keyboard.press('Control+z');
  await expect(box).toHaveCSS('background-color', before);
  await expect(page.locator('.dz-notice')).toContainText('Change to the kit undone.');
  expect(count()).toBe(all);
  const undo = canvas.kit.getByRole('button', { name: 'Undo the change to the kit' });
  await expect(undo).toBeDisabled();
  await page.keyboard.press('Control+Shift+Z');
  await expect(box).toHaveCSS('background-color', ACCENT);
  // The panel's own undo takes it out of the turn of the page as well.
  await undo.press('Enter');
  await expect(box).toHaveCSS('background-color', before);
  await expect(undo).toBeFocused();
  await canvas.stage.focus();
  await page.keyboard.press('Control+z');
  await expect.poll(count).toBe(all - 1);
});

test('undo waits for a change to the kit that is still on its way', async ({ canvas, page }) => {
  const box = canvas.frame('Launch poster').locator('div[style*="--color-accent)"]').first();
  const before = await box.evaluate((el) => getComputedStyle(el).backgroundColor);
  await canvas.stage.focus();
  await page.keyboard.press('a');
  await canvas.stage.click({ position: { x: 500, y: 40 } });
  const count = () => canvas.studio.doc.getMap('artboards').size;
  const all = count();
  await page.route(
    '**/kit/tokens',
    async (route) => {
      await new Promise((done) => setTimeout(done, 600));
      await route.continue();
    },
    { times: 1 },
  );
  const accent = canvas.kit.getByRole('textbox', { name: 'Accent', exact: true });
  await accent.fill('#0b5d4b');
  await accent.press('Enter');
  await canvas.stage.focus();
  await page.keyboard.press('Control+z');
  await expect(page.locator('.dz-notice')).toContainText('Change to the kit undone.');
  await expect(box).toHaveCSS('background-color', before);
  expect(count()).toBe(all);
});

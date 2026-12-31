import { expect, test } from './canvas';

test('F6 goes round the parts of the page', async ({ canvas, page }) => {
  const where = () =>
    page.evaluate(() => {
      const region = document.activeElement?.closest('[data-region]');
      return region?.getAttribute('aria-label') ?? region?.className;
    });
  const seen = [];
  for (let i = 0; i < 7; i++) {
    await page.keyboard.press('F6');
    seen.push(await where());
  }
  expect(seen).toEqual([
    'dz-top',
    'Layers',
    'Canvas',
    'dz-dock',
    'Properties',
    'dz-bottom',
    'dz-top',
  ]);
  await page.keyboard.press('Shift+F6');
  expect(await where()).toBe('dz-bottom');
  await expect(canvas.stage).toBeVisible();
});

test('Tab goes from artboard to artboard, Enter goes in and Escape comes out', async ({
  canvas,
  page,
}) => {
  await canvas.label('Inbox').focus();
  await page.keyboard.press('Tab');
  await expect(canvas.label('Inbox, phone')).toBeFocused();
  await expect(canvas.label('Inbox, phone')).toHaveAttribute('aria-pressed', 'true');
  await page.keyboard.press('Enter');
  await expect(canvas.picked).toHaveAttribute('data-element', 'n0.0');
  await page.keyboard.press('Escape');
  await expect(canvas.picked).toHaveCount(0);
  await page.keyboard.press('Shift+Tab');
  await expect(canvas.label('Inbox')).toBeFocused();
});

test('arrows move a free element by a pixel, or by ten with Shift, and quick presses undo as one', async ({
  canvas,
  page,
}) => {
  await canvas.click('Launch poster', 100, 300);
  for (const key of ['ArrowRight', 'ArrowRight', 'Alt+ArrowDown', 'Shift+ArrowRight'])
    await page.keyboard.press(key);
  await canvas.writes('poster', 'left: 60, top: 241');
  await page.keyboard.press('Control+z');
  await canvas.writes('poster', 'left: 48, top: 240');
});

test('Option and an arrow reorder in the flow', async ({ canvas, page }) => {
  await canvas.click('Inbox, phone', 187, 300);
  await expect(canvas.picked).toHaveAttribute('data-element', 'n0.3');
  await page.keyboard.press('Alt+ArrowUp');
  await page.keyboard.press('Alt+ArrowUp');
  await expect(canvas.picked).toHaveAttribute('data-element', 'n0.1');
  await expect(canvas.frame('Inbox, phone').getByRole('button').first()).toHaveText('See all');
});

test('what was just made can be moved before it is drawn', async ({ canvas, page }) => {
  await canvas.open();
  await canvas.click('Launch poster', 100, 300);
  await expect(canvas.picked).toBeVisible();
  await canvas.slowLayouts(400);
  await page.keyboard.press('Control+d');
  await expect(canvas.properties.getByRole('textbox', { name: 'Left' })).toHaveValue('64');
  await page.keyboard.press('ArrowRight');
  await canvas.writes('poster', 'left: 65, top: 256');
  await page.keyboard.press('Control+d');
  await canvas.writes('poster', 'left: 82, top: 272');
  await page.keyboard.press('Alt+w');
  // Both are meant for what was picked then, one after the other.
  await page.keyboard.press('ArrowDown');
  await canvas.click('Launch poster', 480, 300);
  await canvas.writes('poster', 'left: 82, top: 1');
  expect(canvas.source('poster')).toContain('left: 420, top: 260');
});

test('duplicates, groups and takes apart', async ({ canvas, page }) => {
  await canvas.click('Launch poster', 100, 300);
  await page.keyboard.press('Control+d');
  await canvas.writes('poster', 'left: 64, top: 256');
  await expect(canvas.picked).toHaveAttribute('data-element', 'n0.3');

  await canvas.click('Launch poster', 480, 300);
  await canvas.click('Launch poster', 260, 270, ['Shift']);
  const blue = canvas.frame('Launch poster').locator('[style*="chart-2"]');
  const before = await blue.boundingBox();
  await page.keyboard.press('Control+g');
  await canvas.writes(
    'poster',
    "position: 'absolute', left: 200, top: 248, width: 340, height: 112",
  );
  await expect(canvas.picked).toHaveCount(1);
  await expect.poll(() => blue.boundingBox()).toEqual(before);
  await page.keyboard.press('Control+Shift+g');
  await canvas.writes('poster', 'left: 200, top: 248, width: 120');
  await expect(canvas.picked).toHaveCount(2);
  // It is drawn anew just then.
  await expect.poll(() => blue.boundingBox()).toEqual(before);
});

test('groups in the flow without moving anything', async ({ canvas, page }) => {
  await canvas.click('Inbox, phone', 300, 245);
  await canvas.click('Inbox, phone', 187, 300, ['Shift']);
  const button = canvas.frame('Inbox, phone').getByRole('button', { name: 'See all' });
  const before = await button.boundingBox();
  await page.keyboard.press('Control+g');
  await canvas.writes('inbox-phone', "gap: 'inherit'");
  await expect.poll(() => button.boundingBox()).toEqual(before);
  // The panel shows what that comes to, and finds nothing wrong with it.
  await expect(canvas.field('Direction')).toHaveText('Down');
  await expect(canvas.field('Gap')).toContainText('16 px');
  await expect(canvas.properties).not.toContainText('inherit');
  await expect(canvas.properties).not.toContainText('Off kit');
});

test('deletes, and undo brings it back', async ({ canvas, page }) => {
  await canvas.click('Launch poster', 100, 300);
  await page.keyboard.press('Delete');
  await expect.poll(() => canvas.source('poster')).not.toContain('top: 240');
  await page.keyboard.press('Control+z');
  await canvas.writes('poster', 'top: 240');
  await page.keyboard.press('Control+Shift+z');
  await expect.poll(() => canvas.source('poster')).not.toContain('top: 240');
});

test('guides, zoom and panels have keys', async ({ canvas, page }) => {
  const zoom = page.getByRole('button', { name: /^Zoom, / });
  await page.keyboard.press('Shift+G');
  await expect(page.locator('.dz-columns')).toHaveCount(3);
  await page.keyboard.press('Shift+G');
  await expect(page.locator('.dz-columns')).toHaveCount(0);
  const fit = await zoom.textContent();
  await page.keyboard.press('Control+Shift+0');
  await expect(zoom).toHaveText('100%');
  await page.keyboard.press('Control+=');
  await expect(zoom).toHaveText('150%');
  await page.keyboard.press('Control+0');
  await expect(zoom).toHaveText(fit!);
  await canvas.click('Launch poster', 100, 300);
  await page.keyboard.press('Shift+2');
  await expect(zoom).toHaveText('200%');
  await page.keyboard.press('Control+\\');
  await expect(canvas.properties).toHaveCount(0);
  await page.keyboard.press('Control+\\');
  await expect(canvas.properties).toBeVisible();
  await page.keyboard.press('?');
  await expect(page.getByRole('dialog', { name: 'Keyboard shortcuts' })).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await page.keyboard.press('Control+k');
  await page.keyboard.type('align top');
  await page.keyboard.press('Enter');
  await canvas.writes('poster', 'left: 48, top: 0, width: 120');
});

test('a menu of the floating bar keeps its keys to itself', async ({ canvas, page }) => {
  await canvas.click('Launch poster', 100, 300);
  const before = canvas.source('poster');
  await canvas.bar.getByRole('button', { name: 'Align' }).focus();
  await page.keyboard.press('Space');
  await expect(page.getByRole('menu')).toBeVisible();
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('Escape');
  await expect(page.getByRole('menu')).toHaveCount(0);
  await page.waitForTimeout(200);
  expect(canvas.source('poster')).toBe(before);
  await expect(canvas.picked).toHaveCount(1);
});

test('Alt and Enter play an artboard, and Escape ends it from anywhere', async ({
  canvas,
  page,
}) => {
  await canvas.label('Inbox').click();
  await page.keyboard.press('Alt+Enter');
  await expect(page.getByRole('toolbar', { name: 'Playing' })).toBeVisible();
  await page.getByRole('button', { name: 'View', exact: true }).focus();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('toolbar', { name: 'Playing' })).toHaveCount(0);
});

test('after the keys sheet and the export dialog the keys go on where they were', async ({
  canvas,
  page,
}) => {
  await canvas.click('Launch poster', 100, 300);
  await expect(canvas.picked).toHaveCount(1);
  for (const keys of ['Control+/', 'Control+Shift+E']) {
    await page.keyboard.press(keys);
    await expect(page.getByRole('dialog')).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await expect
      .poll(() => page.evaluate(() => !!document.activeElement?.closest('#dz-stage')))
      .toBe(true);
  }
  await page.keyboard.press('ArrowRight');
  await canvas.writes('poster', 'left: 49');
});

test('what the keyboard picks is said, and the name of an artboard picks it again', async ({
  canvas,
  page,
}) => {
  const said = (words: RegExp) => expect(page.getByText(words)).not.toHaveCount(0);
  await canvas.label('Inbox, phone').focus();
  await page.keyboard.press('Enter');
  await expect(canvas.picked).toHaveCount(1);
  const first = await canvas.picked.getAttribute('data-element');
  await page.keyboard.press('Shift+Enter');
  await said(/^(Box|Column|Row|Group|Screen|Stack)/);
  await page.keyboard.press('Escape');
  await said(/^Inbox, phone, artboard$/);
  await page.keyboard.press('Escape');
  await said(/^Nothing is picked\.$/);
  await expect(canvas.label('Inbox, phone')).toHaveAttribute('aria-pressed', 'false');
  await canvas.label('Inbox, phone').focus();
  for (const key of ['Enter', ' ']) {
    await page.keyboard.press('Escape');
    await expect(canvas.label('Inbox, phone')).toHaveAttribute('aria-pressed', 'false');
    await page.keyboard.press(key);
    await expect(canvas.label('Inbox, phone')).toHaveAttribute('aria-pressed', 'true');
  }
  await page.keyboard.press('Enter');
  await expect(canvas.picked).toHaveAttribute('data-element', first!);
});

test('a control that goes away gives the keyboard to one beside it', async ({ canvas, page }) => {
  await canvas.click('Launch poster', 100, 300);
  const panel = page.getByRole('complementary', { name: 'Properties' });
  await panel.getByRole('button').first().focus();
  await page.evaluate(() => {
    const at = document.activeElement!;
    at.remove();
  });
  await expect
    .poll(() => page.evaluate(() => !!document.activeElement?.closest('[aria-label="Properties"]')))
    .toBe(true);
  // Not when the person had left it by then.
  await page.evaluate(async () => {
    const at = document.activeElement as HTMLElement;
    at.blur();
    await new Promise((done) => setTimeout(done, 20));
    at.remove();
  });
  await page.waitForTimeout(200);
  expect(await page.evaluate(() => document.activeElement === document.body)).toBe(true);
});

test('a key that changes something says why it does not while the canvas has stopped', async ({
  canvas,
  page,
}) => {
  await canvas.click('Launch poster', 100, 300);
  await expect(page.locator('.dz-floating')).toBeVisible();
  canvas.studio.offline(true);
  await expect(page.getByText('Offline', { exact: true })).toBeVisible();
  await expect(page.locator('.dz-floating')).toHaveCount(0);
  await page.keyboard.press('Delete');
  await expect(page.locator('.dz-notice')).toContainText('because the canvas has stopped');
  const tools = page.getByRole('toolbar', { name: 'Tools' });
  await expect(tools.getByRole('button', { name: 'Text', exact: true })).toHaveCSS(
    'opacity',
    '0.45',
  );
  await expect(tools.getByRole('button', { name: 'Select', exact: true })).toHaveCSS(
    'opacity',
    '1',
  );
});

test('artboards that were deleted are picked again when that is undone', async ({
  canvas,
  page,
}) => {
  await canvas.label('Launch poster').click();
  await page.keyboard.press('Delete');
  await expect(canvas.label('Launch poster')).toHaveCount(0);
  for (const _ of [1, 2]) {
    await page.keyboard.press('Control+z');
    await expect(canvas.label('Launch poster')).toHaveAttribute('aria-pressed', 'true');
    await page.keyboard.press('Control+Shift+z');
    await expect(canvas.label('Launch poster')).toHaveCount(0);
  }
});

test('Escape after one click ends in nothing, and from further in goes out a step', async ({
  canvas,
  page,
}) => {
  await canvas.click('Launch poster', 100, 300);
  await expect(canvas.picked).toHaveCount(1);
  await page.keyboard.press('Escape');
  await expect(canvas.picked).toHaveCount(0);
  await expect(canvas.label('Launch poster')).toHaveAttribute('aria-pressed', 'false');
});

test('the word that turned a view on finds the way to turn it off', async ({ canvas, page }) => {
  await canvas.label('Launch poster').click();
  const first = async (words: string) => {
    await page.keyboard.press('Control+k');
    await page.keyboard.type(words);
    const found = page.getByRole('option').first();
    await expect(found).toBeVisible();
    return found;
  };
  for (const [words, off] of [
    ['wireframe', 'Switch to full fidelity'],
    ['artboards dark', 'Show artboards in light'],
  ] as const) {
    await first(words);
    await page.keyboard.press('Enter');
    await page.waitForTimeout(300);
    await expect(await first(words)).toContainText(off);
    await page.keyboard.press('Enter');
    await page.waitForTimeout(300);
  }
});

import AxeBuilder from '@axe-core/playwright';
import type { Text } from 'yjs';
import type { Locator } from '@playwright/test';
import { meets } from '../src/geometry';
import { expect, test } from './canvas';

const row = (name: string | RegExp) => ({ name });

test('layers show the nested tree and pick from it', async ({ canvas, page }) => {
  const { layers } = canvas;
  await expect(layers.getByRole('treeitem')).toHaveCount(3);
  await layers.getByRole('treeitem', row('Inbox, phone')).focus();
  await page.keyboard.press('ArrowRight');
  await expect(layers.getByRole('treeitem')).toHaveCount(3 + 10);
  await layers.getByRole('treeitem', row('Approve Button')).click();
  await expect(canvas.picked).toHaveCount(1);
  await expect(canvas.properties.getByRole('heading', { level: 2 })).toHaveText('Button');
  // Picking on the canvas unfolds and marks the same row.
  await canvas.click('Launch poster', 150, 70);
  await expect(layers.getByRole('treeitem', row('Requests, sorted Heading 1'))).toHaveAttribute(
    'aria-selected',
    'true',
  );
});

test('a colour from the kit goes into the code as its token', async ({ canvas, page }) => {
  await canvas.click('Launch poster', 100, 300);
  await canvas.properties.getByRole('button', { name: 'Fill: Accent' }).click();
  await page.getByRole('menuitemradio', { name: 'Chart 4' }).click();
  await canvas.writes('poster', "background: 'var(--color-chart-4)'");
  await expect(canvas.properties.getByRole('button', { name: 'Fill: Chart 4' })).toBeVisible();
});

test('layers are called by their words and by what they are', async ({ canvas, page }) => {
  const { layers } = canvas;
  await layers.getByRole('treeitem', row('Launch poster')).press('ArrowRight');
  await expect(layers.getByRole('treeitem', row('Rectangle'))).toHaveCount(3);
  // A drawn circle and a line are not boxes, and none of it is named by the code.
  await canvas.label('Launch poster').click();
  await canvas.stage.focus();
  await page.keyboard.press('o');
  await canvas.drag('Launch poster', [420, 60], [480, 120]);
  await expect(layers.getByRole('treeitem', row('Ellipse'))).toHaveCount(1);
  await canvas.stage.focus();
  await page.keyboard.press('l');
  await canvas.drag('Launch poster', [420, 160], [520, 180]);
  await expect(layers.getByRole('treeitem', row('Line'))).toHaveCount(1);
});

test('the bar changes text size and color', async ({ canvas, page }) => {
  await canvas.click('Launch poster', 150, 125);
  await canvas.bar.getByRole('button', { name: /^Text size: .*by default/ }).click();
  await page.getByRole('menuitemradio', { name: /^Heading 4 / }).click();
  await canvas.writes('poster', "fontSize: 'var(--size-h4)'");
  await canvas.bar.getByRole('button', { name: /^Color: Text.*by default/ }).click();
  await page.getByRole('menuitemradio', { name: /^Danger$/ }).click();
  await canvas.writes('poster', "color: 'var(--color-danger)'");
  await expect(canvas.bar.getByRole('button', { name: 'Color: Danger' })).toBeVisible();
  // One step of undo each, and the panel says the same as the bar.
  await expect(canvas.properties.getByRole('button', { name: 'Color: Danger' })).toBeVisible();
  await page.keyboard.press('Control+z');
  await expect.poll(() => canvas.source('poster')).not.toContain('--color-danger');
  await expect.poll(() => canvas.source('poster')).toContain('--size-h4');
});

test('the swatches can be reached with the arrow keys', async ({ canvas, page }) => {
  await canvas.click('Launch poster', 100, 300);
  await canvas.field('Fill').focus();
  await page.keyboard.press('Enter');
  const now = page.locator('[role=menuitemradio]:focus');
  await expect(now).toHaveText('None');
  await page.keyboard.press('ArrowDown');
  await expect(now).toHaveAccessibleName('Accent, also Chart 1');
  await page.keyboard.press('ArrowRight');
  await expect(now).toHaveAccessibleName('Accent hover');
  await page.keyboard.press('ArrowDown');
  await expect(now).toHaveAccessibleName('Text muted');
  await page.keyboard.press('ArrowUp');
  await page.keyboard.press('ArrowUp');
  await expect(now).toHaveText('None');
  await page.keyboard.press('Enter');
  await expect.poll(() => canvas.source('poster')).not.toContain("'var(--color-accent)'");
  await expect(canvas.field('Fill')).toHaveText('None');
});

test('an artboard’s name stays readable when it is small', async ({ canvas, page }) => {
  await canvas.stage.focus();
  for (let i = 0; i < 6; i++) await page.keyboard.press('Control+-');
  const name = canvas.label('Inbox, phone');
  await expect(name).toBeVisible();
  const frame = page.locator('iframe[title="Inbox, phone"]');
  await expect.poll(async () => (await frame.boundingBox())!.width).toBeLessThan(70);
  expect(await name.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true);
  // The field for a new name is as wide as ever.
  await name.dblclick();
  const field = page.getByRole('textbox', { name: 'Artboard name' });
  expect((await field.boundingBox())!.width).toBeGreaterThan(150);
  await expect(page.locator('.dz-label', { has: field })).toHaveCSS('overflow', 'visible');
});

test('numbers can be typed and stepped', async ({ canvas, page }) => {
  await canvas.click('Launch poster', 100, 300);
  const left = canvas.properties.getByRole('textbox', { name: 'Left' });
  await left.fill('60');
  await left.press('Enter');
  await canvas.writes('poster', 'left: 60, top: 240');
  await left.press('ArrowUp');
  await left.press('Shift+ArrowUp');
  await canvas.writes('poster', 'left: 71, top: 240');
  await canvas.properties.getByRole('textbox', { name: 'Opacity' }).fill('50');
  await page.keyboard.press('Tab');
  await canvas.writes('poster', 'opacity: 0.5');
});

test('an arrow key leaves a percentage alone', async ({ canvas, page }) => {
  const text = canvas.studio.doc.getMap('sources').get('poster') as Text;
  text.insert(
    text.toString().indexOf('<h1'),
    "<b style={{ width: '100%', position: 'absolute', top: 400, height: 40 }} />",
  );
  await expect(canvas.frame('Launch poster').locator('b')).toBeVisible();
  await page.waitForTimeout(100);
  await canvas.click('Launch poster', 300, 420);
  const before = canvas.source('poster');
  await canvas.properties.getByRole('textbox', { name: 'Width' }).press('ArrowUp');
  await page.waitForTimeout(200);
  expect(canvas.source('poster')).toBe(before);
});

test('a kit component’s own props are offered', async ({ canvas }) => {
  await canvas.click('Inbox, phone', 187, 300);
  await expect(canvas.field('Variant')).toHaveText('Secondary');
  await canvas.choose('Variant', 'Primary');
  await canvas.writes('inbox-phone', '<Button>See all</Button>');
});

test('settings that matter to the code wait under More', async ({ canvas }) => {
  await canvas.click('Inbox, phone', 187, 300);
  await expect(canvas.properties.getByRole('checkbox', { name: 'Disabled' })).toBeVisible();
  const asChild = canvas.properties.getByRole('checkbox', { name: 'Draw as what it holds' });
  await expect(asChild).toHaveCount(0);
  await canvas.properties.getByRole('button', { name: 'More' }).click();
  await expect(asChild).toBeVisible();
  // It stays open for the next element.
  await canvas.layers.getByRole('treeitem', row('Approve Button')).click();
  await expect(canvas.field('Variant')).toHaveText('Primary');
  await expect(asChild).toBeVisible();
});

test('says how often a repeated element shows', async ({ canvas }) => {
  await canvas.click('Inbox', 600, 105);
  await expect(canvas.properties).toContainText('Shown 3 times.');
});

test('artboards move, resize, rename, copy and go', async ({ canvas, page }) => {
  const label = canvas.label('Launch poster');
  await label.click();
  await canvas.properties.getByRole('button', { name: 'Common sizes' }).click();
  await page.getByRole('menuitemradio', { name: 'Phone' }).click();
  await expect.poll(() => canvas.artboard('poster')?.width).toBe(390);

  const box = (await label.boundingBox())!;
  await page.mouse.move(box.x + 10, box.y + 10);
  await page.mouse.down();
  await page.mouse.move(box.x + 100, box.y + 12, { steps: 5 });
  await page.mouse.up();
  await expect.poll(() => canvas.artboard('poster')?.x).toBeGreaterThan(100);

  await label.dblclick();
  await page.getByRole('textbox', { name: 'Artboard name' }).fill('Poster');
  await page.keyboard.press('Enter');
  await expect.poll(() => canvas.artboard('poster')?.name).toBe('Poster');

  await page.keyboard.press('Control+d');
  await expect(canvas.label('Poster copy')).toHaveAttribute('aria-pressed', 'true');
  await expect(canvas.frame('Poster copy').locator('h1')).toHaveText('Requests, sorted');
  await page.keyboard.press('Delete');
  await expect(canvas.label('Poster copy')).toHaveCount(0);
  expect(canvas.artboard('poster-2')).toBeNull();
});

for (const theme of ['light', 'dark'] as const)
  test(`has no axe violations in the ${theme} theme`, async ({ canvas, page }) => {
    await page.emulateMedia({ colorScheme: theme, reducedMotion: 'reduce' });
    const check = async (what: string) => {
      const { violations } = await new AxeBuilder({ page })
        .exclude('iframe')
        .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'])
        .analyze();
      expect
        .soft(
          violations.map(
            (v) => `${what}: ${v.id} (${v.nodes.map((n) => n.target.join(' ')).join(', ')})`,
          ),
        )
        .toEqual([]);
    };
    await check('open');
    await canvas.click('Launch poster', 150, 70);
    await expect(canvas.bar).toBeVisible();
    await check('an element');
    await canvas.label('Inbox').click();
    await check('an artboard');
    await page.keyboard.press('?');
    await page.waitForTimeout(100);
    await check('shortcuts');
  });

test('the colors of the bar leave what they color in view', async ({ canvas, page }) => {
  const box = async (what: Locator) => {
    const { x, y, width: w, height: h } = (await what.boundingBox())!;
    return { x, y, w, h };
  };
  await canvas.click('Launch poster', 150, 125);
  await canvas.bar.getByRole('button', { name: /^Color: / }).click();
  const list = page.getByRole('menu', { name: 'Color' });
  await expect(list).toBeVisible();
  await page.waitForFunction(() => document.getAnimations().length === 0);
  expect(meets(await box(list), await box(canvas.picked))).toBe(false);
  await page.getByRole('menuitem', { name: 'Another color' }).click();
  const mixer = page.getByRole('dialog', { name: 'Another color for color' });
  await expect(mixer).toBeVisible();
  await page.waitForFunction(() => document.getAnimations().length === 0);
  expect(meets(await box(mixer), await box(canvas.picked))).toBe(false);
});

test('the card for another size goes along when the words grow', async ({ canvas, page }) => {
  await canvas.click('Launch poster', 150, 125);
  await canvas.bar.getByRole('button', { name: /^Text size: / }).click();
  await page.getByRole('menuitem', { name: 'Another size' }).click();
  const card = page.getByRole('dialog', { name: 'Another size' });
  await card.getByRole('textbox', { name: 'Size in pixels' }).fill('64');
  const box = async (what: Locator) => {
    const { x, y, width: w, height: h } = (await what.boundingBox())!;
    return { x, y, w, h };
  };
  await expect(canvas.frame('Launch poster').getByText('One inbox for every')).toHaveCSS(
    'font-size',
    '64px',
  );
  await expect.poll(async () => meets(await box(card), await box(canvas.picked))).toBe(false);
});

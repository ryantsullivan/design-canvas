// The top bar, and how the page makes do with less room.
import AxeBuilder from '@axe-core/playwright';
import type { Locator, Page } from '@playwright/test';
import { crowded, expect, resized, test } from './canvas';
import { claudeMenu, more, reviewButton } from './bar';

const over = (page: Page) => page.locator('[data-over]');

test('the top bar is short, and the View menu has the rest', async ({ canvas, page }) => {
  const bar = page.locator('.dc-topbar-actions');
  await expect(bar.locator('button:visible')).toHaveCount(9); // Review is two halves.
  await page.getByRole('button', { name: 'View', exact: true }).click();
  const item = (name: string) => page.getByRole('menuitemcheckbox', { name });
  await expect(item('Layers')).toBeChecked();
  expect(await page.getByRole('menu').locator('.dc-menu-item').count()).toBeLessThanOrEqual(12);
  // What shows on the artboards is one step further.
  const inner = page.getByRole('menuitem', { name: 'On the artboards' });
  await inner.press('ArrowRight');
  await expect(item('Layout guides')).not.toBeChecked();
  await item('Layout guides').click();
  await page.getByRole('button', { name: 'View', exact: true }).click();
  await inner.press('ArrowRight');
  await expect(item('Layout guides')).toBeChecked();
  await page.keyboard.press('ArrowLeft');
  await item('Layers').click();
  await expect(canvas.layers).toHaveCount(0);
});

for (const width of [1440, 1024, 900, 800, 720, 560, 500])
  test(`everything is in reach at ${width} pixels`, async ({ canvas, page }) => {
    await page.setViewportSize({ width, height: 760 });
    await expect(canvas.stage).toBeVisible();
    await expect.poll(() => crowded(page)).toEqual([]);
    // Something wide in the dock does not push the rest out either.
    await page.keyboard.press('n');
    await expect(page.locator('.dz-dock [aria-pressed="true"]')).toHaveAccessibleName(
      'Sticky note',
    );
    await expect.poll(() => crowded(page)).toEqual([]);
  });

test('the top bar gives up its words first, and the title and Export last', async ({
  canvas,
  page,
}) => {
  const button = (name: string) => page.getByRole('button', { name, exact: true });
  const title = page.locator('.dz-title-name');
  const at = async (width: number) => {
    await page.setViewportSize({ width, height: 760 });
    await expect(canvas.stage).toBeVisible();
  };
  const whole = () => title.evaluate((el) => el.scrollWidth <= el.clientWidth + 1);
  const stays = async () => {
    for (const name of ['Insert', 'Undo', 'Present', 'Export'])
      await expect(button(name)).toBeVisible();
    expect(await whole()).toBe(true);
  };
  await at(1440);
  await expect(button('View')).toBeVisible();
  await expect(more(page)).toBeHidden();
  await stays();

  await at(720);
  await expect(button('Export').locator('.dc-bar-word')).toHaveCSS('position', 'absolute');
  await expect(button('Redo')).toBeVisible();
  await expect(more(page)).toBeHidden();
  await stays();

  // Its own views and redo go into a menu before the title is cut.
  await at(560);
  await expect(button('View')).toBeHidden();
  await stays();
  await more(page).click();
  for (const name of [/^Redo/, /^Find/, /^Command menu/])
    await expect(page.getByRole('menuitem', { name })).toBeVisible();
  await expect(page.getByRole('menuitem', { name: /^Export/ })).toHaveCount(0);
  // The menu goes with its button when there is room again.
  await at(1440);
  await expect(page.getByRole('menu')).toHaveCount(0);
  await expect(button('View')).toBeVisible();

  // "Saved" is a dot in the end, and still says so.
  await at(370);
  await expect(page.locator('.dc-connection')).toHaveText('Saved');
  await page.locator('.dc-connection').hover();
  await expect(page.getByRole('tooltip')).toHaveText('Saved');
  await at(1440);

  // A long title makes the bar fold sooner, as far as a good part of it shows.
  await title.click();
  await page.keyboard.type('Approvals for travel, equipment and everything else we ask for');
  await page.keyboard.press('Enter');
  await at(740);
  await expect(more(page)).toBeVisible();
  expect(await title.evaluate((el) => el.clientWidth)).toBeGreaterThanOrEqual(199);
  // Nothing moves while it is renamed.
  await title.click();
  await expect(page.locator('.dz-title-field')).toBeVisible();
  await expect(more(page)).toBeVisible();
  await page.keyboard.press('Escape');
  await at(500);
  await expect(button('Export')).toBeVisible();
  expect(await title.evaluate((el) => el.clientWidth)).toBeGreaterThanOrEqual(87);
  await expect.poll(() => crowded(page)).toEqual([]);
});

test('one panel at a time lies over a narrow canvas', async ({ canvas, page }) => {
  await page.setViewportSize({ width: 768, height: 760 });
  // The canvas comes first, whatever was open in a wide window.
  await expect(over(page)).toHaveCount(0);
  await expect(canvas.layers).toHaveCount(0);
  await canvas.view('Layers');
  await expect(canvas.layers).toBeVisible();
  await canvas.view('Properties');
  await expect(canvas.properties).toBeFocused();
  await expect(canvas.layers).toHaveCount(0);

  await page.keyboard.press('Escape');
  await expect(over(page)).toHaveCount(0);
  await expect(canvas.stage).toBeFocused();

  // A press beside it closes it and still does what it does.
  await canvas.view('Properties');
  await expect(canvas.properties).toBeVisible();
  await canvas.click('Launch poster', 150, 70);
  await expect(over(page)).toHaveCount(0);
  await expect(canvas.picked).toHaveCount(1);

  // The list of comments counts as one.
  await canvas.view('Kit');
  await expect(canvas.kit).toBeVisible();
  await reviewButton(page).click();
  const list = page.getByRole('complementary', { name: 'All comments' });
  await expect(list).toBeVisible();
  await expect(canvas.kit).toHaveCount(0);
  await canvas.view('Version history');
  await expect(list).toHaveCount(0);
  await page.getByRole('button', { name: 'Close the version history' }).click();
  await expect(over(page)).toHaveCount(0);

  // A wide window has its panels as they were left.
  await page.setViewportSize({ width: 1440, height: 760 });
  await expect(canvas.layers).toBeVisible();
  await expect(canvas.properties).toBeVisible();
});

test('Escape in a field gives up what is typed before the panel goes', async ({ canvas, page }) => {
  await resized(page, 768, 760);
  await canvas.click('Launch poster', 100, 300);
  await expect(canvas.picked).toHaveCount(1);
  await canvas.view('Properties');
  await expect(page.getByRole('menu')).toHaveCount(0);
  await expect(over(page)).toHaveCount(1);
  const left = canvas.properties.getByRole('textbox', { name: 'Left' });
  const was = await left.inputValue();
  await left.fill('999');
  await expect(left).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(left).toHaveValue(was);
  await expect(canvas.properties).toBeVisible();
  await expect(canvas.picked).toHaveCount(1);
  await page.keyboard.press('Escape');
  await expect(over(page)).toHaveCount(0);
  await expect(canvas.picked).toHaveCount(1);
});

test('a press on the canvas saves what is typed in the panel it closes', async ({
  canvas,
  page,
}) => {
  await page.setViewportSize({ width: 768, height: 760 });
  await canvas.click('Launch poster', 100, 300);
  await canvas.view('Properties');
  await canvas.properties.getByRole('textbox', { name: 'Left' }).fill('77');
  await canvas.click('Launch poster', 150, 70);
  await expect(over(page)).toHaveCount(0);
  await canvas.writes('poster', 'left: 77');
});

test('playing in a narrow window ends with one Escape, and leaves a panel open', async ({
  canvas,
  page,
}) => {
  canvas.link('inbox', 'inbox-phone', { trigger: 'delay', delay: 1500 });
  await page.setViewportSize({ width: 768, height: 760 });
  await canvas.label('Inbox').click();
  await reviewButton(page).click();
  await expect(page.locator('.dz-threads')).toBeVisible();
  await page.keyboard.press('Alt+Enter');
  await canvas.view('Layers');
  await expect(canvas.layers).toBeVisible();
  await expect(page.locator('.dz-playbar-name')).toHaveText('Inbox, phone');
  await expect(canvas.layers).toBeVisible();
  await page.getByRole('button', { name: 'Close the panel' }).click();
  await reviewButton(page).focus();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('toolbar', { name: 'Playing' })).toHaveCount(0);
});

test('a comment’s card keeps its place when it is pressed beside the list', async ({
  canvas,
  page,
}) => {
  await page.setViewportSize({ width: 1100, height: 760 });
  await canvas.view('Layers');
  await canvas.click('Launch poster', 100, 300);
  await page.keyboard.press('Shift+C');
  await page.keyboard.type('Make it warmer');
  await page.keyboard.press('Control+Enter');
  const card = page.locator('[data-card]');
  await reviewButton(page).click();
  const list = page.locator('.dz-threads');
  await list.getByRole('button', { name: /Make it warmer/ }).click();
  await card.getByRole('textbox').click();
  await expect(card.getByRole('textbox')).toBeFocused();
  await expect(list).toBeVisible();
});

test('Escape closes the panel while a comment is open on the canvas', async ({ canvas, page }) => {
  await page.setViewportSize({ width: 768, height: 760 });
  await canvas.click('Launch poster', 100, 300);
  await page.keyboard.press('Shift+C');
  const card = page.locator('[data-card]');
  await expect(card).toBeVisible();
  await canvas.view('Kit');
  await expect(canvas.kit).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(over(page)).toHaveCount(0);
  await expect(card).toBeVisible();
});

test('the layers stay beside the canvas a while longer', async ({ canvas, page }) => {
  await page.setViewportSize({ width: 900, height: 760 });
  await expect(canvas.layers).toBeVisible();
  await expect(canvas.properties).toHaveCount(0);
  await canvas.view('Properties');
  await expect(canvas.properties).toBeVisible();
  await expect(canvas.layers).toBeVisible();
});

test('the narrowest windows have the rest under More, for the keyboard too', async ({
  canvas,
  page,
}) => {
  await page.setViewportSize({ width: 370, height: 760 });
  await claudeMenu(page).click();
  await page.getByRole('menuitemradio', { name: /^Always suggest/ }).click();
  await expect
    .poll(() => canvas.studio.doc.getMap('canvas').get('mode'))
    .toBe(JSON.stringify('suggest'));

  await more(page).focus();
  await page.keyboard.press('Enter');
  const layers = page.getByRole('menuitemcheckbox', { name: 'Layers' });
  await layers.focus();
  const box = (await page.getByRole('menu').last().boundingBox())!;
  expect(box.x).toBeGreaterThanOrEqual(0);
  expect(box.x + box.width).toBeLessThanOrEqual(370);
  await page.keyboard.press('Enter');
  await expect(canvas.layers).toBeVisible();
  await page.getByRole('button', { name: 'Close the panel' }).click();
  await expect(canvas.layers).toHaveCount(0);

  await more(page).click();
  await page.getByRole('menuitem', { name: 'Export', exact: true }).click();
  await page.getByRole('menuitem', { name: /^As a picture/ }).click();
  await expect(page.getByRole('dialog', { name: 'Export the design' })).toBeVisible();
});

test('tools without room are under More tools', async ({ canvas, page }) => {
  await page.setViewportSize({ width: 370, height: 760 });
  const dock = page.getByRole('toolbar', { name: 'Tools' });
  await expect(dock.getByRole('button', { name: 'Sticky note' })).toHaveCount(0);
  await dock.getByRole('button', { name: 'More tools' }).click();
  await page.getByRole('menuitem', { name: 'Sticky note' }).click();
  await expect(dock.getByRole('button', { name: 'Sticky note' })).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  await expect(canvas.stage).toHaveAttribute('data-tool', 'note');
});

for (const theme of ['light', 'dark'] as const)
  test(`narrow windows have no axe violations in the ${theme} theme`, async ({ canvas, page }) => {
    await page.emulateMedia({ colorScheme: theme, reducedMotion: 'reduce' });
    const check = async (what: string) => {
      await page.waitForFunction(() => document.getAnimations().length === 0);
      const { violations } = await new AxeBuilder({ page })
        .exclude('iframe')
        .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'])
        .analyze();
      expect
        .soft(violations.map((v) => `${what}: ${v.id} (${v.nodes.map((n) => n.html).join(', ')})`))
        .toEqual([]);
    };
    await page.getByRole('button', { name: 'View', exact: true }).click();
    await check('View');
    await page.keyboard.press('Escape');
    await page.setViewportSize({ width: 768, height: 760 });
    await check('768');
    await canvas.view('Kit');
    await expect(canvas.kit).toBeVisible();
    await check('a panel over the canvas');
    await page.setViewportSize({ width: 500, height: 760 });
    await check('500');
    await more(page).click();
    await check('More');
  });

test('the toolbar of the selection stays beside a panel that lies over the canvas', async ({
  canvas,
  page,
}) => {
  await page.setViewportSize({ width: 720, height: 760 });
  await canvas.label('Inbox, phone').click();
  await expect(canvas.bar).toBeVisible();
  const box = async (what: Locator) => (await what.boundingBox())!;
  await page.keyboard.press('Shift+H');
  await expect(over(page)).toHaveCount(1);
  await expect
    .poll(async () => {
      const [bar, panel] = [await box(canvas.bar), await box(over(page))];
      return bar.x >= 0 && bar.x + bar.width <= panel.x;
    })
    .toBe(true);
  if (process.env.SHOTS) await page.screenshot({ path: '/tmp/narrow.png' });
});

test('the signs beside the last artboard are in the window when all of it is shown', async ({
  canvas,
  page,
}) => {
  await resized(page, 720, 450);
  await page.keyboard.press('Shift+1');
  const name = canvas.label('Inbox, phone');
  await expect
    .poll(async () => {
      const box = (await name.boundingBox())!;
      return box.x + box.width;
    })
    .toBeLessThan(720 - 60);
});

test('what lies over the canvas stays beside a panel in a narrow window', async ({
  canvas,
  page,
}) => {
  canvas.suggest('poster', 'Shorter.', (code) => code.replace('sorted', 'done'));
  canvas.suggest('inbox', 'Clearer.', (code) => code.replace('Three requests', 'All three'));
  const bar = page.locator('.dc-review-bar');
  await expect(bar).toBeVisible();
  await page.setViewportSize({ width: 720, height: 760 });
  await canvas.click('Launch poster', 100, 300);
  await expect(canvas.bar).toBeVisible();
  const parts = [page.locator('.dz-dock'), bar, canvas.bar];
  const high = async () => (await bar.boundingBox())!.height;
  for (const [name, side] of [
    ['Properties', 'right'],
    ['Layers', 'left'],
  ] as const) {
    await canvas.view(name);
    await expect(over(page)).toBeVisible();
    // On one line, also with a panel beside it.
    await expect.poll(high).toBeLessThan(50);
    const under = async () => {
      const panel = await over(page).boundingBox();
      // One panel goes before the other comes.
      if (!panel) return 'no panel';
      const all = await Promise.all(parts.map((part) => part.boundingBox()));
      return all.map((b) =>
        !b
          ? 'gone'
          : side === 'right'
            ? b.x >= 0 && b.x + b.width <= panel.x
            : b.x >= panel.x + panel.width && b.x + b.width <= 720,
      );
    };
    await expect.poll(under).toEqual([true, true, true]);
  }
});

test('at 400% zooming goes to what there is, at a size to read', async ({ canvas, page }) => {
  await resized(page, 360, 225);
  await page.reload();
  const zoom = page.locator('.dz-bottom').getByText(/^\d+%$/);
  await expect(zoom).toHaveText('50%');
  const inbox = page.locator('iframe[title="Inbox"]');
  await expect(inbox).toBeInViewport();
  for (let i = 0; i < 3; i++) await page.keyboard.press('Control+-');
  for (let i = 0; i < 4; i++) await page.keyboard.press('Control+=');
  const seen = await page.evaluate(() =>
    [...document.querySelectorAll('iframe')].some((f) => {
      const { left, right, top, bottom } = f.getBoundingClientRect();
      return left < 360 && right > 0 && top < 150 && bottom > 60;
    }),
  );
  expect(seen).toBe(true);
  await canvas.label('Inbox, phone').focus();
  await page.keyboard.press('Shift+2');
  await expect(zoom).toHaveText(/^([5-9]\d|1\d\d)%$/);
  await expect(canvas.bar).toBeVisible();
});

test('a long name on the last artboard does not move the row out of the middle', async ({
  canvas,
  page,
}) => {
  await resized(page, 1100, 760);
  const sides = async () => {
    const boxes = await page
      .locator('.dz-artboard')
      .evaluateAll((all) => all.map((e) => e.getBoundingClientRect()));
    const [left, right] = [
      Math.min(...boxes.map((b) => b.left)),
      Math.max(...boxes.map((b) => b.right)),
    ];
    return [Math.round(left), Math.round(right)];
  };
  await page.keyboard.press('Shift+1');
  await expect.poll(async () => (await sides())[0]).toBeGreaterThan(0);
  await page.waitForTimeout(400);
  const before = await sides();
  await canvas.label('Inbox, phone').focus();
  await page.keyboard.press('F2');
  await page.keyboard.type('The inbox on a phone with every request that waits for an answer');
  await page.keyboard.press('Enter');
  await page.keyboard.press('Shift+1');
  await page.waitForTimeout(400);
  expect(await sides()).toEqual(before);
});

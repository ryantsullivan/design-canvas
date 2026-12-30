// What an artboard works out for itself: fills, line heights, tweaks and components that are dropped.
import { expect } from '@playwright/test';
import type { Canvas } from './canvas';
import { DESIGN, test, type Engine } from './engine';

const has = (engine: Engine, id: string, what: RegExp) =>
  expect.poll(() => engine.source(id), { timeout: 10_000 }).toMatch(what);
async function draw(engine: Engine, code: string, more = '') {
  const read = await engine.call('read_design', { artboard: 'poster' });
  const based_on = /\\"version\\": ?\\"(\w+)\\"/.exec(read)?.[1];
  const source = `${more}export default function Poster({ size = 56 }) {\n  return (\n    ${code}\n  );\n}\n`;
  await engine.call('write_artboard', { artboard: 'poster', based_on, source });
}
const swatch = (canvas: Canvas, name: string) =>
  canvas
    .field(name)
    .locator('.dz-swatch')
    .first()
    .evaluate((el) => {
      const within = [el, ...el.querySelectorAll('*')].map((e) => getComputedStyle(e));
      return within.map((s) => `${s.backgroundColor} ${s.backgroundImage}`).join(' | ');
    });

test('a tint and a gradient have the swatch that the artboard draws', async ({
  engine,
  canvas,
  page,
}) => {
  // The page has an accent of its own, so the kit gets another one.
  const light = { accent: '#0b7a3e' };
  await engine.call('kit_from', { id: 'moss', label: 'Moss', description: 'Quiet greens', light });
  const file = `${DESIGN}/canvas.json`;
  engine.put(file, JSON.stringify({ ...engine.manifest(), kit: 'moss' }));
  const at = (left: number, background: string) =>
    `<div style={{ position: 'absolute', left: ${left}, top: 40, width: 200, height: 140, background: '${background}' }} />`;
  await draw(
    engine,
    `<div style={{ position: 'relative', width: '100%', height: '100%' }}>
      ${at(40, 'linear-gradient(90deg, var(--color-accent), #ffffff)')}
      ${at(280, 'color-mix(in srgb, var(--color-accent) 60%, transparent)')}
    </div>`,
  );
  await expect(canvas.frame('Launch poster').locator('[style*=color-mix]')).toHaveCount(1);
  await canvas.click('Launch poster', 100, 100);
  await expect(canvas.field('Fill')).toContainText(/gradient/i);
  await expect.poll(() => swatch(canvas, 'Fill')).toContain('gradient(90deg, rgb(11, 122, 62)');
  await canvas.click('Launch poster', 340, 100);
  await expect
    .poll(() => swatch(canvas, 'Fill'))
    .toMatch(/0\.043\d* 0\.478\d* 0\.243\d* \/ 0\.6|11, 122, 62, 0\.6/);
  await page.keyboard.press('Escape');
});

test('a line height is a share of the size of the words, and is typed as one', async ({
  engine,
  canvas,
  page,
}) => {
  await draw(
    engine,
    `<div style={{ padding: 40 }}><p style={{ margin: 0, fontSize: 40, lineHeight: 1.05 }}>Doors at nine</p></div>`,
  );
  await expect(canvas.frame('Launch poster').getByText('Doors at nine')).toBeVisible();
  await canvas.click('Launch poster', 80, 60);
  await expect(canvas.field('Line height')).toContainText('1.05');
  await expect(canvas.field('Line height')).not.toContainText('px');
  await canvas.field('Line height').click();
  await page.keyboard.type('1.35');
  await expect(
    page.getByRole('dialog', { name: 'Another line height' }).getByRole('textbox'),
  ).toHaveValue('1.35');
  await page.keyboard.press('Enter');
  await has(engine, 'poster', /lineHeight: ["']?1\.35/);
  await expect(canvas.field('Line height')).toContainText('1.35');
  await canvas.field('Line height').click();
  await page.keyboard.type('.9');
  await page.keyboard.press('Enter');
  await has(engine, 'poster', /lineHeight: ["']?0\.9/);
});

test('what has a tweak goes onto another artboard as it looks', async ({
  engine,
  canvas,
  page,
}) => {
  await page.context().grantPermissions(['clipboard-read', 'clipboard-write']);
  await draw(
    engine,
    `<div style={{ padding: 40 }}><h1 style={{ margin: 0, fontSize: size }}>Open day</h1></div>`,
    `export const tweaks = { size: { type: 'slider', label: 'Size', min: 20, max: 90, value: 56 } };\n\n`,
  );
  await expect(canvas.frame('Launch poster').getByText('Open day')).toBeVisible();
  const slider = canvas.properties.getByRole('slider', { name: 'Size' });
  await canvas.label('Launch poster').click();
  await slider.focus();
  await page.keyboard.press('ArrowRight');
  await expect(canvas.frame('Launch poster').getByText('Open day')).toHaveCSS('font-size', '57px');
  await canvas.click('Launch poster', 80, 70);
  await page.keyboard.press('Control+c');
  await canvas.label('Inbox, phone').click();
  await page.keyboard.press('Control+v');
  await has(engine, 'inbox-phone', /fontSize: 57[^]*Open day/);
  await expect(canvas.frame('Inbox, phone').getByText('Open day')).toHaveCSS('font-size', '57px');
  // On its own artboard the copy follows the slider too.
  await canvas.click('Launch poster', 80, 70);
  await page.keyboard.press('Control+c');
  await page.keyboard.press('Control+v');
  await expect.poll(() => engine.source('poster').match(/fontSize: size/g)?.length).toBe(2);
});

test('a small component lies with its middle under the pointer that drops it', async ({
  engine,
  canvas,
  page,
}) => {
  await draw(engine, `<div style={{ position: 'relative', width: '100%', height: '100%' }} />`);
  await page.getByRole('button', { name: 'Insert', exact: true }).click();
  const tile = page.locator('.dz-insert').getByRole('button', { name: 'Badge', exact: true });
  await tile.scrollIntoViewIfNeeded();
  const from = (await tile.boundingBox())!;
  const [x, y] = await canvas.at('Launch poster', 300, 400);
  await page.mouse.move(from.x + 20, from.y + 20);
  await page.mouse.down();
  await page.mouse.move(x - 30, y - 30, { steps: 5 });
  await page.mouse.move(x, y, { steps: 4 });
  await page.mouse.up();
  await has(engine, 'poster', /<Badge/);
  const middle = () =>
    canvas
      .frame('Launch poster')
      .locator('.k-badge')
      .evaluate((el) => {
        const { left, top, width, height } = el.getBoundingClientRect();
        return Math.hypot(left + width / 2 - 300, top + height / 2 - 400);
      });
  await expect.poll(middle).toBeLessThan(3);
});

test('a screen of another size plays in the middle of where the first one is', async ({
  engine,
  canvas,
  page,
}) => {
  const links = [{ from: 'inbox-phone', to: 'inbox', transition: 'instant' }];
  await engine.call('link', { links });
  await canvas.label('Inbox, phone').click();
  await page.keyboard.press('Alt+Enter');
  await expect(page.locator('.dz-screen[data-shows="now"]')).toHaveAttribute(
    'data-screen',
    'inbox-phone',
  );
  // It comes into view first.
  await page.waitForTimeout(600);
  const box = (await page.locator('iframe[title="Inbox, phone, playing"]').boundingBox())!;
  await page.mouse.click(box.x + box.width / 2, box.y + box.height - 8);
  await expect(page.locator('.dz-screen[data-shows="now"]')).toHaveAttribute(
    'data-screen',
    'inbox',
  );
  const boxes = () =>
    page.evaluate(() => {
      const of = (what: string) => document.querySelector(what)!.getBoundingClientRect();
      const [now, start] = [
        of('iframe[title="Inbox, playing"]'),
        of('[data-artboard="inbox-phone"] iframe'),
      ];
      return Math.abs(now.x + now.width / 2 - start.x - start.width / 2);
    });
  await expect.poll(boxes).toBeLessThan(2);
});

test('an artboard with a gradient behind it says so, and a wide component keeps its line', async ({
  engine,
  canvas,
  page,
}) => {
  const over = 'linear-gradient(90deg, #0b7a3e, #ffffff)';
  await draw(
    engine,
    `<div style={{ position: 'relative', width: '100%', height: '100%', background: '${over}' }} />`,
  );
  await expect(canvas.frame('Launch poster').locator('[style*=gradient]')).toHaveCount(1);
  await canvas.label('Launch poster').click();
  const field = canvas.field('Color', canvas.properties.locator('[data-field="background"]'));
  await expect(field).toContainText('Gradient');
  // Dropped by the edge, it is measured where it has room.
  await page.getByRole('button', { name: 'Insert', exact: true }).click();
  const tile = page.locator('.dz-insert').getByRole('button', { name: 'Button', exact: true });
  const from = (await tile.boundingBox())!;
  const wide = (engine.manifest().artboards as { id: string; width: number }[]).find(
    (a) => a.id === 'poster',
  )!.width;
  const [x, y] = await canvas.at('Launch poster', wide - 10, 300);
  await page.mouse.move(from.x + 20, from.y + 20);
  await page.mouse.down();
  await page.mouse.move(x - 30, y - 30, { steps: 5 });
  await page.mouse.move(x, y, { steps: 4 });
  await page.mouse.up();
  await has(engine, 'poster', /<Button/);
  const gap = () =>
    canvas
      .frame('Launch poster')
      .locator('.k-button')
      .evaluate((el, wide) => Math.abs(el.getBoundingClientRect().right - wide), wide);
  await expect.poll(gap).toBeLessThan(2);
});

test('a line and a stroke on a dark artboard have the color of its words', async ({
  engine,
  canvas,
  page,
}) => {
  await draw(
    engine,
    `<div style={{ position: 'relative', width: '100%', height: '100%', background: '#101a3a', color: '#ffffff' }} />`,
  );
  const frame = canvas.frame('Launch poster');
  await expect(frame.locator('[style*="16, 26, 58"]')).toHaveCount(1);
  await canvas.label('Launch poster').click();
  for (const [i, key] of ['l', 'p'].entries()) {
    await page.keyboard.press(key);
    const [x, y] = await canvas.at('Launch poster', 100, 150 + 150 * i);
    await page.mouse.move(x, y);
    await page.mouse.down();
    await page.mouse.move(x + 60, y + 20, { steps: 5 });
    await page.mouse.up();
    await expect(frame.locator('svg')).toHaveCount(i + 1);
    await expect(frame.locator('svg').nth(i)).toHaveCSS('stroke', 'rgb(255, 255, 255)');
    await page.keyboard.press('v');
  }
});

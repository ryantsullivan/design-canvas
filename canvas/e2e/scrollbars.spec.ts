// With the scrollbars that people have, which a browser under test hides: none lies in a design.
import { expect } from '@playwright/test';
import { test } from './engine';

test.use({
  launchOptions: async ({ launchOptions }, run) =>
    run({ ...launchOptions, ignoreDefaultArgs: ['--hide-scrollbars'] }),
});

test('what goes over the edge of an artboard is cut off without a scrollbar', async ({
  engine,
  canvas,
  page,
}) => {
  const box = (left: number, bottom: number) =>
    `<div style={{ position: 'absolute', left: ${left}, bottom: ${bottom}, width: 300, height: 90, background: 'var(--color-accent)' }} />`;
  const code = (inside: string) =>
    `import { BarChart } from '@kit';
export default function Screen() {
  return <main style={{ position: 'relative', height: '100%' }}>${inside}</main>;
}`;
  const chart = `<div style={{ position: 'absolute', left: 20, right: 20, bottom: 10 }}><BarChart label="Berths" height={170} x="month" data={['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun'].map((month, i) => ({ month, amount: 20 + i }))} series={[{ key: 'amount', label: 'Amount' }]} /></div>`;
  const size = { width: 660, height: 600 };
  await engine.call('add_artboard', {
    artboards: [
      { name: 'Over the side', source: code(box(500, 100)), ...size },
      { name: 'Chart', source: code(chart), ...size },
      { name: 'Long', source: code(box(100, -400)), ...size },
    ],
  });
  await expect(canvas.frame('Chart').locator('.k-chart svg').first()).toBeAttached();
  const room = (name: string) =>
    canvas
      .frame(name)
      .locator('html')
      .evaluate((e) => ({
        w: e.clientWidth,
        h: e.clientHeight,
        down: e.scrollHeight - e.clientHeight,
      }));
  await expect.poll(() => room('Over the side')).toEqual({ w: 660, h: 600, down: 0 });
  await expect.poll(() => room('Chart')).toEqual({ w: 660, h: 600, down: 0 });
  // Also where the design says on its body what goes over the side.
  await canvas
    .frame('Long')
    .locator('body')
    .evaluate((e) => (e.style.overflowX = 'hidden'));
  // A longer screen still scrolls.
  await expect.poll(() => room('Long')).toEqual({ w: 660, h: 600, down: 400 });
  expect(page.viewportSize()!.width).toBe(await page.evaluate(() => innerWidth));
});

test('the export dialog has one scrollbar in a low window', async ({ canvas, page }) => {
  await page.setViewportSize({ width: 720, height: 450 });
  await canvas.stage.focus();
  await page.keyboard.press('Control+Shift+e');
  const form = page.locator('.dz-export-form');
  await expect(form).toBeVisible();
  const over = (e: Element) => e.scrollHeight - e.clientHeight;
  expect(await form.evaluate(over)).toBeGreaterThan(0);
  for (
    let at = form.locator('..');
    await at.evaluate((e) => e !== document.body);
    at = at.locator('..')
  )
    expect(await at.evaluate(over)).toBe(0);
});

test('the names of artboards beside each other are level', async ({ engine, canvas, page }) => {
  const board = (name: string, x: number, y: number, width: number) => ({
    name,
    source: 'export default function Screen() { return <main />; }',
    ...{ x, y, width, height: 800 },
  });
  await engine.call('add_artboard', {
    artboards: [
      board('Large', 0, 3000, 900),
      ...[0, 1, 2, 3].map((i) => board(`Card ${i}`, i * 440, 3920, 390)),
      // Too far away to be in their row.
      board('Alone', 2400, 3920, 390),
    ],
  });
  const names = page.locator('.dz-label-name', { hasText: /^Card \d$/ });
  await expect(names).toHaveCount(4);
  await canvas.stage.focus();
  await page.keyboard.press('Shift+1');
  const seen = () =>
    names.evaluateAll((all) =>
      all.map((e) => [e.getBoundingClientRect().y, getComputedStyle(e).fontSize].join()),
    );
  await expect.poll(async () => new Set(await seen()).size).toBe(1);
  const alone = page.locator('.dz-label', { hasText: 'Alone' });
  await expect(alone).not.toHaveAttribute('data-tight');
  // They are close under the large one, which is why they are smaller there.
  const zoom = (await page.locator('iframe[title="Large"]').boundingBox())!.width / 900;
  expect(120 * zoom).toBeLessThan(22);
  expect(120 * zoom).toBeGreaterThan(12);
});

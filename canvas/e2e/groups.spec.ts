// A group in a design is as large as what it holds, whatever happens to that.
import type { Canvas } from './canvas';
import { expect, test } from './canvas';

const outline = async (canvas: Canvas) => {
  const [x0, y0] = await canvas.at('Launch poster', 0, 0);
  const b = (await canvas.picked.boundingBox())!;
  const [x1] = await canvas.at('Launch poster', 100, 0);
  const zoom = (x1 - x0) / 100;
  return [(b.x - x0) / zoom, (b.y - y0) / zoom, b.width / zoom, b.height / zoom].map(Math.round);
};
const near = (all: number[]) => all.map((n) => expect.closeTo(n, -0.5));
const size = (canvas: Canvas) => canvas.properties.getByRole('textbox', { name: 'Width' });

test.beforeEach(async ({ canvas, page }) => {
  await canvas.open();
  await canvas.click('Launch poster', 100, 300);
  await canvas.click('Launch poster', 260, 290, ['Shift']);
  await page.keyboard.press('Control+g');
  await canvas.writes('poster', 'left: 48, top: 240, width: 272');
  await expect(size(canvas)).toHaveValue('272');
});

test('a group follows what is dragged out of it, deleted and undone', async ({ canvas, page }) => {
  await canvas.drag('Launch poster', [100, 300], [100, 300]);
  await page.keyboard.press('Escape');
  await page.keyboard.down('Control');
  await canvas.drag('Launch poster', [260, 290], [360, 370]);
  await page.keyboard.up('Control');
  await page.keyboard.press('Escape');
  await expect(size(canvas)).toHaveValue('372');
  expect(await outline(canvas)).toEqual(near([48, 240, 372, 168]));

  // The one that is left is all of it, and its place counts from there.
  await page.keyboard.press('Escape');
  await canvas.click('Launch poster', 100, 300, ['ControlOrMeta']);
  const many = () => canvas.source('poster').split('width: 120').length;
  const was = many();
  await page.keyboard.press('Delete');
  await expect.poll(many).toBe(was - 1);
  await canvas.click('Launch poster', 360, 370);
  await expect(size(canvas)).toHaveValue('120');
  await expect(canvas.properties.getByRole('textbox', { name: 'Left' })).toHaveValue('300');

  // With nothing in it, it goes too.
  await canvas.click('Launch poster', 360, 370, ['ControlOrMeta']);
  await page.keyboard.press('Delete');
  await expect.poll(() => canvas.source('poster')).not.toContain('width: 272');
  await page.keyboard.press('Control+z');
  await canvas.writes('poster', 'width: 272');
});

test('resizing a group resizes what is in it, by hand and in numbers', async ({ canvas }) => {
  const inside = () =>
    canvas
      .frame('Launch poster')
      .locator('div[style*="272"] > *')
      .evaluateAll((all) => all.map((el) => Math.round(el.getBoundingClientRect().width)));
  const [a, b] = await inside();
  await canvas.drag('Launch poster', [320, 360], [456, 360]);
  await expect.poll(inside).toEqual([a! * 1.5, b! * 1.5]);
  await expect(size(canvas)).toHaveValue('408');
  await size(canvas).fill('272');
  await size(canvas).press('Enter');
  await expect.poll(inside).toEqual([a, b]);
  const left = canvas.properties.getByRole('textbox', { name: 'Left' });
  await left.fill('60');
  await left.press('Enter');
  await canvas.writes('poster', 'left: 60, top: 240, width: 272');
});

test('a group that gets a color is as large as what it holds', async ({ canvas, page }) => {
  await canvas.click('Launch poster', 260, 290, ['ControlOrMeta']);
  await page.keyboard.press('Shift+ArrowDown');
  await page.keyboard.press('Shift+ArrowDown');
  await page.keyboard.press('Escape');
  const was = await outline(canvas);
  const places = () =>
    canvas
      .frame('Launch poster')
      .locator('div[style*="absolute"] > div')
      .evaluateAll((all) => all.map((el) => JSON.stringify(el.getBoundingClientRect())));
  const before = await places();
  await canvas.properties.getByRole('button', { name: /^Fill/ }).first().click();
  await page.getByRole('option').or(page.getByRole('menuitemradio')).nth(2).click();
  await canvas.writes('poster', /background/);
  await expect.poll(() => outline(canvas)).toEqual(was);
  expect(await places()).toEqual(before);
});

test('a size that is undone right after quick steps shows as it is', async ({ canvas, page }) => {
  await size(canvas).press('ArrowUp');
  await size(canvas).press('ArrowUp');
  await expect.poll(async () => (await outline(canvas))[2]).toBe(274);
  // While the field still has the keyboard, as when somebody else changes it.
  await page.getByRole('button', { name: 'Undo' }).dispatchEvent('click');
  await expect.poll(async () => (await outline(canvas))[2]).not.toBe(274);
  const now = String((await outline(canvas))[2]);
  await expect(size(canvas)).toHaveValue(now, { timeout: 500 });
});

test('a size that is set and set back at once ends as it was', async ({ canvas }) => {
  // So slow that the next steps come when the first ones have been on their way for a while.
  await canvas.slowLayouts(1100);
  // It is two wider only for a moment, so each frame is looked at.
  const zoom = (await canvas.picked.boundingBox())!.width / 272;
  await canvas.page.evaluate(
    ([selector, wider]) => {
      const look = () => {
        const width = document.querySelector(selector)?.getBoundingClientRect().width ?? 0;
        if (Math.abs(width - wider) < 0.5) document.body.dataset.wider = 'yes';
        else requestAnimationFrame(look);
      };
      look();
    },
    ['.dz-picked[data-element]', 274 * zoom] as const,
  );
  await size(canvas).press('ArrowUp');
  await size(canvas).press('ArrowUp');
  await canvas.page.waitForTimeout(1200);
  await size(canvas).press('ArrowDown');
  await size(canvas).press('ArrowDown');
  const wide = async () => (await outline(canvas))[2];
  await expect(canvas.page.locator('body')).toHaveAttribute('data-wider', 'yes', {
    timeout: 15_000,
  });
  await expect.poll(wide, { timeout: 15_000 }).toBe(272);
  await expect(size(canvas)).toHaveValue('272');
});

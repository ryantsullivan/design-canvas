// Two fingers on the canvas.
import { expect } from '@playwright/test';
import { test } from './engine';

test('two fingers scale and move the canvas, and the first one drags nothing', async ({
  canvas,
  page,
  engine,
}) => {
  await expect(canvas.label('Inbox')).toBeVisible();
  const before = JSON.stringify(engine.manifest());
  const box = (await canvas.label('Inbox').boundingBox())!;
  const at = { x: box.x + 60, y: box.y + 80 };
  const touch = await page.context().newCDPSession(page);
  const send = async (type: string, apart: number, down = 0) => {
    const touchPoints = apart
      ? [
          { ...at, id: 0 },
          { x: at.x + apart, y: at.y + down, id: 1 },
        ]
      : [];
    await touch.send('Input.dispatchTouchEvent', { type: type as 'touchMove', touchPoints });
  };
  await touch.send('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 2 });
  await touch.send('Input.dispatchTouchEvent', {
    type: 'touchStart',
    touchPoints: [{ ...at, id: 0 }],
  });
  await send('touchStart', 80);
  for (const apart of [100, 130, 160]) await send('touchMove', apart);
  await send('touchEnd', 0);
  await expect
    .poll(async () => (await canvas.label('Inbox').boundingBox())!.x)
    .toBeLessThan(box.x - 10);
  expect(await page.evaluate(() => visualViewport!.scale)).toBe(1);
  expect(JSON.stringify(engine.manifest())).toBe(before);
});

test('two fingers pick nothing', async ({ canvas, page }) => {
  await expect(canvas.label('Inbox')).toBeVisible();
  const box = (await canvas.label('Inbox').boundingBox())!;
  const at = { x: box.x + 60, y: box.y + 80 };
  const touch = await page.context().newCDPSession(page);
  const send = (type: 'touchStart' | 'touchMove' | 'touchEnd', ...xs: number[]) =>
    touch.send('Input.dispatchTouchEvent', {
      type,
      touchPoints: xs.map((x, id) => ({ x: at.x + x, y: at.y, id })),
    });
  await touch.send('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 2 });
  await send('touchStart', 0);
  await send('touchStart', 0, 80);
  for (const x of [100, 140]) await send('touchMove', 0, x);
  await send('touchEnd');
  await expect(canvas.picked).toHaveCount(0);
  await expect(canvas.label('Inbox')).toHaveAttribute('aria-pressed', 'false');
});

import type { Page } from '@playwright/test';

/** A finger on the page. The browser makes a touch of a mouse, which is the only way here to have it
 * open a menu after a long press, as it does on a touch screen. */
export async function touching(page: Page) {
  const browser = await page.context().newCDPSession(page);
  await browser.send('Emulation.setEmitTouchEventsForMouse', {
    enabled: true,
    configuration: 'desktop',
  });
  return async (type: 'mousePressed' | 'mouseMoved' | 'mouseReleased', x: number, y: number) => {
    const buttons = type === 'mouseReleased' ? 0 : 1;
    const press = { type, x, y, button: 'left' as const, buttons, clickCount: 1 };
    // It answers these late or not at all, so nothing waits for that.
    browser.send('Input.dispatchMouseEvent', press).catch(() => {});
    await page.waitForTimeout(50);
  };
}

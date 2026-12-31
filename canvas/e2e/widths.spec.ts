import AxeBuilder from '@axe-core/playwright';
import type { Page } from '@playwright/test';
import type { Text } from 'yjs';
import { expect, resized, test } from './canvas';

const view = (page: Page) => page.getByRole('dialog', { name: 'Inbox at several widths' });
const at = (page: Page, width: number) => page.frameLocator(`iframe[title="Inbox, ${width} wide"]`);

test('a screen shows at every width of the kit side by side, and follows the design', async ({
  canvas,
  page,
}) => {
  await canvas.label('Inbox').first().click();
  await page.getByRole('button', { name: 'See at several widths' }).click();
  const headings = view(page).getByRole('heading');
  await expect(headings.first()).toBeVisible();
  const widths = (await headings.allTextContents()).map((t) => Number(/\d+$/.exec(t)![0]));
  expect(widths.length).toBeGreaterThan(2);
  expect(widths).toEqual([...widths].sort((a, b) => a - b));
  for (const width of widths) {
    await expect(at(page, width).getByRole('button', { name: 'Filter' })).toBeVisible();
    expect(
      await at(page, width)
        .locator('html')
        .evaluate(() => innerWidth),
    ).toBe(width);
  }
  // They all fit in the window, until they are wanted at their own size.
  const room = view(page).getByRole('group', { name: /^Widths/ });
  const past = () => room.evaluate((el) => el.scrollWidth - el.clientWidth);
  expect(await past()).toBe(0);
  const { violations } = await new AxeBuilder({ page })
    .include('.dz-cover')
    .exclude('iframe')
    .analyze();
  expect(violations.map((v) => `${v.id}: ${v.nodes[0]?.html}`)).toEqual([]);
  await view(page).getByRole('button', { name: 'Actual size' }).click();
  expect(await past()).toBeGreaterThan(0);

  // The pointer reaches what is on them.
  const phone = at(page, 390);
  await phone.locator('html').evaluate(() => {
    addEventListener('click', (e) => (document.title = (e.target as Element).textContent!));
  });
  // Playwright presses beside what is in a frame when the page has made that frame smaller or larger.
  const frame = page.locator('iframe[title="Inbox, 390 wide"]');
  const by = await phone.getByRole('button', { name: 'Filter' }).evaluate((el) => {
    const r = el.getBoundingClientRect();
    return { x: r.x + r.width / 2, y: r.y + r.height / 2 };
  });
  const press = async () => {
    const box = await frame.evaluate((el) => {
      const { x, y, width } = el.getBoundingClientRect();
      return { x, y, scale: width / 390 };
    });
    await page.mouse.click(box.x + by.x * box.scale, box.y + by.y * box.scale);
  };
  // The browser may still send the first ones to where a frame was, until the view has settled.
  const reaches = () =>
    expect(async () => {
      await phone.locator('html').evaluate(() => (document.title = ''));
      await press();
      expect(await phone.locator('html').evaluate(() => document.title)).toBe('Filter');
    }).toPass({ timeout: 5000 });
  await reaches();
  await view(page).getByRole('button', { name: 'Actual size' }).click();
  await reaches();

  // Claude goes on meanwhile.
  const { doc } = canvas.studio;
  const text = doc.getMap('sources').get('inbox') as Text;
  const from = String(text).indexOf('Filter');
  doc.transact(() => {
    text.delete(from, 6);
    text.insert(from, 'Narrow down');
  });
  for (const width of widths)
    await expect(at(page, width).getByRole('button', { name: 'Narrow down' })).toBeVisible();

  await view(page).getByRole('button', { name: 'Close' }).click();
  await expect(view(page)).toBeHidden();
  await expect(canvas.label('Inbox').first()).toHaveAttribute('aria-pressed', 'true');
});

test('W opens the widths and Escape leaves them, from a screen too', async ({ canvas, page }) => {
  await canvas.label('Inbox').first().click();
  await page.keyboard.press('w');
  await expect(view(page)).toBeFocused();
  // Nothing behind it can be changed.
  await page.keyboard.press('Delete');
  expect(canvas.artboard('inbox')).not.toBeNull();
  // Dark mode and the key that opened it still work.
  await page.keyboard.press('Alt+Shift+D');
  await expect(at(page, 390).locator('html')).toHaveAttribute('data-theme', 'dark');
  await page.keyboard.press('w');
  await expect(view(page)).toBeHidden();
  await page.keyboard.press('w');
  await page.keyboard.press('Escape');
  await expect(view(page)).toBeHidden();

  // Escape works wherever the keyboard is, also when what had it went away.
  await page.keyboard.press('w');
  await expect(view(page)).toBeFocused();
  await view(page).evaluate((el) => (el as HTMLElement).blur());
  await page.keyboard.press('Escape');
  await expect(view(page)).toBeHidden();

  await page.keyboard.press('w');
  const button = at(page, 390).getByRole('button', { name: 'Filter' });
  await expect(button).toBeVisible();
  await button.focus();
  // The key takes its frame away, and then Playwright may never hear that it arrived.
  await Promise.race([
    page.keyboard.press('Escape').catch(() => {}),
    view(page).waitFor({ state: 'hidden' }),
  ]);
  await expect(view(page)).toBeHidden();
  await page.keyboard.press('Shift+1');
  await expect(canvas.label('Inbox').first()).toBeVisible();
});

test('in a narrow window every width says its number', async ({ canvas, page }) => {
  await resized(page, 720, 900);
  await canvas.label('Inbox').click();
  await page.keyboard.press('w');
  const all = view(page).locator('h2');
  await expect(all.first()).toBeVisible();
  for (const one of await all.all()) {
    const cut = await one.evaluate((el) => el.scrollWidth > el.clientWidth);
    expect(cut, (await one.textContent())!).toBe(false);
    await expect(one.locator('span')).toBeInViewport({ ratio: 1 });
  }
});

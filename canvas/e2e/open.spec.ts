import AxeBuilder from '@axe-core/playwright';
import type { Locator } from '@playwright/test';
import type { Text } from 'yjs';
import { expect, test } from './canvas';

test('opens a design with every artboard running', async ({ canvas, page }) => {
  await expect(page).toHaveTitle('Approvals');
  await expect(page.getByText('Saved', { exact: true })).toBeVisible();
  await expect(page.getByText('3 artboards')).toBeVisible();
  await expect(canvas.frame('Inbox, phone').getByRole('button', { name: 'See all' })).toBeVisible();
});

test('pans and zooms with the wheel and the space bar', async ({ canvas, page }) => {
  const poster = page.locator('iframe[title="Launch poster"]');
  const box = async () => (await poster.boundingBox())!;
  const start = await box();
  const [x, y] = await canvas.at('Launch poster', 200, 200);
  await page.mouse.move(x, y);
  await page.mouse.wheel(30, 40);
  await expect.poll(async () => Math.round((await box()).x - start.x)).toBe(-30);
  expect(Math.round((await box()).y - start.y)).toBe(-40);

  // What is under the pointer stays there as it grows.
  const [px, py] = await canvas.at('Launch poster', 300, 100);
  await page.mouse.move(px, py);
  await page.keyboard.down('Control');
  await page.mouse.wheel(0, -50);
  await page.keyboard.up('Control');
  await expect.poll(async () => (await box()).width).toBeGreaterThan(start.width * 1.5);
  const [qx, qy] = await canvas.at('Launch poster', 300, 100);
  expect(Math.hypot(qx - px, qy - py)).toBeLessThan(1.5);

  const before = await box();
  await canvas.stage.focus();
  await page.keyboard.down('Space');
  await page.mouse.down();
  await page.mouse.move(px + 60, py + 20, { steps: 3 });
  await page.mouse.up();
  await page.keyboard.up('Space');
  expect(Math.round((await box()).x - before.x)).toBe(60);
});

test('an artboard cannot reach the page, the studio or the network', async ({ canvas, page }) => {
  const frame = page.locator('iframe[title="Inbox"]');
  await expect(frame).toHaveAttribute('sandbox', 'allow-scripts');
  const { origin } = new URL(page.url());
  const reached = await canvas
    .frame('Inbox')
    .locator('body')
    .evaluate(async (_, studio) => {
      const tried: Record<string, string> = {};
      const attempt = async (name: string, act: () => unknown) => {
        try {
          await act();
          tried[name] = 'reached';
        } catch {
          tried[name] = 'refused';
        }
      };
      await attempt('page', () => parent.document.title);
      await attempt('studio', () => fetch(`${studio}/api/design/kit`, { mode: 'no-cors' }));
      await attempt('cookies', () => document.cookie);
      return tried;
    }, origin);
  expect(reached).toEqual({
    page: 'refused',
    studio: 'refused',
    cookies: 'refused',
  });
});

test('shows the design’s own files', async ({ canvas }) => {
  const text = canvas.studio.doc.getMap('sources').get('poster') as Text;
  const at = text.toString().indexOf('<h1');
  text.insert(
    at,
    '<img src="assets/mark.svg" alt="Mark" /><i style={{ backgroundImage: "url(assets/mark.svg)" }} />',
  );
  const frame = canvas.frame('Launch poster');
  await expect
    .poll(() => frame.getByAltText('Mark').evaluate((el) => (el as HTMLImageElement).naturalWidth))
    .toBe(24);
  await expect(frame.locator('i')).toHaveCSS('background-image', /^url\("blob:/);
});

test('an artboard that breaks keeps its last good version and says why', async ({
  canvas,
  page,
}) => {
  const text = canvas.studio.doc.getMap('sources').get('poster') as Text;
  const at = text.toString().indexOf('</h1>');
  text.delete(at, 5);
  const broken = page.getByRole('button', { name: 'Launch poster cannot be drawn' });
  await broken.click();
  const about = page.getByRole('dialog', { name: 'Launch poster cannot be drawn' });
  await expect(about).toContainText('so it shows how it looked before');
  await about.getByRole('button', { name: 'What is wrong' }).click();
  await expect(about.getByText(/^Line \d+: /)).toBeVisible();
  expect((await new AxeBuilder({ page }).include('.dz-broken').analyze()).violations).toEqual([]);
  await about.getByRole('button', { name: 'Ask AI to repair it' }).click();
  await expect(about.getByText('Waiting for the AI.')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(about).toHaveCount(0);
  await expect(canvas.frame('Launch poster').locator('h1')).toHaveText('Requests, sorted');
  text.insert(at, '</h1>');
  await expect(broken).toHaveCount(0);

  const body = text.toString().indexOf('  return (');
  text.insert(body, "  if (true) throw new Error('No data');\n");
  await broken.click();
  await about.getByRole('button', { name: 'What is wrong' }).click();
  await expect(about.getByText('No data')).toBeVisible();
  await expect(canvas.frame('Launch poster').locator('h1')).toHaveText('Requests, sorted');
  text.delete(body, "  if (true) throw new Error('No data');\n".length);
  await expect(broken).toHaveCount(0);
});

test('a broken artboard keeps its name, and says from afar that something is wrong', async ({
  canvas,
  page,
}) => {
  const text = canvas.studio.doc.getMap('sources').get('inbox-phone') as Text;
  text.delete(text.toString().lastIndexOf('</Stack>'), 8);
  // Opened broken, so there is nothing to show from before.
  await page.reload();
  const sign = page.getByRole('button', { name: 'Inbox, phone cannot be drawn' });
  await expect(sign).toBeVisible();
  const far = page.locator('.dz-broken-far');
  await expect(far).toContainText('Cannot be drawn');
  const whole = () =>
    canvas.label('Inbox, phone').evaluate((el) => el.scrollWidth <= el.clientWidth);
  expect(await whole()).toBe(true);
  // The words of the sign are gone rather than cut, and the sign can still be pressed.
  expect((await sign.boundingBox())!.width).toBeGreaterThanOrEqual(24);
  // The sign is in line with the name.
  const middle = async (what: Locator) => {
    const box = (await what.boundingBox())!;
    return box.y + box.height / 2;
  };
  expect(
    Math.abs((await middle(sign)) - (await middle(canvas.label('Inbox, phone')))),
  ).toBeLessThan(1.5);
  if (process.env.SHOTS) await page.screenshot({ path: '/tmp/broken-far.png' });
  // It has a ground of its own, so it can be read on an artboard of any color in both themes.
  for (const colorScheme of ['dark', 'light'] as const) {
    await page.emulateMedia({ colorScheme, reducedMotion: 'reduce' });
    const { violations } = await new AxeBuilder({ page }).include('.dz-broken-far > div').analyze();
    expect(violations).toEqual([]);
    await expect(far.locator('> div')).not.toHaveCSS('background-color', 'rgba(0, 0, 0, 0)');
  }
  await sign.click();
  await expect(page.getByRole('dialog', { name: 'Inbox, phone cannot be drawn' })).toBeVisible();
  await page.keyboard.press('Escape');

  // Closer, there is room for all of it.
  await canvas.label('Inbox, phone').click();
  await page.keyboard.press('Shift+2');
  await expect(far).toHaveCount(0);
  await expect(page.locator('.dz-broken-place')).toContainText('Ask AI to repair it');
  if (process.env.SHOTS) await page.screenshot({ path: '/tmp/broken-near.png' });
});

test('shows a change made elsewhere as it lands', async ({ canvas }) => {
  const text = canvas.studio.doc.getMap('sources').get('poster') as Text;
  const at = text.toString().indexOf('Requests, sorted');
  text.insert(at, 'All ');
  await expect(canvas.frame('Launch poster').locator('h1')).toHaveText('All Requests, sorted');
});

test('stays readable while the studio is away and picks up when it is back', async ({
  canvas,
  page,
}) => {
  canvas.studio.offline(true);
  await expect(page.getByText('The canvas has stopped.')).toBeVisible();
  await expect(canvas.frame('Launch poster').locator('h1')).toBeVisible();
  await canvas.click('Launch poster', 100, 300);
  await page.keyboard.press('Delete');
  expect(canvas.source('poster')).toContain('left: 48, top: 240');
  canvas.studio.offline(false);
  await expect(page.getByText('Saved', { exact: true })).toBeVisible({ timeout: 10_000 });
  await canvas.drag('Launch poster', [100, 300], [100, 340]);
  await canvas.writes('poster', 'left: 48, top: 280');
});

test('marks what Claude is working on, and shares what is selected', async ({ canvas, page }) => {
  canvas.studio.awareness.setLocalState({
    user: { name: 'Claude', kind: 'claude' },
    status: 'Editing Launch poster',
    artboard: 'poster',
    elements: ['n0.0'],
  });
  await expect(page.locator('.dz-claude')).toHaveCount(1);
  await expect(page.locator('.dz-claude')).toHaveText('AI');
  const status = page.getByRole('button', { name: 'Editing Launch poster' });
  await expect(status).toBeVisible();

  // From somewhere else, the status goes to it.
  await canvas.stage.hover({ position: { x: 20, y: 20 } });
  await page.mouse.wheel(4000, 0);
  await expect(page.locator('.dz-claude')).not.toBeInViewport();
  await status.click();
  await expect(page.locator('.dz-claude')).toBeInViewport();

  // An element that is gone leaves the whole artboard marked.
  const state = canvas.studio.awareness.getLocalState();
  canvas.studio.awareness.setLocalState({ ...state, elements: ['gone'] });
  await expect
    .poll(async () => (await page.locator('.dz-claude').boundingBox())!.height)
    .toBeGreaterThan(200);
  await canvas.click('Launch poster', 100, 300);
  await expect
    .poll(() => [...canvas.studio.awareness.getStates().values()].map((s) => s.selection))
    .toContainEqual({ artboard: 'poster', elements: ['n0.2'], at: expect.any(Number) });
});

test('a link to an artboard opens the design on it', async ({ canvas, page }) => {
  const whole = (await page.locator('iframe[title="Inbox"]').boundingBox())!;
  const url = new URL(page.url());
  url.searchParams.set('at', 'inbox');
  await page.goto(url.href);
  await expect(canvas.frame('Inbox').getByRole('button').first()).toBeVisible();
  const now = (await page.locator('iframe[title="Inbox"]').boundingBox())!;
  expect(now.width).toBeGreaterThan(whole.width * 1.2);
  expect(page.url()).not.toContain('at=');
});

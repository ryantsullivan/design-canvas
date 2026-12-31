import AxeBuilder from '@axe-core/playwright';
import type { Locator, Page } from '@playwright/test';
import type { Text } from 'yjs';
import { expect, test, type Canvas } from './canvas';
import { test as real } from './engine';

const FILTER = 'inbox#n0.0.1.0';
const bar = (page: Page): Locator => page.getByRole('toolbar', { name: 'Playing' });
const named = (page: Page) => page.locator('.dz-playbar-name');
/** The screen that shows, by the id of its artboard. */
const screen = (page: Page) => page.locator('.dz-screen[data-shows="now"]');
const playing = (page: Page, name: string) => page.frameLocator(`iframe[title="${name}, playing"]`);

/** Where something on a screen that plays in place is in the window. Its frame is drawn at the zoom. */
async function at(canvas: Canvas, name: string, what: Locator, middle = true) {
  await expect(what).toBeVisible();
  const [x, y] = await what.evaluate((el, middle) => {
    const { left, top, width, height } = el.getBoundingClientRect();
    return middle ? [left + width / 2, top + height / 2] : [left, top];
  }, middle);
  return canvas.at(`${name}, playing`, x!, y!);
}
const press = async (
  canvas: Canvas,
  name: string,
  find: (on: ReturnType<typeof playing>) => Locator,
) => canvas.page.mouse.click(...(await at(canvas, name, find(playing(canvas.page, name)))));
const pressFilter = (canvas: Canvas) =>
  press(canvas, 'Inbox', (on) => on.getByRole('button', { name: 'Filter' }));

test('a link leads from an element to another artboard, in place, and Back returns', async ({
  canvas,
  page,
}) => {
  canvas.link(FILTER, 'inbox-phone', { transition: 'push' });
  await page.getByRole('button', { name: 'Play from Inbox', exact: true }).click();
  await expect(named(page)).toHaveText('Inbox');
  const here = await page.locator('iframe[title="Inbox"]').boundingBox();
  expect(await screen(page).boundingBox()).toEqual(here);

  await pressFilter(canvas);
  await expect(screen(page)).toHaveAttribute('data-screen', 'inbox-phone');
  await expect(named(page)).toHaveText('Inbox, phone');
  // The name over its place is that of another screen by now.
  await expect(canvas.label('Inbox')).toBeHidden();
  // One pushes the other out, and then only the one that came is left.
  await expect(page.locator('.dz-screen[data-shows="going"]')).toHaveCount(1);
  await expect(page.locator('.dz-screen[data-shows="going"]')).toHaveCount(0);

  await bar(page).getByRole('button', { name: 'Back' }).click();
  await expect(screen(page)).toHaveAttribute('data-screen', 'inbox');

  await page.keyboard.press('Escape');
  await expect(bar(page)).toHaveCount(0);
  await expect(canvas.label('Inbox')).toBeVisible();
  // Playing is no edit.
  expect(canvas.source('inbox')).not.toContain('data-dc-id');
});

test('only the screen that is played shows in its place, also when it is a smaller one', async ({
  canvas,
  page,
}) => {
  canvas.link(FILTER, 'inbox-phone');
  await page.getByRole('button', { name: 'Play from Inbox', exact: true }).click();
  await pressFilter(canvas);
  await expect(screen(page)).toHaveAttribute('data-screen', 'inbox-phone');
  const first = page.locator('[data-artboard="inbox"]');
  await expect(first).toHaveCSS('opacity', '0');
  await page.keyboard.press('Escape');
  await expect(first).toHaveCSS('opacity', '1');
});

test('what a person did on a screen is still there when they come back, until they start again', async ({
  canvas,
  page,
}) => {
  canvas.link(FILTER, 'inbox-phone');
  canvas.link('inbox-phone#n0.3', 'inbox');
  await canvas.label('Inbox').click();
  await page.keyboard.press('Alt+Enter');
  const second = playing(page, 'Inbox').locator('[data-dc-id="n0.1.0"]').nth(1);
  await page.mouse.click(...(await at(canvas, 'Inbox', second)));
  await expect(second).toHaveCSS('border-top-color', 'rgb(43, 90, 135)');
  // The artboard on the canvas is another one.
  await expect(canvas.frame('Inbox').locator('[data-dc-id="n0.1.0"]').nth(1)).not.toHaveCSS(
    'border-top-color',
    'rgb(43, 90, 135)',
  );
  await pressFilter(canvas);
  await press(canvas, 'Inbox, phone', (on) => on.getByRole('button', { name: 'See all' }));
  await expect(named(page)).toHaveText('Inbox');
  await expect(second).toHaveCSS('border-top-color', 'rgb(43, 90, 135)');
  await bar(page).getByRole('button', { name: 'Start again' }).click();
  await expect(second).toBeVisible();
  await expect(second).not.toHaveCSS('border-top-color', 'rgb(43, 90, 135)');
});

test('hovering and waiting lead on too', async ({ canvas, page }) => {
  canvas.link('inbox#n0.0.1.1', 'inbox-phone', { trigger: 'hover', transition: 'fade' });
  canvas.link('inbox-phone', 'poster', { trigger: 'delay', delay: 400, transition: 'slide' });
  await canvas.label('Inbox').click();
  await page.keyboard.press('Alt+Enter');
  const button = playing(page, 'Inbox').getByRole('button', { name: 'Approve all' });
  await page.mouse.move(...(await at(canvas, 'Inbox', button)), { steps: 3 });
  await expect(named(page)).toHaveText('Inbox, phone');
  await expect(named(page)).toHaveText('Launch poster');
});

test('a click beside the links shows for a moment where they are', async ({ canvas, page }) => {
  canvas.link(FILTER, 'inbox-phone');
  await canvas.label('Inbox').click();
  await page.keyboard.press('Alt+Enter');
  await expect(playing(page, 'Inbox').locator('h1')).toBeVisible();
  const hint = page.locator('.dz-hints span');
  await expect(hint).toHaveCount(0);
  await press(canvas, 'Inbox', (on) => on.locator('h1'));
  await expect(hint).toHaveCount(1);
  const box = (await hint.boundingBox())!;
  const button = playing(page, 'Inbox').getByRole('button', { name: 'Filter' });
  const [x] = await at(canvas, 'Inbox', button, false);
  expect(box.x).toBeCloseTo(x, 0);
  await expect(page.locator('.dz-hints')).toHaveCSS('opacity', '0');

  // A click that did something in the artboard itself says nothing about links.
  await bar(page).getByRole('button', { name: 'Start again' }).click();
  await press(canvas, 'Inbox', (on) => on.locator('[data-dc-id="n0.1.0"]').nth(1));
  await page.waitForTimeout(300);
  await expect(hint).toHaveCount(0);

  await bar(page).getByRole('button', { name: 'Mark the links' }).click();
  await expect(page.locator('.dz-hints')).toHaveCSS('opacity', '1');
});

test('the smallest link under the pointer counts, and one on the artboard leaves controls alone', async ({
  canvas,
  page,
}) => {
  canvas.link('inbox', 'poster');
  canvas.link('inbox#n0.0', 'inbox-phone');
  await canvas.label('Inbox').click();
  await page.keyboard.press('Alt+Enter');
  await press(canvas, 'Inbox', (on) => on.locator('h1'));
  await expect(named(page)).toHaveText('Inbox, phone');
  await bar(page).getByRole('button', { name: 'Back' }).click();
  await press(canvas, 'Inbox', (on) => on.locator('p'));
  await expect(named(page)).toHaveText('Launch poster');
});

test('the keyboard follows links, also from what takes no focus by itself', async ({
  canvas,
  page,
}) => {
  canvas.link('inbox#n0.0.0', 'inbox-phone');
  await canvas.label('Inbox').click();
  await page.keyboard.press('Alt+Enter');
  await expect(playing(page, 'Inbox').getByRole('link', { name: 'Approvals' })).toBeVisible();
  await page.keyboard.press('Tab');
  await page.keyboard.press('Enter');
  await expect(named(page)).toHaveText('Inbox, phone');
  await page.keyboard.press('Escape');
  await expect(bar(page)).toHaveCount(0);
  await expect(canvas.label('Inbox')).toBeFocused();
});

test('an Escape that began in a screen that gave way still leaves', async ({ canvas, page }) => {
  await canvas.label('Inbox').click();
  await page.keyboard.press('Alt+Enter');
  await expect(playing(page, 'Inbox').locator('h1')).toBeVisible();
  await page.evaluate(() => dispatchEvent(new KeyboardEvent('keyup', { key: 'Escape' })));
  await expect(bar(page)).toHaveCount(0);
});

test('presents over the whole window in a device, and comes back to the same place', async ({
  canvas,
  page,
}) => {
  canvas.link(FILTER, 'inbox-phone');
  await canvas.label('Inbox').click();
  const before = await page.locator('iframe[title="Inbox"]').boundingBox();
  await page.keyboard.press('Control+Shift+Enter');
  const show = page.getByRole('dialog', { name: 'Approvals, presented' });
  await expect(show).toBeVisible();
  await expect(show.locator('.dz-device')).toHaveAttribute('data-device', 'desktop');
  // At its own size.
  expect((await screen(page).boundingBox())!.width).toBeCloseTo(960, 0);
  await playing(page, 'Inbox').getByRole('button', { name: 'Filter' }).click();
  await expect(show.locator('.dz-device')).toHaveAttribute('data-device', 'phone');
  const { violations } = await new AxeBuilder({ page })
    .include('.dz-cover')
    .exclude('iframe')
    .analyze();
  expect(violations).toEqual([]);
  await page.evaluate(() => document.exitFullscreen().catch(() => {}));
  await page.keyboard.press('Escape');
  await expect(show).toHaveCount(0);
  await expect.poll(() => page.locator('iframe[title="Inbox"]').boundingBox()).toEqual(before);
  await expect(canvas.label('Inbox')).toBeFocused();
});

test('presents from where the links begin, and the arrow keys go through the screens', async ({
  canvas,
  page,
}) => {
  canvas.link('inbox-phone', 'inbox');
  await page.keyboard.press('Escape');
  await page.keyboard.press('Control+Shift+Enter');
  // The first artboard has no links, and the second leads to it.
  await expect(named(page)).toHaveText('Inbox, phone');
  await expect(playing(page, 'Inbox, phone').locator('[data-dc-id]').first()).toBeVisible();
  await page.keyboard.press('ArrowRight');
  await expect(named(page)).toHaveText('Launch poster');
  // It is the last one.
  await page.keyboard.press('PageDown');
  await expect(named(page)).toHaveText('Launch poster');
  await page.keyboard.press('ArrowLeft');
  await expect(named(page)).toHaveText('Inbox, phone');
  await page.keyboard.press('PageUp');
  await expect(named(page)).toHaveText('Inbox');
});

test('arrow keys that are pressed fast go through every screen, and go on after a click beside it', async ({
  canvas,
  page,
}) => {
  await canvas.label('Inbox').click();
  await page.keyboard.press('Control+Shift+Enter');
  await expect(playing(page, 'Inbox').locator('h1')).toBeVisible();
  await page.keyboard.press('ArrowRight');
  await page.keyboard.press('ArrowRight');
  await expect(named(page)).toHaveText('Launch poster');
  // Beside the screen.
  await page.mouse.click(8, 300);
  await page.keyboard.press('ArrowLeft');
  await expect(named(page)).toHaveText('Inbox, phone');
  // There and back before it was drawn.
  await page.keyboard.press('ArrowLeft');
  await page.keyboard.press('ArrowRight');
  await page.waitForTimeout(500);
  await expect(named(page)).toHaveText('Inbox, phone');
});

const LONG = `export default function Long() {
  return (
    <main style={{ height: '100vh', overflow: 'auto' }}>
      {Array.from({ length: 30 }, (_, i) => <p key={i} style={{ height: 40, margin: 0 }}>Line {i + 1}</p>)}
    </main>
  );
}
`;
real(
  'Page Down scrolls a list on a screen, and goes on once there is no more of it',
  async ({ engine, canvas, page }) => {
    await engine.call('add_artboard', {
      artboards: [
        { name: 'Long', width: 400, height: 700, source: LONG },
        {
          name: 'Next',
          width: 400,
          height: 700,
          source: 'export default function Next() { return <h1>Next</h1>; }',
        },
      ],
    });
    const list = playing(page, 'Long').locator('main');
    const gone = () => list.evaluate((el) => el.scrollTop);
    await canvas.label('Long').click();
    // In place, no key leads to another screen.
    await page.keyboard.press('Alt+Enter');
    await press(canvas, 'Long', (on) => on.getByText('Line 3', { exact: true }));
    await page.keyboard.press('PageDown');
    await expect.poll(gone).toBe(500);
    await page.keyboard.press('PageDown');
    await page.waitForTimeout(200);
    await expect(named(page)).toHaveText('Long');
    await page.keyboard.press('Escape');
    await expect(bar(page)).toHaveCount(0);
    await page.keyboard.press('Control+Shift+Enter');
    await list.getByText('Line 3', { exact: true }).click();
    await page.keyboard.press('PageDown');
    await expect.poll(gone).toBe(500);
    await expect(named(page)).toHaveText('Long');
    await page.keyboard.press('PageDown');
    await expect(named(page)).toHaveText('Next');
  },
);

test('goes from playing in place to the full screen, on the same screen', async ({
  canvas,
  page,
}) => {
  canvas.link(FILTER, 'inbox-phone');
  await canvas.label('Inbox').click();
  await page.keyboard.press('Alt+Enter');
  await pressFilter(canvas);
  canvas.suggest('inbox', 'Clearer.', (source) => source.replace('Inbox', 'Requests'));
  const waits = bar(page).getByText('1 suggestion not shown');
  await expect(canvas.page.locator('.dz-suggested-artboard')).toHaveCount(1);
  await expect(waits).toHaveCount(0);
  await bar(page).getByRole('button', { name: 'Present full screen' }).click();
  await expect(page.getByRole('dialog', { name: 'Approvals, presented' })).toBeVisible();
  await expect(waits).toBeVisible();
  await expect(named(page)).toHaveText('Inbox, phone');
  await expect(playing(page, 'Inbox, phone').locator('h1')).toBeVisible();
});

test('without motion, the next screen is there at once', async ({ canvas, page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  canvas.link(FILTER, 'inbox-phone', { transition: 'push' });
  await canvas.label('Inbox').click();
  await page.keyboard.press('Alt+Enter');
  await page.evaluate(() => {
    const seen = ((window as unknown as { went: number }).went = 0);
    new MutationObserver(() => {
      if (document.querySelector('[data-shows="going"]'))
        (window as unknown as { went: number }).went = seen + 1;
    }).observe(document.body, { subtree: true, childList: true, attributes: true });
  });
  await pressFilter(canvas);
  await expect(named(page)).toHaveText('Inbox, phone');
  expect(await page.evaluate(() => (window as unknown as { went: number }).went)).toBe(0);
});

test('follows the design while it is played: a change shows, and a lost screen ends it', async ({
  canvas,
  page,
}) => {
  await canvas.label('Inbox, phone').click();
  await page.keyboard.press('Alt+Enter');
  await expect(
    playing(page, 'Inbox, phone').getByRole('button', { name: 'See all' }),
  ).toBeVisible();
  const { doc } = canvas.studio;
  doc.transact(() => {
    const text = doc.getMap('sources').get('inbox-phone') as Text;
    const at = String(text).indexOf('See all');
    text.delete(at, 7);
    text.insert(at, 'See the rest');
  });
  await expect(
    playing(page, 'Inbox, phone').getByRole('button', { name: 'See the rest' }),
  ).toBeVisible();
  // Keys that change the design have nothing to do now.
  await bar(page).getByRole('button', { name: 'Back' }).focus();
  await page.keyboard.press('Delete');
  expect(canvas.artboard('inbox-phone')).not.toBeNull();
  doc.getMap('artboards').delete('inbox-phone');
  await expect(bar(page)).toHaveCount(0);
});

const change = (canvas: Canvas, id: string, from: string, to: string) => {
  const { doc } = canvas.studio;
  doc.transact(() => {
    const text = doc.getMap('sources').get(id) as Text;
    const at = String(text).indexOf(from);
    text.delete(at, from.length);
    text.insert(at, to);
  });
};

test('a screen begins when the person gets there, where the first one plays', async ({
  canvas,
  page,
}) => {
  // Far away on the canvas.
  const far = { ...canvas.artboard('inbox-phone')!, x: 9000 };
  canvas.studio.doc.getMap('artboards').set('inbox-phone', JSON.stringify(far));
  change(canvas, 'inbox-phone', '  return (', '  const [at] = useState(Date.now);\n  return (');
  change(canvas, 'inbox-phone', 'import', "import { useState } from 'react';\nimport");
  change(canvas, 'inbox-phone', 'See all', '{at}');
  canvas.link(FILTER, 'inbox-phone');
  await canvas.label('Inbox').click();
  await page.keyboard.press('Alt+Enter');
  await expect(page.locator('.dz-picked')).toBeHidden();
  await page.waitForTimeout(600);
  const here = (await screen(page).boundingBox())!;
  const pressed = Date.now();
  await pressFilter(canvas);
  await expect(named(page)).toHaveText('Inbox, phone');
  const there = (await screen(page).boundingBox())!;
  // In the middle of where the wider one is.
  expect(Math.abs(there.x + there.width / 2 - here.x - here.width / 2)).toBeLessThan(2);
  expect(Math.abs(there.y + there.height / 2 - here.y - here.height / 2)).toBeLessThan(2);
  const began = await playing(page, 'Inbox, phone').locator('button').last().textContent();
  expect(Number(began)).toBeGreaterThanOrEqual(pressed);
});

test('a screen that breaks says so', async ({ canvas, page }) => {
  change(canvas, 'inbox-phone', '  return (', "  throw new Error('No requests');\n  return (");
  canvas.link(FILTER, 'inbox-phone');
  await canvas.label('Inbox').click();
  await page.keyboard.press('Alt+Enter');
  await pressFilter(canvas);
  await expect(screen(page)).toContainText('This screen cannot be drawn');
});

test('a link on the whole artboard follows Enter, and gives way to a smaller hover', async ({
  canvas,
  page,
}) => {
  canvas.link('inbox', 'poster');
  canvas.link('inbox#n0.2', 'inbox-phone', { trigger: 'hover' });
  await canvas.label('Inbox').click();
  await page.keyboard.press('Alt+Enter');
  await expect(playing(page, 'Inbox').locator('h1')).toBeVisible();
  // As a finger does it, with no hover first.
  await playing(page, 'Inbox')
    .locator('p')
    .evaluate((el) => (el as HTMLElement).click());
  await expect(named(page)).toHaveText('Inbox, phone');
  await bar(page).getByRole('button', { name: 'Start again' }).click();
  await expect(playing(page, 'Inbox').locator('h1')).toBeVisible();
  await page.keyboard.press('Escape');
  await canvas.label('Inbox').click();
  await page.keyboard.press('Alt+Enter');
  await expect(playing(page, 'Inbox').locator('h1')).toBeVisible();
  await page.keyboard.press('Enter');
  await expect(named(page)).toHaveText('Launch poster');
});

test('a screen that comes by itself leaves the keyboard in a field', async ({ canvas, page }) => {
  canvas.link('inbox', 'inbox-phone', { trigger: 'delay', delay: 1500 });
  await canvas.label('Inbox').click();
  await page.keyboard.press('Alt+Enter');
  const field = canvas.properties.getByRole('textbox').first();
  await field.click();
  await expect(named(page)).toHaveText('Inbox, phone');
  await expect(field).toBeFocused();
});

test('what the panels change while a design plays in its place can be undone there', async ({
  canvas,
  page,
}) => {
  await canvas.label('Inbox').click();
  const name = page.getByRole('button', { name: 'Undo', exact: true });
  await expect(name).toBeDisabled();
  await canvas.layers.getByRole('treeitem', { name: 'Inbox', exact: true }).press('F2');
  await page.keyboard.type('Post');
  await page.keyboard.press('Enter');
  await expect(name).toBeEnabled();
  await page.keyboard.press('Alt+Enter');
  await expect(page.getByRole('button', { name: 'Start again' })).toBeVisible();
  await expect(name).toBeEnabled();
  await name.click();
  await expect(canvas.layers.getByRole('treeitem', { name: 'Inbox', exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Start again' })).toBeVisible();
});

test('Escape leaves a presentation whose first screen is not there yet', async ({
  canvas,
  page,
}) => {
  await canvas.label('Inbox').click();
  await page.route('**/api/design/frame*', async (route) => {
    await new Promise((done) => setTimeout(done, 1500));
    await route.continue();
  });
  await page.keyboard.press('Control+Shift+Enter');
  const shown = page.getByRole('dialog', { name: /presented$/ });
  await expect(shown).toBeVisible();
  // The browser takes the Escape that leaves the full screen for itself.
  await page.evaluate(() => (document.exitFullscreen = () => Promise.resolve()));
  await page.keyboard.press('Escape');
  await expect(shown).toHaveCount(0, { timeout: 1000 });
});

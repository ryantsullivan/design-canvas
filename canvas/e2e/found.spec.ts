// Finding commands by what people type, and the keys that every canvas shares.
import { expect } from '@playwright/test';
import { test } from './engine';

test('commands are found by what people type, best first', async ({ canvas, page }) => {
  await expect(canvas.label('Inbox')).toBeVisible();
  await page.keyboard.press('Control+k');
  const search = page.getByRole('combobox');
  const first = page.getByRole('option').first();
  await search.fill('dark');
  await expect(first).toContainText('Theme: dark');
  await search.fill('artboards dark');
  await expect(first).toContainText('Show artboards in dark');
  await search.fill('shortcuts');
  await expect(first).toContainText('Keyboard shortcuts');
  await search.fill('zzz');
  await expect(page.getByText('Nothing matches.')).toBeVisible();
});

test('the shortcuts open from a field too, where a question mark is typed', async ({
  canvas,
  page,
}) => {
  await canvas.label('Inbox').click();
  const width = canvas.properties.getByRole('textbox', { name: 'Width' }).first();
  await width.focus();
  await page.keyboard.press('Control+/');
  const sheet = page.getByRole('dialog', { name: 'Keyboard shortcuts' });
  await expect(sheet).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(sheet).toHaveCount(0);
  await expect(width).toBeFocused();
  await page.keyboard.press('Shift+?');
  await expect(sheet).toHaveCount(0);
});

test('the shared keys open the shortcuts, a comment and a question', async ({ canvas, page }) => {
  await canvas.label('Inbox').click();
  await page.keyboard.press('Control+/');
  await expect(page.getByRole('dialog', { name: 'Keyboard shortcuts' })).toBeVisible();
  await page.keyboard.press('Escape');
  await page.keyboard.press('Alt+m');
  const note = page.getByPlaceholder(/Leave a note|Ask AI/);
  await expect(note).toBeFocused();
  // Also once the sheet has gone, which takes longer than the next key.
  await expect(page.getByRole('dialog', { name: 'Keyboard shortcuts' })).toHaveCount(0);
  await expect(note).toBeFocused();
  await page.keyboard.press('Escape');
  await canvas.label('Inbox').click();
  await page.keyboard.press('Alt+Shift+A');
  await expect(page.getByPlaceholder('Ask a question or describe a change')).toBeFocused();
});

test('artboards that Claude adds stay in view until the person moves it', async ({
  engine,
  canvas,
  page,
}) => {
  const add = (name: string, y: number) =>
    engine.call('add_artboard', {
      artboards: [
        {
          name,
          kind: 'visual',
          x: 0,
          y,
          width: 400,
          height: 300,
          source: 'export default () => <p>Hi</p>;',
        },
      ],
    });
  const inView = async (name: string) => {
    const box = await canvas.label(name).boundingBox();
    return !!box && box.y > 0 && box.y < page.viewportSize()!.height;
  };
  await expect(canvas.label('Inbox')).toBeVisible();
  await add('Far one', 4000);
  await expect.poll(() => inView('Far one')).toBe(true);
  await page.keyboard.press('Control+=');
  const before = await canvas.label('Inbox').boundingBox();
  await add('Farther', 9000);
  await expect(canvas.layers.getByRole('treeitem', { name: 'Farther' })).toBeVisible();
  expect(await canvas.label('Inbox').boundingBox()).toEqual(before);
});

test('the command menu knows the words of other apps', async ({ canvas, page }) => {
  // What is copied has to be selected first.
  await canvas.label('Inbox').click();
  await page.keyboard.press('Control+k');
  for (const [typed, title] of [
    ['clone', 'Duplicate'],
    ['preview', 'Present full screen'],
    ['fullscreen', 'Present full screen'],
    ['slideshow', 'Present full screen'],
    ['save as', 'Export the design'],
    ['hotkeys', 'Keyboard shortcuts'],
  ] as const) {
    await page.getByRole('combobox').fill(typed);
    await expect(page.getByRole('option').first(), typed).toContainText(title);
  }
});

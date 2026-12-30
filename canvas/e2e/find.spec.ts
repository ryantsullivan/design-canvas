// Ctrl+F finds words in a design and goes from one to the next.
import type { Page } from '@playwright/test';
import { Text } from 'yjs';
import { expect, test } from './canvas';

const bar = (page: Page) => page.getByRole('search', { name: 'Find' });
const field = (page: Page) => bar(page).getByRole('searchbox', { name: 'Find words' });
const says = (page: Page) => bar(page).getByRole('status');
const zoom = (page: Page) =>
  page.locator('.dz-world').evaluate((el) => new DOMMatrix(getComputedStyle(el).transform).a);

test('Ctrl+F goes from match to match, with the selection and the view', async ({
  canvas,
  page,
}) => {
  await page.keyboard.press('ControlOrMeta+f');
  await expect(field(page)).toBeFocused();
  // No capitals are needed. A name that a loop writes from a list is found like any other.
  await field(page).fill('maya okafor');
  await expect(says(page)).toHaveText('1 of 2');
  await expect(canvas.picked).toHaveCount(1);
  await expect(canvas.label('Inbox')).toHaveAttribute('data-inside', 'true');
  await field(page).press('Enter');
  await expect(says(page)).toHaveText('2 of 2');
  await field(page).press('Enter');
  await expect(says(page)).toHaveText('1 of 2');
  await page.keyboard.press('Shift+F3');
  await expect(says(page)).toHaveText('2 of 2');

  // Asked for again, the words are ready to be replaced.
  await page.keyboard.press('ControlOrMeta+f');
  await page.keyboard.type('nothing like it');
  await expect(says(page)).toHaveText('No matches');
  await field(page).fill('launch poster');
  await expect(says(page)).toHaveText(/^1 of /);

  await page.keyboard.press('Escape');
  await expect(bar(page)).toHaveCount(0);
  await expect(canvas.label('Launch poster')).toBeFocused();
});

test('what is found comes into view, large enough to read', async ({ canvas, page }) => {
  await canvas.label('Launch poster').focus();
  await page.keyboard.press('Shift+2');
  for (let i = 0; i < 9; i++) await page.keyboard.press('ControlOrMeta+-');
  expect(await zoom(page)).toBeLessThan(0.3);
  await page.keyboard.press('ControlOrMeta+f');
  await field(page).fill('incentives');
  await expect(says(page)).toHaveText('1 of 1');
  expect(await zoom(page)).toBe(1);
  const [picked, stage, over] = await Promise.all(
    [canvas.picked, canvas.stage, bar(page)].map((one) => one.boundingBox()),
  );
  expect(picked!.x).toBeGreaterThan(stage!.x);
  expect(picked!.x + picked!.width).toBeLessThan(stage!.x + stage!.width);
  expect(picked!.y).toBeGreaterThan(over!.y + over!.height);
  expect(picked!.y + picked!.height).toBeLessThan(stage!.y + stage!.height);
});

test('it finds words while others are typed on an artboard, and in the View and command menus', async ({
  canvas,
  page,
}) => {
  const [x, y] = await canvas.at('Inbox', 80, 45);
  await page.mouse.dblclick(x, y);
  await page.mouse.dblclick(x, y);
  await expect(canvas.frame('Inbox').getByRole('textbox', { name: 'Text' })).toBeFocused();
  await page.keyboard.press('End');
  await page.keyboard.type(' of May');
  await page.keyboard.press('ControlOrMeta+f');
  await expect(field(page)).toBeFocused();
  await canvas.writes('inbox', 'Approvals of May');
  await page.keyboard.type('of may');
  await expect(says(page)).toHaveText('1 of 1');
  await bar(page).getByRole('button', { name: 'Close' }).click();
  await expect(bar(page)).toHaveCount(0);

  await canvas.view('Find');
  await expect(field(page)).toBeFocused();
  await page.keyboard.press('Escape');
  await page.keyboard.press('ControlOrMeta+k');
  await page.keyboard.type('search');
  await page.getByRole('option', { name: /^Find/ }).first().click();
  await expect(field(page)).toBeFocused();
});

test('words on a sticky note and across a line are found, and an artboard far away', async ({
  canvas,
  page,
}) => {
  const { doc } = canvas.studio;
  const note = { id: 'n1', x: 1500, y: 0, width: 200, height: 120, text: 'Ask Priya\nabout it' };
  doc.getMap('notes').set('n1', JSON.stringify(note));
  doc.getMap('sources').set(
    'poster',
    new Text(
      `export default function Poster() {
  return <main><p>Ask <b>Priya</b> about the date</p><p>Ask</p><p>Priya</p></main>;
}
`,
    ),
  );
  doc
    .getMap('artboards')
    .set('poster', JSON.stringify({ ...canvas.artboard('poster')!, x: 90_000, y: 0 }));
  await page.reload();
  await expect(canvas.frame('Inbox').locator('h1')).toBeVisible();
  await canvas.label('Inbox').focus();
  await page.keyboard.press('Shift+2');
  await page.keyboard.press('ControlOrMeta+f');
  await field(page).fill('ask priya about');
  await expect(says(page)).toHaveText('1 of 2');
  await expect(page.locator('.dz-found > div')).toBeInViewport();
  await field(page).press('Enter');
  await expect(says(page)).toHaveText('2 of 2');
  await expect(canvas.frame('Launch poster').locator('b')).toBeInViewport();
  await field(page).press('Enter');
  await field(page).press('Escape');
  await expect(page.locator('[data-note="n1"]')).toBeFocused();
});

test('an artboard that stopped drawing does not keep the others from being found', async ({
  canvas,
  page,
}) => {
  const text = canvas.studio.doc.getMap('sources').get('poster') as Text;
  text.insert(text.toString().indexOf('return'), "throw new Error('Broken');\n  ");
  await expect(page.getByRole('button', { name: 'Launch poster cannot be drawn' })).toBeVisible();
  await page.keyboard.press('ControlOrMeta+f');
  await field(page).fill('maya');
  await expect(says(page)).toHaveText('1 of 2');
});

test('words of a suggestion are found where it shows, and it stays', async ({ canvas, page }) => {
  canvas.suggest('inbox', 'Say what waits', (code) =>
    code.replace('Three requests are waiting', 'Everything is ready'),
  );
  const suggested = page.locator('.dz-suggested-artboard[data-on]');
  await expect(suggested).toBeVisible();
  await page.keyboard.press('ControlOrMeta+f');
  await field(page).fill('everything is ready');
  await expect(says(page)).toHaveText('1 of 1');
  await expect(suggested).toBeVisible();
  await expect(page.locator('.dz-found > div')).toBeInViewport();
  await field(page).fill('three requests');
  await expect(says(page)).toHaveText('No matches');
});

test('what is written after nothing was found leaves the person where they are', async ({
  canvas,
  page,
}) => {
  await page.keyboard.press('ControlOrMeta+f');
  await field(page).fill('incentives of may');
  await expect(says(page)).toHaveText('No matches');
  await canvas.label('Launch poster').click();
  const text = canvas.studio.doc.getMap('sources').get('inbox') as Text;
  text.insert(text.toString().indexOf('incentives') + 10, ' of May');
  await expect(says(page)).toHaveText('1');
  await expect(canvas.label('Launch poster')).toHaveAttribute('aria-pressed', 'true');
  await page.keyboard.press('F3');
  await expect(says(page)).toHaveText('1 of 1');
  await expect(canvas.label('Launch poster')).toHaveAttribute('aria-pressed', 'false');
});

test('words in a wide line come into view themselves', async ({ canvas, page }) => {
  await canvas.label('Inbox').click();
  for (let i = 0; i < 9; i++) await page.keyboard.press('ControlOrMeta+=');
  expect(await zoom(page)).toBeGreaterThan(3);
  await page.keyboard.press('ControlOrMeta+f');
  await field(page).fill('waiting for you');
  await expect(says(page)).toHaveText('1 of 1');
  const [found, stage] = await Promise.all(
    [page.locator('.dz-found > div'), canvas.stage].map((one) => one.boundingBox()),
  );
  expect(found!.x).toBeGreaterThan(stage!.x);
  expect(found!.x).toBeLessThan(stage!.x + stage!.width);
  expect(found!.y).toBeGreaterThan(stage!.y);
  expect(found!.y + found!.height).toBeLessThan(stage!.y + stage!.height);
});

test('the bar does not wait behind a design that is played', async ({ canvas, page }) => {
  await canvas.label('Inbox').click();
  await page.keyboard.press('Alt+Enter');
  const stop = page.getByRole('button', { name: /^Stop/ });
  await expect(stop).toBeVisible();
  await stop.focus();
  await page.keyboard.press('ControlOrMeta+f');
  await expect(bar(page)).toHaveCount(0);
  await stop.click();
  await expect(stop).toHaveCount(0);
  await expect(bar(page)).toHaveCount(0);
});

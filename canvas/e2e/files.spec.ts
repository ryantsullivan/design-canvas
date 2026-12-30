import AxeBuilder from '@axe-core/playwright';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Page } from '@playwright/test';
import type { Canvas } from './canvas';
import { expect, test } from './canvas';
import { DRAWING, SKETCH, drop, paste, pasteWords } from './files';

const references = (canvas: Canvas) =>
  [...canvas.studio.doc.getMap<string>('references').values()].map(
    (r) => JSON.parse(r) as { id: string; x: number; y: number; width: number; height: number },
  );
const card = (page: Page, name: string) => page.getByRole('button', { name: `Reference ${name}` });
const LIMITS = { name: 'Limits.csv', type: 'text/csv', bytes: Buffer.from('team,limit\n') };

test('a picture dropped on an artboard goes into its code, and undo takes it out', async ({
  canvas,
  page,
}) => {
  const before = canvas.source('inbox-phone');
  const at = await canvas.at('Inbox, phone', 187, 100);
  await drop(page, at, [SKETCH], { hold: true });
  await expect(page.getByText('Drop to add to Inbox, phone.')).toBeVisible();
  await expect(page.locator('.dz-dropping .dz-drop')).toHaveCount(1);
  await drop(page, at, [SKETCH]);
  await expect(page.locator('.dz-dropping')).toHaveCount(0);
  await canvas.writes('inbox-phone', "from '../assets/team-sketch.png';");
  await canvas.writes('inbox-phone', /<img src=\{picture1\} alt="" style=\{\{ width: 80/);
  await expect(canvas.frame('Inbox, phone').locator('img')).toBeVisible();
  // It is picked, ready to be moved or described.
  await expect(canvas.picked).toHaveCount(1);
  await expect(canvas.properties.getByRole('heading', { name: 'Image' })).toBeVisible();
  expect(references(canvas)).toEqual([]);

  await page.keyboard.press('Control+z');
  await expect.poll(() => canvas.source('inbox-phone')).toBe(before);
});

test('on a design that is placed freely, a picture lands under the pointer', async ({
  canvas,
  page,
}) => {
  await drop(page, await canvas.at('Launch poster', 500, 200), [SKETCH]);
  await canvas.writes('poster', /position: 'absolute', left: 4[56]\d, top: 1[67]\d, width: 80/);
});

test('files dropped beside the artboards become references', async ({ canvas, page }) => {
  const [x, y] = await canvas.at('Launch poster', 900, 200);
  await drop(page, [x, y], [SKETCH, LIMITS], { hold: true });
  await expect(page.getByText('Drop to keep as a reference')).toBeVisible();
  await drop(page, [x, y], [SKETCH, LIMITS]);
  await expect(card(page, 'Team sketch.png')).toHaveAttribute('aria-pressed', 'true');
  await expect(card(page, 'Limits.csv')).toHaveAttribute('aria-pressed', 'true');
  const [sketch, limits] = references(canvas);
  expect(sketch).toMatchObject({ id: 'team-sketch', width: 80, height: 60 });
  expect(limits!.y).toBe(sketch!.y + 60 + 24);
  await expect(page.locator('[data-reference="team-sketch"] img')).toHaveJSProperty(
    'naturalWidth',
    80,
  );

  // One step brings both back off the canvas.
  await page.keyboard.press('Control+z');
  await expect(page.locator('.dz-reference')).toHaveCount(0);
});

test('Alt keeps a picture as a reference, also over an artboard', async ({ canvas, page }) => {
  const before = canvas.source('inbox');
  await drop(page, await canvas.at('Inbox', 300, 300), [SKETCH], { alt: true });
  await expect.poll(() => references(canvas).length).toBe(1);
  expect(canvas.source('inbox')).toBe(before);
  // Artboards cover the cards, so it goes beside them.
  await card(page, 'Team sketch.png').click({ trial: true });
});

test('of a picture and a document over an artboard, each goes where it is said to', async ({
  canvas,
  page,
}) => {
  const at = await canvas.at('Inbox', 300, 300);
  await drop(page, at, [SKETCH, LIMITS], { hold: true });
  await expect(page.getByText('Drop to add the pictures to Inbox and keep the')).toBeVisible();
  await drop(page, at, [SKETCH, LIMITS]);
  await canvas.writes('inbox', /team-sketch\.png/);
  await expect.poll(() => references(canvas).map((r) => r.id)).toEqual(['limits']);
});

test('Shift takes a card out of what is picked, also after the keyboard was used', async ({
  canvas,
  page,
}) => {
  await drop(page, await canvas.at('Launch poster', 900, 200), [SKETCH, LIMITS]);
  const [sketch, limits] = [card(page, 'Team sketch.png'), card(page, 'Limits.csv')];
  await expect(limits).toBeVisible();
  await limits.click();
  await page.keyboard.press('Tab');
  await expect(sketch).toHaveAttribute('aria-pressed', 'true');
  await limits.click({ modifiers: ['Shift'] });
  await sketch.click({ modifiers: ['Shift'] });
  await expect(sketch).toHaveAttribute('aria-pressed', 'false');
  await expect(limits).toHaveAttribute('aria-pressed', 'true');
});

test('a pasted picture goes after what is picked, or on the artboard in the middle', async ({
  canvas,
  page,
}) => {
  await canvas.click('Launch poster', 100, 300);
  await paste(page, [{ ...SKETCH, name: 'image.png' }]);
  await canvas.writes('poster', "from '../assets/pasted-picture.png';");
  await page.keyboard.press('Escape');
  await page.keyboard.press('Escape');
  await page.keyboard.press('Escape');
  await paste(page, [{ ...SKETCH, name: 'image.png' }]);
  await canvas.writes('inbox', "from '../assets/pasted-picture.png';");
  expect(references(canvas)).toEqual([]);
});

test('what cannot be read is said, and the rest is added', async ({ canvas, page }) => {
  const odd = { name: 'song.xyz', type: '', bytes: Buffer.from('?') };
  await drop(page, await canvas.at('Launch poster', 900, 200), [odd, LIMITS]);
  await expect(page.getByText('song.xyz was not added. Nothing here reads')).toBeVisible();
  expect(references(canvas).map((r) => r.id)).toEqual(['limits']);
});

test('references move, are deleted and say what was drawn from them', async ({ canvas, page }) => {
  const { doc } = canvas.studio;
  await drop(page, await canvas.at('Launch poster', 900, 200), [LIMITS]);
  const limits = card(page, 'Limits.csv');
  await expect(limits).toBeVisible();
  await expect(canvas.properties.getByText('No artboard is drawn from this yet.')).toBeVisible();
  const cites = [{ reference: 'limits', at: 'Row 2', used: 'The limit of each team' }];
  const inbox = canvas.artboard('inbox')!;
  doc.getMap('artboards').set('inbox', JSON.stringify({ ...inbox, cites }));
  await expect(limits).toHaveAccessibleName('Reference Limits.csv Text, used in 1 artboard');

  for (const colorScheme of ['light', 'dark'] as const) {
    await page.emulateMedia({ colorScheme });
    await page.waitForFunction(() => document.getAnimations().length === 0);
    const { violations } = await new AxeBuilder({ page })
      .exclude('iframe')
      .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'])
      .analyze();
    expect(violations.flatMap((v) => v.nodes.map((n) => `${v.id}: ${n.html}`))).toEqual([]);
  }

  // From the reference to the artboard, and back.
  await canvas.properties.getByRole('button', { name: 'Inbox Row 2' }).click();
  await expect(canvas.label('Inbox')).toHaveAttribute('aria-pressed', 'true');
  await canvas.properties.getByRole('button', { name: 'Limits.csv Row 2' }).click();
  await expect(limits).toHaveAttribute('aria-pressed', 'true');
  await expect
    .poll(() =>
      [...canvas.studio.awareness.getStates().values()].map((s) => s.selection as unknown),
    )
    .toContainEqual(expect.objectContaining({ references: ['limits'], artboard: null }));

  const from = references(canvas)[0]!;
  const box = (await limits.boundingBox())!;
  await page.mouse.move(box.x + 20, box.y + 20);
  await page.mouse.down();
  await page.mouse.move(box.x + 60, box.y + 50, { steps: 4 });
  await page.keyboard.press('Escape');
  await page.mouse.up();
  expect(references(canvas)[0]).toEqual(from);
  await page.mouse.move(box.x + 20, box.y + 20);
  await page.mouse.down();
  await page.mouse.move(box.x + 60, box.y + 50, { steps: 4 });
  await page.mouse.up();
  await expect.poll(() => references(canvas)[0]!.x).toBeGreaterThan(from.x);
  const { x } = references(canvas)[0]!;
  await page.keyboard.press('Alt+ArrowRight');
  await expect.poll(() => references(canvas)[0]!.x).toBeGreaterThan(x);

  await page.keyboard.press('Delete');
  await expect(limits).toHaveCount(0);
  expect(canvas.artboard('inbox')).not.toHaveProperty('cites');
  await page.keyboard.press('Control+z');
  await expect(limits).toBeVisible();
  expect(canvas.artboard('inbox')).toMatchObject({ cites });
});

test('the same file again is on the canvas already', async ({ canvas, page }) => {
  await paste(page, [LIMITS]);
  await expect(card(page, 'Limits.csv')).toBeVisible();
  await paste(page, [LIMITS]);
  await expect(page.getByText('Limits.csv is on the canvas already.')).toBeVisible();
  expect(references(canvas)).toHaveLength(1);
});

test('files can be chosen with the keyboard alone', async ({ canvas, page }) => {
  const chooser = page.waitForEvent('filechooser');
  // A round trip, so the browser holds the chooser for the test before the key opens it.
  await page.evaluate(() => null);
  await page.keyboard.press('Shift+A');
  const files = await chooser;
  // The browser clears away a field that is not on the page, and what is chosen in it.
  await expect(page.locator('body > input[type="file"]')).toBeAttached();
  await files.setFiles([
    { name: SKETCH.name, mimeType: SKETCH.type, buffer: SKETCH.bytes },
    { name: LIMITS.name, mimeType: LIMITS.type, buffer: LIMITS.bytes },
  ]);
  await expect(page.locator('body > input[type="file"]')).toHaveCount(0);
  await expect(card(page, 'Limits.csv')).toBeVisible();
  await canvas.writes('inbox', "from '../assets/team-sketch.png';");
  expect(readFileSync(join(canvas.folder, 'assets/team-sketch.png'))).toEqual(SKETCH.bytes);
});

test('the code of a drawing is pasted as a picture, and other code as words', async ({
  canvas,
  page,
}) => {
  await canvas.label('Launch poster').click();
  await pasteWords(page, DRAWING);
  await canvas.writes('poster', "from '../assets/pasted-drawing.svg';");
  expect(canvas.source('poster')).not.toContain('viewBox');
  await pasteWords(page, '<svg> is a tag');
  await canvas.writes('poster', 'is a tag');
});

test('pictures that are pasted together lie beside each other', async ({ canvas, page }) => {
  await canvas.label('Launch poster').click();
  await paste(page, [SKETCH, { ...SKETCH, name: 'Other.png' }]);
  const pictures = canvas.frame('Launch poster').locator('img');
  await expect(pictures).toHaveCount(2);
  await page.waitForTimeout(500);
  const [a, b] = await pictures.evaluateAll((all) =>
    all.map((el) => el.getBoundingClientRect().toJSON() as DOMRect),
  );
  expect(
    a!.right <= b!.left || b!.right <= a!.left || a!.bottom <= b!.top || b!.bottom <= a!.top,
  ).toBe(true);
});

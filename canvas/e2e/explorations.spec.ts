// Saving a direction, comparing it with the design, and bringing it back.
import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Canvas } from './canvas';

const strip = (canvas: Canvas) => canvas.page.getByRole('region', { name: 'Saved directions' });
const compared = (canvas: Canvas) => canvas.page.getByRole('dialog', { name: 'The design now' });

async function saved(canvas: Canvas, name: string) {
  const { page } = canvas;
  if (!(await strip(canvas).isVisible())) await page.keyboard.press('Shift+E');
  await strip(canvas).getByLabel('Keep this direction').fill(name);
  await page.keyboard.press('Enter');
  await expect(strip(canvas).getByRole('listitem', { name, exact: true })).toBeVisible();
}

/** What Claude does when it tries something else. */
function change(canvas: Canvas) {
  const { doc } = canvas.studio;
  doc.transact(() => {
    const text = doc.getMap('sources').get('poster') as { toString(): string } & {
      delete(at: number, n: number): void;
      insert(at: number, text: string): void;
    };
    const at = text.toString().indexOf('Requests, sorted');
    text.delete(at, 'Requests, sorted'.length);
    text.insert(at, 'Loud and clear');
    const board = canvas.artboard('poster')!;
    doc.getMap('artboards').set('poster', JSON.stringify({ ...board, x: 3000 }));
  });
}

test('a direction is saved, compared, and one artboard comes back', async ({ canvas, page }) => {
  await saved(canvas, 'Calm list');
  await expect(strip(canvas).getByText('just now')).toBeVisible();
  await expect(page.frameLocator('iframe[title="Calm list, saved"]').locator('h1')).toBeVisible();
  change(canvas);
  await strip(canvas).getByRole('button', { name: 'Compare', exact: true }).click();
  const dialog = compared(canvas);
  const inside = (title: string) => page.frameLocator(`iframe[title="${title}"]`);
  await expect(inside('Launch poster, now').getByText('Loud and clear')).toBeAttached();
  await expect(inside('Launch poster, in Calm list').getByText('Requests, sorted')).toBeAttached();
  // What differs is first, and the others are a line until they are asked for.
  const rows = dialog.getByRole('region');
  await expect(rows).toHaveCount(1);
  await expect(dialog).toContainText('2 artboards are the same in both.');
  await dialog.getByRole('button', { name: 'Show all artboards' }).click();
  await expect(rows).toHaveCount(3);
  await expect(rows.first()).toHaveAccessibleName('Launch poster');
  await expect(
    dialog.getByRole('region', { name: 'Inbox', exact: true }).getByText('The same'),
  ).toBeVisible();
  await dialog.getByRole('button', { name: 'Show only what differs' }).click();

  await dialog.getByRole('button', { name: 'Bring back Launch poster' }).click();
  await canvas.writes('poster', 'Requests, sorted');
  await expect(dialog.getByRole('region', { name: 'Launch poster' })).toContainText('The same');
  expect(canvas.artboard('poster')!.x).toBe(3000);
  // The canvas behind it takes no keys.
  await page.keyboard.press('Backspace');
  await page.evaluate(() => (document.activeElement as HTMLElement).blur());
  await page.keyboard.press('Backspace');
  await dialog.getByRole('button', { name: 'Undo' }).click();
  await canvas.writes('poster', 'Loud and clear');
  await expect(dialog.getByRole('group', { name: 'Artboards' })).toBeFocused();
  // So does the key, as the note says.
  await dialog.getByRole('button', { name: 'Bring back Launch poster' }).click();
  await canvas.writes('poster', 'Requests, sorted');
  await page.keyboard.press('Control+z');
  await canvas.writes('poster', 'Loud and clear');
  await page.keyboard.press('Escape');
  await expect(dialog).toBeHidden();
});

test('a deleted artboard comes back with its links, and then nothing differs', async ({
  canvas,
  page,
}) => {
  const links = () => [...canvas.studio.doc.getMap('flows').keys()].length;
  canvas.link('inbox', 'poster');
  canvas.link('poster', 'inbox');
  const all = links();
  await saved(canvas, 'Calm list');
  await canvas.label('Launch poster').click();
  await page.keyboard.press('Delete');
  await expect.poll(links).toBe(all - 2);
  await strip(canvas).getByRole('button', { name: 'Compare', exact: true }).click();
  const dialog = compared(canvas);
  await dialog.getByRole('button', { name: 'Bring back Launch poster' }).click();
  await expect(dialog.getByRole('region', { name: 'Launch poster' })).toContainText('The same');
  await expect(dialog.getByRole('button', { name: /^Bring back/ })).toHaveCount(0);
  await expect.poll(links).toBe(all);
});

test('Escape closes the comparison, also while a button says what it is', async ({
  canvas,
  page,
}) => {
  await saved(canvas, 'Calm list');
  await strip(canvas).getByRole('button', { name: 'Compare', exact: true }).click();
  await compared(canvas).getByRole('button', { name: 'Close' }).hover();
  await expect(page.getByRole('tooltip')).toContainText('Close');
  await page.keyboard.press('Escape');
  await expect(compared(canvas)).toBeHidden();
});

test('returning to a direction keeps the one before it, and undoes in one step', async ({
  canvas,
  page,
}) => {
  await saved(canvas, 'Calm list');
  change(canvas);
  const { doc } = canvas.studio;
  const before = JSON.stringify(doc.getMap('artboards').toJSON());
  await canvas.label('Launch poster').waitFor();
  await canvas.label('Inbox').click();
  await page.keyboard.press('Delete');
  await expect.poll(() => canvas.artboard('inbox')).toBeNull();
  await strip(canvas).getByRole('button', { name: 'More for Calm list' }).click();
  await page.getByRole('menuitem', { name: 'Return to it' }).click();
  await expect(page.locator('.dz-notes')).toContainText(
    'What was here is saved as Before Calm list.',
  );
  await canvas.writes('poster', 'Requests, sorted');
  await expect.poll(() => canvas.artboard('inbox')).not.toBeNull();
  await expect(canvas.frame('Inbox').locator('h1')).toBeVisible();
  await expect(strip(canvas).getByRole('listitem')).toHaveCount(2);
  expect(canvas.artboard('poster')!.x).not.toBe(3000);
  await page.keyboard.press('Control+z');
  await canvas.writes('poster', 'Loud and clear');
  expect(canvas.artboard('inbox')).toBeNull();
  await page.keyboard.press('Control+z');
  await expect.poll(() => JSON.stringify(doc.getMap('artboards').toJSON())).toBe(before);
});

test('what is changed while a direction comes back is saved first', async ({ canvas, page }) => {
  await saved(canvas, 'Calm list');
  let first = true;
  await page.route('**/api/design/replace', async (route) => {
    if (first) {
      first = false;
      change(canvas);
      await canvas.frame('Launch poster').getByText('Loud and clear').waitFor();
    }
    await route.continue();
  });
  await strip(canvas).getByRole('button', { name: 'More for Calm list' }).click();
  await page.getByRole('menuitem', { name: 'Return to it' }).click();
  await expect(page.locator('.dz-notes')).toContainText('is saved as Before Calm list.');
  expect(canvas.source('poster')).toContain('Requests, sorted');
  await strip(canvas)
    .getByRole('listitem', { name: 'Before Calm list' })
    .getByRole('button', { name: 'Compare', exact: true })
    .click();
  await expect(
    page.frameLocator('iframe[title="Launch poster, in Before Calm list"]').getByText('Loud and'),
  ).toBeAttached();
});

test('when the studio fails, nothing changes and the artboards can still be edited', async ({
  canvas,
  page,
}) => {
  await saved(canvas, 'Calm list');
  change(canvas);
  await page.route('**/api/design/replace', (route) => route.fulfill({ status: 500 }));
  await strip(canvas).getByRole('button', { name: 'More for Calm list' }).click();
  await page.getByRole('menuitem', { name: 'Return to it' }).click();
  await expect(page.locator('.dz-notes')).toContainText('Nothing changed');
  expect(canvas.source('poster')).toContain('Loud and clear');
  await page.unroute('**/api/design/replace');
  await page.keyboard.press('Shift+1');
  await canvas.click('Inbox', 100, 60);
  await page.keyboard.press('Delete');
  await expect.poll(() => canvas.source('inbox')).not.toContain('Approvals<');
});

test('a name is needed, and used once', async ({ canvas, page }) => {
  await saved(canvas, 'Calm list');
  const name = strip(canvas).getByLabel('Keep this direction');
  await name.press('Enter');
  await expect(strip(canvas).getByRole('alert')).toHaveText('Give it a name first.');
  await name.fill('Calm list');
  await name.press('Enter');
  await expect(strip(canvas).getByRole('alert')).toContainText('already a saved direction named');
  for (const open of [false, true]) {
    await page.emulateMedia({ colorScheme: open ? 'dark' : 'light' });
    if (open) await strip(canvas).getByRole('button', { name: 'Compare', exact: true }).click();
    const found = await new AxeBuilder({ page }).exclude('iframe').analyze();
    expect(found.violations.map((v) => `${v.id}: ${v.nodes[0]?.html}`)).toEqual([]);
  }
});

test('what the page says at the top stands below the saved directions', async ({
  canvas,
  page,
}) => {
  await saved(canvas, 'Calm list');
  canvas.studio.offline(true);
  const banner = page.locator('.dc-connection-banner').first();
  await expect(banner).toBeVisible({ timeout: 15_000 });
  const ends = async () => {
    const [b, s] = [(await banner.boundingBox())!, (await strip(canvas).boundingBox())!];
    return b.y - (s.y + s.height);
  };
  await expect.poll(ends).toBeGreaterThanOrEqual(0);
});

test('Escape leaves the name field as it was, and then closes the strip', async ({
  canvas,
  page,
}) => {
  await page.keyboard.press('Shift+E');
  const name = strip(canvas).getByLabel('Keep this direction');
  await name.fill('Warm');
  await page.keyboard.press('Escape');
  await expect(name).toHaveValue('');
  await expect(name).not.toBeFocused();
  await expect(strip(canvas)).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(strip(canvas)).toHaveCount(0);
  await expect(page.getByTestId('stage').or(page.locator('.dz-stage'))).toBeFocused();
});

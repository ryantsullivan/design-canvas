// The versions of the design: what each commit touched, two side by side, and an artboard brought back
// as a suggestion.
import { rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import AxeBuilder from '@axe-core/playwright';
import type { Locator } from '@playwright/test';
import { expect, test, type Canvas } from './canvas';

const panel = (canvas: Canvas) =>
  canvas.page.getByRole('complementary', { name: 'Version history' });
const versions = (canvas: Canvas) => panel(canvas).getByRole('listitem');

/** Change the words of the poster, as Claude would at once. */
function say(canvas: Canvas, from: string, to: string) {
  const { doc } = canvas.studio;
  const text = doc.getMap('sources').get('poster') as { toString(): string } & {
    delete(at: number, n: number): void;
    insert(at: number, text: string): void;
  };
  const at = text.toString().indexOf(from);
  doc.transact(() => {
    text.delete(at, from.length);
    text.insert(at, to);
  });
}

/** Three versions: the first, one that changes the poster, and one that renames the inbox. */
function commits(canvas: Canvas) {
  canvas.studio.commit('Start the approvals');
  say(canvas, 'Requests, sorted', 'Loud and clear');
  canvas.studio.commit('Say it louder');
  const { doc } = canvas.studio;
  const inbox = { ...canvas.artboard('inbox'), name: 'Requests' };
  doc.getMap('artboards').set('inbox', JSON.stringify(inbox));
  canvas.studio.commit('Name the inbox');
}

test('the panel lists the versions, for the design and for one artboard', async ({
  canvas,
  page,
}) => {
  await page.keyboard.press('Shift+H');
  await expect(panel(canvas)).toContainText('There are no versions yet');
  commits(canvas);
  await expect(versions(canvas)).toHaveCount(3);
  await expect(versions(canvas).first()).toContainText('Name the inbox');
  await expect(versions(canvas).first()).toContainText('Ada Osei, 1 min ago');
  await expect(versions(canvas).first()).toContainText('Requests changed');
  await expect(panel(canvas)).toContainText('The same as the newest version');
  const thumb = page.frameLocator('iframe[title="Launch poster, in Say it louder, 1 min ago"]');
  await expect(thumb.getByText('Loud and clear')).toBeAttached();

  await canvas.label('Launch poster').click();
  await expect(versions(canvas)).toHaveCount(2);
  await expect(panel(canvas)).toContainText('Versions of Launch poster.');
  say(canvas, 'Loud and clear', 'Quiet');
  await expect(panel(canvas)).toContainText('Not in a version yet: Launch poster changed');
  await panel(canvas).getByRole('button', { name: 'Show the whole design' }).click();
  await expect(versions(canvas)).toHaveCount(3);

  for (const scheme of ['light', 'dark'] as const) {
    await page.emulateMedia({ colorScheme: scheme });
    const found = await new AxeBuilder({ page })
      .include('.dz-properties')
      .exclude('iframe')
      .analyze();
    expect(found.violations.map((v) => `${v.id}: ${v.nodes[0]?.html}`)).toEqual([]);
  }
  await page.keyboard.press('Shift+H');
  await expect(canvas.properties).toBeVisible();
});

/** The list of versions above one of the two sides, and choosing from it. */
const side = (dialog: Locator, name: string) =>
  dialog.getByRole('button', { name: new RegExp(`^${name}: `) });
async function choose(dialog: Locator, name: string, at: number) {
  await side(dialog, name).click();
  await dialog.getByRole('menuitemradio').nth(at).click();
}

test('any two versions stand side by side', async ({ canvas, page }) => {
  commits(canvas);
  await page.keyboard.press('Shift+H');
  await versions(canvas)
    .last()
    .getByRole('button', { name: /^Start/ })
    .click();
  const dialog = page.getByRole('dialog');
  const rows = dialog.getByRole('region');
  const inside = (title: string) => dialog.frameLocator(`iframe[title="${title}"]`);
  const first = 'in Start the approvals, 1 min ago';
  await expect(inside('Launch poster, now').getByText('Loud and clear')).toBeAttached();
  await expect(inside(`Launch poster, ${first}`).getByText('Requests, sorted')).toBeAttached();
  await expect(rows).toHaveCount(2);
  await expect(dialog).toContainText('1 artboard is the same in both.');
  await dialog.getByRole('button', { name: 'Show all artboards' }).click();
  await expect(rows).toHaveCount(3);
  await dialog.getByRole('button', { name: 'Show only what differs' }).click();

  await choose(dialog, 'On the left', 2);
  await expect(rows).toHaveCount(1);
  const second = 'in Say it louder, 1 min ago';
  await expect(inside(`Launch poster, ${second}`).getByText('Loud and clear')).toBeAttached();
  // Choosing the one on the other side swaps them.
  const [was] = await side(dialog, 'On the left').allTextContents();
  await choose(dialog, 'On the left', 3);
  await expect(side(dialog, 'On the right')).toHaveText(was!);
  // Escape closes the list and leaves the dialog, and the keyboard is back on the button.
  await side(dialog, 'On the right').click();
  await expect(page.getByRole('menu')).toBeVisible();
  if (process.env.SHOTS) await page.screenshot({ path: '/tmp/versions.png' });
  await page.keyboard.press('Escape');
  await expect(page.getByRole('menu')).toHaveCount(0);
  await expect(side(dialog, 'On the right')).toBeFocused();
  await expect(rows).toHaveCount(1);
  const found = await new AxeBuilder({ page }).include('.dz-compare').exclude('iframe').analyze();
  expect(found.violations.map((v) => `${v.id}: ${v.nodes[0]?.html}`)).toEqual([]);
  await page.keyboard.press('Escape');
  await expect(dialog).toBeHidden();

  await versions(canvas).nth(1).getByRole('button', { name: 'More for' }).click();
  await page.getByRole('menuitem', { name: 'Compare with the version before' }).click();
  await expect(rows).toHaveCount(1);
});

test('the menu of a version brings its artboards back', async ({ canvas, page }) => {
  commits(canvas);
  await page.keyboard.press('Shift+H');
  await versions(canvas).nth(1).getByRole('button', { name: 'More for' }).click();
  await expect(page.getByRole('menuitem', { name: /^Bring back/ }).first()).toBeEnabled();
  await page.keyboard.press('Escape');
  await versions(canvas).last().getByRole('button', { name: 'More for' }).click();
  await page.getByRole('menuitem', { name: 'Bring back Launch poster' }).click();
  await expect.poll(() => canvas.suggestions.length).toBe(1);
});

test('an artboard comes back as a suggestion, which can be undone', async ({ canvas, page }) => {
  commits(canvas);
  await page.keyboard.press('Shift+H');
  const card = page.getByRole('article', { name: 'Your suggestion for Launch poster' });
  await versions(canvas)
    .last()
    .getByRole('button', { name: /^Start/ })
    .click();
  await page.getByRole('button', { name: 'Bring back Launch poster from Start' }).click();
  await expect(page.getByRole('dialog')).toBeHidden();
  await expect(card).toContainText('Bring back the version “Start the approvals” of');
  await expect(page.locator('#dz-stage :focus')).toHaveCount(1);
  expect(canvas.source('poster')).toContain('Loud and clear');
  await expect(
    canvas.frame('Launch poster, as suggested').getByText('Requests, sorted'),
  ).toBeVisible();

  // Another choice takes the place of the first one, and one that changes nothing is not made.
  await canvas.label('Launch poster').click();
  await versions(canvas).last().getByRole('button', { name: 'More for' }).click();
  await page.getByRole('menuitem', { name: 'Bring back Launch poster' }).click();
  await expect.poll(() => canvas.suggestions.length).toBe(1);
  await versions(canvas).first().getByRole('button', { name: 'More for' }).click();
  await page.getByRole('menuitem', { name: 'Bring back Launch poster' }).click();
  await expect(page.locator('.dz-notes')).toContainText('is as it was in that version already');

  await card.getByRole('button', { name: 'Accept' }).click();
  await canvas.writes('poster', 'Requests, sorted');
  await page.keyboard.press('Control+z');
  await canvas.writes('poster', 'Loud and clear');
});

test('a suggestion of somebody else stays, and a changed picture shows', async ({
  canvas,
  page,
}) => {
  commits(canvas);
  say(canvas, 'export default', "import mark from '../assets/mark.svg';\n\nexport default");
  canvas.studio.commit('Add the mark');
  const { doc } = canvas.studio;
  const side = { board: canvas.artboard('poster'), source: canvas.source('poster') };
  const theirs = {
    author: { kind: 'person', name: 'Ben' },
    createdAt: new Date().toISOString(),
    reason: 'Quieter',
    artboard: 'poster',
    from: 'x',
    before: side,
    after: { ...side, source: side.source.replace('Loud', 'Low') },
  };
  doc.getMap('suggestions').set('theirs', JSON.stringify(theirs));
  writeFileSync(
    join(canvas.folder, 'assets/mark.svg'),
    '<svg xmlns="http://www.w3.org/2000/svg"/>',
  );
  await page.keyboard.press('Shift+H');
  await expect(panel(canvas)).toContainText('Not in a version yet: Launch poster changed');
  await versions(canvas)
    .last()
    .getByRole('button', { name: /^Start/ })
    .click();
  await page.getByRole('button', { name: 'Bring back Launch poster' }).click();
  await expect.poll(() => canvas.suggestions.length).toBe(2);
  expect(canvas.suggestions).toContain('theirs');

  // Picking another artboard shows that one in the list.
  await page.keyboard.press('Shift+H');
  await page.keyboard.press('Shift+H');
  await canvas.label('Launch poster').click();
  const thumb = page.frameLocator(
    'iframe[title="Launch poster, in Start the approvals, 1 min ago"]',
  );
  await expect(thumb.getByText('Requests, sorted')).toBeAttached();
});

test('an artboard that is gone comes back too, and a failure changes nothing', async ({
  canvas,
  page,
}) => {
  const links = () => [...canvas.studio.doc.getMap('flows').values()].map(String).sort();
  const order = () => String(canvas.studio.doc.getMap('canvas').get('artboards'));
  canvas.link('inbox', 'poster');
  canvas.link('poster', 'inbox');
  commits(canvas);
  const [linked, ordered] = [links(), order()];
  await canvas.label('Launch poster').click();
  await page.keyboard.press('Delete');
  await expect.poll(() => canvas.artboard('poster')).toBeNull();
  await page.keyboard.press('Shift+H');
  await expect(panel(canvas)).toContainText('Not in a version yet: Launch poster removed');
  await versions(canvas)
    .last()
    .getByRole('button', { name: /^Start/ })
    .click();
  const back = page.getByRole('button', { name: 'Bring back Launch poster from Start' });
  await page.route('**/api/design/make-way', (route) => route.fulfill({ status: 500 }));
  await back.click();
  await expect(page.locator('.dz-compare-said')).toContainText('Nothing changed');
  expect(canvas.suggestions).toEqual([]);
  await page.unroute('**/api/design/make-way');
  await back.click();
  const card = page.getByRole('article', { name: 'Your suggestion for Launch poster' });
  await expect(card).toContainText('A new artboard');
  await card.getByRole('button', { name: 'Accept' }).click();
  // With its links and its place among the others.
  await expect.poll(links).toEqual(linked);
  expect(order()).toBe(ordered);
});

test('what differs is said, the tweaks come back, and a version off the list keeps its name', async ({
  canvas,
  page,
}) => {
  commits(canvas);
  const { doc } = canvas.studio;
  doc.getMap('tweaks').set('poster/size', '3');
  await page.keyboard.press('Shift+H');
  await versions(canvas).first().getByRole('button', { name: /^Name/ }).click();
  const dialog = page.getByRole('dialog');
  await expect(dialog.getByRole('region', { name: 'Launch poster' })).toContainText(
    'Differs in its tweaks.',
  );
  await dialog.getByRole('button', { name: /^Bring back Launch poster/ }).click();
  const card = page.getByRole('article', { name: 'Your suggestion for Launch poster' });
  await card.getByRole('button', { name: 'Accept' }).click();
  await expect.poll(() => doc.getMap('tweaks').get('poster/size')).toBeUndefined();

  // Only a link to what is gone differs, so there is nothing that could come back.
  canvas.link('poster', 'inbox');
  canvas.studio.commit('Lead on');
  await page.keyboard.press('Shift+1');
  await canvas.label('Requests').click();
  await page.keyboard.press('Delete');
  await expect(panel(canvas)).toContainText('Requests removed');
  await versions(canvas).first().getByRole('button', { name: /^Lead/ }).click();
  await expect(dialog).toContainText('Differs in its links.');
  const back = dialog.getByRole('button', { name: /^Bring back Launch poster/ });
  await expect(back).toBeDisabled();
  await expect(back).toHaveAttribute('data-hint', /links to Requests stay away/);

  const first = '0'.repeat(40);
  await choose(dialog, 'On the right', -1);
  const [oldest] = await side(dialog, 'On the right').allTextContents();
  rmSync(join(canvas.folder, '.versions', first), { recursive: true });
  canvas.studio.commit('Say no more');
  await page.evaluate(() => dispatchEvent(new Event('focus')));
  await side(dialog, 'On the left').click();
  await expect(dialog.getByRole('menuitemradio', { name: /^Say no more/ })).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(side(dialog, 'On the right')).toHaveText(oldest!);
});

test('a version whose name is cut off says all of it', async ({ canvas, page }) => {
  const long = 'Say what the inbox is for and who sees each request before it is approved '.repeat(
    3,
  );
  canvas.studio.commit(long.trim());
  await page.keyboard.press('Shift+H');
  await versions(canvas).first().locator('b').hover();
  await expect(page.locator('#dz-hint')).toHaveText(long.trim());
});

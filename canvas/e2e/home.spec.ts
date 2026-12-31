// The page of all designs and boards on the real engine, and renaming one where its title stands.
import AxeBuilder from '@axe-core/playwright';
import { expect, test as base, type Locator, type Page } from '@playwright/test';
import { startEngine, type Engine } from './engine';
import { CLAUDE } from './canvas';

const test = base.extend<{ engine: Engine }>({
  engine: async ({ page }, run) => {
    const engine = await startEngine();
    const problems: string[] = [];
    page.on('pageerror', (e) => problems.push(e.message));
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await run(engine);
    await engine.stop();
    expect(problems).toEqual([]);
  },
});

const title = (page: Page, name: string) => page.getByRole('button', { name, exact: true });
/** Come back to the page from another one, when it looks again at once. */
const comeBack = (page: Page) =>
  page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
const newTitle = (page: Page) =>
  page.getByRole('textbox', { name: 'Title of a new design or board' });
/** The first picture starts the renderer, which takes a debug build seconds on a busy computer. */
const drawn = (card: Locator) =>
  expect
    .poll(
      () =>
        card
          .locator('img')
          .last()
          .evaluate((i: HTMLImageElement) => i.naturalWidth),
      { timeout: 20_000 },
    )
    .toBeGreaterThan(100);

test('the link before the title leads to every file of the project', async ({ engine, page }) => {
  await page.goto(engine.url);
  await page.getByRole('link', { name: 'All files' }).click();
  await expect(page).toHaveURL(/\/k\/home\//);
  await page.getByRole('link', { name: /^Approvals/ }).click();
  await expect(page).toHaveTitle('Approvals');
});

test('all designs and boards are on a page, with a picture', async ({ engine, page }) => {
  test.slow();
  await engine.call('open_board', { path: 'boards/plan', title: 'Launch plan' });
  await engine.call('add_items', { path: 'boards/plan', items: [{ text: 'Invite' }] });
  await page.goto(engine.url);
  await expect(page).toHaveTitle('Approvals');
  await page.goto(new URL('./?list', page.url()).href);
  await expect(page).toHaveTitle('Designs and boards');
  const board = page.getByRole('link', { name: /^Launch plan/ });
  const design = page.getByRole('link', { name: /^Approvals/ });
  await expect(board).toContainText('1 item, changed');
  await expect(design).toContainText('3 artboards, changed');
  await drawn(board);
  await drawn(design);
  // All of the small board is there, with what it lies on around it.
  const colors = await board
    .locator('img')
    .last()
    .evaluate((i: HTMLImageElement) => {
      const sheet = new OffscreenCanvas(i.naturalWidth, i.naturalHeight).getContext('2d')!;
      sheet.drawImage(i, 0, 0);
      const { data } = sheet.getImageData(0, 0, i.naturalWidth, i.naturalHeight);
      const all = new Uint32Array(data.buffer);
      return [new Set(all.slice(-i.naturalWidth)).size, new Set(all).size > 1];
    });
  expect(colors).toEqual([1, true]);
  for (const colorScheme of ['light', 'dark'] as const) {
    await page.emulateMedia({ colorScheme, reducedMotion: 'reduce' });
    await page.waitForFunction(() => document.getAnimations().length === 0);
    await drawn(board);
    expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
  }

  await page.getByRole('button', { name: 'Boards', exact: true }).click();
  await expect(page.getByRole('listitem')).toHaveCount(1);
  const search = page.getByRole('searchbox');
  await search.fill('approv');
  await expect(page.getByText('No boards match “approv”.')).toBeVisible();
  await page.getByRole('button', { name: 'All', exact: true }).click();
  await expect(design).toBeVisible();
  await expect(board).toHaveCount(0);
  await search.press('Escape');
  await expect(board).toBeVisible();

  // What Claude makes shows by itself.
  await engine.call('open_design', { path: 'designs/new', title: 'Made by Claude' });
  await expect(page.getByRole('listitem').first()).toContainText('Made by Claude', {
    timeout: 12_000,
  });
  await design.click();
  await expect(title(page, 'Approvals')).toBeVisible();
});

test('a title begins a design or a board', async ({ engine, page }) => {
  await page.goto(engine.url);
  await page.goto(new URL('./?list', page.url()).href);
  await page.getByRole('button', { name: 'New board' }).click();
  await expect(page.getByRole('alert')).toHaveText('Type a title for the new board first.');
  await expect(newTitle(page)).toBeFocused();
  // Right under its field, and nothing moves for it.
  const [says, at, list] = await Promise.all(
    [page.getByRole('alert'), newTitle(page), page.locator('.dz-home > ul')].map((one) =>
      one.boundingBox(),
    ),
  );
  expect(says!.y - (at!.y + at!.height)).toBeLessThan(8);
  expect(says!.x).toBe(at!.x);
  await newTitle(page).fill('Team plan');
  await expect(page.getByRole('alert')).toHaveText('');
  expect((await page.locator('.dz-home > ul').boundingBox())!.y).toBe(list!.y);
  await page.getByRole('button', { name: 'New board' }).click();
  await expect(page).toHaveTitle('Team plan');
  // The person goes on typing, and says what it is for.
  await expect(page.getByRole('textbox', { name: 'What this board is for' })).toBeFocused();
  await page.reload();
  await expect(page.getByRole('textbox', { name: 'What this board is for' })).toBeVisible();
  await expect(page.getByRole('textbox', { name: 'What this board is for' })).not.toBeFocused();
  await expect(page.getByRole('application', { name: 'Board' })).toBeVisible();
  await page.goto(new URL('./?list', page.url()).href);

  // The same title again gets a place of its own.
  await newTitle(page).fill('Approvals');
  await newTitle(page).press('Enter');
  await expect(page).toHaveTitle('Approvals');
  await expect(page.getByText('0 artboards')).toBeVisible();
  expect(new URL(page.url()).searchParams.get('doc')).toBe('design:designs/approvals-2');
});

test('Enter makes what was asked for last', async ({ engine, page }) => {
  await page.goto(engine.url);
  await page.goto(new URL('./?list', page.url()).href);
  await page.getByRole('button', { name: 'New design' }).click();
  await expect(page.getByRole('alert')).toHaveText('Type a title for the new design first.');
  await page.getByRole('button', { name: 'New board' }).click();
  await expect(newTitle(page)).toHaveAttribute('placeholder', 'Title of the new board');
  await newTitle(page).fill('Launch plan');
  // Pressed twice, it still makes one.
  await newTitle(page).evaluate((field: HTMLInputElement) => {
    field.form!.requestSubmit();
    field.form!.requestSubmit();
  });
  await expect(page).toHaveTitle('Launch plan');
  await expect(page.getByRole('application', { name: 'Board' })).toBeVisible();
  await page.goto(new URL('./?list', page.url()).href);
  await expect(page.getByRole('listitem').filter({ hasText: 'Launch plan' })).toHaveCount(1);
});

test('the page with no design named is the one of all files', async ({ page, engine }) => {
  await page.goto(engine.url.replace(/doc=[^&]*&?/, ''));
  await expect(page).toHaveURL(/\/k\/home\//);
});

test('a broken one says why, and a link to nothing leads to all files', async ({
  engine,
  page,
}) => {
  // Opened by nobody, so its file is only what is on disk.
  engine.put('designs/torn/canvas.json', '{');
  await page.goto(engine.url);
  await page.goto(new URL('./?list', page.url()).href);
  const torn = page.getByRole('listitem').filter({ hasText: 'designs/torn' });
  await expect(torn).toContainText(
    'This design cannot be opened. The file canvas.json is damaged.',
  );
  await expect(torn.getByRole('link')).toHaveCount(0);

  for (const doc of ['design:../other', 'design:/etc', 'board:', 'nothing']) {
    await page.goto(new URL(`?doc=${doc}`, page.url()).href);
    await expect(
      page.getByRole('heading', { name: 'This link does not lead to a design or a board' }),
    ).toBeVisible();
  }
  expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
  await page.getByRole('button', { name: 'All files' }).click();
  await expect(page).toHaveURL(/\/k\/home\//);
});

test('an empty project is ready for the first title', async ({ engine, page }) => {
  await page.goto(engine.url);
  await expect(title(page, 'Approvals')).toBeVisible();
  await page.route('**/api/design/files', (route) => route.fulfill({ json: [] }));
  await page.goto(new URL('./?list', page.url()).href);
  await expect(page.getByText('There are no designs or boards in this project yet.')).toBeVisible();
  await expect(newTitle(page)).toBeFocused();
  await expect(page.getByText('In the chat, say for example')).toBeVisible();
  await expect(page.getByRole('searchbox')).toHaveCount(0);
  await expect
    .poll(() => page.evaluate(() => scrollY + innerWidth - document.body.scrollWidth))
    .toBe(0);
  expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);

  // In a narrow window the field and the buttons stay together.
  const size = page.viewportSize()!;
  await page.setViewportSize({ width: 500, height: 900 });
  const [at, button] = [newTitle(page), page.getByRole('button', { name: 'New design' })];
  const top = (await at.boundingBox())!;
  expect((await button.boundingBox())!.y - top.y - top.height).toBeLessThan(20);
  await page.setViewportSize(size);

  // While the studio is away the page stays, says so, and picks up again.
  await page.unroute('**/api/design/files');
  await page.route('**/api/design/{files,new}', (route) => route.abort());
  await comeBack(page);
  await expect(page.getByText('so this list may be out of date')).toBeVisible({ timeout: 12_000 });
  await newTitle(page).fill('Later');
  await newTitle(page).press('Enter');
  await expect(page.getByRole('alert')).toContainText('Nothing was made');
  await expect(newTitle(page)).toHaveValue('Later');
  await page.unroute('**/api/design/{files,new}');
  await comeBack(page);
  await expect(page.getByRole('link', { name: /^Approvals/ })).toBeVisible({ timeout: 12_000 });
  await expect(page.getByText('so this list may be out of date')).toHaveCount(0);

  // One that was started anew does not know this page, which says what to do.
  await page.route('**/api/design/{files,new}', (route) =>
    route.fulfill({ status: 401, contentType: 'text/plain', body: 'Open the canvas.' }),
  );
  await comeBack(page);
  await expect(page.getByRole('status').first()).toContainText('use the new link');
});

test('pictures that did not come are asked for again once the studio is back', async ({
  engine,
  page,
}) => {
  await page.goto(engine.url);
  await expect(title(page, 'Approvals')).toBeVisible();
  let asked = 0;
  await page.route('**/api/design/cover?*', (route) => {
    if (!route.request().url().includes('last=true')) asked += 1;
    return route.abort();
  });
  await page.goto(new URL('./?list', page.url()).href);
  await expect.poll(() => asked).toBe(1);
  await page.route('**/api/design/files', (route) => route.abort());
  await comeBack(page);
  await expect(page.getByText('so this list may be out of date')).toBeVisible();
  // The pictures first: the page looks for the list by itself too, and asks for them once it has it.
  await page.unroute('**/api/design/cover?*');
  await page.unroute('**/api/design/files');
  await comeBack(page);
  await drawn(page.getByRole('link', { name: /^Approvals/ }));
});

test('the last picture shows while the one of now is drawn, also in the next session', async ({
  engine,
  page,
}) => {
  await page.goto(engine.url);
  await expect(title(page, 'Approvals')).toBeVisible();
  // The pictures of now take longer than this test.
  const hold = () =>
    page.route('**/api/design/cover?*', (route) =>
      route.request().url().includes('last=true') ? route.fallback() : undefined,
    );
  const card = page.getByRole('link', { name: /^Approvals/ });
  await hold();
  await page.goto(new URL('./?list', page.url()).href);
  await expect(card).toBeVisible();
  // Nothing was drawn yet, so its icon stands there, and nothing broken.
  await expect(card.locator('svg').first()).toBeVisible();
  await expect(card.locator('[data-drawn]')).toHaveCount(0);

  await page.unroute('**/api/design/cover?*');
  await page.reload();
  await drawn(card);
  await hold();
  await page.reload();
  await expect(card.locator('[data-drawn] img').first()).toBeVisible();
  await expect(card.locator('svg').first()).toBeHidden();
});

test('a design is renamed where its title stands', async ({ engine, page }) => {
  await page.goto(engine.url);
  const field = page.getByRole('textbox', { name: 'Title' });
  await title(page, 'Approvals').click();
  await expect(field).toBeFocused();
  await page.keyboard.type('Requests');
  await page.keyboard.press('Enter');
  await expect(title(page, 'Requests')).toBeFocused();
  await expect(page).toHaveTitle('Requests');
  await expect.poll(() => engine.manifest().title).toBe('Requests');

  // Undo takes it back.
  await page.keyboard.press('Control+z');
  await expect(title(page, 'Approvals')).toBeVisible();
  await expect.poll(() => engine.manifest().title).toBe('Approvals');

  // Escape and an empty title leave it, and leaving the field keeps what was typed.
  await title(page, 'Approvals').click();
  await page.keyboard.type('Never');
  await page.keyboard.press('Escape');
  await expect(title(page, 'Approvals')).toBeFocused();
  await page.keyboard.press('Shift+F2');
  await field.fill('  ');
  await page.keyboard.press('Enter');
  await expect(title(page, 'Approvals')).toBeVisible();
  await page.keyboard.press('Control+k');
  await page.keyboard.type('rename the design');
  await page.keyboard.press('Enter');
  await expect(field).toBeFocused();
  await field.fill('A title that is far too long for a small window to show all of it at once');
  await page.setViewportSize({ width: 390, height: 800 });
  expect((await field.boundingBox())!.width).toBeLessThan(390);
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.locator('#dz-stage').click({ position: { x: 20, y: 20 } });
  await expect.poll(() => engine.manifest().title).toContain('far too long');
});

test('a board is renamed the same way', async ({ engine, page }) => {
  await engine.call('open_board', { path: 'boards/plan', title: 'Plan' });
  await page.goto(engine.url.replace(/doc=.*/, 'doc=board:boards/plan'));
  await title(page, 'Plan').click();
  await page.keyboard.type('Launch plan');
  await page.keyboard.press('Enter');
  await expect(page).toHaveTitle('Launch plan');
  await expect.poll(() => engine.file('boards/plan/board.jsonl')).toContain('"Launch plan"');
  await page.keyboard.press('Control+z');
  await expect(title(page, 'Plan')).toBeVisible();
});

test('a title left as it was does not undo the one that came meanwhile', async ({
  engine,
  page,
}) => {
  await engine.call('open_board', { path: 'boards/plan', title: 'Plan' });
  const address = engine.url.replace(/doc=.*/, 'doc=board:boards/plan');
  await page.goto(address);
  await title(page, 'Plan').click();
  const other = await page.context().newPage();
  await other.goto(address);
  await title(other, 'Plan').click();
  await other.keyboard.type('Launch');
  await other.keyboard.press('Enter');
  await expect(page).toHaveTitle('Launch');
  await page.getByRole('textbox', { name: 'Title' }).press('Enter');
  await expect(title(page, 'Launch')).toBeVisible();
  await expect(other).toHaveTitle('Launch');
});

test('a new title stays in the field while the studio is away', async ({ engine, page }) => {
  await page.goto(engine.url);
  await title(page, 'Approvals').click();
  await page.keyboard.type('Requests');
  await engine.stop();
  await expect(page.getByText('Offline').first()).toBeVisible();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('textbox', { name: 'Title' })).toHaveValue('Requests');
});

const card = (page: Page, name: string) => page.getByRole('link', { name: new RegExp(`^${name}`) });
const item = (page: Page, name: string) =>
  page.getByRole('menuitem', { name: new RegExp(`^${name}`) });
const said = (page: Page) => page.locator('.dz-home-said');
const home = async (engine: Engine, page: Page) => {
  await page.goto(engine.url);
  await page.goto(new URL('./?list', page.url()).href);
  await expect(card(page, 'Approvals')).toBeVisible();
};

test('a card has a menu, and is renamed where its title stands', async ({ engine, page }) => {
  await home(engine, page);
  await card(page, 'Approvals').click({ button: 'right' });
  await expect(page.getByRole('menu', { name: 'File' })).toBeVisible();
  await expect(page.getByRole('menuitem')).toHaveText([
    /^Open/,
    /^Open in a new tab/,
    /^Duplicate/,
    /^Rename/,
    /^Delete/,
  ]);
  // A menu lies outside the landmarks of any page.
  const axe = new AxeBuilder({ page }).disableRules(['region']);
  expect((await axe.analyze()).violations).toEqual([]);
  await item(page, 'Rename').click();
  const field = page.getByRole('textbox', { name: 'Title', exact: true });
  await expect(field).toBeFocused();
  await expect(field).toHaveValue('Approvals');
  await page.keyboard.type('Requests');
  await field.click();
  await expect(field).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(card(page, 'Requests')).toBeFocused();
  await expect.poll(() => engine.manifest().title).toBe('Requests');
  await expect(said(page)).toContainText('Renamed to “Requests”.');

  await page.keyboard.press('Control+z');
  await expect(card(page, 'Approvals')).toBeFocused();
  await expect.poll(() => engine.manifest().title).toBe('Approvals');

  // Escape leaves it, and what could not be kept is still in the field.
  await page.keyboard.press('F2');
  await page.keyboard.type('Never');
  await page.keyboard.press('Escape');
  await expect(card(page, 'Approvals')).toBeFocused();
  await page.route('**/api/design/rename', (route) => route.abort());
  await page.keyboard.press('F2');
  await page.keyboard.type('Later');
  await page.keyboard.press('Enter');
  await expect(said(page)).toContainText('The title was not changed');
  await expect(field).toHaveValue('Later');
});

test('a copy and a delete are taken back, from the list of deleted ones too', async ({
  engine,
  page,
}) => {
  await engine.call('open_board', { path: 'boards/plan', title: 'Plan' });
  await engine.call('add_items', { path: 'boards/plan', items: [{ text: 'Invite Sam' }] });
  await home(engine, page);

  await card(page, 'Plan').focus();
  await page.keyboard.press('Control+d');
  await expect(card(page, 'Plan copy')).toBeFocused();
  await expect(card(page, 'Plan copy')).toContainText('1 item');
  await said(page).getByRole('button', { name: 'Undo' }).click();
  await expect(card(page, 'Plan copy')).toHaveCount(0);
  await expect(card(page, 'Plan')).toBeFocused();

  await page.getByRole('button', { name: 'More for Approvals' }).click();
  await item(page, 'Delete').click();
  await expect(said(page)).toContainText('“Approvals” was deleted.');
  await expect(card(page, 'Approvals')).toHaveCount(0);
  await expect(card(page, 'Plan')).toBeFocused();
  await page.keyboard.press('Delete');
  await expect(page.getByText('There are no designs or boards in this project yet.')).toBeVisible();
  await expect(said(page).getByRole('button', { name: 'Undo' })).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(card(page, 'Plan')).toBeFocused();
  await page.keyboard.press('Control+z');
  await expect(card(page, 'Approvals')).toBeFocused();
  await expect(card(page, 'Approvals')).toContainText('3 artboards');

  // Long after, or on another day.
  await page.keyboard.press('Delete');
  await expect(card(page, 'Approvals')).toHaveCount(0);
  await page.reload();
  await page.getByRole('button', { name: 'Deleted (2)' }).click();
  await page.emulateMedia({ colorScheme: 'dark', reducedMotion: 'reduce' });
  await page.waitForFunction(() => document.getAnimations().length === 0);
  expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
  await page.getByRole('button', { name: 'Put back Approvals' }).click();
  await expect(card(page, 'Approvals')).toBeFocused();
  await expect(page.getByText('Deleted (1)')).toBeVisible();
});

test('a page that has a deleted one open says so, and has it again once it is back', async ({
  engine,
  page,
}) => {
  await engine.call('open_board', { path: 'boards/plan', title: 'Plan' });
  await home(engine, page);
  for (const [name, doc] of [
    ['Approvals', 'design:designs/approvals'],
    ['Plan', 'board:boards/plan'],
  ] as const) {
    const other = await page.context().newPage();
    await other.goto(engine.url.replace(/doc=.*/, `doc=${doc}`));
    await expect(title(other, name)).toBeVisible();
    await card(page, name).focus();
    await page.keyboard.press('Delete');
    await expect(other.getByText('is not here')).toBeVisible();
    // It is a card in the middle, as the engine's own page for such a link is.
    const there = other.locator('.dz-unopened');
    await expect(there.locator('svg').first()).toBeVisible();
    await expect(there).toHaveCSS('border-top-width', '1px');
    const box = (await there.boundingBox())!;
    expect(Math.abs(box.x + box.width / 2 - other.viewportSize()!.width / 2)).toBeLessThan(10);
    await page.keyboard.press('Control+z');
    await expect(card(page, name)).toBeFocused();
    await expect(title(other, name)).toBeVisible();
    // And it is saved again.
    await title(other, name).click();
    await other.keyboard.type(`${name} again`);
    await other.keyboard.press('Enter');
    await comeBack(page);
    await expect(card(page, `${name} again`)).toBeVisible({ timeout: 12_000 });
    await other.close();
  }
});

test('the search looks inside, and the page has a menu of its own', async ({ engine, page }) => {
  await engine.call('open_board', { path: 'boards/plan', title: 'Plan' });
  await engine.call('add_items', { path: 'boards/plan', items: [{ text: 'Invite Sam' }] });
  await home(engine, page);
  await page.getByRole('searchbox').fill('sam');
  await expect(page.locator('.dz-home > ul > li')).toHaveCount(1);
  await expect(card(page, 'Plan')).toContainText('Says “Invite Sam”');
  // Also in the code of a design, where a list of names stands.
  await page.getByRole('searchbox').fill('usability priya');
  await expect(page.locator('.dz-home > ul > li')).toHaveCount(1);
  await expect(card(page, 'Approvals')).toContainText(/Says “(Priya Raman|Usability study)/);
  await page.getByRole('searchbox').fill('nowhere');
  await expect(page.getByText('No designs or boards match “nowhere”.')).toBeVisible();
  await page.getByRole('button', { name: 'Clear the search' }).last().click();
  await page.getByRole('searchbox').focus();
  await expect(page.locator('.dz-home > ul > li')).toHaveCount(2);

  await page.getByRole('heading', { name: 'Designs and boards' }).click({ button: 'right' });
  await expect(page.getByRole('menu', { name: 'This page' })).toBeVisible();
  await expect(item(page, 'Undo')).toHaveAttribute('aria-disabled', 'true');
  await item(page, 'New board').click();
  await expect(newTitle(page)).toBeFocused();
});

test('a long title leaves the buttons of its message whole', async ({ engine, page }) => {
  await home(engine, page);
  await card(page, 'Approvals').focus();
  await page.keyboard.press('F2');
  await page.keyboard.press('Control+a');
  await page.keyboard.type(`${'Everything about the spring workshop and '.repeat(3)}more`);
  await page.keyboard.press('Enter');
  const said = page.locator('.dz-home-said');
  const undo = said.getByRole('button', { name: 'Undo' });
  await expect(undo).toBeVisible();
  for (const width of [1440, 720]) {
    await page.setViewportSize({ width, height: 800 });
    expect((await undo.boundingBox())!.height).toBeLessThan(34);
    expect((await undo.boundingBox())!.width).toBeGreaterThan(40);
  }
  await page.screenshot({ path: test.info().outputPath('said.png') });
});

const command = async (page: Page, words: string, name: string | RegExp) => {
  await page.keyboard.press('Control+k');
  await page.getByRole('combobox', { name: 'Commands' }).fill(words);
  await page.getByRole('option', { name }).click();
};

test('every action has a command and its key is listed', async ({ engine, page }) => {
  await engine.call('open_board', { path: 'boards/plan', title: 'Plan' });
  await home(engine, page);
  await card(page, 'Plan').focus();
  await page.keyboard.press('Control+k');
  expect((await new AxeBuilder({ page }).include('.dc-command').analyze()).violations).toEqual([]);
  await page.keyboard.press('Escape');
  await expect(card(page, 'Plan')).toBeFocused();

  // About the one that had the keyboard, also when it is found by another word.
  await command(page, 'clone', /^Duplicate “Plan”/);
  await expect(page.getByText('Made “Plan copy”.')).toBeVisible();
  await command(page, 'take back', /^Undo: Duplicate “Plan”/);
  await expect(page.locator('.dz-home > ul > li')).toHaveCount(2);
  await command(page, 'only boards', 'Show only boards');
  await expect(page.locator('.dz-home > ul > li')).toHaveCount(1);
  // One that is hidden now has the keyboard no more.
  await page.getByRole('button', { name: 'All', exact: true }).click();
  await card(page, 'Approvals').focus();
  await command(page, 'only boards', 'Show only boards');
  await expect(page.locator('.dz-home > ul > li')).toHaveCount(1);
  await page.keyboard.press('Delete');
  await page.getByRole('button', { name: 'All', exact: true }).click();
  await expect(card(page, 'Approvals')).toBeVisible();
  await command(page, 'whiteboard', 'New board');
  await expect(newTitle(page)).toBeFocused();

  // With nothing picked, a key does nothing to any of them.
  await page.getByRole('heading', { name: 'Designs and boards' }).click();
  await page.keyboard.press('Delete');
  await expect(card(page, 'Plan')).toBeVisible();
  await card(page, 'Plan').focus();
  await page.keyboard.press('Delete');
  await expect(card(page, 'Plan')).toHaveCount(0);
  await command(page, 'trash', 'Show what was deleted');
  await expect(page.getByRole('button', { name: 'Put back Plan', exact: true })).toBeVisible();

  await page.keyboard.press('?');
  const keys = page.getByRole('dialog', { name: 'Keyboard shortcuts' });
  await expect(keys).toContainText('Rename');
  await expect(keys).toContainText('On this page');
  await expect(keys).not.toContainText('artboard');
  await page.keyboard.press('Escape');
  await command(page, 'approvals', /^Open “Approvals”(?! in)/);
  await expect(title(page, 'Approvals')).toBeVisible();
});

test('a damaged file says what is wrong, and Claude can be asked to repair it', async ({
  engine,
  page,
}) => {
  test.slow();
  const board = '{"type":"board","version":1,"title":"Plan","kit":"starter","mode":"auto"}\n';
  for (const [kind, path, file, good] of [
    ['design', 'designs/torn', 'canvas.json', '{"version":1,"title":"Whole","artboards":[]}'],
    ['board', 'boards/torn', 'board.jsonl', board],
  ] as const) {
    engine.put(`${path}/${file}`, '{');
    await page.goto(engine.url.replace(/doc=.*/, `doc=${kind}:${path}`));
    await expect(page.getByRole('heading', { name: `This ${kind} cannot be opened` })).toBeVisible({
      timeout: 15_000,
    });
    await expect(page.getByText(`The file ${file} is damaged.`)).toBeVisible();
    await expect(page.getByText('Connecting')).toHaveCount(0);
    expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
    const ask = page.getByRole('button', { name: 'Ask AI to repair it' });
    await expect(ask.locator('svg')).toHaveCSS('color', CLAUDE);
    await ask.click();
    await expect(page.getByText('Waiting for the AI.')).toBeVisible();
    const asked = await engine.call('get_feedback', { path });
    expect(asked).toContain(`${path}/${file}`);
    await page.goto(new URL('./?list', page.url()).href);
    const torn = page.getByRole('listitem').filter({ hasText: path });
    await expect(torn).toContainText('Waiting for the AI.');
    await page.goBack();
    await expect(page.getByRole('button', { name: 'Ask again' })).toBeVisible({ timeout: 15_000 });
    // It opens by itself.
    engine.put(`${path}/${file}`, good);
    await expect(title(page, kind === 'design' ? 'Whole' : 'Plan')).toBeVisible({
      timeout: 15_000,
    });
    expect(await engine.call('get_feedback', { path })).not.toContain('repairs');
  }
  engine.put('designs/torn/canvas.json', '{');
  await page.goto(engine.url.replace(/\?.*/, '?list'));
  const card = page.getByRole('listitem').filter({ hasText: 'designs/torn' });
  await expect(card.locator('.dz-card-repair svg')).toHaveCSS('color', CLAUDE);
});

import type { Text } from 'yjs';
import { expect, test, type Canvas } from './canvas';

/** Give the phone two sets of data to show. */
function giveSamples(canvas: Canvas) {
  const { doc } = canvas.studio;
  doc.transact(() => {
    const text = doc.getMap('sources').get('inbox-phone') as Text;
    const swap = (from: string, to: string) => {
      const at = String(text).indexOf(from);
      text.delete(at, from.length);
      text.insert(at, to);
    };
    swap('Phone() {', 'Phone({ sample = samples.few }) {');
    swap('<strong>Leon Fischer</strong>', '<strong>{sample.join(", ")}</strong>');
    swap(
      'export default',
      "export const samples = { few: ['Leon'], farTooMany: ['Leon', 'Priya', 'Sam'] };\n\nexport default",
    );
  });
}

test('a screen shows other sample data without changing the design', async ({ canvas, page }) => {
  giveSamples(canvas);
  await canvas.label('Inbox, phone').click();
  const shows = canvas.field('Shows');
  await expect(shows).toHaveText('Few');
  const before = canvas.source('inbox-phone');
  const phone = canvas.frame('Inbox, phone');
  await expect(phone.getByText('Leon', { exact: true })).toBeVisible();
  await canvas.choose('Shows', 'Far too many');
  await expect(phone.getByText('Leon, Priya, Sam')).toBeVisible();
  // The set that was chosen shows again when the code loses it for a while.
  const rename = (from: string, to: string) =>
    canvas.studio.doc.transact(() => {
      const text = canvas.studio.doc.getMap('sources').get('inbox-phone') as Text;
      const at = String(text).indexOf(from);
      text.delete(at, from.length);
      text.insert(at, to);
    });
  rename('farTooMany:', 'plenty:');
  await expect(phone.getByText('Leon', { exact: true })).toBeVisible();
  await expect(shows).toHaveText('Few');
  rename('plenty:', 'farTooMany:');
  await expect(phone.getByText('Leon, Priya, Sam')).toBeVisible();
  await expect(shows).toHaveText('Far too many');
  expect(canvas.source('inbox-phone')).toBe(before);

  // It plays with the same data, and the bar switches it too.
  await canvas.label('Inbox, phone').click();
  await page.keyboard.press('Alt+Enter');
  const playing = page.frameLocator('iframe[title="Inbox, phone, playing"]');
  await expect(playing.getByText('Leon, Priya, Sam')).toBeVisible();
  const bar = page.getByRole('toolbar', { name: 'Playing' });
  await canvas.choose('Sample data', 'Few', bar);
  await expect(playing.getByText('Leon', { exact: true })).toBeVisible();
});

test('a missing state is added below its screen, and playing goes from state to state', async ({
  canvas,
  page,
}) => {
  await canvas.label('Inbox, phone').click();
  await canvas.properties.getByRole('button', { name: 'Add loading' }).click();
  await expect
    .poll(() => canvas.artboard('inbox-phone-loading'))
    .toMatchObject({
      name: 'Inbox, phone, loading',
      kind: 'state',
      of: 'inbox-phone',
      state: 'loading',
      x: 1040,
      y: 760,
      width: 375,
    });
  const states = canvas.properties.getByRole('group', { name: 'States of Inbox, phone' });
  await expect(states.getByRole('button', { name: 'Loading' })).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  await expect(page.locator('.dz-notice')).toContainText(
    '“Inbox, phone, loading” begins as a copy of Inbox, phone.',
  );
  // The name of what it is about stays in view.
  const [note, name] = await Promise.all(
    [page.locator('.dz-notice'), canvas.label('Inbox, phone, loading')].map((one) =>
      one.boundingBox(),
    ),
  );
  const isApart =
    note!.x + note!.width <= name!.x ||
    name!.x + name!.width <= note!.x ||
    note!.y + note!.height <= name!.y ||
    name!.y + name!.height <= note!.y;
  expect(isApart).toBe(true);
  // The next key is for the new artboard, and not for a field of the panel.
  await expect(page.locator('.dz-stage')).toBeFocused();
  // What it offers goes with it once the person changes something.
  await expect(page.locator('.dz-notice').getByRole('button', { name: 'Ask AI' })).toBeVisible();
  await page.keyboard.press('Shift+W');
  await expect(page.locator('.dz-notice')).toHaveCount(0);
  await page.keyboard.press('Control+z');
  await states.getByRole('button', { name: 'As usual' }).click();
  await expect(canvas.label('Inbox, phone').first()).toHaveAttribute('aria-pressed', 'true');

  await canvas.label('Inbox, phone').first().click();
  await page.keyboard.press('Alt+Enter');
  const bar = page.getByRole('toolbar', { name: 'Playing' });
  await canvas.choose('State', 'Loading', bar);
  await expect(page.locator('.dz-playbar-name')).toHaveText('Inbox, phone, loading');
  await bar.getByRole('button', { name: 'Back' }).click();
  await expect(page.locator('.dz-playbar-name')).toHaveText('Inbox, phone');
  await page.keyboard.press('Escape');

  // One step takes the new artboard away.
  await page.keyboard.press('Control+z');
  await expect.poll(() => canvas.artboard('inbox-phone-loading')).toBeNull();
});

test('states keep the order they were made in, and a short label keeps which it is', async ({
  canvas,
  page,
}) => {
  await canvas.label('Inbox, phone').click();
  const states = canvas.properties.getByRole('group', { name: 'States of Inbox, phone' });
  const all = ['Loading', 'Error', 'Many items'];
  for (const state of all) {
    await states.getByRole('button', { name: `Add ${state.toLowerCase()}` }).click();
    await expect(states.getByRole('button', { name: state, exact: true })).toBeVisible();
  }
  const chips = await states.getByRole('button').allTextContents();
  expect(chips.filter((name) => all.includes(name)).slice(0, 3)).toEqual(all);
  await page.keyboard.press('Shift+1');
  await page.keyboard.press('Control+-');
  await page.waitForTimeout(400);
  // The end of the name is in full, and what comes before it is cut.
  const [screen, state] = await Promise.all(
    [0, 1].map((n) =>
      canvas
        .label('Inbox, phone, error')
        .locator('.dz-label-both > span')
        .nth(n)
        .evaluate((el) => [el.textContent, el.scrollWidth > el.clientWidth]),
    ),
  );
  // What hangs below the line is not.
  await expect(
    canvas.label('Inbox, phone, error').locator('.dz-label-both > span').last(),
  ).toHaveCSS('overflow-y', 'visible');
  expect(state).toEqual([' error', false]);
  expect(screen).toEqual(['Inbox, phone,', true]);
});

test('Claude is asked for the states that are missing', async ({ canvas }) => {
  await canvas.label('Inbox').first().click();
  const ask = canvas.properties.getByRole('button', { name: 'Ask AI to draw the missing ones' });
  await ask.click();
  // Where it stands is in sight, and a second press shows the same.
  const card = canvas.page.locator('.dz-thread', { hasText: 'Draw the empty' });
  await expect(card).toContainText('Waiting for the AI.');
  await canvas.page.keyboard.press('Escape');
  await expect(card).toHaveCount(0);
  await ask.click();
  await expect(card).toBeVisible();
  expect(canvas.studio.doc.getMap('threads').size).toBe(1);
  // Its name for a screen reader ends in one period.
  const pin = canvas.page.getByRole('button', { name: /^Comment from .*in the row below it\. / });
  await expect(pin).toHaveCount(1);
  const threads = JSON.stringify([...canvas.studio.doc.getMap('comments').values()]);
  expect(threads).toContain('Draw the empty, loading and error states');
});

test('Claude can be asked for a state that was just added', async ({ canvas, page }) => {
  await canvas.label('Inbox, phone').click();
  await canvas.properties.getByRole('button', { name: 'Add empty' }).click();
  const ask = page.locator('.dz-notice').getByRole('button', { name: 'Ask AI' });
  // Clay is Claude everywhere.
  await expect(ask.locator('svg')).toBeVisible();
  await ask.click();
  await expect
    .poll(() => [...canvas.studio.doc.getMap<string>('comments').values()].join())
    .toContain('Draw the empty state of this screen');
  await expect(page.locator('.dz-thread')).toContainText('Waiting for the AI.');
});

test('the bar over a playing design does not cut its words where there is room', async ({
  canvas,
  page,
}) => {
  giveSamples(canvas);
  canvas.suggest('poster', 'Shorter.', (code) => code.replace('Requests, sorted', 'Sorted'));
  await canvas.label('Inbox, phone').click();
  await expect(canvas.field('Shows')).toHaveText('Few');
  await page.keyboard.press('Control+Shift+Enter');
  const bar = page.getByRole('toolbar', { name: 'Playing' });
  await expect(bar).toContainText('1 suggestion not shown');
  await expect(bar.locator('.dz-playbar-select')).toBeVisible();
  const cut = () =>
    bar
      .locator('.dz-playbar-name, .dz-playbar-waiting')
      .evaluateAll((all) => all.filter((el) => el.scrollWidth > el.clientWidth).length);
  await expect.poll(cut).toBe(0);
});

test('the command menu adds a state, shows other data and says where the design stands', async ({
  canvas,
  page,
}) => {
  const find = async (words: string, name: string | RegExp) => {
    await page.keyboard.press('Control+k');
    await page.keyboard.type(words);
    const option = page.getByRole('option', { name });
    await expect(option).toBeVisible();
    return option;
  };
  giveSamples(canvas);
  await canvas.label('Inbox, phone').click();
  const phone = canvas.frame('Inbox, phone');
  await expect(phone.getByText('Leon', { exact: true })).toBeVisible();
  await (await find('sample data', /^Show the sample data “Far too many”/)).click();
  await expect(phone.getByText('Leon, Priya, Sam')).toBeVisible();
  await (await find('position', /^Set the position/)).click();
  await expect(canvas.properties.getByLabel(/^Left/)).toBeFocused();
  await page.keyboard.press('Escape');
  await (await find('state loading', /^Add a state: loading/)).click();
  await expect
    .poll(() => canvas.artboard('inbox-phone-loading'))
    .toMatchObject({ of: 'inbox-phone', state: 'loading' });
  await (await find('always suggest', /always suggest/)).click();
  await expect.poll(() => canvas.studio.doc.getMap('canvas').get('mode')).toBe('"suggest"');
  await (await find('approved', /^Mark the design as approved/)).click();
  await expect(page.locator('.dc-bar-state')).toHaveText('Approved');
});

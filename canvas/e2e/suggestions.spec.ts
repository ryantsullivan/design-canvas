import AxeBuilder from '@axe-core/playwright';
import type { Text } from 'yjs';
import { expect, resized, test } from './canvas';
import { TALL, drop } from './files';
import { claudeMenu } from './bar';

const shout = (source: string) => source.replace('Requests, sorted', 'Decide faster');
const button = (name: string) => ({ name, exact: true });

test('shows a suggestion before and after, with what changes outlined', async ({
  canvas,
  page,
}) => {
  const before = canvas.source('poster');
  canvas.suggest('poster', 'The heading says what the person gains.', shout);
  const card = canvas.card('Launch poster');
  await expect(card).toContainText('The heading says what the person gains.');
  await expect(card).toContainText('1 changed');
  const after = canvas.frame('Launch poster, as suggested').locator('h1');
  await expect(after).toHaveText('Decide faster');
  await expect(after).toBeVisible();

  const mark = page.locator('.dz-change');
  await expect(mark).toHaveCount(1);
  // The heading starts 48 by 48 into the artboard, and the outline goes around it.
  const [x, y] = await canvas.at('Launch poster', 48, 48);
  const outline = (await mark.boundingBox())!;
  expect(Math.abs(outline.x - x)).toBeLessThan(2);
  expect(Math.abs(outline.y - y)).toBeLessThan(2);

  await card.getByRole('button', button('Before')).click();
  await expect(after).toBeHidden();
  await expect(canvas.frame('Launch poster').locator('h1')).toHaveText('Requests, sorted');
  await expect(mark).toHaveCount(1);
  // Looking changes nothing.
  expect(canvas.source('poster')).toBe(before);
  expect(canvas.suggestions).toHaveLength(1);
});

test('accepting puts it in as one step, which undo takes back', async ({ canvas, page }) => {
  canvas.suggest('poster', 'Shorter.', shout);
  const card = canvas.card('Launch poster');
  await card.getByRole('button', { name: 'Accept the suggestion for Launch poster' }).click();
  await canvas.writes('poster', 'Decide faster');
  await expect(card).toHaveCount(0);
  expect(canvas.suggestions).toEqual([]);
  await expect(canvas.frame('Launch poster').locator('h1')).toHaveText('Decide faster');

  await page.keyboard.press('Control+z');
  await canvas.writes('poster', 'Requests, sorted');
  await expect(card).toBeVisible();
  expect(canvas.suggestions).toHaveLength(1);
  await page.keyboard.press('Control+Shift+z');
  await canvas.writes('poster', 'Decide faster');
  await expect(card).toHaveCount(0);
});

test('rejecting takes it away and leaves the artboard alone', async ({ canvas, page }) => {
  const before = canvas.source('poster');
  canvas.suggest('poster', 'Shorter.', shout);
  const card = canvas.card('Launch poster');
  await card.getByRole('button', { name: 'Reject the suggestion for Launch poster' }).click();
  await expect(card).toHaveCount(0);
  await expect.poll(() => canvas.suggestions).toEqual([]);
  expect(canvas.source('poster')).toBe(before);
  await page.keyboard.press('Control+z');
  await expect(card).toBeVisible();
});

test('settles all of them at once, and undoes that in one step', async ({ canvas, page }) => {
  canvas.suggest('poster', 'Shorter.', shout);
  canvas.suggest('inbox', 'Plainer.', (s) => s.replace('Approve all', 'Approve these'));
  canvas.suggest('inbox-phone', 'Not needed.', null);
  canvas.suggest(
    'inbox-empty',
    'Nobody sees this state yet.',
    () => 'export default function Empty() { return <p>Nothing waits for you.</p>; }',
    { name: 'Inbox, empty', kind: 'state', of: 'inbox', x: 1500, y: 0, width: 375, height: 640 },
  );
  await expect(canvas.frame('Inbox, empty, as suggested').locator('p')).toBeVisible();
  await page.getByRole('button', button('Accept all 4')).click();
  await canvas.writes('poster', 'Decide faster');
  await canvas.writes('inbox', 'Approve these');
  await expect.poll(() => canvas.artboard('inbox-phone')).toBeNull();
  await expect.poll(() => canvas.artboard('inbox-empty')?.name).toBe('Inbox, empty');
  await expect(page.getByRole('toolbar', { name: 'Review suggestions' })).toHaveCount(0);

  await page.keyboard.press('Control+z');
  await expect.poll(() => canvas.suggestions.length).toBe(4);
  await canvas.writes('poster', 'Requests, sorted');
  await canvas.writes('inbox', 'Approve all');
  expect(canvas.artboard('inbox-phone')?.name).toBe('Inbox, phone');
  expect(canvas.artboard('inbox-empty')).toBeNull();
});

test('accepts what belongs to a suggested artboard after that one', async ({ canvas, page }) => {
  const code = () => 'export default function A() { return <p>New</p>; }';
  const at = { y: 0, width: 375, height: 640 };
  // Listed first, since both are new and this one is older.
  canvas.suggest('a-state', 'Its empty state.', code, {
    name: 'A',
    of: 'b-screen',
    x: 2000,
    ...at,
  });
  await page.waitForTimeout(20);
  canvas.suggest('b-screen', 'A new screen.', code, { name: 'B', x: 1500, ...at });
  await page.getByRole('button', button('Accept all 2')).click();
  await expect.poll(() => canvas.artboard('b-screen')?.name).toBe('B');
  await expect.poll(() => canvas.artboard('a-state')?.of).toBe('b-screen');
});

test('the toolbar of what is selected keeps off the button that accepts them all', async ({
  canvas,
  page,
}) => {
  const code = () => 'export default function A() { return <p>New</p>; }';
  const at = { y: 0, width: 375, height: 640 };
  canvas.suggest('one', 'A new screen.', code, { name: 'One', x: 1500, ...at });
  canvas.suggest('two', 'Another one.', code, { name: 'Two', x: 2000, ...at });
  const all = page.getByRole('region', { name: 'Suggestions' });
  await expect(all.getByRole('button', button('Accept all 2'))).toBeVisible();
  await canvas.label('Inbox').click();
  await page.keyboard.press('Shift+2');
  await expect(canvas.bar).toBeVisible();
  await page.waitForTimeout(400);
  await page.keyboard.press('Control+=');
  await page.waitForTimeout(400);
  await page.mouse.move(700, 400);
  let near = false;
  for (let step = 0; step < 16; step++) {
    const [bar, held] = [
      (await canvas.bar.boundingBox())!,
      (await all.locator('.dc-review-bar').boundingBox())!,
    ];
    const beside = bar.x + bar.width <= held.x || held.x + held.width <= bar.x;
    const apart = bar.y + bar.height <= held.y || held.y + held.height <= bar.y;
    expect(beside || apart, `after ${step * 25} pixels`).toBe(true);
    near ||= Math.abs(bar.y + bar.height - held.y) < 40;
    await page.mouse.wheel(0, 25);
    await page.waitForTimeout(80);
  }
  expect(near).toBe(true);
});

test('holding the keys that end typing does not accept a suggestion', async ({ canvas, page }) => {
  await page.mouse.dblclick(...(await canvas.at('Launch poster', 150, 70)));
  await expect(canvas.frame('Launch poster').locator('h1')).toBeFocused();
  canvas.suggest('poster', 'Shorter.', shout);
  await expect(canvas.card('Launch poster')).toBeVisible();
  const before = canvas.source('poster');
  await page.keyboard.down('Control');
  for (let i = 0; i < 6; i++) {
    await page.keyboard.down('Enter');
    await page.waitForTimeout(60);
  }
  await page.keyboard.up('Enter');
  await page.waitForTimeout(300);
  expect(canvas.source('poster')).toBe(before);
  // Pressed again it is meant for the suggestion.
  await page.keyboard.press('Enter');
  await page.keyboard.up('Control');
  await expect.poll(() => canvas.source('poster')).not.toBe(before);
});

test('goes through them by keyboard', async ({ canvas, page }) => {
  canvas.suggest('inbox', 'Plainer.', (s) => s.replace('Approve all', 'Approve these'));
  canvas.suggest('poster', 'Shorter.', shout);
  await expect(canvas.card('Launch poster')).toBeVisible();
  await canvas.stage.focus();
  await page.keyboard.press(']');
  await expect(canvas.card('Inbox')).toHaveAttribute('data-active', 'true');
  await page.keyboard.press(']');
  await expect(canvas.card('Launch poster')).toHaveAttribute('data-active', 'true');
  const after = canvas.frame('Launch poster, as suggested').locator('h1');
  await expect(after).toBeVisible();
  await page.keyboard.press('Shift+B');
  await expect(after).toBeHidden();
  await page.keyboard.press('Control+Enter');
  await canvas.writes('poster', 'Decide faster');
  await page.keyboard.press('[');
  await expect(canvas.card('Inbox')).toHaveAttribute('data-active', 'true');
  await page.keyboard.press('Control+Backspace');
  await expect.poll(() => canvas.suggestions).toEqual([]);
  await canvas.writes('inbox', 'Approve all');
});

test('keeps what the person changed since, and says when it no longer fits', async ({ canvas }) => {
  const text = canvas.studio.doc.getMap('sources').get('poster') as Text;
  const edit = (from: string, to: string) => {
    const at = text.toString().indexOf(from);
    text.delete(at, from.length);
    text.insert(at, to);
  };
  canvas.suggest('poster', 'Shorter.', shout);
  const card = canvas.card('Launch poster');
  const after = canvas.frame('Launch poster, as suggested');
  await expect(after.locator('h1')).toHaveText('Decide faster');
  edit('One inbox', 'A single inbox');
  await expect(after.locator('p')).toContainText('A single inbox');

  edit('Requests, sorted', 'Requests, in order');
  await expect(card).toContainText('This cannot be accepted.');
  await expect(card.getByRole('button', { name: /^Accept/ })).toBeDisabled();
  await expect(after.locator('h1')).toBeHidden();
  edit('Requests, in order', 'Requests, sorted');
  await expect(card).not.toContainText('This cannot be accepted.');
  await card.getByRole('button', { name: /^Accept/ }).click();
  await canvas.writes('poster', /Decide faster.*A single inbox/);
});

test('stays out of the way of an artboard the person works in', async ({ canvas, page }) => {
  await canvas.click('Launch poster', 100, 300);
  canvas.suggest('poster', 'Shorter.', shout);
  const card = canvas.card('Launch poster');
  await expect(card.getByRole('button', button('Before'))).toHaveAttribute('aria-pressed', 'true');
  await expect(canvas.picked).toHaveCount(1);
  await page.keyboard.press('Alt+ArrowDown');
  await canvas.writes('poster', 'left: 48, top: 241');

  // It says why it shows something else after a press on the artboard, and comes back.
  const aside = card.getByText('Shows Before while you edit.');
  await page.keyboard.press('Escape');
  await card.getByRole('button', button('After')).click();
  await expect(aside).toHaveCount(0);
  await canvas.click('Launch poster', 100, 300);
  await expect(aside).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(card.getByRole('button', button('After'))).toHaveAttribute('aria-pressed', 'true');
  await expect(aside).toHaveCount(0);

  // Picking something in the layers shows the artboard it is in.
  await card.getByRole('button', button('After')).click();
  await expect(canvas.picked).toHaveCount(0);
  await canvas.layers.getByRole('treeitem', { name: 'Requests, sorted Heading 1' }).click();
  await expect(card.getByRole('button', button('Before'))).toHaveAttribute('aria-pressed', 'true');
});

test('shows an artboard where the suggestion would put it', async ({ canvas, page }) => {
  canvas.suggest('poster', 'Larger.', (s) => s, { width: 800, height: 600 });
  await expect(canvas.card('Launch poster')).toBeVisible();
  const frame = page.locator('iframe[title="Launch poster, as suggested"]');
  await expect(frame).toBeVisible();
  expect(await frame.evaluate((el) => (el as HTMLElement).offsetWidth)).toBe(800);
  expect(canvas.artboard('poster')?.width).toBe(640);
  // A press on the part that is new picks it as well.
  const box = (await frame.boundingBox())!;
  await page.mouse.click(box.x + box.width - 20, box.y + 40);
  await expect(canvas.label('Launch poster')).toHaveAttribute('aria-pressed', 'true');
});

test('Claude’s edits can be set to wait or not', async ({ canvas, page }) => {
  await claudeMenu(page).click();
  await page.getByRole('menuitemradio', { name: /^Always suggest/ }).click();
  await expect
    .poll(() => canvas.studio.doc.getMap('canvas').get('mode'))
    .toBe(JSON.stringify('suggest'));
});

test('says why code that does not work cannot be accepted', async ({ canvas }) => {
  canvas.suggest('poster', 'Shorter.', (s) => s.replace('</h1>', ''));
  const card = canvas.card('Launch poster');
  await expect(card).toContainText('It cannot be drawn');
  await expect(card.getByRole('button', { name: /^Accept/ })).toBeDisabled();
  canvas.studio.doc.getMap('suggestions').clear();
  canvas.suggest('poster', 'Shorter.', (s) =>
    s.replace('return (', 'throw new Error("No."); return ('),
  );
  await expect(card).toContainText('It cannot be drawn');
});

test('what belongs to a rejected artboard can still be accepted', async ({ canvas, page }) => {
  const code = () => 'export default function A() { return <p>New</p>; }';
  const at = { y: 0, width: 960, height: 640 };
  canvas.suggest('a-state', 'Its empty state.', code, { name: 'A', of: 'b', x: 2600, ...at });
  const b = canvas.suggest('b', 'A new screen.', code, { name: 'B', x: 1500, ...at });
  // Fitted again until the canvas knows of both.
  await expect(async () => {
    await page.keyboard.press('Shift+1');
    await expect(canvas.card('A')).toBeVisible({ timeout: 300 });
  }).toPass();
  await expect(canvas.card('A')).toContainText('This cannot be accepted.');
  canvas.studio.doc.getMap('suggestions').delete(b);
  await expect(canvas.card('A')).not.toContainText('This cannot be accepted.');
});

test('one to remove an artboard that is gone can still be settled', async ({ canvas, page }) => {
  canvas.suggest('inbox-phone', 'Not needed.', null);
  await canvas.label('Inbox, phone').click();
  await page.keyboard.press('Delete');
  await expect.poll(() => canvas.artboard('inbox-phone')).toBeNull();
  await page.getByRole('button', button('Reject')).click();
  await expect.poll(() => canvas.suggestions).toEqual([]);
});

test('going to a suggestion shows its card, clear of the toolbar', async ({ canvas, page }) => {
  await page.setViewportSize({ width: 1200, height: 700 });
  canvas.suggest('inbox-phone', 'Plainer.', (s) => s.replace('See all', 'More'));
  const mark = page.getByRole('button', { name: 'Go to the suggestion for Inbox, phone' });
  // Fitted again until the canvas knows its new size.
  await expect(async () => {
    await page.keyboard.press('Shift+1');
    await expect(mark).toBeVisible({ timeout: 300 });
  }).toPass();
  await mark.click();
  const card = canvas.card('Inbox, phone');
  await expect(card.getByRole('button', { name: /^Accept/ })).toBeVisible();
  const [bar, under] = [(await canvas.bar.boundingBox())!, (await card.boundingBox())!];
  expect(bar.y + bar.height).toBeLessThan(under.y);
  // The canvas zooms with the pointer over the card too.
  const zoom = await page.getByRole('button', { name: /^Zoom, / }).textContent();
  await page.mouse.move(under.x + 40, under.y + 10);
  await page.keyboard.down('Control');
  await page.mouse.wheel(0, 50);
  await page.keyboard.up('Control');
  await expect(page.getByRole('button', { name: /^Zoom, / })).not.toHaveText(zoom!);
});

test('a copy never takes the id of a suggested artboard', async ({ canvas, page }) => {
  const code = () => 'export default function A() { return <p>New</p>; }';
  canvas.suggest('poster-2', 'Another.', code, {
    name: 'New',
    x: 0,
    y: 2000,
    width: 300,
    height: 300,
  });
  await canvas.label('Launch poster').click();
  await page.keyboard.press('Control+d');
  await expect.poll(() => canvas.artboard('poster-3')?.name).toBe('Launch poster copy');
  expect(canvas.artboard('poster-2')).toBeNull();
});

for (const theme of ['light', 'dark'] as const)
  test(`suggestions have no axe violations in the ${theme} theme`, async ({ canvas, page }) => {
    await page.emulateMedia({ colorScheme: theme, reducedMotion: 'reduce' });
    canvas.suggest('poster', 'Shorter.', shout);
    canvas.suggest('inbox-phone', 'Not needed.', null);
    await expect(canvas.card('Launch poster')).toContainText('1 changed');
    const { violations } = await new AxeBuilder({ page })
      .exclude('iframe')
      .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'])
      .analyze();
    expect(violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target).join()}`)).toEqual([]);
  });

test('the toolbar of an artboard leaves the mark of a suggestion beside it free', async ({
  canvas,
  page,
}) => {
  canvas.suggest('inbox-phone', 'Shorter.', (s) => `${s}\n`);
  // The poster stands right under the phone, so the usual place of its toolbar is on the mark.
  await page.locator('.dz-label-name', { hasText: 'Launch poster' }).click();
  const x = page.getByRole('textbox', { name: 'Left', exact: true });
  await x.fill('920');
  await x.press('Enter');
  const mark = page.locator('.dz-suggestion-mark');
  await expect(mark).toBeVisible();
  const clear = async () => {
    const at = (await mark.boundingBox())!;
    const bar = (await page.locator('.dz-floating').boundingBox())!;
    return (
      bar.x >= at.x + at.width ||
      bar.x + bar.width <= at.x ||
      bar.y >= at.y + at.height ||
      bar.y + bar.height <= at.y
    );
  };
  await expect.poll(clear).toBe(true);
});

test('what says why nothing changed is not behind the notice that the canvas has stopped', async ({
  canvas,
  page,
}) => {
  canvas.suggest('poster', 'Shorter.', (code) => code.replace(/One inbox[^<]*/, 'One line'));
  await expect(canvas.card('Launch poster')).toBeVisible();
  canvas.studio.offline(true);
  const stopped = page.locator('.dc-connection-banner');
  await expect(stopped).toBeVisible({ timeout: 20_000 });
  await canvas.click('Launch poster', 150, 70);
  await page.keyboard.press('ArrowRight');
  const why = page.locator('.dz-notes .dz-notice');
  await expect(why).toContainText('because the canvas has stopped');
  const [over, under] = [(await stopped.boundingBox())!, (await why.boundingBox())!];
  expect(under.y).toBeGreaterThanOrEqual(over.y + over.height);
});

test('what is said about a suggestion leaves its card free', async ({ canvas, page }) => {
  canvas.suggest('poster', 'Shorter.', (code) => code.replace(/One inbox[^<]*/, 'One line'));
  const card = page.locator('.dz-suggestion-at');
  await expect(card).toBeVisible();
  // Its card at the top of the window, where notices are.
  await canvas.label('Launch poster').click();
  const notice = page.locator('.dz-notes .dz-notice');
  for (let i = 0; i < 12; i++) {
    await page.mouse.move(...(await canvas.at('Launch poster', 200, 200)));
    await page.mouse.wheel(0, 60);
  }
  await canvas.label('Inbox, phone').focus();
  await canvas.properties.getByRole('button', { name: 'Add loading' }).click();
  await expect(notice).toContainText('begins as a copy of Inbox, phone');
  await expect(notice.getByRole('button', { name: 'Ask AI' })).toBeVisible();
  for (const c of await card.all()) {
    const [a, b] = [(await c.boundingBox())!, (await notice.boundingBox())!];
    const apart =
      a.x + a.width <= b.x ||
      b.x + b.width <= a.x ||
      a.y + a.height <= b.y ||
      b.y + b.height <= a.y;
    expect(apart).toBe(true);
  }
});

test('an artboard with a suggestion can be gone on with: inserted on, drawn on and pasted on', async ({
  canvas,
  page,
}) => {
  canvas.suggest('poster', 'Shorter.', shout);
  const after = canvas.frame('Launch poster, as suggested').locator('h1');
  await expect(after).toBeVisible();
  await canvas.label('Launch poster').click();
  await page.getByRole('button', { name: 'Insert', exact: true }).click();
  await page.getByRole('dialog', { name: 'Insert' }).getByRole('button', button('Button')).click();
  await canvas.writes('poster', 'Save changes</Button>');
  // It shows what was put there, and the suggestion stays open.
  await expect(after).toBeHidden();
  await expect(canvas.frame('Launch poster').getByText('Save changes')).toBeVisible();
  expect(canvas.suggestions).toHaveLength(1);

  await canvas.card('Launch poster').getByRole('button', button('After')).click();
  await expect(after).toBeVisible();
  await page
    .getByRole('radio', { name: 'Rectangle' })
    .or(page.getByRole('button', { name: 'Rectangle' }))
    .first()
    .click();
  await canvas.drag('Launch poster', [560, 60], [620, 110]);
  await expect(after).toBeHidden();
  await canvas.writes('poster', /left: 560, top: 60, width: 60/);
  await expect(page.locator('.dz-notes .dz-notice')).toHaveCount(0);
});

test('only the suggestion that the person is at has a card that covers other work', async ({
  canvas,
  page,
}) => {
  await canvas.open();
  canvas.suggest('poster', 'Shorter.', shout);
  canvas.suggest('inbox', 'Plainer.', (s) => s.replace('Approve all', 'Approve these'));
  canvas.suggest('inbox-phone', 'Plainer.', (s) => `${s}\n`);
  const cards = page.getByRole('article', { name: /^Suggestion from AI/ });
  const marks = page.locator('.dz-suggestion-mark');
  await expect.poll(async () => (await cards.count()) + (await marks.count())).toBe(3);
  const boxes = async () =>
    Promise.all((await cards.all()).map(async (c) => (await c.boundingBox())!));
  const apart = (all: { x: number; y: number; width: number; height: number }[]) =>
    all.every((a, i) =>
      all.every(
        (b, j) =>
          i === j ||
          a.x >= b.x + b.width ||
          b.x >= a.x + a.width ||
          a.y >= b.y + b.height ||
          b.y >= a.y + a.height,
      ),
    );
  expect(apart(await boxes())).toBe(true);
  // Going to each opens its card.
  for (let i = 0; i < 3; i++) {
    await page.keyboard.press(']');
    await expect(cards.first()).toBeVisible();
    expect(apart(await boxes())).toBe(true);
  }
});

test('the card of a suggestion stays off the words that are picked', async ({ canvas, page }) => {
  canvas.suggest('poster', 'Shorter.', (code) => code.replace(/One inbox[^<]*/, 'One line'));
  const card = canvas.card('Launch poster');
  await expect(card).toBeVisible();
  // The suggested words are drawn, and it is known where.
  await expect(page.locator('.dz-change')).toHaveCount(1);
  await canvas.click('Launch poster', 150, 70);
  await expect(canvas.picked).toHaveCount(1);
  for (let i = 0; i < 4; i++) {
    await page.mouse.wheel(0, 60);
    await page.waitForTimeout(60);
    const [a, b] = [(await card.boundingBox())!, (await canvas.picked.boundingBox())!];
    if (b.y < 60) break;
    expect(
      a.y >= b.y + b.height ||
        a.y + a.height <= b.y ||
        a.x >= b.x + b.width ||
        a.x + a.width <= b.x,
    ).toBe(true);
  }
});

test('a comment on words that are suggested quotes them as suggested', async ({ canvas, page }) => {
  canvas.suggest('poster', 'Shorter.', shout);
  await expect(canvas.frame('Launch poster, as suggested').locator('h1')).toBeVisible();
  await page.keyboard.press('c');
  await canvas.click('Launch poster', 100, 70);
  const card = page.getByRole('dialog', { name: /comment/i });
  await expect(card).toContainText('Decide faster');
  await expect(card).not.toContainText('Requests, sorted');
});

test('a comment quotes the right words when a suggestion puts something before them', async ({
  canvas,
  page,
}) => {
  canvas.suggest('poster', 'A line over it.', (code) =>
    code.replace(
      '<h1',
      "<p style={{ position: 'absolute', left: 48, top: 12, margin: 0 }}>For teams</p>\n<h1",
    ),
  );
  await expect(canvas.frame('Launch poster, as suggested').getByText('For teams')).toBeVisible();
  await expect(page.locator('.dz-change')).toHaveCount(1);
  await page.keyboard.press('c');
  await canvas.click('Launch poster', 100, 70);
  await expect(page.getByRole('dialog', { name: /comment/i })).toContainText('Requests, sorted');
});

test('a file that is only dragged over an artboard leaves its suggestion on show', async ({
  canvas,
  page,
}) => {
  canvas.suggest('poster', 'Shorter.', shout);
  const after = canvas.frame('Launch poster, as suggested').locator('h1');
  await expect(after).toBeVisible();
  const over = await canvas.at('Launch poster', 300, 440);
  await drop(page, over, [TALL], { hold: true });
  await expect(page.locator('.dz-drop, .dz-aim, [class*=drop]').first()).toBeVisible();
  await expect(after).toBeVisible();
});

test('the card of the only suggestion does not lie over another artboard', async ({
  canvas,
  page,
}) => {
  canvas.suggest('inbox-phone', 'Shorter.', (code) => code.replace('Approvals', 'To approve'));
  const card = canvas.card('Inbox, phone');
  await expect(page.locator('.dz-suggestion-mark')).toBeVisible();
  // Only an edge of its artboard is in view beside the one the person is at.
  await canvas.label('Inbox').click();
  await page.keyboard.press('Shift+2');
  await expect
    .poll(async () => {
      const box = await card.boundingBox({ timeout: 100 }).catch(() => null);
      const [right] = await canvas.at('Inbox', 960, 0);
      return !box || box.x >= right;
    })
    .toBe(true);
  await expect(page.getByRole('region', { name: 'Suggestions' })).toBeVisible();
});

test('a card stands only by its own artboard', async ({ canvas, page }) => {
  canvas.suggest('inbox', 'Clearer.', (code) => code.replace('Three requests', 'All three'));
  const card = canvas.card('Inbox');
  await expect(card).toBeVisible();
  // Only a sliver of it is left at the edge.
  await canvas.label('Inbox, phone').click();
  await page.keyboard.press('Shift+2');
  await expect(card).toHaveCount(0);
  const mark = page.getByRole('button', { name: 'Go to the suggestion for Inbox' });
  await expect(mark).toBeVisible();
  await mark.click();
  await expect(card).toBeVisible();
  await expect(card).not.toContainText('On Inbox');
  // The one the person is at says what it is about when that goes out of view.
  await page.mouse.move(700, 400);
  await page.mouse.wheel(550, 0);
  await expect(card).toContainText('On Inbox');
});

test('zoomed in to 400% the bar is one short row over the canvas', async ({ canvas, page }) => {
  canvas.suggest('poster', 'Shorter.', shout);
  canvas.suggest('inbox', 'Clearer.', (code) => code.replace('Three requests', 'All three'));
  const bar = page.locator('.dc-review-bar');
  await expect(bar).toBeVisible();
  for (const size of [
    { width: 360, height: 225 },
    { width: 600, height: 340 },
  ]) {
    await page.setViewportSize(size);
    await expect.poll(async () => (await bar.boundingBox())!.height).toBeLessThan(50);
    const box = (await bar.boundingBox())!;
    expect(box.x).toBeGreaterThanOrEqual(0);
    expect(box.x + box.width).toBeLessThanOrEqual(size.width);
    // All of its buttons can be pressed.
    for (const one of await bar.getByRole('button').all())
      if (await one.isEnabled()) await one.click({ trial: true });
  }
});

test('a card with no room beside what is picked folds to its mark', async ({ canvas, page }) => {
  canvas.suggest('poster', 'Clearer.', (code) => code.replace('Requests, sorted', 'All in order'));
  const card = page.locator('.dz-suggestion');
  await expect(card).toBeVisible();
  await canvas.click('Launch poster', 100, 80);
  await expect(canvas.picked).toHaveCount(1);
  await resized(page, 720, 360);
  await page.keyboard.press('Shift+2');
  await expect(card).toHaveCount(0);
  // The mark leads back to it, and then nothing but the artboard is picked.
  await page.locator('.dz-suggestion-mark').click();
  await expect(card).toBeVisible();
  await expect(canvas.picked).toHaveCount(0);
});

test('zoomed in to 400% the only suggestion opens with its reason', async ({ canvas, page }) => {
  const before = 'Three requests';
  canvas.suggest('inbox', 'Clearer.', (code) => code.replace(before, 'All three'));
  const card = page.locator('.dz-suggestion');
  await expect(card).toBeVisible();
  await resized(page, 360, 225);
  const dock = page.locator('.dz-dock');
  await expect(dock).toBeHidden();
  const stage = (await page.locator('.dz-suggestions').boundingBox())!;
  const reason = (await card.getByText('Clearer.').boundingBox())!;
  expect(reason.y).toBeGreaterThanOrEqual(stage.y);
  expect(reason.y + reason.height).toBeLessThanOrEqual(stage.y + stage.height);

  // At something on an artboard, the tools are back.
  await resized(page, 1280, 720);
  await canvas.click('Launch poster', 60, 60);
  await expect(canvas.picked.first()).toBeVisible();
  await resized(page, 360, 225);
  await expect(dock).toBeVisible();
  await expect(card).toHaveCount(0);
  await expect(page.locator('.dc-review-bar')).toBeVisible();
});

test('a right click on a suggestion has what can be done with it', async ({ canvas, page }) => {
  const before = canvas.source('poster');
  canvas.suggest('poster', 'Shorter.', shout);
  const card = canvas.card('Launch poster');
  await card.getByText('Shorter.').click({ button: 'right' });
  const menu = page.getByRole('menu', { name: 'Suggestion' });
  await expect(menu.getByRole('menuitem', { name: /^Accept/ }).first()).toBeEnabled();
  await page.keyboard.press('Escape');
  await expect(menu).toHaveCount(0);
  // Marked words are copied with the browser's own menu.
  await card.getByText('Shorter.').dblclick();
  await card.getByText('Shorter.').click({ button: 'right' });
  await page.waitForTimeout(200);
  await expect(menu).toHaveCount(0);
  await card.getByText('Shorter.').click();
  await card.getByText('Shorter.').click({ button: 'right' });
  await menu
    .getByRole('menuitem', { name: /^Reject/ })
    .first()
    .click();
  await expect(card).toHaveCount(0);
  expect(canvas.source('poster')).toBe(before);
});

test('cards are out of the way while something is dragged', async ({ canvas, page }) => {
  canvas.suggest('poster', 'Shorter.', shout);
  const card = canvas.card('Launch poster');
  await expect(card).toBeVisible();
  await canvas.drag('Launch poster', [100, 300], [160, 330], true);
  await expect(card).toBeHidden();
  await page.mouse.up();
  await expect(card).toBeVisible();
});

test('a window zoomed in to 200% or 400% shows what a suggestion changes above its card', async ({
  canvas,
  page,
}) => {
  canvas.suggest('poster', 'Shorter.', shout);
  canvas.suggest('inbox', 'Clearer.', (code) => code.replace('Three requests', 'All three'));
  const card = canvas.card('Launch poster');
  const words = page.frameLocator('iframe[title="Launch poster, as suggested"]').locator('h1');
  await expect(card).toBeVisible();
  for (const [size, least] of [
    [{ width: 720, height: 450 }, 45],
    [{ width: 360, height: 225 }, 20],
  ] as const) {
    await page.setViewportSize(size);
    await page.locator('#dz-stage').focus();
    await page.keyboard.press(']');
    await page.keyboard.press(']');
    if (!(await card.getAttribute('data-active'))) await page.keyboard.press(']');
    await expect(card).toHaveAttribute('data-active', 'true');
    const accept = card.getByRole('button', { name: /^Accept/ });
    await expect
      .poll(async () => {
        const [a, c] = [(await words.boundingBox())!, (await card.boundingBox())!];
        return Math.min(a.y + a.height, c.y) - Math.max(a.y, 0);
      })
      .toBeGreaterThan(least);
    const box = (await accept.boundingBox())!;
    expect(box.x + box.width).toBeLessThanOrEqual(size.width);
    await accept.click({ trial: true });
  }
  // The tools make way only for a card that is there.
  await expect(page.locator('.dz-dock')).toBeHidden();
  await page.mouse.move(180, 90);
  await page.mouse.wheel(0, 3000);
  await expect(card).toHaveCount(0);
  await expect(page.locator('.dz-dock')).toBeVisible();
});

test('a new artboard and a name keep off an artboard that is only suggested', async ({
  canvas,
  page,
}) => {
  type Board = { id: string; name: string; x: number; y: number; width: number; height: number };
  const all = () =>
    [...canvas.studio.doc.getMap('artboards').values()].map(
      (b) => JSON.parse(b as string) as Board,
    );
  const from = all().reduce((a, b) => (b.x > a.x ? b : a));
  const { y, width, height } = from;
  const x = from.x + from.width + 80;
  const board = { name: 'After that', x, y, width, height };
  canvas.suggest('after', 'What comes next.', () => canvas.source('poster'), board);
  await expect(page.locator('.dz-suggestions .dz-label')).toBeVisible();
  await page.keyboard.press('Shift+1');
  const was = all().length;
  await canvas.label(from.name).click();
  await page.keyboard.press('Control+d');
  await expect.poll(() => all().length).toBe(was + 1);
  for (const b of all()) expect(b.x + b.width <= x || b.x >= x + width || b.y !== y).toBe(true);
  // Its name is cut off before the one of the suggestion.
  const [name, next] = [canvas.label(from.name), page.locator('.dz-suggestions .dz-label')];
  const [a, b] = [(await name.locator('..').boundingBox())!, (await next.boundingBox())!];
  expect(a.x + a.width).toBeLessThanOrEqual(b.x);
});

test('Ctrl, Alt and Enter accept a suggestion from a field too', async ({ canvas, page }) => {
  canvas.suggest('poster', 'Shorter.', shout);
  await expect(canvas.card('Launch poster')).toBeVisible();
  await page.keyboard.press(']');
  await page.keyboard.press('Control+f');
  await page.keyboard.type('Requests');
  await page.keyboard.press('Control+Alt+Enter');
  await expect.poll(() => canvas.source('poster')).toContain('Decide faster');
});

test('after a choice, review goes on to the next suggestion', async ({ canvas, page }) => {
  canvas.suggest('poster', 'Shorter.', shout);
  canvas.suggest('inbox', 'Plainer.', (s) => s.replace('Approvals', 'Requests'));
  await page
    .getByRole('button', { name: /^Review/ })
    .first()
    .click();
  const [first, second] = [canvas.card('Launch poster'), canvas.card('Inbox')];
  await expect(first.or(second)).toBeVisible();
  await page.keyboard.press('Control+Alt+Enter');
  await expect.poll(() => canvas.suggestions.length).toBe(1);
  await expect(first.or(second)).toBeVisible();
  await page.keyboard.press('Control+Alt+Enter');
  await expect.poll(() => canvas.suggestions.length).toBe(0);
  await canvas.writes('poster', 'Decide faster');
  await canvas.writes('inbox', 'Requests</h1>');
});

test('what a suggestion takes away is not picked under it', async ({ canvas, page }) => {
  canvas.suggest(
    'poster',
    'Start again.',
    () => 'export default function Poster() { return <main style={{ height: 900 }}>New</main>; }',
  );
  const after = canvas.frame('Launch poster, as suggested');
  await expect(after.getByText('New')).toBeVisible();
  await page.mouse.move(...(await canvas.at('Launch poster', 100, 80)));
  await page.waitForTimeout(300);
  await expect(page.locator('.dz-hovered')).toHaveCount(0);
});

test('suggestions that are accepted out of view come into view', async ({ canvas, page }) => {
  canvas.suggest('poster', 'Shorter.', shout);
  canvas.suggest('inbox', 'Plainer.', (s) => s.replace('Approvals', 'Requests'));
  const accept = page.getByRole('button', { name: 'Accept all 2' });
  await expect(accept).toBeVisible();
  const poster = page.locator('iframe[title="Launch poster"]');
  await page.mouse.move(700, 400);
  for (let i = 0; i < 8; i++) await page.mouse.wheel(0, 1200);
  await expect(poster).not.toBeInViewport();
  await accept.click();
  await canvas.writes('poster', 'Decide faster');
  await expect(poster).toBeInViewport();
});

test('a press on the line of the comment tool reaches nothing under it', async ({
  canvas,
  page,
}) => {
  canvas.suggest('poster', 'Shorter.', shout);
  canvas.suggest('inbox', 'Calmer.', (source) => source.replace('Inbox', 'Requests'));
  const bar = page.locator('.dc-review-bar');
  await expect(bar).toBeVisible();
  const accept = (await bar.getByRole('button', { name: /^Accept/ }).boundingBox())!;
  await page.keyboard.press('c');
  const line = page.locator('.dz-aiming');
  await expect(line).toBeVisible();
  await expect(bar).toBeHidden();
  const cards = await page.locator('.dz-suggestion-at').all();
  const at = (await line.boundingBox())!;
  for (const card of cards) {
    const box = (await card.boundingBox())!;
    const apart =
      box.y + box.height <= at.y || box.x >= at.x + at.width || box.x + box.width <= at.x;
    expect(apart).toBe(true);
  }
  await page.mouse.click(accept.x + 8, accept.y + accept.height / 2);
  expect(canvas.suggestions).toHaveLength(2);
  await page.keyboard.press('Escape');
  await page.keyboard.press('Escape');
  await expect(line).toHaveCount(0);
  await expect(bar).toBeVisible();
});

for (const [width, height] of [
  [1280, 760],
  // Between two panels, where the words can take two rows.
  [860, 760],
  // So low that the bars make way for the card.
  [1100, 350],
] as const)
  test(`the card of the only suggestion keeps off the line of the comment tool at ${width} by ${height}`, async ({
    canvas,
    page,
  }) => {
    await page.setViewportSize({ width, height });
    canvas.suggest('poster', 'Shorter.', shout);
    const card = canvas.card('Launch poster');
    await page.keyboard.press('Control+Alt+Period');
    await expect(card).toBeVisible();
    await page.keyboard.press('c');
    const line = page.locator('.dz-aiming');
    await expect(line).toBeVisible();
    // Wherever the artboard is. Out of view, it has no card.
    const apart = () =>
      page.evaluate(() => {
        const [a, b] = ['.dz-suggestion-at', '.dz-aiming'].map((which) =>
          document.querySelector(which)?.getBoundingClientRect(),
        );
        return !a || a.bottom <= b!.top || a.left >= b!.right || a.right <= b!.left;
      });
    for (let i = 0; i < 12; i++) {
      await expect.poll(apart).toBe(true);
      await page.mouse.move(width / 2, height / 3);
      await page.mouse.wheel(0, i < 6 ? -60 : 120);
    }
  });

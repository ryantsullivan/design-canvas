// Comments on the canvas: pinned to elements and points, sent to Claude or left for people.
import AxeBuilder from '@axe-core/playwright';
import type { Locator, Page } from '@playwright/test';
import type { Text } from 'yjs';
import { expect, test, type Canvas } from './canvas';
import { reviewButton } from './bar';

const HEADING: [number, number] = [150, 70];

const pins = (canvas: Canvas): Locator => canvas.page.locator('.dz-pin[data-thread]');
const thread = (canvas: Canvas, on: string): Locator =>
  canvas.page.getByRole('dialog', { name: `Comments on ${on}` });
const draft = (canvas: Canvas, on: string): Locator =>
  canvas.page.getByRole('dialog', { name: `New comment on ${on}` });

/** Press C, press a place on an artboard and write there. */
async function comment(
  canvas: Canvas,
  artboard: string,
  at: [number, number],
  text: string,
  toClaude = false,
) {
  await canvas.page.keyboard.press('c');
  await canvas.click(artboard, ...at);
  await canvas.page.getByRole('textbox', { name: 'Comment' }).fill(text);
  if (toClaude) await canvas.page.getByRole('checkbox', { name: 'Send to the AI' }).check();
  await canvas.page.keyboard.press('Control+Enter');
}

/** The threads as the studio has them. */
const stored = (canvas: Canvas) =>
  [...canvas.studio.doc.getMap<string>('threads')].map(([id, text]) => ({
    id,
    ...(JSON.parse(text) as { status: string; anchor: Record<string, unknown> }),
    comments: [...canvas.studio.doc.getMap<string>('comments')]
      .filter(([key]) => key.startsWith(`${id}/`))
      .map(([, said]) => JSON.parse(said) as Record<string, unknown>)
      .sort((a, b) => String(a.createdAt).localeCompare(String(b.createdAt))),
  }));

const claudeSays = (canvas: Canvas, id: string, body: string) =>
  canvas.studio.doc.getMap('comments').set(
    `${id}/c-${body.length}`,
    JSON.stringify({
      id: `c-${body.length}`,
      author: { kind: 'claude', name: 'Claude' },
      body,
      createdAt: new Date(Date.now() + 1000).toISOString(),
    }),
  );

test('a comment on an element keeps its id in the code and stays on it', async ({
  canvas,
  page,
}) => {
  await comment(canvas, 'Launch poster', HEADING, 'Make this shorter', true);
  await expect(thread(canvas, 'Heading 1, Launch poster')).toContainText('Make this shorter');
  await expect(thread(canvas, 'Heading 1, Launch poster')).toContainText('Waiting for the AI.');
  await expect(page.locator('blockquote')).toHaveText('Requests, sorted');
  const [t] = stored(canvas);
  const [id] = t!.anchor.elements as string[];
  expect(t!.anchor.artboard).toBe('poster');
  await canvas.writes('poster', `data-dc-id="${id}"`);
  expect(t!.comments).toMatchObject([
    { author: { kind: 'person', name: 'Ada Osei' }, body: 'Make this shorter', toClaude: true },
  ]);

  // Writing the id is no step of its own to undo.
  await expect(page.getByRole('button', { name: 'Undo' })).toBeDisabled();

  // Something new before it and a move: the pin goes with the element.
  const before = (await pins(canvas).boundingBox())!;
  const text = canvas.studio.doc.getMap('sources').get('poster') as unknown as {
    toString(): string;
    insert(at: number, words: string): void;
    delete(at: number, length: number): void;
  };
  text.insert(text.toString().indexOf('<h1'), '<p>New</p>\n      ');
  const top = text.toString().indexOf('top: 48');
  text.delete(top, 7);
  text.insert(top, 'top: 180');
  await expect
    .poll(async () => (await pins(canvas).boundingBox())!.y - before.y)
    .toBeGreaterThan(20);
  await expect(thread(canvas, 'Heading 1, Launch poster')).toBeVisible();
});

test('a comment on empty ground goes to that point, and moves with its artboard', async ({
  canvas,
  page,
}) => {
  await comment(canvas, 'Launch poster', [560, 440], 'Too empty here');
  await expect(thread(canvas, 'Launch poster')).toBeVisible();
  const [t] = stored(canvas);
  expect(t!.anchor.elements).toBeUndefined();
  expect(Math.abs((t!.anchor.at as { x: number }).x - 560)).toBeLessThan(4);
  const [x, y] = await canvas.at('Launch poster', 560, 440);
  const pin = (await pins(canvas).boundingBox())!;
  expect(Math.abs(pin.x - x)).toBeLessThan(3);
  expect(Math.abs(pin.y + pin.height - y)).toBeLessThan(3);

  // A second thought can be typed at once, and with none one Escape closes the card.
  const reply = page.getByRole('textbox', { name: 'Reply' });
  await expect(reply).toBeFocused();
  await page.keyboard.type('Or not');
  await expect(reply).toHaveValue('Or not');
  // Escape keeps what is not sent, and Cancel drops it and only leaves the field.
  await page.keyboard.press('Escape');
  await expect(pins(canvas)).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(reply).toHaveValue('Or not');
  await page.getByRole('button', { name: 'Cancel' }).click();
  await expect(reply).toHaveValue('');
  await expect(thread(canvas, 'Launch poster')).toBeFocused();
  await reply.focus();
  await page.keyboard.press('Escape');
  await expect(pins(canvas)).toBeFocused();
  // Once more, and the keys are for the canvas again.
  await page.keyboard.press('Escape');
  await expect(pins(canvas)).not.toBeFocused();
  await expect(canvas.picked).toHaveCount(0);
  await canvas.label('Launch poster').focus();
  await page.keyboard.press('Shift+ArrowRight');
  await expect.poll(async () => (await pins(canvas).boundingBox())!.x).toBeGreaterThan(pin.x);
});

test('from the words of a comment Tab goes to the tick, and Ctrl+Enter sends from there', async ({
  canvas,
  page,
}) => {
  await page.keyboard.press('c');
  await canvas.click('Launch poster', ...HEADING);
  const card = draft(canvas, 'Heading 1, Launch poster');
  await card.getByRole('textbox').fill('Shorter, please');
  await page.keyboard.press('Tab');
  const tick = card.getByRole('checkbox', { name: 'Send to the AI' });
  await expect(tick).toBeFocused();
  await page.keyboard.press('Space');
  await expect(tick).toBeChecked();
  await expect(tick).toBeFocused();
  // It says from the start that it goes to the AI, as it does once it is there.
  await expect(card.locator('header .dz-ask')).toBeVisible();
  await page.keyboard.press('Control+Enter');
  const open = thread(canvas, 'Heading 1, Launch poster');
  await expect(open).toContainText('Shorter, please');
  await expect(card).toHaveCount(0);
});

test('an unticked comment stays for people, and the choice is remembered', async ({
  canvas,
  page,
}) => {
  await page.keyboard.press('c');
  await canvas.click('Launch poster', ...HEADING);
  const card = draft(canvas, 'Heading 1, Launch poster');
  await expect(card.getByRole('checkbox', { name: 'Send to the AI' })).not.toBeChecked();
  await expect(card.locator('header .dz-ask')).toHaveCount(0);
  await card.getByRole('textbox').fill('Legal must read this');
  await card.getByRole('button', { name: 'Comment', exact: true }).click();
  const open = thread(canvas, 'Heading 1, Launch poster');
  await expect(open).toContainText('Legal must read this');
  await expect(open).not.toContainText('Waiting for the AI.');
  expect(stored(canvas)[0]!.comments[0]!.toClaude).toBeUndefined();

  await open.getByRole('textbox', { name: 'Reply' }).focus();
  await expect(open.getByRole('checkbox', { name: 'Send to the AI' })).not.toBeChecked();
  await open.getByRole('checkbox', { name: 'Send to the AI' }).check();
  await open.getByRole('textbox', { name: 'Reply' }).fill('AI, say it plainly');
  await open.getByRole('button', { name: 'Ask AI', exact: true }).click();
  await expect(open).toContainText('Waiting for the AI.');
  expect(stored(canvas)[0]!.comments[1]!.toClaude).toBe(true);
});

test('Claude’s answer shows in the thread, and marks its pin when the thread is closed', async ({
  canvas,
  page,
}) => {
  await comment(canvas, 'Launch poster', HEADING, 'Make this shorter');
  const open = thread(canvas, 'Heading 1, Launch poster');
  await expect(open).toBeVisible();
  const [t] = stored(canvas);
  claudeSays(canvas, t!.id, 'It says **Sorted** now, in `poster`.');
  await expect(open.locator('strong')).toHaveText('Sorted');
  await expect(open.locator('code')).toHaveText('poster');
  await open.getByRole('textbox', { name: 'Reply' }).focus();
  await expect(open).toContainText('Goes to the AI');

  await page.keyboard.press('Escape');
  await page.keyboard.press('Escape');
  await expect(open).toHaveCount(0);
  claudeSays(canvas, t!.id, 'And the line under it is shorter too.');
  await expect(pins(canvas)).toHaveAttribute('data-unread', 'true');
  await expect(page.locator('.dc-sr-only[aria-live]')).toContainText('The AI answered');
  await pins(canvas).click();
  await expect(open).toContainText('And the line under it');
  await expect(pins(canvas)).not.toHaveAttribute('data-unread');
});

test('resolve, reopen, edit and delete', async ({ canvas, page }) => {
  await comment(canvas, 'Launch poster', HEADING, 'Make this shrter');
  const open = thread(canvas, 'Heading 1, Launch poster');
  await open.getByRole('button', { name: 'Edit the comment' }).click();
  await open.getByRole('textbox', { name: 'Edit the comment' }).fill('Make this shorter');
  await page.keyboard.press('Control+Enter');
  await expect.poll(() => stored(canvas)[0]!.comments[0]!.body).toBe('Make this shorter');

  await open.getByRole('button', { name: 'Resolve' }).click();
  await expect(open).toHaveCount(0);
  await expect(pins(canvas)).toHaveCount(0);
  expect(stored(canvas)[0]!.status).toBe('resolved');

  await page.keyboard.press('Control+Alt+c');
  const list = page.getByRole('complementary', { name: 'All comments' });
  await expect(list).toContainText('No open comments');
  await list.getByRole('button', { name: 'Resolved' }).click();
  await list.getByRole('button', { name: /Make this shorter/ }).click();
  await expect(open).toBeVisible();
  await open.getByRole('button', { name: 'Reopen' }).click();
  await expect(pins(canvas)).toHaveCount(1);
  expect(stored(canvas)[0]!.status).toBe('open');

  await open.getByRole('button', { name: 'More' }).click();
  await page.getByRole('menuitem', { name: 'Delete the thread' }).click();
  await open.getByRole('button', { name: 'Delete', exact: true }).click();
  await expect(open).toHaveCount(0);
  expect(canvas.studio.doc.getMap('threads').size).toBe(0);
  expect(canvas.studio.doc.getMap('comments').size).toBe(0);
});

test('deleting one comment of a thread asks first, and lists show its plain words', async ({
  canvas,
  page,
}) => {
  await comment(canvas, 'Launch poster', HEADING, 'Say **three** boats in `Title`');
  const open = thread(canvas, 'Heading 1, Launch poster');
  await expect(open.locator('strong')).toHaveText('three');
  await expect(pins(canvas)).toHaveAccessibleName(/: Say three boats in Title\./);
  await open.getByRole('textbox').fill('Or four');
  await page.keyboard.press('Control+Enter');
  await expect(open.getByRole('button', { name: 'Delete the comment' })).toHaveCount(2);
  const said = () => canvas.studio.doc.getMap('comments').size;
  await open.getByRole('button', { name: 'Delete the comment' }).last().click();
  const asks = open.getByRole('alertdialog', { name: 'Delete the comment' });
  await expect(asks.getByRole('button', { name: 'Keep it' })).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(asks).toHaveCount(0);
  await expect(open).toBeFocused();
  expect(said()).toBe(2);
  await open.getByRole('button', { name: 'Delete the comment' }).last().click();
  await asks.getByRole('button', { name: 'Delete', exact: true }).click();
  await expect(open.getByText('Or four')).toHaveCount(0);
  await expect(asks).toHaveCount(0);
  expect(said()).toBe(1);
  await page.keyboard.press('Control+Alt+c');
  await expect(page.getByRole('complementary', { name: 'All comments' })).toContainText(
    'Say three boats in Title',
  );
});

test('a comment outlives what it was on', async ({ canvas, page }) => {
  await comment(canvas, 'Launch poster', HEADING, 'Make this shorter');
  await expect(thread(canvas, 'Heading 1, Launch poster')).toBeVisible();
  await page.keyboard.press('Escape');
  await canvas.click('Launch poster', ...HEADING);
  await page.keyboard.press('Delete');
  await expect(canvas.frame('Launch poster').locator('h1')).toHaveCount(0);
  await pins(canvas).click();
  await expect(thread(canvas, 'Launch poster')).toContainText('What this was on is gone.');

  await page.keyboard.press('Escape');
  await canvas.label('Launch poster').focus();
  await page.keyboard.press('Delete');
  await expect(pins(canvas)).toHaveCount(0);
  await reviewButton(page).click();
  await page.getByRole('button', { name: /Make this shorter/ }).click();
  await expect(thread(canvas, 'an artboard that is gone')).toContainText('Make this shorter');
});

test('comments by keyboard alone, on the selection and on an artboard', async ({
  canvas,
  page,
}) => {
  await canvas.label('Launch poster').focus();
  await page.keyboard.press('Enter');
  await page.keyboard.press('Shift+c');
  await page.keyboard.type('What is this for?');
  await page.keyboard.press('Control+Enter');
  await expect(pins(canvas)).toHaveCount(1);
  await page.keyboard.press('Escape');
  await expect(pins(canvas)).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('dialog')).toContainText('What is this for?');
  await page.keyboard.press('Escape');

  await canvas.label('Inbox, phone').focus();
  await page.keyboard.press('c');
  await expect(page.locator('.dz-aiming')).toBeVisible();
  await page.keyboard.press('Enter');
  await page.keyboard.type('Looks good');
  await page.keyboard.press('Control+Enter');
  await expect(thread(canvas, 'Inbox, phone')).toBeVisible();
  // Its card is beside its pin, over an artboard that is too large to keep free.
  await page.keyboard.press('Escape');
  await canvas.label('Launch poster').focus();
  await page.keyboard.press('Shift+2');
  await pins(canvas).last().waitFor();
  await page.keyboard.press('Shift+c');
  await page.keyboard.type('All of it');
  await page.keyboard.press('Control+Enter');
  const card = (await thread(canvas, 'Launch poster').boundingBox())!;
  const pin = (await page.locator('.dz-pin[aria-expanded="true"]').boundingBox())!;
  const apart = Math.max(card.x - pin.x - pin.width, pin.x - card.x - card.width);
  expect(apart).toBeGreaterThanOrEqual(0);
  expect(apart).toBeLessThan(40);

  await page.keyboard.press('Escape');
  await canvas.label('Inbox, phone').focus();
  await page.keyboard.press('c');
  await page.keyboard.press('Escape');
  await expect(page.locator('.dz-aiming')).toHaveCount(0);
});

test('words that are not sent are kept', async ({ canvas, page }) => {
  await page.keyboard.press('c');
  await canvas.click('Launch poster', ...HEADING);
  const field = page.getByRole('textbox', { name: 'Comment' });
  await field.fill('Half a thought');
  // Going on with something else leaves the card, and another place takes the words along.
  await canvas.click('Launch poster', 500, 310);
  await expect(field).toHaveValue('Half a thought');
  await canvas.label('Launch poster').focus();
  await page.keyboard.press('c');
  await canvas.click('Launch poster', 500, 310);
  await expect(draft(canvas, 'Rectangle, Launch poster')).toBeVisible();
  await expect(field).toHaveValue('Half a thought');

  // An empty one goes by itself.
  await field.fill('');
  await canvas.click('Inbox', 900, 40);
  await expect(field).toHaveCount(0);
});

test('a comment on a suggestion is on the element it changes', async ({ canvas, page }) => {
  canvas.suggest('poster', 'Shorter.', (code) =>
    code.replace(/One inbox[^<]*/, 'One line').replace('<p style={{', "<p style={{ color: 'teal',"),
  );
  await expect(canvas.card('Launch poster')).toContainText('1 changed');
  await expect(canvas.frame('Launch poster, as suggested').locator('p')).toHaveText('One line');
  await comment(canvas, 'Launch poster', [80, 122], 'Keep the old one');
  await expect(thread(canvas, 'Paragraph, Launch poster')).toBeVisible();
  const [id] = stored(canvas)[0]!.anchor.elements as string[];
  await canvas.writes('poster', `data-dc-id="${id}"`);
  await expect(page.locator('.dz-pin[data-thread]')).toHaveCount(1);
  // The id is on a line that the suggestion changes, and that is no reason to refuse it.
  const accept = canvas.card('Launch poster').getByRole('button', { name: /^Accept/ });
  await expect(accept).toBeEnabled();
  await page.keyboard.press('Escape');
  await accept.click();
  await canvas.writes('poster', /data-dc-id="[^"]+"[^>]*> ?One line/);
  await expect(pins(canvas)).toHaveCount(1);
});

test('the comments pass axe in both themes', async ({ canvas, page }) => {
  await comment(canvas, 'Launch poster', HEADING, 'Make this shorter');
  await expect(thread(canvas, 'Heading 1, Launch poster')).toBeVisible();
  claudeSays(canvas, stored(canvas)[0]!.id, 'It is shorter now.');
  await page.keyboard.press('Control+Alt+c');
  await reviewButton(page).click();
  await page.getByRole('textbox', { name: 'Reply' }).fill('Thanks');
  for (const colorScheme of ['light', 'dark'] as const) {
    await page.emulateMedia({ colorScheme });
    await page.waitForTimeout(300);
    const { violations } = await new AxeBuilder({ page }).exclude('iframe').analyze();
    expect(violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.html).join()}`)).toEqual([]);
  }
});

test('undoing the step that made an element takes its id along', async ({ canvas, page }) => {
  const before = canvas.source('poster');
  await canvas.click('Launch poster', 100, 300);
  await page.keyboard.press('Control+d');
  await canvas.writes('poster', 'left: 64');
  await expect(canvas.picked).toHaveAttribute('data-element', 'n0.3');
  await page.keyboard.press('Shift+c');
  await page.keyboard.type('Why twice?');
  await page.keyboard.press('Control+Enter');
  await expect(thread(canvas, 'Rectangle, Launch poster')).toBeVisible();
  await canvas.writes('poster', 'data-dc-id=');
  const made = canvas.source('poster');
  await page.keyboard.press('Escape');
  await page.keyboard.press('Control+z');
  await expect.poll(() => canvas.source('poster')).toBe(before);
  await page.keyboard.press('Control+Shift+z');
  await expect.poll(() => canvas.source('poster')).toBe(made);
});

test('a comment on a selected copy stays on that copy', async ({ canvas, page }) => {
  await canvas.click('Inbox', 300, 310);
  await page.keyboard.press('Shift+c');
  const drafted = page.locator('.dz-pin[data-draft]');
  await expect(drafted).toBeVisible();
  const { x, y } = (await drafted.boundingBox())!;
  await page.keyboard.type('Third');
  await page.keyboard.press('Control+Enter');
  await expect(pins(canvas)).toHaveCount(1);
  await expect(drafted).toHaveCount(0);
  const pin = (await pins(canvas).boundingBox())!;
  expect([Math.round(pin.x), Math.round(pin.y)]).toEqual([Math.round(x), Math.round(y)]);
});

test('an answer that is not sent waits in its thread, also while the studio is away', async ({
  canvas,
  page,
}) => {
  await comment(canvas, 'Launch poster', HEADING, 'Make this shorter');
  const open = thread(canvas, 'Heading 1, Launch poster');
  const reply = open.getByRole('textbox', { name: 'Reply' });
  await reply.fill('And another');
  await canvas.label('Inbox').focus();
  await comment(canvas, 'Inbox', [900, 600], 'Empty here');
  await expect(thread(canvas, 'Inbox')).toBeVisible();
  await page.keyboard.press('Escape');
  await page.locator('.dz-pin[aria-label*="shorter"]').click();
  await expect(reply).toHaveValue('And another');

  canvas.studio.offline(true);
  await expect(page.getByText('Offline', { exact: true })).toBeVisible();
  await reply.press('Control+Enter');
  await expect(page.locator('.dz-notice')).toContainText('because the canvas has stopped');
  await expect(reply).toHaveValue('And another');
  canvas.studio.offline(false);
  await expect(page.getByText('Saved', { exact: true })).toBeVisible({ timeout: 15_000 });
  await expect(reply).toHaveValue('And another');
  await reply.press('Control+Enter');
  await expect(open.locator('.dc-comment')).toHaveCount(2);
});

test('Escape keeps a comment that is not sent, and Cancel drops it', async ({ canvas, page }) => {
  const field = page.getByRole('textbox', { name: 'Comment' });
  const begin = async () => {
    await page.keyboard.press('c');
    await page.mouse.click(...(await canvas.at('Launch poster', ...HEADING)));
    await expect(field).toBeFocused();
  };
  await begin();
  await page.keyboard.type('A long thought');
  await page.keyboard.press('Escape');
  await expect(field).toHaveCount(0);
  // Another card that opens and closes meanwhile leaves it alone.
  await comment(canvas, 'Inbox', [900, 600], '. And more');
  await page.keyboard.press('Escape');
  await expect(pins(canvas)).toBeFocused();
  // One that is begun elsewhere is another comment, and the pin says that this one waits.
  await page.keyboard.press('c');
  await canvas.click('Launch poster', 100, 300);
  await expect(field).toHaveValue('');
  await page.keyboard.press('Escape');
  const waits = page.getByRole('button', { name: /^Your comment on .* is not sent/ });
  await expect(waits).toHaveCount(1);
  await waits.click();
  await expect(field).toHaveValue('A long thought');
  await field.fill('Another');
  await page.keyboard.press('Escape');
  await pins(canvas).click();
  await expect(thread(canvas, 'Inbox')).toBeVisible();
  await page.mouse.click(...(await canvas.at('Launch poster', 5, 5)));
  await expect(thread(canvas, 'Inbox')).toHaveCount(0);
  const asks = () =>
    page.evaluate(() => !dispatchEvent(new Event('beforeunload', { cancelable: true })));
  // It is there again after a reload, so the browser asks only where it cannot be kept.
  expect(await asks()).toBe(false);
  await page.evaluate(() => {
    Storage.prototype.setItem = () => {
      throw new Error('full');
    };
  });
  await waits.click();
  await field.fill('Another one');
  await page.keyboard.press('Escape');
  expect(await asks()).toBe(true);
  await begin();
  await expect(field).toHaveValue('Another one');
  await page.getByRole('button', { name: 'Cancel' }).click();
  await begin();
  await expect(field).toHaveValue('');
  expect(await asks()).toBe(false);
});

test('each comment that is not sent keeps its own words, and who they are for', async ({
  canvas,
  page,
}) => {
  const field = page.getByRole('textbox', { name: 'Comment' });
  const begin = async (words: string, x: number, y: number, asks: boolean) => {
    await page.keyboard.press('c');
    await canvas.click('Launch poster', x, y);
    await expect(field).toBeFocused();
    await page.getByRole('checkbox', { name: /AI/ }).setChecked(asks);
    await field.fill(words);
    await field.press('Escape');
    await expect(field).toHaveCount(0);
  };
  await begin('First', 100, 300, true);
  await begin('Second', 450, 440, false);
  const waits = page.getByRole('button', { name: /^Your comment on .* is not sent/ });
  await expect(waits).toHaveCount(2);
  await waits.first().click();
  await expect(field).toHaveValue('First');
  await expect(page.getByRole('checkbox', { name: /AI/ })).toBeChecked();
  await field.press('Escape');
  await waits.filter({ visible: true }).first().click();
  await expect(field).toHaveValue('Second');
  await expect(page.getByRole('checkbox', { name: /AI/ })).not.toBeChecked();
});

test('Escape stops a comment that was begun from the list', async ({ canvas, page }) => {
  await page.keyboard.press('Control+Alt+c');
  await page
    .getByRole('complementary', { name: 'All comments' })
    .getByRole('button', { name: 'Comment', exact: true })
    .click();
  await expect(page.locator('.dz-aiming')).toBeVisible();
  await expect(canvas.stage).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(page.locator('.dz-aiming')).toHaveCount(0);
});

test('a double click places one comment, and leaves the words alone', async ({ canvas, page }) => {
  await page.keyboard.press('c');
  await page.mouse.dblclick(...(await canvas.at('Launch poster', ...HEADING)));
  await page.keyboard.type('Shorter');
  await expect(page.getByRole('textbox', { name: 'Comment' })).toHaveValue('Shorter');
  await expect(canvas.frame('Launch poster').locator('h1')).toHaveText('Requests, sorted');
});

test('pins stay inside the canvas, and one out of view comes back with the keyboard', async ({
  canvas,
  page,
}) => {
  await comment(canvas, 'Launch poster', HEADING, 'Make this shorter');
  await page.keyboard.press('Escape');
  await canvas.stage.hover({ position: { x: 20, y: 20 } });
  await page.mouse.wheel(600, 0);
  await expect.poll(async () => (await pins(canvas).boundingBox())!.x).toBeLessThan(200);
  const { x, y } = (await pins(canvas).boundingBox())!;
  const there = await page.evaluate(
    ([x, y]) => !!document.elementFromPoint(x!, y!)?.closest('.dz-pin'),
    [Math.max(1, x + 10), y + 10],
  );
  expect(there).toBe(false);
  await canvas.label('Launch poster').focus();
  await page.keyboard.press('c');
  await page.keyboard.press('Escape');
  await pins(canvas).focus();
  await expect
    .poll(async () => (await pins(canvas).boundingBox())!.x)
    .toBeGreaterThan((await canvas.stage.boundingBox())!.x);
});

test('the card keeps the keyboard after an edit', async ({ canvas, page }) => {
  await comment(canvas, 'Launch poster', HEADING, 'Make this shorter');
  const open = thread(canvas, 'Heading 1, Launch poster');
  await open.getByRole('button', { name: 'Edit the comment' }).click();
  await page.keyboard.type('!');
  await page.keyboard.press('Control+Enter');
  await expect(open).toBeFocused();
  await page.keyboard.press('Delete');
  await expect(canvas.frame('Launch poster').locator('h1')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(open).toHaveCount(0);
});

test('a question says where it stands, in the words every canvas has', async ({ canvas, page }) => {
  let state = 'waiting';
  await page.route('**/api/design/asked?*', (route) => route.fulfill({ json: { state } }));
  await comment(canvas, 'Launch poster', HEADING, 'Make this shorter', true);
  const status = thread(canvas, 'Heading 1, Launch poster').getByRole('status');
  await expect(status).toHaveText('Waiting for the AI.');
  state = 'seen';
  await expect(status).toHaveText('The AI has seen this.');
  // Nobody listens: it says so, and what to do.
  state = 'away';
  await expect(status).toContainText(
    'The AI is not listening now. Your question is kept until it is.',
    { timeout: 12_000 },
  );
  await expect(status).toContainText('Send Claude Code any message');
  claudeSays(canvas, stored(canvas)[0]!.id, 'Done.');
  await expect(status).toHaveCount(0);
});

test('your own comments are yours from the start after a reload', async ({ canvas, page }) => {
  // Git can call the person this where Claude set it up, and the page takes a moment to learn it.
  await page.route('**/api/design/me', async (route) => {
    await new Promise((done) => setTimeout(done, 700));
    await route.fulfill({ json: { name: 'Claude' } });
  });
  await canvas.open();
  await comment(canvas, 'Launch poster', HEADING, 'Make this shorter');
  const pin = page.locator('.dz-pin[data-thread]');
  await expect(pin).toHaveText('Y');
  await page.addInitScript(() => {
    const seen = ((window as unknown as { seen: string[] }).seen = []) as string[];
    new MutationObserver(() => {
      const now = document.querySelector('.dz-pin[data-thread]')?.textContent;
      if (now && now !== seen.at(-1)) seen.push(now);
    }).observe(document, { childList: true, characterData: true, subtree: true });
  });
  await page.reload();
  await expect(pin).toHaveText('Y');
  expect(await page.evaluate(() => (window as unknown as { seen: string[] }).seen)).toEqual(['Y']);
});

test('a pin keeps off the name of the next artboard', async ({ canvas, page }) => {
  // The corner of the first is just before the second.
  const inbox = canvas.artboard('inbox')!;
  const x0 = (inbox.x as number) + (inbox.width as number) + 12;
  const phone = JSON.stringify({ ...canvas.artboard('inbox-phone'), x: x0, y: inbox.y });
  canvas.studio.doc.getMap('artboards').set('inbox-phone', phone);
  await expect
    .poll(async () => {
      const [a, b] = [canvas.label('Inbox'), canvas.label('Inbox, phone')];
      return (await a.boundingBox())!.y === (await b.boundingBox())!.y;
    })
    .toBe(true);
  await page.keyboard.press('Shift+1');
  await canvas.label('Inbox').click();
  await page.keyboard.press('Alt+m');
  await page.getByRole('textbox', { name: 'Comment' }).fill('All of it');
  await page.keyboard.press('Control+Enter');
  await expect(pins(canvas)).toHaveCount(1);
  await page.keyboard.press('Escape');
  const name = (await canvas.label('Inbox, phone').boundingBox())!;
  const off = async (n: number) => {
    const pin = (await pins(canvas).nth(n).boundingBox())!;
    expect(
      pin.x + pin.width <= name.x || pin.x >= name.x + name.width || pin.y + 29 <= name.y,
    ).toBe(true);
    return pin;
  };
  const pin = await off(0);
  // It is still beside the corner it is about.
  const [x, y] = await canvas.at('Inbox', inbox.width as number, 0);
  expect(Math.hypot(pin.x - x, pin.y + 30 - y)).toBeLessThan(45);

  // One more in the same place goes past the name.
  await page.keyboard.press('Alt+m');
  await page.getByRole('textbox', { name: 'Comment' }).fill('And again');
  await page.keyboard.press('Control+Enter');
  await expect(pins(canvas)).toHaveCount(2);
  await page.keyboard.press('Escape');
  await off(0);
  await off(1);
});

test('comments and replies that are not sent are there again after a reload', async ({
  canvas,
  page,
}) => {
  await comment(canvas, 'Launch poster', HEADING, 'Make this shorter');
  const open = thread(canvas, 'Heading 1, Launch poster');
  await open.getByRole('textbox').fill('Half a reply');
  await page.keyboard.press('Escape');
  const field = page.getByRole('textbox', { name: 'Comment' });
  for (const [words, x, y] of [
    ['A long thought', 100, 300],
    ['Still being written', 450, 440],
  ] as const) {
    await page.keyboard.press('c');
    await canvas.click('Launch poster', x, y);
    await field.fill(words);
    if (words === 'A long thought') await field.press('Escape');
  }
  // The browser has them, so nothing asks whether to leave.
  let asked = 0;
  page.on('dialog', (dialog) => void (asked++, dialog.accept()));
  await page.reload();
  const waits = page.getByRole('button', { name: /^Your comment on .* is not sent/ });
  await expect(waits).toHaveCount(2);
  expect(asked).toBe(0);
  const seen = [];
  for (let i = 0; i < 2; i++) {
    // The one that was open last comes last.
    await waits.first().click();
    await expect(field).toBeVisible();
    seen.push(await field.inputValue());
    await field.press('Escape');
  }
  expect(seen.sort()).toEqual(['A long thought', 'Still being written']);
  await pins(canvas).click();
  await expect(open.getByRole('textbox')).toHaveValue('Half a reply');
  // What is thrown away stays away.
  await open.getByRole('textbox').fill('');
  await page.keyboard.press('Escape');
  for (let left = 2; left > 0; left--) {
    await waits.first().click();
    await page.getByRole('button', { name: 'Cancel' }).click();
    await expect(waits).toHaveCount(left - 1);
  }
  await page.reload();
  await expect(canvas.label('Launch poster')).toBeVisible();
  await expect(pins(canvas)).toHaveCount(1);
  await expect(waits).toHaveCount(0);
});

test('undo in a comment takes back a run of typing', async ({ canvas, page }) => {
  await page.keyboard.press('c');
  await canvas.click('Launch poster', ...HEADING);
  const field = page.getByRole('textbox', { name: 'Comment' });
  await expect(field).toBeFocused();
  await page.keyboard.type('Make this shorter');
  await page.keyboard.press('Control+z');
  await expect(field).toHaveValue('');
});

test('a comment that comes back is not on another element when the code changed meanwhile', async ({
  canvas,
  page,
}) => {
  await page.keyboard.press('c');
  await canvas.click('Launch poster', ...HEADING);
  const field = page.getByRole('textbox', { name: 'Comment' });
  await field.fill('Make this shorter');
  await field.press('Escape');
  const waits = page.getByRole('button', { name: /^Your comment on .* is not sent/ });
  const named = await waits.getAttribute('aria-label');
  expect(named).toContain('Heading 1');
  page.on('dialog', (dialog) => void dialog.accept());
  const url = page.url();
  await page.goto(url);
  await expect(waits).toHaveAccessibleName(named!);
  // Another element comes before it while nobody has the design open.
  await page.goto('about:blank');
  const text = canvas.studio.doc.getMap('sources').get('poster') as Text;
  text.insert(text.toString().indexOf('<h1'), '<p>New</p>');
  await page.goto(url);
  await expect(waits).toHaveCount(1);
  await expect(waits).not.toHaveAccessibleName(named!);
  await waits.click();
  await expect(field).toHaveValue('Make this shorter');
});

test('a comment that comes back keeps its element while the artboard is not drawn yet', async ({
  canvas,
  page,
}) => {
  const waits = page.getByRole('button', { name: /^Your comment on .* is not sent/ });
  await page.keyboard.press('c');
  await canvas.click('Launch poster', ...HEADING);
  await page.getByRole('textbox', { name: 'Comment' }).fill('Make this shorter');
  await page.keyboard.press('Escape');
  const named = (await waits.getAttribute('aria-label'))!;
  expect(named).toContain('Heading 1');
  let refuse = true;
  await page.route('**/api/design/compile', (route) => (refuse ? route.abort() : route.continue()));
  await page.reload();
  await expect(waits).toHaveCount(1);
  refuse = false;
  await page.reload();
  await expect(waits).toHaveAccessibleName(named);
});

test('a comment that comes back to broken code is not on another element once that is mended', async ({
  canvas,
  page,
}) => {
  const waits = page.getByRole('button', { name: /^Your comment on .* is not sent/ });
  await page.keyboard.press('c');
  await canvas.click('Launch poster', ...HEADING);
  await page.getByRole('textbox', { name: 'Comment' }).fill('Make this shorter');
  await page.keyboard.press('Escape');
  await expect(waits).toHaveAccessibleName(/Heading 1/);
  const text = canvas.studio.doc.getMap('sources').get('poster') as Text;
  const at = text.toString().indexOf('<h1');
  text.insert(at, '<p>New</p><');
  await expect(page.getByText(/does not compile|cannot be drawn/).first()).toBeVisible();
  await page.reload();
  await expect(waits).toHaveCount(1);
  text.delete(at + '<p>New</p>'.length, 1);
  await expect(canvas.frame('Launch poster').locator('p', { hasText: 'New' })).toBeVisible();
  await expect(waits).toHaveAccessibleName(/^Your comment on Launch poster is/);
});

test('a comment on several elements comes back on all of them or on their place', async ({
  canvas,
  page,
}) => {
  const waits = page.getByRole('button', { name: /^Your comment on .* is not sent/ });
  const field = page.getByRole('textbox', { name: 'Comment' });
  const text = canvas.studio.doc.getMap('sources').get('poster') as Text;
  text.insert(text.toString().indexOf('<h1') + 3, ' data-dc-id="title"');
  const heading = canvas.frame('Launch poster').locator('[data-dc-id="title"]');
  await expect(heading).toBeVisible();
  await canvas.click('Launch poster', ...HEADING);
  await expect(canvas.picked).toHaveCount(1);
  await page.keyboard.press('Alt+m');
  await field.fill('Make this shorter');
  await field.press('Escape');
  await expect(waits).toHaveAccessibleName(/Heading 1/);
  // One whose id is in the code stays on it, and is there again for the same element.
  text.insert(text.toString().indexOf('<h1'), '<p>New</p>');
  await canvas.open();
  await expect(waits).toHaveAccessibleName(/Heading 1/);
  await canvas.click('Launch poster', ...HEADING);
  await expect(canvas.picked).toHaveCount(1);
  await page.keyboard.press('Alt+m');
  await expect(field).toHaveValue('Make this shorter');
  await page.getByRole('button', { name: 'Cancel' }).click();
  await expect(waits).toHaveCount(0);

  await canvas.click('Launch poster', ...HEADING);
  await page.keyboard.down('Shift');
  await canvas.click('Launch poster', 100, 300);
  await page.keyboard.up('Shift');
  await expect(canvas.picked).toHaveCount(2);
  await page.keyboard.press('Alt+m');
  await field.fill('Bring these together');
  await field.press('Escape');
  await expect(waits).toHaveAccessibleName(/Heading 1 and Rectangle/);
  // The page follows what changes while it is there, so it is away for this.
  await page.goto('about:blank');
  text.insert(text.toString().indexOf('<p>New'), '<p>Newer</p>');
  await canvas.open();
  await expect(waits).toHaveAccessibleName(/^Your comment on Launch poster is/);
});

test('what was not sent when its tab was closed is there in the next one, once', async ({
  canvas,
  page,
}) => {
  const waits = (tab: Page) => tab.getByRole('button', { name: /^Your comment on .* is not sent/ });
  await page.keyboard.press('c');
  await canvas.click('Launch poster', ...HEADING);
  await page.getByRole('textbox', { name: 'Comment' }).fill('Make this shorter');
  await page.keyboard.press('Escape');
  await expect(waits(page)).toHaveCount(1);
  // Not while that tab is open.
  const second = await page.context().newPage();
  await second.goto(page.url());
  await expect(second.locator('[data-label="poster"]')).toBeVisible();
  await second.waitForTimeout(500);
  await expect(waits(second)).toHaveCount(0);
  await page.close();
  await second.reload();
  await expect(waits(second)).toHaveCount(1);
  await second.reload();
  await expect(waits(second)).toHaveCount(1);
});

test('the toolbar and an open thread stay off the button that they are about', async ({
  canvas,
  page,
}) => {
  await canvas.click('Inbox', 860, 50);
  await expect(canvas.picked).toHaveCount(1);
  await page.keyboard.press('Shift+2');
  await page.keyboard.press('Alt+Shift+a');
  const field = page.getByRole('textbox', { name: 'Comment' });
  await expect(field).toBeFocused();
  const box = async (of: Locator) => (await of.boundingBox())!;
  const apart = async (a: Locator, b: Locator) => {
    const [p, q] = [await box(a), await box(b)];
    return (
      p.x >= q.x + q.width || q.x >= p.x + p.width || p.y >= q.y + q.height || q.y >= p.y + p.height
    );
  };
  await page.keyboard.type(
    'Make this say New approval, and say so in the title of the page as well.',
  );
  await page.keyboard.press('Control+Enter');
  const open = page.getByRole('dialog', { name: /^Comments on/ });
  await expect(open).toBeVisible();
  await expect.poll(() => apart(open, page.locator('.dz-commented').first())).toBe(true);
  // The toolbar comes back when it is closed.
  await expect(canvas.bar).toHaveCount(0);
  await page.keyboard.press('Escape');
  await expect(open).toHaveCount(0);
  await expect.poll(() => apart(canvas.bar, page.locator('.dz-pin').first())).toBe(true);
});

test('a pin is where the press was on something large, and goes along with it', async ({
  canvas,
  page,
}) => {
  await comment(canvas, 'Launch poster', HEADING, 'Shorter');
  await expect(pins(canvas)).toHaveCount(1);
  const [t] = stored(canvas);
  const within = t!.anchor.within as { x: number; y: number };
  const [x, y] = await canvas.at('Launch poster', ...HEADING);
  const tip = async () => {
    const b = (await pins(canvas).boundingBox())!;
    return [b.x - x, b.y + b.height - y];
  };
  for (const off of await tip()) expect(Math.abs(off)).toBeLessThan(4);
  expect(within.x).toBeGreaterThan(0);
  // It moves, and the pin with it.
  const text = canvas.studio.doc.getMap('sources').get('poster') as Text;
  const at = text.toString().indexOf('top: 48');
  text.delete(at, 'top: 48'.length);
  text.insert(at, 'top: 90');
  await expect.poll(async () => (await tip())[1]).toBeGreaterThan(10);
  expect(Math.abs((await tip())[0]!)).toBeLessThan(4);
  await page.keyboard.press('Escape');
});

test('nothing is exported and no versions are read while the canvas has stopped', async ({
  canvas,
  page,
}) => {
  canvas.studio.offline(true);
  await expect(page.getByText('Offline', { exact: true })).toBeVisible();
  await page.keyboard.press('Control+Shift+e');
  const dialog = page.getByRole('dialog');
  await expect(dialog).toContainText('The canvas has stopped, so nothing can be exported now.');
  const go = dialog.getByRole('button', { name: 'Export', exact: true });
  await expect(go).toHaveAttribute('aria-disabled', 'true');
  canvas.studio.offline(false);
  await expect(go).not.toHaveAttribute('aria-disabled', 'true', { timeout: 15_000 });
  await expect(dialog).not.toContainText('The canvas has stopped');
  await page.keyboard.press('Escape');
  canvas.studio.offline(true);
  await expect(page.getByText('Offline', { exact: true })).toBeVisible();
  await page.keyboard.press('Shift+h');
  await expect(page.getByText('The versions can be read once the canvas is back.')).toBeVisible();
});

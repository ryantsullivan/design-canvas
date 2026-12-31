// Asking Claude for the first draft of an empty design or board, on the real engine. No Claude session is
// there, so what it does is played by the test.
import AxeBuilder from '@axe-core/playwright';
import { expect } from '@playwright/test';
import { test, type Engine } from './engine';

const open = async (engine: Engine, tool: string, path: string) =>
  /http:\/\/[^\s"\\)]+/.exec(await engine.call(tool, { path }))![0];
interface Ask {
  text: string;
  begins?: boolean;
  file: { kind: string; path: string; title: string };
  files?: string[];
}
const asks = (engine: Engine) =>
  (JSON.parse(engine.read('.canvas-engine/asks.json')) as { asks: Ask[] }).asks;

test('a brief on an empty design asks Claude for the first draft', async ({ engine, page }) => {
  await page.goto(await open(engine, 'open_design', 'designs/swim'));
  const start = page.getByRole('region', { name: 'Nothing is on this canvas yet.' });
  const brief = start.getByRole('textbox', { name: 'What this design is for' });
  const send = start.getByRole('button', { name: 'Ask AI for a draft' });
  // Nothing to go on yet.
  await send.click();
  await expect(start.getByRole('alert')).toContainText('Say what it is for first');
  await expect(brief).toBeFocused();
  await page.keyboard.type('Sign up for a lake swim, on a phone');
  await expect(start.getByRole('alert')).toHaveCount(0);
  // It is there after a reload.
  await page.reload();
  await expect(brief).toHaveValue('Sign up for a lake swim, on a phone');

  const chosen = page.waitForEvent('filechooser');
  await start.getByRole('button', { name: 'Add files' }).click();
  await (
    await chosen
  ).setFiles([
    { name: 'rules.txt', mimeType: 'text/plain', buffer: Buffer.from('Nobody swims alone.') },
    { name: 'old.txt', mimeType: 'text/plain', buffer: Buffer.from('Never mind this.') },
  ]);
  const files = start.getByRole('list', { name: 'Files for the AI' });
  await expect(files.getByRole('listitem')).toHaveText(['rules.txt', 'old.txt']);
  await start.getByRole('button', { name: 'Take out old.txt' }).click();
  await expect(start.getByRole('button', { name: 'Take out rules.txt' })).toBeFocused();
  expect((await new AxeBuilder({ page }).include('.dz-start').analyze()).violations).toEqual([]);

  await brief.focus();
  await page.keyboard.press('Control+Enter');
  const asked = page.getByRole('region', { name: 'What the AI was asked for' });
  await expect(asked).toContainText('Sign up for a lake swim, on a phone');
  await expect(start).toHaveCount(0);
  // The card of the page says how it stands.
  await expect(page.getByRole('region', { name: /^First version by (the )?AI$/ })).toBeVisible();
  expect((await new AxeBuilder({ page }).include('.dz-asked').analyze()).violations).toEqual([]);
  expect(asks(engine)).toHaveLength(1);
  const [ask] = asks(engine);
  expect(ask).toMatchObject({
    text: 'Sign up for a lake swim, on a phone',
    begins: true,
    file: { kind: 'design', path: 'designs/swim' },
  });
  expect(ask!.files).toHaveLength(1);
  expect(engine.read(ask!.files![0]!)).toBe('Nobody swims alone.');

  // It gives way to the draft.
  await engine.call('add_artboard', {
    path: 'designs/swim',
    artboards: [{ name: 'Sign up', width: 390, height: 844 }],
  });
  await expect(page.getByRole('button', { name: 'Sign up, artboard' })).toBeVisible();
  await expect(asked).toHaveCount(0);
});

test('a request that Claude does not have yet can be changed', async ({ engine, page }) => {
  await page.goto(await open(engine, 'open_board', 'boards/spring'));
  const brief = page.getByRole('textbox', { name: 'What this board is for' });
  await brief.fill('A retro of the spring release');
  const chosen = page.waitForEvent('filechooser');
  await page.getByRole('button', { name: 'Add files' }).click();
  const buffer = Buffer.from('Out on Tuesday.');
  await (await chosen).setFiles([{ name: 'log.txt', mimeType: 'text/plain', buffer }]);
  await page.getByRole('button', { name: 'Ask AI for a draft' }).click();
  const asked = page.getByRole('region', { name: 'What the AI was asked for' });
  await expect(asked).toBeVisible();
  // Also in another tab, and after a reload.
  await page.reload();
  await expect(asked).toBeVisible();
  await asked.getByRole('button', { name: 'Change the request' }).click();
  await expect(brief).toHaveValue('A retro of the spring release');
  await expect(page.getByRole('list', { name: 'Files for the AI' })).toHaveText('log.txt');
  await expect(page.getByRole('region', { name: /^First version by (the )?AI$/ })).toHaveCount(0);
  expect(asks(engine)).toEqual([]);
  // And sent again with its file, and written anew when Claude's turn ended with an error.
  await page.getByRole('button', { name: 'Ask AI for a draft' }).click();
  await expect(asked).toBeVisible();
  const all = JSON.parse(engine.read('.canvas-engine/asks.json')) as { asks: object[] };
  expect(all.asks).toMatchObject([{ files: [expect.stringMatching(/log\.txt$/)] }]);
  Object.assign(all.asks[0]!, { given: Date.now(), stopped: true });
  engine.put('.canvas-engine/asks.json', JSON.stringify(all));
  // The card looks every five seconds.
  await expect(page.getByRole('button', { name: 'Ask again' })).toBeVisible({ timeout: 10_000 });
  await asked.getByRole('button', { name: 'Change the request' }).click();
  await expect(brief).toHaveValue('A retro of the spring release');
  // By hand it begins as before.
  await page.getByRole('button', { name: /^Retro/ }).click();
  await expect(page.getByText('18 items')).toBeVisible();
  await expect(brief).toHaveCount(0);
});

test('Claude can be asked to draw from files that are on the canvas', async ({ engine, page }) => {
  const url = await open(engine, 'open_design', 'designs/sketched');
  engine.put('notes.md', '# Boat trips\n\nPeople book the boat for two hours.');
  await engine.call('add_reference', { path: 'designs/sketched', files: ['notes.md'] });
  await page.goto(url);
  const start = page.getByRole('region', { name: 'The AI can draw from this file.' });
  await start.getByRole('textbox').fill('Book a boot, on a phone');
  await start.getByRole('button', { name: 'Ask AI for a draft' }).click();
  await expect(start).toHaveCount(0);
  // The request can still be changed there, and closed so that it covers nothing.
  const asked = page.getByRole('region', { name: 'What the AI was asked for' });
  await asked.getByRole('button', { name: 'Close' }).click();
  await expect(asked).toHaveCount(0);
  await expect(start).toHaveCount(0);
  await page.reload();
  await asked.getByRole('button', { name: 'Change the request' }).click();
  await expect(start.getByRole('textbox')).toHaveValue('Book a boot, on a phone');
  await start.getByRole('textbox').fill('Book a boat, on a phone');
  await page.keyboard.press('Control+Enter');
  await page.keyboard.press('Control+Enter');
  await expect(asked).toContainText('Book a boat');
  await expect(page.getByRole('region', { name: /^First version by (the )?AI$/ })).toBeVisible();
  expect(asks(engine)).toHaveLength(1);
  const [ask] = asks(engine);
  expect(ask!.files).toHaveLength(1);
  expect(engine.read(ask!.files![0]!)).toContain('two hours');
});

test('a brief that cannot be sent stays, and says why', async ({ engine, page }) => {
  await page.goto(await open(engine, 'open_design', 'designs/away'));
  await page.route('**/api/home/ask', (route) => route.abort());
  const start = page.getByRole('region', { name: 'Nothing is on this canvas yet.' });
  await start.getByRole('textbox').fill('A tide table');
  await start.getByRole('button', { name: 'Ask AI for a draft' }).click();
  await expect(start.getByRole('alert')).toContainText('Your words are still here');
  await expect(start.getByRole('textbox')).toHaveValue('A tide table');
  await expect(start.getByRole('button', { name: 'Ask AI for a draft' })).toBeEnabled();
});

test('files that were chosen stay while another tool is used', async ({ engine, page }) => {
  await page.goto(await open(engine, 'open_design', 'designs/kept'));
  const chosen = page.waitForEvent('filechooser');
  await page.getByRole('button', { name: 'Add files' }).click();
  const buffer = Buffer.from('Nobody swims alone.');
  await (await chosen).setFiles([{ name: 'rules.txt', mimeType: 'text/plain', buffer }]);
  const files = page.getByRole('list', { name: 'Files for the AI' });
  await expect(files).toHaveText('rules.txt');
  await page.locator('#dz-stage').focus();
  await page.keyboard.press('a');
  await expect(files).toHaveCount(0);
  await page.keyboard.press('v');
  await expect(files).toHaveText('rules.txt');
});

test('Claude is asked too when more files are on the canvas than it gets at once', async ({
  engine,
  page,
}) => {
  const url = await open(engine, 'open_design', 'designs/many');
  const names = Array.from({ length: 21 }, (_, i) => `note-${i}.md`);
  for (const name of names) engine.put(name, `# ${name}`);
  await engine.call('add_reference', { path: 'designs/many', files: names.slice(0, 12) });
  await engine.call('add_reference', { path: 'designs/many', files: names.slice(12) });
  await page.goto(url);
  const start = page.getByRole('region', { name: 'The AI can draw from these files.' });
  await start.getByRole('textbox').fill('One screen from all of these');
  await start.getByRole('button', { name: 'Ask AI for a draft' }).click();
  await expect(page.getByRole('region', { name: 'What the AI was asked for' })).toBeVisible();
  expect(asks(engine)[0]!.files).toHaveLength(20);
});

test('another request can be written when Claude has one beside other things', async ({
  engine,
  page,
}) => {
  await page.goto(await open(engine, 'open_board', 'boards/busy'));
  const brief = page.getByRole('textbox', { name: 'What this board is for' });
  await brief.fill('A retro of the spring release');
  // Its field comes back also where it was closed.
  await page.evaluate(() => localStorage.setItem('design-canvas.start boards/busy', 'false'));
  await page.getByRole('button', { name: 'Ask AI for a draft' }).click();
  const asked = page.getByRole('region', { name: 'What the AI was asked for' });
  await expect(asked).toContainText('The first draft shows here');
  const all = JSON.parse(engine.read('.canvas-engine/asks.json')) as { asks: object[] };
  Object.assign(all.asks[0]!, { given: Date.now(), over: true });
  engine.put('.canvas-engine/asks.json', JSON.stringify(all));
  await page.reload();
  await expect(asked).toContainText('Its answer is where you talk with it.');
  await asked.getByRole('button', { name: 'Write another request' }).click();
  await expect(brief).toHaveValue('A retro of the spring release');
  expect(asks(engine)).toEqual([]);
});

test('the card of a first draft is over the middle of the tools', async ({ engine, page }) => {
  await page.goto(await open(engine, 'open_design', 'designs/rope'));
  await page.getByRole('textbox', { name: 'What this design is for' }).fill('Opening hours');
  await page.getByRole('button', { name: 'Ask AI for a draft' }).click();
  const middle = async (at: string) => {
    const b = (await page.locator(at).boundingBox())!;
    return b.x + b.width / 2;
  };
  await expect(page.locator('.dc-first-version')).toBeVisible();
  const [card, tools] = [await middle('.dc-first-version'), await middle('.dz-dock')];
  expect(Math.abs(card - tools)).toBeLessThan(2);
  // What is said stands clear of it.
  await page.keyboard.press('t');
  await page.locator('.dz-dock').waitFor();
  await page.mouse.click(tools, 200);
  const notice = page.locator('.dz-notice');
  await expect(notice).toContainText('Start on an artboard.');
  const [said, over] = [
    await notice.boundingBox(),
    await page.locator('.dc-first-version').boundingBox(),
  ];
  expect(said!.y + said!.height).toBeLessThanOrEqual(over!.y);
});

test('the field for what it is for keeps its height at the first letter', async ({
  engine,
  page,
}) => {
  await page.goto(await open(engine, 'open_design', 'designs/oars'));
  const brief = page.getByRole('textbox', { name: 'What this design is for' });
  const height = async () => (await brief.boundingBox())!.height;
  const before = await height();
  await brief.fill('O');
  expect(await height()).toBe(before);
  await brief.fill('One\ntwo\nthree\nfour');
  expect(await height()).toBeGreaterThan(before);
});

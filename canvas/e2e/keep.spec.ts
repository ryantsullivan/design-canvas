// Nothing a person made goes away by itself, on the real engine: typed words, undo, and what Claude changed.
import type { Page } from '@playwright/test';
import { expect } from '@playwright/test';
import { DESIGN, test, type Engine } from './engine';
import { claudeMenu } from './bar';

const words = (page: Page) =>
  page.frameLocator('iframe[title="Launch poster"]').locator('[contenteditable]');
const open = async (engine: Engine, name: string, path: string) =>
  /http:\/\/[^\s"\\)]+/.exec(await engine.call(name, { path }))![0];

/** Cuts the page off from the engine, as when Claude Code is closed, and lets it back. */
async function line(page: Page) {
  let away = false;
  const cuts = new Set<() => void>();
  await page.routeWebSocket(/.*/, (ws) => {
    if (away) return void ws.close();
    ws.connectToServer();
    cuts.add(() => void ws.close());
  });
  await page.route('**/api/**', (route) => (away ? route.abort() : route.continue()));
  return {
    cut() {
      away = true;
      for (const cut of cuts) cut();
      cuts.clear();
    },
    mend: () => (away = false),
  };
}

async function writeText(page: Page) {
  await expect(page.frameLocator('iframe[title="Launch poster"]').locator('h1')).toBeVisible();
  await page.keyboard.press('t');
  const box = (await page.locator('iframe[title="Launch poster"]').boundingBox())!;
  await page.mouse.click(box.x + box.width / 2, box.y + box.height * 0.8);
  await expect(words(page)).toBeFocused();
}
/** The artboard's code, with every run of spaces and new lines as one space. */
const code = (engine: Engine) => engine.read(`${DESIGN}/artboards/poster.tsx`).replace(/\s+/g, ' ');

/** The artboard heard the last key, and its word of that is with the page. Nobody leaves sooner. */
const arrived = async (page: Page) => {
  await words(page).evaluate(() => new Promise((heard) => setTimeout(heard)));
  await page.evaluate(() => new Promise((heard) => setTimeout(heard)));
};

test('words on an artboard are saved while they are typed', async ({ engine, page }) => {
  await page.goto(engine.url);
  await writeText(page);
  await page.keyboard.type('See you');
  await expect.poll(() => code(engine)).toContain('> See you </p>');
  await page.keyboard.type(' there');
  await expect(page.getByText('Saving', { exact: true })).toBeVisible();
  await expect(page.getByText('Saved', { exact: true })).toBeVisible();
  await expect.poll(() => code(engine)).toContain('> See you there </p>');
  await expect(words(page)).toBeFocused();
  await page.reload();
  await expect(
    page.frameLocator('iframe[title="Launch poster"]').getByText('See you there'),
  ).toBeVisible();
});

for (const after of [0, 250, 420])
  test(`words typed ${after} ms before the page is left are kept`, async ({ engine, page }) => {
    await page.goto(engine.url);
    await writeText(page);
    await page.keyboard.type('See you');
    await expect.poll(() => code(engine)).toContain('> See you </p>');
    await page.keyboard.type(' there');
    // The letters are pressed faster than anyone can, and the page hears of them from the artboard's
    // frame, which is a process of its own. What it has heard by the time it is left is what counts.
    await words(page).evaluate(() => new Promise((heard) => setTimeout(heard)));
    await page.evaluate(() => new Promise((heard) => setTimeout(heard)));
    // The moment it is left is what this tries.
    await page.waitForTimeout(after);
    await page.reload();
    const poster = page.frameLocator('iframe[title="Launch poster"]');
    await expect(poster.getByText('See you there', { exact: true })).toBeVisible();
    await expect.poll(() => code(engine)).toContain('> See you there </p>');
  });

test('so are words for a text that the artboard did not draw yet', async ({ engine, page }) => {
  await page.goto(engine.url);
  await expect(page.frameLocator('iframe[title="Launch poster"]').locator('h1')).toBeVisible();
  await page.evaluate(() => {
    const post = MessagePort.prototype.postMessage;
    MessagePort.prototype.postMessage = function (this: MessagePort, ...said: [never]) {
      if ((said[0] as { type?: string } | null)?.type !== 'load') post.apply(this, said);
    };
  });
  await page.keyboard.press('t');
  const box = (await page.locator('iframe[title="Launch poster"]').boundingBox())!;
  await page.mouse.click(box.x + box.width / 2, box.y + box.height * 0.8);
  await page.keyboard.type('See you', { delay: 60 });
  await expect.poll(() => code(engine)).toContain('> Text </p>');
  await page.keyboard.type(' there', { delay: 60 });
  page.on('dialog', (dialog) => void dialog.accept());
  await page.reload();
  await expect.poll(() => code(engine)).toContain('> See you there </p>');
});

test('so are words on a large artboard', async ({ engine, page }) => {
  // Its code is more than a browser sends for a page that closes.
  const poster = `${DESIGN}/artboards/poster.tsx`;
  engine.put(poster, `${engine.read(poster)}\n// ${'x'.repeat(80_000)}\n`);
  await page.goto(engine.url);
  await writeText(page);
  await page.keyboard.type('See you');
  await expect.poll(() => code(engine)).toContain('> See you </p>');
  await page.keyboard.type(' there');
  await page.waitForTimeout(250);
  await page.reload();
  await expect.poll(() => code(engine)).toContain('> See you there </p>');
});

test('words typed just before a link is followed are kept', async ({ engine, page }) => {
  await page.goto(engine.url);
  await writeText(page);
  await page.keyboard.type('See you there');
  await page.getByRole('link', { name: 'All files' }).click();
  await expect.poll(() => code(engine)).toContain('> See you there </p>');
});

test('lines typed just before the page is left are kept as lines', async ({ engine, page }) => {
  await page.goto(engine.url);
  await writeText(page);
  await page.keyboard.type('See you');
  await expect.poll(() => code(engine)).toContain('> See you </p>');
  await page.keyboard.press('Enter');
  await page.keyboard.type('there');
  await arrived(page);
  await page.reload();
  await expect.poll(() => code(engine)).toMatch(/whiteSpace: ["']pre-line["'].*See you\\nthere/);
});

test('all that was typed undoes as one', async ({ engine, page }) => {
  await page.goto(engine.url);
  const before = code(engine);
  await writeText(page);
  await page.keyboard.type('One');
  await expect.poll(() => code(engine)).toContain('> One </p>');
  await page.waitForTimeout(1100);
  await page.keyboard.type(' two');
  await expect.poll(() => code(engine)).toContain('> One two </p>');
  await page.keyboard.press('Escape');
  await page.keyboard.press('ControlOrMeta+z');
  await expect.poll(() => code(engine)).toBe(before);
});

test('words typed while the canvas is away are written once it is back', async ({
  engine,
  page,
}) => {
  const engineLine = await line(page);
  await page.goto(engine.url);
  await writeText(page);
  await page.keyboard.type('Before');
  engineLine.cut();
  await expect(page.getByText('and is saved once it is back')).toBeVisible();
  await page.keyboard.type(' and after');
  await page.keyboard.press('Escape');
  await expect(
    page.frameLocator('iframe[title="Launch poster"]').getByText('Before and after'),
  ).toBeVisible();
  engineLine.mend();
  await expect.poll(() => code(engine), { timeout: 15000 }).toContain('> Before and after </p>');
  await expect(page.getByText('Nothing changed')).toHaveCount(0);
});

test('words of which some were saved stay on show while the canvas is away', async ({
  engine,
  page,
}) => {
  const engineLine = await line(page);
  await page.goto(engine.url);
  await writeText(page);
  await page.keyboard.type('Before');
  await expect.poll(() => code(engine)).toContain('> Before </p>');
  await expect(page.getByText('Saved', { exact: true })).toBeVisible();
  engineLine.cut();
  await expect(page.getByText('and is saved once it is back')).toBeVisible();
  await page.keyboard.type(' and after');
  await page.keyboard.press('Escape');
  await expect(words(page)).toHaveCount(0);
  const both = page.frameLocator('iframe[title="Launch poster"]').getByText('Before and after');
  await page.waitForTimeout(1000);
  await expect(both).toBeVisible();
  await page.keyboard.press('ArrowRight');
  await expect(page.getByText('because the canvas has stopped')).toBeVisible();
  engineLine.mend();
  await expect.poll(() => code(engine), { timeout: 15000 }).toContain('> Before and after </p>');
  await expect(both).toBeVisible();
});

test('so are words on a board', async ({ engine, page }) => {
  const engineLine = await line(page);
  await page.goto(await open(engine, 'open_board', 'boards/words'));
  await expect(page.getByText('0 items')).toBeVisible();
  const box = (await page.locator('#dz-stage').boundingBox())!;
  await page.mouse.dblclick(box.x + 80, box.y + 80);
  await page.keyboard.type('Before');
  await expect.poll(() => engine.read('boards/words/board.jsonl')).toContain('"text":"Before"');
  engineLine.cut();
  await expect(page.getByText('and is saved once it is back')).toBeVisible();
  await page.keyboard.type(' and after');
  await expect(page.getByRole('textbox').first()).toHaveValue('Before and after');
  engineLine.mend();
  await expect
    .poll(() => engine.read('boards/words/board.jsonl'), { timeout: 15000 })
    .toContain('"text":"Before and after"');
});

test('bold words pasted while the canvas is away are bold once it is back', async ({
  engine,
  page,
}) => {
  const engineLine = await line(page);
  await page.goto(await open(engine, 'open_board', 'boards/bold'));
  await expect(page.getByText('0 items')).toBeVisible();
  const box = (await page.locator('#dz-stage').boundingBox())!;
  await page.mouse.dblclick(box.x + 80, box.y + 80);
  await page.keyboard.type('At ');
  await expect.poll(() => engine.read('boards/bold/board.jsonl')).toContain('"text":"At');
  engineLine.cut();
  await expect(page.getByText('and is saved once it is back')).toBeVisible();
  await page
    .getByRole('textbox')
    .first()
    .evaluate((field) => {
      const data = new DataTransfer();
      data.setData('text/plain', 'ten sharp');
      data.setData('text/html', '<b>ten</b> sharp');
      const more = { clipboardData: data, bubbles: true, cancelable: true };
      field.dispatchEvent(new ClipboardEvent('paste', more));
    });
  await page.keyboard.type(' then');
  engineLine.mend();
  const file = () => engine.read('boards/bold/board.jsonl');
  await expect.poll(file, { timeout: 15000 }).toContain('"text":"At ten sharp then"');
  await expect.poll(file).toContain('"boldWords":[{"words":"ten"}]');
  await expect(page.getByText('These words were changed meanwhile')).toHaveCount(0);
});

test('undo is still there after a quiet while', async ({ engine, page }) => {
  await page.clock.install();
  let lines = 0;
  page.on('websocket', () => lines++);
  await page.goto(await open(engine, 'open_board', 'boards/quiet'));
  await expect(page.getByText('0 items')).toBeVisible();
  const box = (await page.locator('#dz-stage').boundingBox())!;
  await page.mouse.dblclick(box.x + 80, box.y + 80);
  await page.keyboard.type('Mine');
  await page.keyboard.press('Escape');
  await expect(page.getByText('1 item', { exact: true })).toBeVisible();
  for (let s = 0; s < 80; s += 5) {
    await page.clock.runFor(5000);
    // The engine answers in its own time.
    await new Promise((done) => setTimeout(done, 60));
  }
  expect(lines).toBe(1);
  await page.keyboard.press('ControlOrMeta+z');
  await expect(page.getByText('0 items')).toBeVisible();
});

test('Claude’s last request is undone apart from what the person did', async ({ engine, page }) => {
  await page.goto(await open(engine, 'open_board', 'boards/both'));
  await expect(page.getByText('0 items')).toBeVisible();
  await expect(page.getByText('Saved', { exact: true })).toBeVisible();
  // Claude has changed nothing here yet, so there is nothing to choose.
  const edits = claudeMenu(page);
  const undo = page.getByRole('menuitem', { name: 'Undo the AI’s last change' });
  const redo = page.getByRole('menuitem', { name: 'Redo the AI’s last change' });
  await edits.click();
  await expect(undo).toHaveAttribute('aria-disabled', 'true');
  await expect(redo).toHaveAttribute('aria-disabled', 'true');
  await page.keyboard.press('Escape');
  const box = (await page.locator('#dz-stage').boundingBox())!;
  await page.mouse.dblclick(box.x + 80, box.y + 80);
  await page.keyboard.type('Mine');
  await page.keyboard.press('Escape');
  await expect(page.getByText('1 item', { exact: true })).toBeVisible();
  const items = [
    { type: 'note', text: 'One' },
    { type: 'note', text: 'Two' },
  ];
  await engine.call('add_items', { path: 'boards/both', items });
  await expect(page.getByText('3 items')).toBeVisible();
  await page.keyboard.press('Alt+z');
  await expect(page.getByText('1 item', { exact: true })).toBeVisible();
  await edits.click();
  await expect(undo).toHaveAttribute('aria-disabled', 'true');
  await redo.click();
  await expect(page.getByText('3 items')).toBeVisible();
  await edits.click();
  await expect(redo).toHaveAttribute('aria-disabled', 'true');
  await expect(undo).not.toHaveAttribute('aria-disabled', 'true');
});

/** Keep the page busy for a while, so an artboard still has the keyboard when the next key comes. */
const busy = (page: Page) =>
  page.evaluate(() => {
    setTimeout(() => {
      const until = performance.now() + 500;
      while (performance.now() < until);
    });
  });

test('a key pressed right after the words are done reaches the canvas', async ({
  engine,
  page,
}) => {
  await page.goto(engine.url);
  const before = code(engine);
  await writeText(page);
  await page.keyboard.type('One');
  await expect.poll(() => code(engine)).toContain('> One </p>');
  await expect(page.getByText('Saved', { exact: true })).toBeVisible();
  await busy(page);
  await page.keyboard.press('Escape');
  await page.keyboard.press('ControlOrMeta+z');
  await expect.poll(() => code(engine)).toBe(before);
});

test('the space bar tapped right after the words are done is let go too', async ({
  engine,
  page,
}) => {
  await page.goto(engine.url);
  await writeText(page);
  await page.keyboard.type('One');
  await expect(page.getByText('Saved', { exact: true })).toBeVisible();
  await page.evaluate(() => {
    const seen: string[] = [];
    Object.assign(window, { seen });
    for (const type of ['keydown', 'keyup'] as const)
      addEventListener(type, (e) => e.key === ' ' && seen.push(type), true);
  });
  await busy(page);
  await page.keyboard.press('Escape');
  await page.keyboard.press(' ');
  const seen = () => page.evaluate(() => (window as unknown as { seen: string[] }).seen);
  await expect.poll(seen).toEqual(['keydown', 'keyup']);
});

test('the space bar let go before its press has come from the artboard does not stay down', async ({
  engine,
  page,
}) => {
  await page.addInitScript(() => {
    if (parent === window) return;
    // The artboard's word of the press takes its time, and what it says after that comes after it.
    const post = MessagePort.prototype.postMessage;
    let late = false;
    MessagePort.prototype.postMessage = function (this: MessagePort, ...said: [never]) {
      late ||= (said[0] as { press?: string } | null)?.press === 'keydown';
      if (late) setTimeout(() => post.apply(this, said), 600);
      else post.apply(this, said);
    };
  });
  await page.goto(engine.url);
  await writeText(page);
  await page.keyboard.type('One');
  await expect(page.getByText('Saved', { exact: true })).toBeVisible();
  await page.evaluate(() => {
    const seen: string[] = [];
    Object.assign(window, { seen });
    for (const type of ['keydown', 'keyup'] as const)
      addEventListener(type, (e) => e.key === ' ' && seen.push(type));
    setTimeout(() => {
      const until = Date.now() + 500;
      while (Date.now() < until);
    });
    // However long this takes, the page still waits for the keys of the artboard.
    const now = performance.now();
    performance.now = () => now;
  });
  await page.keyboard.press('Escape');
  await page.keyboard.down(' ');
  await page.waitForFunction(() => document.activeElement?.tagName !== 'IFRAME');
  await page.keyboard.up(' ');
  const seen = () => page.evaluate(() => (window as unknown as { seen: string[] }).seen);
  await expect.poll(seen).toEqual(['keydown', 'keyup']);
});

test('a press on words that are not open yet leaves them open, with every key after it', async ({
  engine,
  page,
}) => {
  await page.addInitScript(() => {
    if (parent !== window) return;
    // What the page says to the artboards takes its time.
    const post = MessagePort.prototype.postMessage;
    MessagePort.prototype.postMessage = function (this: MessagePort, ...said: [never]) {
      setTimeout(() => post.apply(this, said), 400);
    };
  });
  await page.goto(engine.url);
  await writeText(page);
  await page.keyboard.type('One');
  await expect(words(page)).toHaveText('One');
  const box = (await words(page).boundingBox())!;
  await page.keyboard.press('Escape');
  await expect(words(page)).toHaveCount(0);
  await expect(page.getByText('Saved', { exact: true })).toBeVisible();
  const [x, y] = [box.x + box.width / 2, box.y + box.height / 2];
  await page.mouse.dblclick(x, y);
  await page.mouse.click(x, y);
  await page.keyboard.press('Control+a');
  await page.keyboard.type('Two');
  await expect(words(page)).toHaveText('Two');
  await page.keyboard.press('Escape');
  await expect(words(page)).toHaveCount(0);
});

test('Ctrl+Z goes on past the words that are being typed', async ({ engine, page }) => {
  await page.goto(engine.url);
  await writeText(page);
  await page.keyboard.type('One');
  await page.keyboard.press('Escape');
  await expect.poll(() => code(engine)).toContain('> One </p>');
  const frame = page.frameLocator('iframe[title="Launch poster"]');
  const box = (await frame.locator('h1').boundingBox())!;
  await page.mouse.dblclick(box.x + 40, box.y + box.height / 2);
  await expect(words(page)).toBeFocused();
  await page.keyboard.press('End');
  await page.keyboard.type(' now');
  await expect.poll(() => code(engine)).toContain('sorted now');
  await page.keyboard.press('Control+z');
  await expect.poll(() => code(engine)).not.toContain('sorted now');
  await page.keyboard.press('Control+z');
  await expect(words(page)).toHaveCount(0);
  await expect.poll(() => code(engine)).not.toContain('> One </p>');
  // One time too many loses nothing.
  await page.keyboard.press('Control+Shift+z');
  await expect.poll(() => code(engine)).toContain('> One </p>');
  await page.keyboard.press('Control+Shift+z');
  await expect.poll(() => code(engine)).toContain('sorted now');
});

test("keys that an artboard's own code presses stay in it", async ({ engine, page }) => {
  await page.goto(engine.url);
  await writeText(page);
  await page.keyboard.type('One');
  await expect.poll(() => code(engine)).toContain('> One </p>');
  for (const frame of page.frames().slice(1))
    await frame.evaluate(() => {
      const at = document.activeElement ?? document.body;
      for (const key of ['Enter', 'Delete'])
        at.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }));
    });
  // The words are still being typed.
  await page.keyboard.type(' two');
  await expect.poll(() => code(engine)).toContain('> One two </p>');
});

test('a new text and its words undo as one, and one without words goes', async ({
  engine,
  page,
}) => {
  await page.goto(engine.url);
  const before = code(engine);
  await writeText(page);
  await page.keyboard.type('See you');
  await page.keyboard.press('Escape');
  await expect.poll(() => code(engine)).toContain('> See you </p>');
  await page.keyboard.press('Control+z');
  await expect.poll(() => code(engine)).toBe(before);
  await writeText(page);
  await expect.poll(() => code(engine)).toContain('> Text </p>');
  await page.keyboard.press('Escape');
  await expect.poll(() => code(engine)).toBe(before);
  // Also when its words were taken out again.
  await writeText(page);
  await page.keyboard.press('Delete');
  await page.keyboard.press('Escape');
  await expect.poll(() => code(engine)).toBe(before);
});

/** Opens the headline of the poster to type at the end of it. */
async function writeHeadline(page: Page) {
  await page.getByRole('treeitem', { name: 'Launch poster' }).click();
  await page.keyboard.press('ArrowRight');
  await page.getByRole('treeitem', { name: 'Heading 1' }).click();
  await page.keyboard.press('Enter');
  await expect(words(page)).toBeFocused();
  await page.keyboard.press('Control+End');
}
const headline = (engine: Engine) => /<h1[^]*?> (.*?) <\/h1>/.exec(code(engine))![1];

test('two pages that type in the same words keep what both typed', async ({
  browser,
  engine,
  page,
}) => {
  await page.goto(engine.url);
  await writeHeadline(page);
  const was = headline(engine);
  await page.keyboard.type(' for you');
  await expect.poll(() => headline(engine)).toBe(`${was} for you`);
  const other = await browser.newPage();
  await other.goto(engine.url);
  await writeHeadline(other);
  await other.keyboard.type(' and me');
  await expect.poll(() => headline(engine)).toBe(`${was} for you and me`);
  await page.keyboard.type(' today');
  await expect.poll(() => headline(engine)).toBe(`${was} for you and me today`);
  await page.keyboard.press('Escape');
  await other.keyboard.type(' too');
  await other.keyboard.press('Escape');
  await expect.poll(() => headline(engine)).toBe(`${was} for you and me today too`);
  await expect(page.frameLocator('iframe[title="Launch poster"]').locator('h1')).toHaveText(
    `${was} for you and me today too`,
  );
  await expect(other.locator('.dz-notice')).toHaveCount(0);
  await other.close();
});

test('undo takes back a person’s own words when somebody else wrote in the same text since', async ({
  engine,
  page,
}) => {
  await page.goto(engine.url);
  await writeHeadline(page);
  const was = headline(engine);
  await page.keyboard.type(' for you');
  await page.keyboard.press('Escape');
  await expect.poll(() => headline(engine)).toBe(`${was} for you`);
  await engine.call('propose_edit', {
    artboard: 'poster',
    mode: 'direct',
    find: `${was} for you`,
    replace: `News: ${was} for you`,
  });
  await expect(page.getByRole('treeitem', { name: `News: ${was} for you` })).toBeVisible();
  await page.keyboard.press('Control+z');
  await expect.poll(() => headline(engine)).toBe(`News: ${was}`);
  await page.keyboard.press('Control+Shift+z');
  await expect.poll(() => headline(engine)).toBe(`News: ${was} for you`);
  await expect(page.locator('.dz-notice')).toHaveCount(0);
});

test('so it does on a note', async ({ browser, engine, page }) => {
  const url = await open(engine, 'open_board', 'boards/both');
  const file = () => engine.read('boards/both/board.jsonl');
  await page.goto(url);
  await expect(page.getByText('0 items')).toBeVisible();
  const box = (await page.locator('#dz-stage').boundingBox())!;
  const at = [box.x + 300, box.y + 250] as const;
  await page.mouse.dblclick(...at);
  await page.keyboard.type('Bring tea');
  await page.keyboard.press('Escape');
  await expect.poll(file).toContain('"text":"Bring tea"');
  await page.keyboard.press('Enter');
  await page.keyboard.press('Control+End');
  await page.keyboard.type(' and enough cake for all of the people who come along');
  await page.keyboard.press('Escape');
  await expect.poll(file).toContain('who come along"');
  const id = /"id":"([^"]+)"/.exec(file())![1]!;
  const other = await browser.newPage();
  await other.goto(url);
  await expect(other.getByText('1 item')).toBeVisible();
  await other.locator('#dz-stage').focus();
  await other.keyboard.press('Control+a');
  await other.keyboard.press('Enter');
  await other.keyboard.press('Control+Home');
  await other.keyboard.type('Please ');
  await other.keyboard.press('Escape');
  await expect.poll(file).toContain('"text":"Please Bring tea and');
  await page.keyboard.press('Control+z');
  await expect.poll(file).toContain('"text":"Please Bring tea"');
  expect(file()).toContain(id);
  await other.close();
});

for (const more of ['', ' two'])
  test(`words that Claude writes over stay the person's${more && ', who types on'}, and undo has the others`, async ({
    engine,
    page,
  }) => {
    await page.goto(engine.url);
    await writeHeadline(page);
    const was = headline(engine);
    await page.keyboard.type(' one');
    await expect.poll(() => headline(engine)).toBe(`${was} one`);
    await engine.call('propose_edit', {
      artboard: 'poster',
      mode: 'direct',
      find: `${was} one`,
      replace: 'From Claude',
    });
    // The page has it too, though it holds it back while the words are open.
    await expect(page.getByRole('treeitem', { name: 'From Claude' })).toBeVisible();
    if (more) await page.keyboard.type(more);
    await page.keyboard.press('Escape');
    await expect(page.locator('.dz-notice')).toContainText('Yours are there now.');
    await expect.poll(() => headline(engine)).toBe(`${was} one${more}`);
    await page.locator('.dz-notice').getByRole('button', { name: 'Undo' }).click();
    await expect.poll(() => headline(engine)).toBe('From Claude');
  });

test('one word gets a look of its own, by keys and from the bar over it', async ({
  engine,
  page,
}) => {
  await page.goto(engine.url);
  await writeHeadline(page);
  const was = headline(engine);
  const last = was!.split(' ').at(-1)!;
  const span = page.frameLocator('iframe[title="Launch poster"]').locator('h1 span');
  await page.keyboard.press('Control+Shift+ArrowLeft');
  const bar = page.getByRole('toolbar', { name: 'Marked words' });
  await expect(bar).toBeVisible();
  await page.keyboard.press('Control+i');
  await expect.poll(() => code(engine)).toMatch(/<span[^>]*fontStyle: ['"]italic['"]/);
  await expect(span).toHaveText(last);
  await expect(span).toHaveCSS('font-style', 'italic');
  // The words are still open and the word still marked, so the same keys work on it.
  await expect(bar.getByRole('button', { name: 'Italic' })).toHaveAttribute('aria-pressed', 'true');
  await page.keyboard.press('Control+u');
  await expect(span).toHaveCSS('text-decoration-line', 'underline');
  await expect(words(page)).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(bar).toHaveCount(0);
  await expect.poll(() => code(engine)).toMatch(/fontStyle: ['"]italic['"], textDecoration/);
  // All that was done while the words were open is one step to undo.
  await page.keyboard.press('Control+z');
  await expect(span).toHaveCount(0);
  await expect.poll(() => headline(engine)).toBe(was);

  await writeHeadline(page);
  await page.keyboard.press('Control+Shift+ArrowLeft');
  await bar.getByRole('button', { name: 'Underlined' }).click();
  await expect(span).toHaveText(last);
  await expect(span).toHaveCSS('text-decoration-line', 'underline');
  await expect(words(page)).toBeFocused();
  await expect(page.locator('.dz-notice')).toHaveCount(0);
});

/** Paste what a web page puts in the clipboard. */
async function pasteFromPage(page: Page) {
  await page.evaluate(() => {
    const html =
      '<meta charset="utf-8"><b style="font-weight: normal"><p style="color: red">Open <strong>every</strong> ' +
      '<i>single</i> day, see <a href="https://fair.example/plan" onclick="boom()">the plan</a>' +
      '<a href="javascript:boom()">.</a></p></b>';
    const blob = (text: string, type: string) => new Blob([text], { type });
    return navigator.clipboard.write([
      new ClipboardItem({
        'text/plain': blob('Open every single day, see the plan.', 'text/plain'),
        'text/html': blob(html, 'text/html'),
      }),
    ]);
  });
  await page.keyboard.press('Control+v');
}

test('words from a web page keep what is bold, in italics or a link', async ({
  context,
  engine,
  page,
}) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  await page.goto(engine.url);
  await page.getByRole('treeitem', { name: 'Launch poster' }).click();
  await pasteFromPage(page);
  const p = page.frameLocator('iframe[title="Launch poster"]').locator('p').last();
  await expect(p).toHaveText('Open every single day, see the plan.');
  await expect(p.locator('strong')).toHaveText('every');
  await expect(p.locator('em')).toHaveText('single');
  await expect(p.locator('a')).toHaveText('the plan');
  await expect(p.locator('a')).toHaveAttribute('href', 'https://fair.example/plan');
  // With the look of the kit, so there is nothing to say against it.
  await expect(p.locator('a')).toHaveClass(/k-link/);
  await expect.poll(() => code(engine)).toMatch(/import \{[^}]*\bLink\b[^}]*\} from ['"]@kit['"]/);
  expect(code(engine)).not.toMatch(/boom|red/);
  await page.keyboard.press('Control+z');
  await expect(p).not.toHaveText(/Open every/);
});

test('so do words that are pasted into others', async ({ context, engine, page }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  await page.goto(engine.url);
  await writeText(page);
  await page.keyboard.type('Fair: ');
  await pasteFromPage(page);
  await page.keyboard.type(' Bye');
  await page.keyboard.press('Escape');
  const p = page.frameLocator('iframe[title="Launch poster"]').locator('p').last();
  await expect(p).toHaveText('Fair: Open every single day, see the plan. Bye');
  await expect
    .poll(() => code(engine))
    .toMatch(/<span style=\{\{ fontWeight: [^}]+ \}\}>every<\/span>/);
  expect(code(engine)).toMatch(/fontStyle: ['"]italic['"][^>]+>single</);
  expect(code(engine)).toMatch(/<Link href="https:\/\/fair.example\/plan">the plan<\/Link>/);
  expect(code(engine)).not.toMatch(/boom|underline/);
});

test('a link that is pasted over part of another one is not put into it', async ({
  context,
  engine,
  page,
}) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  await page.goto(engine.url);
  await writeText(page);
  await pasteFromPage(page);
  await page.keyboard.type(' Bye');
  // Marked from the end back into the link.
  for (let i = 0; i < 7; i++) await page.keyboard.press('Shift+ArrowLeft');
  await pasteFromPage(page);
  await page.keyboard.press('Escape');
  const p = page.frameLocator('iframe[title="Launch poster"]').locator('p').last();
  await expect(p).toHaveText(
    'Open every single day, see the plOpen every single day, see the plan.',
  );
  await expect.poll(() => code(engine)).toMatch(/the pl/);
  expect(code(engine)).not.toMatch(/<Link [^>]*>(?:(?!<\/Link>)[^])*<Link /);
});

test('typing goes on after a word is made bold, in the look it is in', async ({ engine, page }) => {
  await page.goto(engine.url);
  await writeText(page);
  await page.keyboard.type('Open ');
  await page.keyboard.press('Control+b');
  await page.keyboard.type('every');
  await page.keyboard.press('Control+b');
  await page.keyboard.type(' day');
  const p = page.frameLocator('iframe[title="Launch poster"]').locator('p').last();
  await expect(p).toHaveText('Open every day');
  await page.keyboard.press('Escape');
  await expect(p.locator('span')).toHaveText('every');
  await expect(p.locator('span')).toHaveCSS('font-weight', /^[67]00$/);
  await expect
    .poll(() => code(engine))
    .toMatch(/Open <span style=\{\{ fontWeight: [^}]+ \}\}>every<\/span> day/);

  // Opened again it is one text, from its start to its end.
  await page.keyboard.press('Enter');
  await expect(words(page)).toBeFocused();
  await page.keyboard.press('End');
  await page.keyboard.type(' in May');
  await page.keyboard.press('Home');
  await page.keyboard.press('Control+ArrowRight');
  await page.keyboard.press('Control+ArrowRight');
  await page.keyboard.type('one');
  await page.keyboard.press('Escape');
  await expect(p).toHaveText('Open everyone day in May');
  await expect(p.locator('span')).toHaveText('everyone');
  await expect.poll(() => code(engine)).toMatch(/Open <span[^>]+>everyone<\/span> day in May/);

  // And all of it can be written over.
  await page.keyboard.press('Enter');
  await page.keyboard.press('Control+a');
  await page.keyboard.type('Closed');
  await page.keyboard.press('Escape');
  await expect(p).toHaveText('Closed');
  await expect.poll(() => code(engine)).not.toContain('everyone');
});

test('a text with a bold word that is emptied gets back all it was', async ({ engine, page }) => {
  await page.goto(engine.url);
  await writeText(page);
  await page.keyboard.type('Bring a cup');
  await page.keyboard.press('Control+Shift+ArrowLeft');
  await page.keyboard.press('Control+b');
  await page.keyboard.press('Escape');
  await expect.poll(() => code(engine)).toMatch(/Bring a <span[^>]+>cup<\/span>/);
  await page.keyboard.press('Enter');
  await expect(words(page)).toBeFocused();
  await page.keyboard.press('Control+a');
  await page.keyboard.press('Delete');
  await page.keyboard.press('Escape');
  await expect(page.getByText('The words were kept.')).toBeVisible();
  await page.waitForTimeout(500);
  expect(code(engine)).toMatch(/Bring a <span[^>]+>cup<\/span>/);

  // What is typed at once, before the words have the keyboard, takes their place.
  await page.keyboard.press('Enter');
  await page.keyboard.type('Closed');
  await page.keyboard.press('Escape');
  await expect.poll(() => code(engine)).toContain('Closed');
  expect(code(engine)).not.toContain('Bring');
});

test('a text whose words all have a look of their own is one text still', async ({
  engine,
  page,
}) => {
  await page.goto(engine.url);
  await writeText(page);
  await page.keyboard.press('Control+b');
  await page.keyboard.type('Open');
  await page.keyboard.press('Control+b');
  await page.keyboard.type(' ');
  await page.keyboard.press('Control+i');
  await page.keyboard.type('late');
  await page.keyboard.press('Escape');
  await expect.poll(() => code(engine)).toMatch(/>Open<\/span>.*<span[^>]+>late<\/span>/s);
  await page.keyboard.press('Enter');
  await expect(words(page)).toHaveText('Open late');
  await page.keyboard.press('End');
  await page.keyboard.type(' again');
  await page.keyboard.press('Escape');
  await expect.poll(() => code(engine)).toMatch(/>Open<\/span>.*<span[^>]+>late again<\/span>/s);
});

test('words are kept when the page closes, also where code says how some look', async ({
  engine,
  page,
}) => {
  const read = await engine.call('read_design', { artboard: 'poster' });
  const based_on = /\\"version\\": ?\\"(\w+)\\"/.exec(read)?.[1];
  const source = `const accent = { color: 'teal' };
export default function Poster() {
  return (
    <div style={{ padding: 40, height: '100%' }}>
      <p style={{ margin: 0, fontSize: 40 }}>
        One <span style={accent}>two</span>
      </p>
    </div>
  );
}
`;
  await engine.call('write_artboard', { artboard: 'poster', source, based_on });
  await page.goto(engine.url);
  const p = page.frameLocator('iframe[title="Launch poster"]').locator('p');
  await expect(p).toHaveText('One two');
  const frame = (await page.locator('iframe[title="Launch poster"]').boundingBox())!;
  const at = await p.evaluate((el) => {
    const { left, top, height } = el.getBoundingClientRect();
    return [(left + 20) / innerWidth, (top + height / 2) / innerHeight] as const;
  });
  await page.mouse.dblclick(frame.x + at[0] * frame.width, frame.y + at[1] * frame.height);
  await expect(words(page)).toBeFocused();
  await page.keyboard.press('End');
  await page.keyboard.press('Control+Shift+ArrowLeft');
  await page.keyboard.press('Control+i');
  await page.keyboard.press('End');
  await page.keyboard.type(' three');
  await arrived(page);
  await page.goto('about:blank');
  await expect.poll(() => code(engine)).toMatch(/One <span style=\{accent\}>two.*three/s);
});

test('a press on a bold word opens the text it stands in', async ({ engine, page }) => {
  await page.goto(engine.url);
  await writeText(page);
  await page.keyboard.type('Bring your own cup');
  await page.keyboard.press('Control+Shift+ArrowLeft');
  await page.keyboard.press('Control+b');
  await page.keyboard.press('Escape');
  const p = page.frameLocator('iframe[title="Launch poster"]').locator('p').last();
  await expect(p.locator('span')).toHaveText('cup');
  // Where it is on the page, which shows the artboard at another size.
  let inside: readonly [number, number] = [0, 0];
  await expect(async () => {
    inside = await p.locator('span').evaluate((el) => {
      const { x, y, width, height } = el.getBoundingClientRect();
      return [(x + width / 2) / innerWidth, (y + height / 2) / innerHeight] as const;
    });
    // One that was just drawn anew has no place any more.
    expect(inside[0]).toBeGreaterThan(0);
  }).toPass();
  const frame = (await page.locator('iframe[title="Launch poster"]').boundingBox())!;
  await page.keyboard.press('Escape');
  await page.mouse.dblclick(frame.x + inside[0] * frame.width, frame.y + inside[1] * frame.height);
  await expect(words(page)).toHaveText('Bring your own cup');
  await page.keyboard.press('Home');
  await page.keyboard.type('Please ');
  // Copied words keep the look they had.
  await page.keyboard.press('Control+a');
  await page.keyboard.press('Control+c');
  await page.keyboard.press('End');
  await page.keyboard.press('Control+b');
  await page.keyboard.type('. ');
  await page.keyboard.press('Control+v');
  await page.keyboard.press('Escape');
  await expect(p).toHaveText('Please Bring your own cup. Please Bring your own cup');
  await expect(p.locator('span')).toHaveText(['cup', 'cup']);
});

test('a bold word typed just before the page is left is kept', async ({ engine, page }) => {
  await page.goto(engine.url);
  await writeText(page);
  await page.keyboard.type('Open ');
  await page.keyboard.press('Control+b');
  await page.keyboard.type('late');
  await arrived(page);
  await page.goto('about:blank');
  await expect.poll(() => code(engine)).toMatch(/Open <span[^>]+fontWeight[^>]+>late<\/span>/);
});

test('all of the words are made bold as one, and not one by one', async ({ engine, page }) => {
  await page.goto(engine.url);
  await writeHeadline(page);
  await page.keyboard.press('Control+a');
  await page.keyboard.press('Control+b');
  const h1 = page.frameLocator('iframe[title="Launch poster"]').locator('h1');
  await page.keyboard.press('End');
  await page.keyboard.type(' now');
  await page.keyboard.press('Escape');
  await expect(h1).toHaveCSS('font-weight', '400');
  await expect(h1).toContainText('now');
  await expect(h1.locator('span')).toHaveCount(0);
});

test('a word that Claude makes bold stays so while a person writes on', async ({
  engine,
  page,
}) => {
  await page.goto(engine.url);
  await writeHeadline(page);
  const was = headline(engine)!;
  const [first] = was.split(' ');
  await engine.call('propose_edit', {
    artboard: 'poster',
    mode: 'direct',
    find: was,
    replace: `<em>${first}</em>${was.slice(first!.length)}`,
  });
  await expect.poll(() => code(engine)).toContain('<em>');
  await page.keyboard.type(' by noon');
  await page.keyboard.press('Escape');
  const h1 = page.frameLocator('iframe[title="Launch poster"]').locator('h1');
  await expect(h1).toHaveText(`${was} by noon`);
  await expect(h1.locator('em')).toHaveText(first!);
});

test('words typed just now can be bold in the middle of the others', async ({ engine, page }) => {
  await page.goto(engine.url);
  await writeHeadline(page);
  const was = headline(engine);
  await page.keyboard.type(' for you today');
  for (const _ of ' today') await page.keyboard.press('ArrowLeft');
  // With the space before it, which stays outside.
  await page.keyboard.press('Control+Shift+ArrowLeft');
  await page.keyboard.press('Shift+ArrowLeft');
  await page.keyboard.press('Control+i');
  await page.keyboard.press('Escape');
  const h1 = page.frameLocator('iframe[title="Launch poster"]').locator('h1');
  await expect(h1.locator('span')).toHaveText('you');
  await expect(h1).toHaveText(`${was} for you today`);
  await expect.poll(() => code(engine)).toMatch(/for\s*(\{['"] ['"]\}\s*)?<span/);
});

test('a text with one word in another weight says so, and can be made alike', async ({
  engine,
  page,
}) => {
  await page.goto(engine.url);
  await writeHeadline(page);
  const was = headline(engine);
  await page.keyboard.press('Home');
  await page.keyboard.press('Control+Shift+ArrowRight');
  await page.keyboard.press('Shift+ArrowLeft');
  await page.keyboard.press('Control+b');
  const h1 = page.frameLocator('iframe[title="Launch poster"]').locator('h1');
  await expect(h1.locator('span')).toHaveCSS('font-weight', '400');
  await page.keyboard.press('Escape');
  await expect(page.getByRole('treeitem', { name: was })).toHaveCount(1);
  await page.getByRole('treeitem', { name: was }).click();
  // On a slow computer a menu goes on closing while the next key is pressed.
  await page.addStyleTag({
    content:
      '@keyframes slow { to { opacity: 0.9 } } [role=menu][data-state=closed] { animation: slow 1s !important }',
  });
  const panel = page.getByRole('complementary', { name: 'Properties' });
  // The button for bold says so too, and makes all of it bold first.
  const bold = panel.getByRole('button', { name: 'Bold', exact: true });
  await expect(bold).toHaveAttribute('aria-pressed', 'mixed');
  await bold.click();
  await expect(bold).toHaveAttribute('aria-pressed', 'true');
  await expect(h1.locator('span')).toHaveCSS('font-weight', '600');
  await page.keyboard.press('Control+z');
  await panel.getByRole('button', { name: 'Weight: Mixed' }).click();
  await page.getByRole('menuitemradio', { name: /^Semi/ }).click();
  await expect(panel.getByRole('button', { name: /^Weight: Semi/ })).toBeVisible();
  await expect(h1).toHaveCSS('font-weight', '600');
  await expect(h1.locator('span')).toHaveCSS('font-weight', '600');
  // One step to undo.
  await page.keyboard.press('Control+z');
  await expect(h1.locator('span')).toHaveCSS('font-weight', '400');
  await expect(panel.getByRole('button', { name: 'Weight: Mixed' })).toBeVisible();
});

test('the letters, the line height and the letter spacing are in the panel', async ({
  engine,
  page,
}) => {
  await page.goto(engine.url);
  await page.getByRole('treeitem', { name: 'Launch poster' }).click();
  await page.keyboard.press('ArrowRight');
  await page.getByRole('treeitem', { name: 'Heading 1' }).click();
  const panel = page.getByRole('complementary', { name: 'Properties' });
  await expect(panel.getByRole('button', { name: 'Bold' })).toHaveAttribute('aria-pressed', 'true');
  await panel.getByRole('button', { name: 'Italic' }).click();
  await expect.poll(() => code(engine)).toMatch(/fontStyle: ['"]italic['"]/);
  await expect(panel.getByRole('button', { name: 'Italic' })).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  await panel.getByRole('button', { name: /^Spacing/ }).click();
  await page.getByRole('menuitemradio', { name: /^Wide/ }).click();
  await expect.poll(() => code(engine)).toContain('letterSpacing');
});

test('the underline comes off one word and stays on the others', async ({ engine, page }) => {
  await page.goto(engine.url);
  await writeHeadline(page);
  await page.keyboard.type(' for you');
  await page.keyboard.press('Escape');
  const h1 = page.frameLocator('iframe[title="Launch poster"]').locator('h1');
  await page.keyboard.press('Control+u');
  await expect(h1).toHaveCSS('text-decoration-line', 'underline');
  await page.keyboard.press('Enter');
  await expect(words(page)).toBeFocused();
  await page.keyboard.press('Control+End');
  await page.keyboard.press('Control+ArrowLeft');
  await page.keyboard.press('ArrowLeft');
  await page.keyboard.press('Control+Shift+ArrowLeft');
  await page.keyboard.press('Control+u');
  await page.keyboard.press('Escape');
  await expect(h1).toHaveCSS('text-decoration-line', 'none');
  await expect(h1.locator('span')).toHaveText(['Requests, sorted', 'you']);
  await expect(h1.locator('span').first()).toHaveCSS('text-decoration-line', 'underline');
  await expect(h1).toHaveText('Requests, sorted for you');
});

test('words open as soon as their artboard is drawn, with what was typed for them until then', async ({
  engine,
  page,
}) => {
  // Every artboard is slow to come.
  let come = () => {};
  const held = new Promise<void>((done) => (come = done));
  await page.route('**/api/design/frame*', async (route) => {
    await held;
    await route.continue();
  });
  await page.goto(engine.url);
  await page.getByRole('treeitem', { name: 'Launch poster' }).click();
  await page.keyboard.press('ArrowRight');
  await page.getByRole('treeitem', { name: 'Heading 1' }).click();
  await page.keyboard.press('Enter');
  await page.keyboard.type('Sorted by noon');
  come();
  await expect(words(page)).toHaveText('Sorted by noon');
  await expect(words(page)).toBeFocused();
  await page.keyboard.type(', every day');
  await page.keyboard.press('Escape');
  await expect.poll(() => headline(engine)).toBe('Sorted by noon, every day');
});

test('a word on its own line can be bold when the line before it ends in a space', async ({
  engine,
  page,
}) => {
  await page.goto(engine.url);
  await writeHeadline(page);
  await page.keyboard.type(' ');
  await page.keyboard.press('Enter');
  await page.keyboard.type('world today');
  await page.keyboard.press('Home');
  await page.keyboard.press('Control+Shift+ArrowRight');
  await page.keyboard.press('Control+i');
  const h1 = page.frameLocator('iframe[title="Launch poster"]').locator('h1');
  await expect(h1.locator('span')).toHaveText('world');
});

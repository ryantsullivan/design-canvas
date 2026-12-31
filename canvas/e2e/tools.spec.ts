// The tools in the dock: what they add to an artboard's code, and to the canvas.
import AxeBuilder from '@axe-core/playwright';
import type * as Y from 'yjs';
import { expect, test, type Canvas } from './canvas';

const dock = (canvas: Canvas) => canvas.page.getByRole('toolbar', { name: 'Tools' });
const notes = (canvas: Canvas) =>
  [...canvas.studio.doc.getMap('notes').values()].map(
    (v) => JSON.parse(String(v)) as Record<string, unknown>,
  );

/** The end of the headline of the poster, wherever the letters of this computer put it. */
async function atEnd(canvas: Canvas) {
  const { x, y, width, height } = await canvas
    .frame('Launch poster')
    .locator('h1')
    .evaluate((el) => {
      const range = document.createRange();
      range.selectNodeContents(el);
      return range.getBoundingClientRect().toJSON() as DOMRect;
    });
  return canvas.at('Launch poster', x + width - 1, y + height / 2);
}

test('words typed right after a text is placed are all in it', async ({ canvas, page }) => {
  // As on a slower computer.
  const slow = await page.context().newCDPSession(page);
  await slow.send('Emulation.setCPUThrottlingRate', { rate: 4 });
  await page.keyboard.press('t');
  await canvas.click('Launch poster', 60, 420);
  await page.keyboard.type('Call the desc');
  await page.keyboard.press('Backspace');
  await page.keyboard.type('k');
  await expect(canvas.frame('Launch poster').locator('[contenteditable]')).toBeFocused();
  await page.keyboard.type(' now');
  await page.keyboard.press('Escape');
  await canvas.writes('poster', '> Call the desk now </p>');
  await expect(dock(canvas).getByRole('button', { name: 'Select' })).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  await page.keyboard.press('Control+z');
  await page.keyboard.press('Control+z');
  await expect.poll(() => canvas.source('poster')).not.toContain('left: 60, top: 406');
});

test('lines typed before a text is open stay lines, and a press elsewhere keeps what was typed', async ({
  canvas,
  page,
}) => {
  const slow = await page.context().newCDPSession(page);
  await slow.send('Emulation.setCPUThrottlingRate', { rate: 4 });
  await page.keyboard.press('t');
  await canvas.click('Launch poster', 60, 420);
  await page.keyboard.type('One');
  await page.keyboard.press('Enter');
  await page.keyboard.type('Two');
  // As slow as that is, the text takes a while to be drawn.
  await expect(canvas.frame('Launch poster').locator('[contenteditable]')).toBeFocused({
    timeout: 15_000,
  });
  await page.keyboard.press('Escape');
  await canvas.writes('poster', /whiteSpace: 'pre-line'[^>]*> \{'One\\nTwo'\}/);

  // The person goes on at once, and the keys are the canvas's again.
  await page.keyboard.press('t');
  await canvas.click('Launch poster', 300, 420);
  await page.keyboard.type('Third');
  await canvas.click('Launch poster', 500, 40);
  await page.keyboard.press('r');
  await canvas.writes('poster', '> Third </p>');
  await expect(dock(canvas).getByRole('button', { name: 'Rectangle' })).toHaveAttribute(
    'aria-pressed',
    'true',
  );
});

test('words are kept while a new text is not drawn yet, however long that takes', async ({
  canvas,
  page,
}) => {
  await page.evaluate(() => {
    // The artboard hears late of its new version.
    const post = MessagePort.prototype.postMessage;
    MessagePort.prototype.postMessage = function (this: MessagePort, ...said: [never]) {
      if ((said[0] as { type?: string } | null)?.type === 'load')
        setTimeout(() => post.apply(this, said), 2500);
      else post.apply(this, said);
    };
  });
  await page.keyboard.press('t');
  await canvas.click('Launch poster', 60, 420);
  await page.keyboard.type('Every word of a long sentence', { delay: 100 });
  await expect(canvas.frame('Launch poster').locator('[contenteditable]')).toBeFocused();
  await page.keyboard.type(' stays');
  await page.keyboard.press('Escape');
  await canvas.writes('poster', /> Every word of a long sentence stays <\/p>/);
});

test('a press elsewhere while a new text is not drawn yet keeps its words, and the keys are the canvas again', async ({
  canvas,
  page,
}) => {
  await page.evaluate(() => {
    const post = MessagePort.prototype.postMessage;
    MessagePort.prototype.postMessage = function (this: MessagePort, ...said: [never]) {
      if ((said[0] as { type?: string } | null)?.type === 'load')
        setTimeout(() => post.apply(this, said), 1500);
      else post.apply(this, said);
    };
  });
  await page.keyboard.press('t');
  await canvas.click('Launch poster', 300, 420);
  await page.keyboard.type('Third');
  await page.waitForTimeout(400);
  await canvas.click('Launch poster', 500, 40);
  await page.keyboard.press('r');
  await canvas.writes('poster', '> Third </p>');
  await expect(dock(canvas).getByRole('button', { name: 'Rectangle' })).toHaveAttribute(
    'aria-pressed',
    'true',
  );
});

test('a letter that was taken back before the text was drawn stays away', async ({
  canvas,
  page,
}) => {
  await page.evaluate(() => {
    const post = MessagePort.prototype.postMessage;
    MessagePort.prototype.postMessage = function (this: MessagePort, ...said: [never]) {
      if ((said[0] as { type?: string } | null)?.type === 'load')
        setTimeout(() => post.apply(this, said), 2500);
      else post.apply(this, said);
    };
  });
  const before = canvas.source('poster');
  await page.keyboard.press('t');
  await canvas.click('Launch poster', 60, 420);
  await page.keyboard.type('q', { delay: 60 });
  await page.keyboard.press('Backspace');
  await page.keyboard.press('Escape');
  const waits = () =>
    page.evaluate(() => !dispatchEvent(new Event('beforeunload', { cancelable: true })));
  await expect.poll(waits).toBe(false);
  await page.keyboard.press('Control+z');
  await expect.poll(() => canvas.source('poster')).toBe(before);
  expect(canvas.source('poster')).not.toContain('q </p>');
});

test('a text that was left before it was in the code does not open after all', async ({
  canvas,
  page,
}) => {
  const before = canvas.source('poster');
  const text = async (typed: string[]) => {
    const drawn = page.waitForResponse('**/api/design/edit');
    await page.keyboard.press('t');
    await canvas.click('Launch poster', 60, 420);
    for (const key of [...typed, 'Escape']) await page.keyboard.press(key);
    return drawn;
  };
  const open = canvas.frame('Launch poster').locator('[contenteditable]');
  // The engine takes its time to work the change out.
  await page.route('**/api/design/edit', async (route) => {
    await new Promise((done) => setTimeout(done, 700));
    await route.continue();
  });

  // What is taken back at once stays away, and so does the text.
  await text(['q', 'Backspace']);
  await page.keyboard.press('Control+z');
  await page.waitForTimeout(2500);
  expect(canvas.source('poster')).toBe(before);
  await expect(open).toHaveCount(0);

  // Words are kept, and go with one step.
  await text(['q', 'r']);
  await canvas.writes('poster', '> qr </p>');
  await expect(open).toHaveCount(0);
  await page.keyboard.press('Control+z');
  await expect.poll(() => canvas.source('poster')).toBe(before);
});

for (const heard of ['artboard', 'page'])
  test(`Escape ends the words when the ${heard} hears it before they are open`, async ({
    canvas,
    page,
  }) => {
    await page.evaluate((heard) => {
      const post = MessagePort.prototype.postMessage;
      MessagePort.prototype.postMessage = function (this: MessagePort, ...said: [never]) {
        const type = (said[0] as { type?: string } | null)?.type;
        if (type !== 'retype') return post.apply(this, said);
        // The frame has the keyboard, and hears late which words are open.
        document.documentElement.dataset.asked = '';
        setTimeout(() => post.apply(this, said), 600);
        if (heard === 'page')
          setTimeout(() => post.call(this, { type: 'press', typed: 'Escape' }), 650);
      };
    }, heard);
    await canvas.label('Launch poster').click();
    await page.mouse.dblclick(...(await atEnd(canvas)));
    await page.locator('html[data-asked]').waitFor({ state: 'attached' });
    await page.keyboard.type('Now');
    if (heard === 'artboard') await page.keyboard.press('Escape');
    await canvas.writes('poster', '> Requests, sortedNow </h1>');
    await expect(canvas.frame('Launch poster').locator('[contenteditable]')).toHaveCount(0);
    // The page has the keyboard again.
    await page.keyboard.press('Control+z');
    await canvas.writes('poster', '> Requests, sorted </h1>');
  });

test('undo pressed before a change is in the code takes that change back', async ({
  canvas,
  page,
}) => {
  const before = canvas.source('poster');
  // The engine takes its time to work the change out.
  await page.route('**/api/design/edit', async (route) => {
    await new Promise((done) => setTimeout(done, 1000));
    await route.continue();
  });
  const drawn = page.waitForResponse('**/api/design/edit');
  await page.keyboard.press('r');
  await canvas.drag('Launch poster', [420, 60], [520, 160]);
  await page.keyboard.press('Control+z');
  await drawn;
  await expect(page.getByRole('button', { name: 'Redo' })).toBeEnabled();
  expect(canvas.source('poster')).toBe(before);

  // What is done meanwhile is the last thing, and goes first.
  const name = () => canvas.artboard('inbox')!.name;
  await page.keyboard.press('r');
  await canvas.drag('Launch poster', [420, 60], [520, 160]);
  await canvas.label('Inbox').click();
  await page.keyboard.press('Control+d');
  await expect(canvas.label('Inbox copy')).toBeVisible();
  await page.keyboard.press('Control+z');
  await expect(canvas.label('Inbox copy')).toHaveCount(0);
  expect(name()).toBe('Inbox');
  await expect.poll(() => canvas.source('poster')).not.toBe(before);
});

test('undo takes nothing back for a change that the code does not allow', async ({
  canvas,
  page,
}) => {
  await canvas.click('Launch poster', 100, 300);
  await page.keyboard.press('ArrowRight');
  await canvas.writes('poster', 'left: 49');
  await page.route('**/api/design/edit', async (route) => {
    await new Promise((done) => setTimeout(done, 500));
    await route.fulfill({ status: 409, json: { message: 'This cannot be changed here.' } });
  });
  await page.keyboard.press('Delete');
  await page.keyboard.press('Control+z');
  await expect(page.locator('.dz-notice')).toContainText('This cannot be changed here.');
  await page.waitForTimeout(300);
  expect(canvas.source('poster')).toContain('left: 49');
  await expect(page.locator('.dz-notice')).toContainText('This cannot be changed here.');
});

test('letters typed at once go before what is hard to count', async ({ canvas, page }) => {
  const text = canvas.studio.doc.getMap('sources').get('poster') as Y.Text;
  const old = 'Requests, sorted';
  const from = text.toString().indexOf(old);
  text.delete(from, old.length);
  text.insert(from, 'Hi team 👩‍👩‍👧 é');
  const heading = canvas.frame('Launch poster').locator('h1');
  await expect(heading).toContainText('team');
  const { x, y } = await heading.evaluate((el) => {
    const words = document.createTreeWalker(el, NodeFilter.SHOW_TEXT).nextNode()!;
    const range = document.createRange();
    range.setStart(words, 3);
    range.setEnd(words, 4);
    const { left, top, height } = range.getBoundingClientRect();
    return { x: left + 1, y: top + height / 2 };
  });
  await canvas.label('Launch poster').click();
  await page.mouse.dblclick(...(await canvas.at('Launch poster', x, y)));
  await page.keyboard.type('our ');
  await expect(canvas.frame('Launch poster').locator('[contenteditable]')).toBeFocused();
  await page.keyboard.type('own ');
  await expect(heading).toHaveText('Hi our own team 👩‍👩‍👧 é');
});

test('letters typed at once are written once when a press ends them', async ({ canvas, page }) => {
  await canvas.label('Launch poster').click();
  await page.mouse.dblclick(...(await atEnd(canvas)));
  await expect(canvas.frame('Launch poster').locator('[contenteditable]')).toBeFocused();
  await page.keyboard.type('xy');
  await canvas.click('Launch poster', 500, 440);
  await canvas.writes('poster', '> Requests, sortedxy </h1>');
});

test('keys that come late from the page go where they were pressed', async ({ canvas, page }) => {
  await page.evaluate(() => {
    const post = MessagePort.prototype.postMessage;
    MessagePort.prototype.postMessage = function (this: MessagePort, ...said: [never]) {
      const type = (said[0] as { type?: string } | null)?.type;
      post.apply(this, said);
      // As if the page had still heard the first two.
      if (type === 'retype')
        for (const typed of ['Backspace', 'x'])
          setTimeout(() => post.call(this, { type: 'press', typed }), 250);
    };
  });
  await canvas.label('Launch poster').click();
  const heading = canvas.frame('Launch poster').locator('h1');
  await page.mouse.dblclick(...(await atEnd(canvas)));
  await expect(canvas.frame('Launch poster').locator('[contenteditable]')).toBeFocused();
  await page.keyboard.type('yz');
  await expect(heading).toHaveText('Requests, sortexyz');
  await page.keyboard.press('Escape');
  await canvas.writes('poster', '> Requests, sortexyz </h1>');
});

test('text goes where it is pressed, and its words are open at once', async ({ canvas, page }) => {
  await page.keyboard.press('t');
  await expect(dock(canvas).getByRole('button', { name: 'Text' })).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  await canvas.click('Launch poster', 60, 420);
  await canvas.writes('poster', /<p style=\{\{ position: 'absolute', left: 60, top: 406/);
  await expect(canvas.frame('Launch poster').locator('[contenteditable]')).toBeFocused();
  await page.keyboard.type('See you there');
  await page.keyboard.press('Escape');
  await canvas.writes('poster', '> See you there </p>');
  await expect(canvas.picked).toHaveCount(1);
  await expect(dock(canvas).getByRole('button', { name: 'Select' })).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  await page.keyboard.press('ControlOrMeta+z');
  await page.keyboard.press('ControlOrMeta+z');
  await expect.poll(() => canvas.source('poster')).not.toContain('left: 60, top');
});

test('shapes are drawn to size, and Shift keeps them even', async ({ canvas, page }) => {
  await page.keyboard.press('r');
  await canvas.drag('Launch poster', [300, 380], [420, 440]);
  await canvas.writes('poster', /left: 300, top: 380, width: 120, height: 60, borderRadius/);
  await expect(canvas.picked).toHaveCount(1);
  await page.keyboard.press('o');
  await page.keyboard.down('Shift');
  await canvas.drag('Launch poster', [500, 380], [580, 400]);
  await page.keyboard.up('Shift');
  await canvas.writes('poster', /left: 500, top: 380, width: 80, height: 80, borderRadius: '50%'/);
  // What was drawn is like anything else on the artboard: it moves.
  await canvas.drag('Launch poster', [540, 420], [540, 360]);
  await canvas.writes('poster', /left: 500, top: 3[12]\d, width: 80, height: 80/);
});

test('the pen stores strokes as paths and stays on, and a line is one thing to pick', async ({
  canvas,
  page,
}) => {
  await page.keyboard.press('p');
  await canvas.drag('Launch poster', [60, 380], [160, 440]);
  await canvas.writes(
    'poster',
    /<svg aria-hidden="true" viewBox="0 0 11\d 7\d".*<path d="M[67] [67]/,
  );
  await canvas.drag('Launch poster', [200, 380], [260, 440]);
  await expect.poll(() => canvas.source('poster').split('<path').length).toBe(3);
  await page.keyboard.press('Escape');
  await canvas.click('Launch poster', 110, 410);
  await expect(canvas.picked).toHaveCount(1);
  const box = (await canvas.picked.boundingBox())!;
  const [x, y] = await canvas.at('Launch poster', 54, 374);
  expect(Math.abs(box.x - x)).toBeLessThan(2);
  expect(Math.abs(box.y - y)).toBeLessThan(2);
  await page.keyboard.press('Delete');
  await expect.poll(() => canvas.source('poster').split('<path').length).toBe(2);

  await page.keyboard.press('l');
  await canvas.drag('Launch poster', [300, 400], [400, 400]);
  await canvas.writes('poster', /viewBox="0 0 11\d 1\d".*M[67] [67](\.\d)?L10[67] /);
});

test('a line has a color and a thickness, and nothing of a box', async ({ canvas, page }) => {
  await page.keyboard.press('l');
  await canvas.drag('Launch poster', [300, 400], [400, 400]);
  await canvas.writes('poster', '<path');
  await expect(canvas.properties.getByRole('heading', { name: 'Line' })).toBeVisible();
  const field = (name: string) => canvas.properties.locator('.dz-property', { hasText: name });
  await expect(field('Thickness')).toHaveCount(1);
  await expect(field('Opacity')).toHaveCount(1);
  for (const name of ['Fill', 'Padding', 'Corners', 'Shadow', 'Outline'])
    await expect(field(name)).toHaveCount(0);
});

test('a copy that is made again is what is selected', async ({ canvas, page }) => {
  await canvas.click('Launch poster', 100, 300);
  const row = page.getByRole('treeitem', { selected: true });
  const before = canvas.source('poster');
  const place = () => row.evaluate((e) => e.getAttribute('aria-posinset') ?? e.id);
  const first = await place();
  await page.keyboard.press('Control+d');
  await expect.poll(() => canvas.source('poster')).not.toBe(before);
  await expect.poll(place).not.toBe(first);
  const copy = await place();
  for (let i = 0; i < 2; i++) {
    await page.keyboard.press('Control+z');
    await expect.poll(place).toBe(first);
    await page.keyboard.press('Control+Shift+z');
    await expect.poll(place).toBe(copy);
  }
});

test('an artboard is drawn, and takes what is drawn on it', async ({ canvas, page }) => {
  await page.keyboard.press('a');
  await page.keyboard.press('Enter');
  await expect.poll(() => canvas.artboard('artboard')).toMatchObject({ name: 'Artboard' });
  await expect(canvas.label('Artboard')).toHaveAttribute('aria-pressed', 'true');
  const made = canvas.artboard('artboard')!;
  for (const id of ['inbox', 'inbox-phone', 'poster']) {
    const a = canvas.artboard(id) as { x: number; y: number; width: number; height: number };
    const apart =
      (made.x as number) >= a.x + a.width ||
      a.x >= (made.x as number) + (made.width as number) ||
      (made.y as number) >= a.y + a.height ||
      a.y >= (made.y as number) + (made.height as number);
    expect(apart).toBe(true);
  }
  await page.keyboard.press('r');
  await page.keyboard.press('Enter');
  await canvas.writes('artboard', /<div data-dc-id="root".*width: 120, height: 120/);
});

test('a sticky note is written, moved, resized, copied and deleted', async ({ canvas, page }) => {
  await page.keyboard.press('n');
  const [x, y] = await canvas.at('Launch poster', 760, 100);
  await page.mouse.click(x, y);
  await page.keyboard.type('Ask Dana about the date');
  await page.keyboard.press('Escape');
  await expect.poll(() => notes(canvas)).toMatchObject([{ text: 'Ask Dana about the date' }]);
  const note = page.getByRole('button', { name: 'Sticky note: Ask Dana about the date' });
  await expect(note).toBeFocused();
  const [first] = notes(canvas);

  await page.keyboard.press('ArrowRight');
  await expect.poll(() => notes(canvas)[0]!.x).toBe((first!.x as number) + 4);
  const box = (await note.boundingBox())!;
  await page.mouse.move(box.x + 20, box.y + 10);
  await page.mouse.down();
  await page.mouse.move(box.x + 60, box.y + 50, { steps: 4 });
  await page.mouse.up();
  await expect.poll(() => notes(canvas)[0]!.y as number).toBeGreaterThan(first!.y as number);
  const now = (await note.boundingBox())!;
  await page.mouse.move(now.x + now.width - 3, now.y + now.height - 3);
  await page.mouse.down();
  await page.mouse.move(now.x + now.width + 37, now.y + now.height + 27, { steps: 4 });
  await page.mouse.up();
  await expect.poll(() => notes(canvas)[0]!.width as number).toBeGreaterThan(200);
  // It is in canvas.json, and so in git.
  expect(canvas.file('canvas.json')).toContain('Ask Dana about the date');

  await page.keyboard.press('ControlOrMeta+d');
  await expect.poll(() => notes(canvas).length).toBe(2);
  await page.keyboard.press('Delete');
  await expect.poll(() => notes(canvas).length).toBe(1);
  await page.keyboard.press('ControlOrMeta+z');
  await expect.poll(() => notes(canvas).length).toBe(2);
});

test('a note without words goes away, and drawing beside the artboards says what to do', async ({
  canvas,
  page,
}) => {
  await page.keyboard.press('n');
  const [x, y] = await canvas.at('Launch poster', 760, 100);
  await page.mouse.click(x, y);
  await expect.poll(() => notes(canvas).length).toBe(1);
  await page.keyboard.press('Escape');
  await expect.poll(() => notes(canvas).length).toBe(0);
  await dock(canvas).getByRole('button', { name: 'Rectangle' }).click();
  await page.mouse.click(x, y);
  await expect(page.locator('.dz-notes')).toContainText('Start on an artboard.');
  await page.keyboard.press('Escape');
  await expect(dock(canvas).getByRole('button', { name: 'Select' })).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  const { violations } = await new AxeBuilder({ page }).exclude('iframe').analyze();
  expect(violations).toEqual([]);
});

test('undo takes back one thing at a time, and leaving the window keeps an empty note', async ({
  canvas,
  page,
}) => {
  await page.keyboard.press('n');
  const [x, y] = await canvas.at('Launch poster', 760, 60);
  await page.mouse.click(x, y);
  const field = page.getByRole('textbox', { name: 'Words of the sticky note' });
  // As when another window is brought to the front: the field loses the keyboard and stays the one with it.
  await field.dispatchEvent('focusout');
  await expect(field).toBeVisible();
  await page.keyboard.type('Ask Dana');
  await page.keyboard.press('Escape');
  await page.keyboard.press('Enter');
  await page.keyboard.type(' today');
  await page.keyboard.press('Escape');
  await expect.poll(() => notes(canvas)).toMatchObject([{ text: 'Ask Dana today' }]);
  await page.keyboard.press('ControlOrMeta+z');
  await expect.poll(() => notes(canvas)).toMatchObject([{ text: 'Ask Dana' }]);
});

test('a value typed in the properties is saved when a note is pressed next', async ({
  canvas,
  page,
}) => {
  await page.keyboard.press('n');
  const [x, y] = await canvas.at('Launch poster', 760, 60);
  await page.mouse.click(x, y);
  await page.keyboard.type('Ask Dana');
  await page.keyboard.press('Escape');
  await canvas.click('Launch poster', 100, 300);
  await canvas.properties.getByRole('textbox', { name: 'Width' }).fill('90');
  await page.getByRole('button', { name: 'Sticky note: Ask Dana' }).click();
  await canvas.writes('poster', /left: 48, top: 240, width: 90/);
});

test('drawing with the keyboard goes on the picked artboard, and playing one puts the tool away', async ({
  canvas,
  page,
}) => {
  const { doc } = canvas.studio;
  // Now the phone lies over the middle of the poster.
  const board = { ...canvas.artboard('inbox-phone'), x: 200, y: 700 };
  const order = JSON.stringify(['poster', 'inbox', 'inbox-phone']);
  doc.transact(() => {
    doc.getMap('artboards').set('inbox-phone', JSON.stringify(board));
    doc.getMap('canvas').set('artboards', order);
  });
  await canvas.label('Launch poster').focus();
  await canvas.label('Launch poster').press('Shift');
  await canvas.label('Launch poster').click();
  await page.keyboard.press('r');
  await page.keyboard.press('Enter');
  await canvas.writes('poster', /left: 260, top: 180, width: 120, height: 120/);

  await page.keyboard.press('n');
  await page.keyboard.press('Alt+Enter');
  await expect(page.locator('.dz-stage[data-tool]')).toHaveCount(0);
  await expect(page.getByRole('toolbar', { name: 'Tools' })).toHaveCount(0);
  // What is played is not drawn on.
  await page.keyboard.press('r');
  await expect(page.locator('.dz-playing')).toBeVisible();
  await expect(page.locator('.dz-stage[data-tool]')).toHaveCount(0);
});

test('starting a comment from the list puts the tool away', async ({ canvas, page }) => {
  await page.keyboard.press('ControlOrMeta+Alt+c');
  await page.keyboard.press('r');
  await page
    .getByRole('complementary', { name: 'Comments' })
    .getByRole('button', { name: 'Comment', exact: true })
    .click();
  await canvas.click('Launch poster', 560, 440);
  await expect(page.getByRole('textbox', { name: 'Comment' })).toBeVisible();
  expect(canvas.source('poster')).not.toContain('border-strong');
});

test('a sticky note has a toolbar, and is copied, cut and pasted like everything else', async ({
  canvas,
  page,
}) => {
  await page.context().grantPermissions(['clipboard-read', 'clipboard-write']);
  await page.evaluate(() => navigator.clipboard.writeText('Older words'));
  await page.keyboard.press('n');
  await canvas.click('Launch poster', 700, 100);
  await page.keyboard.type('Ask Dana');
  await page.keyboard.press('Escape');
  const notes = page.getByRole('button', { name: 'Sticky note: Ask Dana' });
  const bar = page.getByRole('toolbar', { name: 'Sticky note' });
  await expect(notes).toBeFocused();
  await expect(bar).toBeVisible();

  await page.keyboard.press('Control+c');
  await page.keyboard.press('Control+v');
  await expect(notes).toHaveCount(2);
  await expect(notes.last()).toBeFocused();
  expect(canvas.source('poster')).not.toContain('Older words');
  await page.keyboard.press('Control+x');
  await expect(notes).toHaveCount(1);
  await expect(bar).toHaveCount(0);
  await page.keyboard.press('Control+v');
  await expect(notes).toHaveCount(2);

  // From its toolbar, after which the keys are the new note's.
  await bar.getByRole('button', { name: 'Duplicate' }).click();
  await expect(notes).toHaveCount(3);
  await page.keyboard.press('Delete');
  await expect(notes).toHaveCount(2);
  await notes.first().focus();
  await bar.getByRole('button', { name: 'Write' }).click();
  await expect(page.getByRole('textbox', { name: 'Words of the sticky note' })).toBeFocused();
  await page.keyboard.press('Escape');

  // By keyboard its toolbar comes after it, and the next note after that.
  await notes.first().focus();
  await page.keyboard.press('Tab');
  await expect(bar.getByRole('button', { name: 'Write' })).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(notes.last()).toBeFocused();
  // What is picked next is what the keys are for.
  await page.keyboard.press('Control+a');
  await expect(bar).toHaveCount(0);
  await expect(canvas.bar).toBeVisible();
  // A drag that is stopped leaves it picked.
  const at = (await notes.last().boundingBox())!;
  await page.mouse.move(at.x + at.width / 2, at.y + at.height / 2);
  await page.mouse.down();
  await page.mouse.move(at.x + at.width, at.y + at.height, { steps: 4 });
  await expect(bar).toHaveCount(0);
  await page.keyboard.press('Escape');
  await page.mouse.up();
  await expect(bar).toBeVisible();

  // And from its menu.
  await notes.last().click({ button: 'right', position: { x: 20, y: 20 } });
  await page.getByRole('menuitem', { name: /^Cut/ }).click();
  await expect(notes).toHaveCount(1);
  await page.keyboard.press('Control+v');
  await expect(notes).toHaveCount(2);
  await page.keyboard.press('Control+z');
  await expect(notes).toHaveCount(1);
});

test('Delete after a stroke of the pen leaves what was selected before', async ({
  canvas,
  page,
}) => {
  await canvas.click('Launch poster', 100, 300);
  await expect(canvas.picked).toHaveCount(1);
  const elements = () => canvas.source('poster').split('<').length;
  const before = elements();
  await page.keyboard.press('p');
  await canvas.drag('Launch poster', [300, 400], [400, 440]);
  await canvas.writes('poster', '<path');
  const drawn = elements();
  expect(drawn).toBeGreaterThan(before);
  await expect(canvas.picked).toHaveCount(0);
  await page.keyboard.press('Delete');
  await page.waitForTimeout(500);
  expect(elements()).toBe(drawn);
  // What is added next still goes by the artboard that was drawn on.
  await page.keyboard.press('a');
  await page.keyboard.press('Enter');
  const width = canvas.artboard('poster')!.width as number;
  await expect.poll(() => canvas.artboard('artboard')?.width).toBe(width);
});

test('Delete is found by other words, before what leads away', async ({ canvas, page }) => {
  await canvas.click('Launch poster', 100, 300);
  await page.keyboard.press('Control+k');
  await page.keyboard.type('trash');
  await expect(page.getByRole('option').first()).toContainText('Delete');
});

test('words placed freely below the edge are said to be missing too', async ({ canvas, page }) => {
  await page.keyboard.press('t');
  await page.mouse.click(...(await canvas.at('Launch poster', 60, 420)));
  await page.keyboard.type('Doors at nine');
  await page.keyboard.press('Escape');
  await canvas.writes('poster', 'Doors at nine');
  await page.keyboard.press('Escape');
  await canvas.label('Launch poster').click();
  const high = canvas.properties.getByRole('textbox', { name: /^H/ }).first();
  await high.fill('380');
  await high.press('Enter');
  const below = canvas.properties.locator('.dz-below');
  await expect(below).toContainText('below the edge');
  await below.getByRole('button', { name: 'Fit height to content' }).click();
  await expect(below).toHaveCount(0);
  expect(canvas.artboard('poster')!.height as number).toBeGreaterThan(420);
});

test('a shape can begin beside an artboard, and its sides go to the edges', async ({
  canvas,
  page,
}) => {
  const draw = async (from: [number, number], to: [number, number]) => {
    await page.keyboard.press('r');
    await page.mouse.move(...(await canvas.at('Launch poster', ...from)));
    await page.mouse.down();
    await page.mouse.move(...(await canvas.at('Launch poster', 300, from[1] + 30)), { steps: 4 });
    await page.mouse.move(...(await canvas.at('Launch poster', ...to)), { steps: 4 });
    await page.mouse.up();
  };
  const width = canvas.artboard('poster')!.width as number;
  await draw([-3, 100], [width + 3, 160]);
  await canvas.writes('poster', new RegExp(`left: 0, top: \\d+, width: ${width},`));
  await page.keyboard.press('Control+z');
  await expect.poll(() => canvas.source('poster')).not.toContain('left: 0,');
  await draw([3, 100], [width - 3, 160]);
  await canvas.writes('poster', new RegExp(`left: 0, top: \\d+, width: ${width},`));
});

test('a shape that only touches an artboard is beside it', async ({ canvas, page }) => {
  const before = canvas.source('poster');
  await page.keyboard.press('r');
  await page.mouse.move(...(await canvas.at('Launch poster', 760, 100)));
  await page.mouse.down();
  await page.mouse.move(...(await canvas.at('Launch poster', 700, 140)), { steps: 3 });
  await page.mouse.move(...(await canvas.at('Launch poster', 643, 180)), { steps: 3 });
  await page.mouse.up();
  await expect(page.locator('.dz-notes')).toContainText('Start on an artboard.');
  expect(canvas.source('poster')).toBe(before);
});

test('undo takes a new text away in one step, and leaves what was done before it', async ({
  canvas,
  page,
}) => {
  const draw = async (key: string, at: [number, number], to: [number, number]) => {
    await page.keyboard.press(key);
    await page.mouse.move(...(await canvas.at('Launch poster', ...at)));
    await page.mouse.down();
    await page.mouse.move(...(await canvas.at('Launch poster', ...to)), { steps: 4 });
    await page.mouse.up();
  };
  await draw('r', [300, 300], [400, 380]);
  await canvas.writes('poster', 'width: 100, height: 80');
  const before = canvas.source('poster');
  await draw('t', [80, 380], [240, 420]);
  const words = canvas.frame('Launch poster').locator('[data-dc-retyping]');
  await expect(words).toBeFocused();
  await page.keyboard.type('Hello');
  await canvas.writes('poster', 'Hello');
  for (let i = 0; i < 4 && canvas.source('poster') !== before; i++) {
    await page.keyboard.press('Control+z');
    await page.waitForTimeout(400);
  }
  await expect.poll(() => canvas.source('poster')).toBe(before);
});

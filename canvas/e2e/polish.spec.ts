// What people stumble over in between the features: what lies over what, where the keys go, and what
// the command menu knows.
import { expect, test } from './canvas';
import { fromReview, reviewButton } from './bar';

type Rect = { x: number; y: number; width: number; height: number };
const meet = (a: Rect, b: Rect) =>
  a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;

test('the toolbar stays off the selection and the words around it', async ({ canvas }) => {
  await canvas.click('Launch poster', 100, 125);
  await expect(canvas.picked).toHaveCount(1);
  const bar = (await canvas.bar.boundingBox())!;
  // The heading above it and the paragraph itself, by their places on the artboard.
  for (const [top, bottom] of [
    [48, 101],
    [112, 156],
  ] as const) {
    const [x, y] = await canvas.at('Launch poster', 48, top);
    const [right, end] = await canvas.at('Launch poster', 328, bottom);
    expect(meet(bar, { x, y, width: right - x, height: end - y })).toBe(false);
  }
  // Ask Claude is the last thing on it.
  await expect(canvas.bar.getByRole('button').last()).toHaveText('Ask AI');
});

test('Enter and Escape in a number field give the keys back to the canvas', async ({
  canvas,
  page,
}) => {
  await canvas.click('Launch poster', 100, 300);
  const left = canvas.properties.getByRole('textbox', { name: 'Left' });
  await left.fill('90');
  await left.press('Enter');
  await canvas.writes('poster', 'left: 90, top: 240');
  await expect(left).not.toBeFocused();
  await page.keyboard.press('ArrowRight');
  await canvas.writes('poster', /left: 9[1-8], top: 240/);

  await left.fill('400');
  await left.press('Escape');
  await expect(left).not.toBeFocused();
  await expect(left).not.toHaveValue('400');
  await expect(canvas.picked).toHaveCount(1);
  await page.keyboard.press('Delete');
  await expect(canvas.picked).toHaveCount(0);
});

test('the rest of an artboard can be worked on while a suggestion is open', async ({
  canvas,
  page,
}) => {
  canvas.suggest('poster', 'Shorter.', (s) => s.replace('Requests, sorted', 'Decide faster'));
  const after = canvas.frame('Launch poster, as suggested').locator('h1');
  await expect(after).toHaveText('Decide faster');
  await expect(after).toBeVisible();
  // The one card has everything, so nothing offers it a second time.
  await expect(page.getByRole('button', { name: /^Accept/ })).toHaveCount(1);
  await canvas.click('Launch poster', 100, 300);
  await expect(canvas.picked).toHaveCount(1);
  await page.keyboard.press('Alt+ArrowDown');
  await canvas.writes('poster', 'left: 48, top: 241');
  await expect(after).toBeHidden();
  // Done with it: what is suggested shows again, with the change.
  await page.keyboard.press('Escape');
  await page.keyboard.press('Escape');
  await expect(after).toBeVisible();
  await expect(canvas.card('Launch poster')).not.toContainText('cannot be accepted');
});

test('a double click goes to the words a suggestion moved', async ({ canvas }) => {
  canvas.suggest('poster', 'Lower.', (s) => s.replace('left: 48, top: 112', 'left: 48, top: 176'));
  const after = canvas.frame('Launch poster, as suggested').locator('p');
  await expect(after).toBeVisible();
  const [x, y] = await canvas.at('Launch poster', 100, 189);
  await canvas.page.mouse.dblclick(x, y);
  await expect(canvas.frame('Launch poster').locator('p[contenteditable]')).toBeVisible();
});

test('the comments take the place of the panel', async ({ canvas, page }) => {
  await expect(canvas.properties).toBeVisible();
  const place = (await canvas.properties.boundingBox())!;
  await reviewButton(page).click();
  const list = page.getByRole('complementary', { name: 'All comments' });
  await expect(canvas.properties).toHaveCount(0);
  expect(await list.boundingBox()).toEqual(place);
  await canvas.view('Properties');
  await expect(list).toHaveCount(0);
  await expect(canvas.properties).toBeVisible();
});

test('the command menu knows the words people type', async ({ canvas, page }) => {
  await canvas.click('Launch poster', 100, 60);
  await expect(canvas.picked).toHaveCount(1);
  const search = page.getByRole('combobox', { name: 'Commands' });
  const first = page.getByRole('option').first();
  for (const [word, title] of [
    ['bold', 'Not bold'],
    ['bigger', 'Set the text size'],
    ['resize', 'Set the width and height'],
    ['home', 'All files'],
    ['recover', 'All files'],
    ['connect', 'Show links'],
  ] as const) {
    await page.keyboard.press('Control+k');
    await search.fill(word);
    await expect(first).toContainText(title);
    await page.keyboard.press('Escape');
    await expect(search).toHaveCount(0);
  }
  // Nothing that leads away is offered for this.
  await page.keyboard.press('Escape');
  await page.keyboard.press('Escape');
  await page.keyboard.press('Control+k');
  await search.fill('delete');
  await expect(page.getByRole('option', { name: /files|designs and boards/ })).toHaveCount(0);
  await page.keyboard.press('Escape');
  await canvas.click('Launch poster', 100, 60);
  await page.keyboard.press('Control+k');
  await search.fill('resize');
  await page.keyboard.press('Enter');
  await expect(canvas.properties.getByRole('textbox', { name: 'Width' })).toBeFocused();
});

test('an artboard is found by its name, before what mentions it', async ({ canvas, page }) => {
  const search = page.getByRole('combobox');
  const options = page.getByRole('option');
  await page.keyboard.press('Control+k');
  await search.fill('launch');
  await expect(options.first()).toContainText('Launch poster');
  await expect(options.first()).toContainText('Artboard in this design');
  await page.keyboard.press('Enter');
  await expect(canvas.label('Launch poster')).toHaveAttribute('aria-pressed', 'true');
  // A command that is only found by another word is no nearer than that.
  await page.keyboard.press('Control+k');
  await search.fill('poster');
  await expect(options.first()).toContainText('Launch poster');
});

test('Ctrl+B makes words bold and back', async ({ canvas, page }) => {
  const before = canvas.source('poster');
  await canvas.click('Launch poster', 100, 125);
  await page.keyboard.press('ControlOrMeta+b');
  await canvas.writes('poster', 'fontWeight');
  await expect(canvas.frame('Launch poster').locator('p')).toHaveCSS('font-weight', /^[67]00$/);
  await page.keyboard.press('ControlOrMeta+b');
  await expect.poll(() => canvas.source('poster')).toBe(before);
});

test('Ctrl+B takes the weight off a heading', async ({ canvas, page }) => {
  await canvas.click('Launch poster', 100, 60);
  const heading = canvas.frame('Launch poster').locator('h1');
  await page.keyboard.press('ControlOrMeta+b');
  await expect(heading).toHaveCSS('font-weight', '400');
  await page.keyboard.press('ControlOrMeta+b');
  await expect(heading).toHaveCSS('font-weight', /^[67]00$/);
});

test('after a press on the toolbar the keys act on what is selected', async ({ canvas, page }) => {
  await canvas.click('Launch poster', 100, 300);
  await canvas.bar.getByRole('button', { name: 'Duplicate' }).click();
  await expect(canvas.bar.getByRole('button', { name: 'Duplicate' })).not.toBeFocused();
  await expect(canvas.properties.getByRole('textbox', { name: 'Left' })).toHaveValue('64');
  const made = /left: 48, top: 2\d\d|borderRadius/g;
  const count = canvas.source('poster').match(made)!.length;
  const before = canvas.source('poster');
  await page.keyboard.press('ArrowRight');
  await expect.poll(() => canvas.source('poster')).not.toBe(before);
  expect(canvas.source('poster').match(made)!.length).toBe(count);

  // A choice from a menu gives them back too.
  await canvas.click('Launch poster', 100, 125);
  await canvas.bar.getByRole('button', { name: /^Text size/ }).click();
  await page.getByRole('menuitemradio').first().click();
  await expect(page.getByRole('menu')).toHaveCount(0);
  await page.keyboard.press('ArrowDown');
  await canvas.writes('poster', /left: 48, top: 113/);

  // Whoever goes there with the keyboard stays there.
  const comment = canvas.bar.getByRole('button', { name: 'Duplicate' });
  await comment.focus();
  await page.keyboard.press('ArrowRight');
  await expect(canvas.bar.locator(':focus')).toHaveCount(1);
});

test('a key right after a choice from a menu is for the canvas', async ({ canvas, page }) => {
  await canvas.click('Launch poster', 100, 125);
  await canvas.bar.getByRole('button', { name: /^Text size/ }).click();
  // The moment between the end of the menu and the keyboard's way back is too short to press a key in.
  await page.evaluate(() => {
    const own = HTMLElement.prototype.focus;
    HTMLElement.prototype.focus = function (how) {
      if (this.matches('.dc-bubble-button')) setTimeout(() => own.call(this, how), 500);
      else own.call(this, how);
    };
  });
  await page.getByRole('menuitemradio').first().click();
  await page.waitForFunction(() => document.activeElement === document.body);
  await page.keyboard.press('ArrowDown');
  await canvas.writes('poster', /left: 48, top: 113/);
  await page.waitForTimeout(600);
  await page.keyboard.press('ArrowDown');
  await canvas.writes('poster', /left: 48, top: 114/);
});

test('a comment goes to Claude only when it is asked for', async ({ canvas, page }) => {
  await canvas.click('Launch poster', 100, 300);
  const goes = page.getByRole('checkbox', { name: 'Send to the AI' });
  await page.keyboard.press('Alt+m');
  await expect(goes).not.toBeChecked();
  await page.keyboard.press('Escape');
  await canvas.bar.getByRole('button', { name: 'Ask AI' }).click();
  await expect(goes).toBeChecked();
});

test('a comment that names Claude says where it goes', async ({ canvas, page }) => {
  await canvas.click('Launch poster', 100, 300);
  await page.keyboard.press('Alt+m');
  const goes = page.getByRole('checkbox', { name: 'Send to the AI' });
  await expect(goes).toBeVisible();
  await page.keyboard.type('@ai is this too large?');
  await expect(page.getByText('The AI will be asked to answer this.')).toBeVisible();
  await expect(goes).toHaveCount(0);
});

test('a longer title has its room in a narrow window', async ({ canvas, page }) => {
  await page.setViewportSize({ width: 720, height: 760 });
  canvas.studio.doc.getMap('canvas').set('title', JSON.stringify('Harbor Sails landing page'));
  const title = page.getByRole('button', { name: 'Harbor Sails landing page' });
  await expect(title).toBeVisible();
  expect(await title.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true);
});

test('zoomed to, an artboard has room for its name and its toolbar', async ({ canvas, page }) => {
  const bar = page.getByRole('toolbar', { name: 'Selection' });
  for (const name of ['Inbox, phone', 'Launch poster', 'Inbox']) {
    await page.keyboard.press('Shift+1');
    await canvas.label(name).click();
    await page.keyboard.press('Shift+2');
    const row = page.locator('.dz-label', { has: canvas.label(name) });
    await expect
      .poll(async () => {
        const b = (await bar.boundingBox())!;
        const parts = await row.getByRole('button').all();
        const boxes = await Promise.all(parts.map(async (p) => (await p.boundingBox())!));
        return boxes.every(
          (a) =>
            a.y >= b.y + b.height ||
            a.y + a.height <= b.y ||
            a.x >= b.x + b.width ||
            a.x + a.width <= b.x,
        );
      })
      .toBe(true);
    // All of it is above the tools at the foot.
    const frame = (await page.locator(`iframe[title="${name}"]`).boundingBox())!;
    const dock = (await page.getByRole('toolbar', { name: 'Tools' }).boundingBox())!;
    expect(frame.y + frame.height).toBeLessThanOrEqual(dock.y);
    if (process.env.SHOTS) await page.screenshot({ path: `/tmp/zoomed-${name.length}.png` });
  }
});

test('with forced colors the chosen state of a review can be read', async ({ page, canvas }) => {
  await expect(canvas.label('Inbox, phone')).toBeVisible();
  await page.emulateMedia({ forcedColors: 'active' });
  await fromReview(page, 'Decisions');
  const chosen = page.locator('.dz-review-states button[aria-pressed="true"]');
  await expect(chosen).toBeVisible();
  const { ground, system } = await chosen.evaluate((el) => {
    const mark = document.createElement('i');
    mark.style.cssText = 'forced-color-adjust: none; background: Highlight';
    document.body.append(mark);
    const system = getComputedStyle(mark).backgroundColor;
    mark.remove();
    return { ground: getComputedStyle(el).backgroundColor, system };
  });
  expect(ground).toBe(system);
});

test('with forced colors an artboard has an edge, and what is picked in the layers can be read', async ({
  canvas,
  page,
}) => {
  await page.emulateMedia({ forcedColors: 'active' });
  await canvas.click('Inbox, phone', 187, 300);
  const edge = await page
    .locator('.dz-artboard')
    .first()
    .evaluate((el) => getComputedStyle(el).outlineStyle);
  expect(edge).toBe('solid');
  const row = page.locator('.dz-layers li[aria-selected="true"]').first();
  await expect(row).toBeVisible();
  const { icon, ground } = await row.evaluate((el) => ({
    icon: getComputedStyle(el.querySelector('.dz-layer-kind') ?? el.querySelector('svg')!).color,
    ground: getComputedStyle(el).backgroundColor,
  }));
  expect(icon).not.toBe(ground);
});

test('with forced colors the mark of a suggestion can be read in the row that is picked', async ({
  canvas,
  page,
}) => {
  canvas.suggest('poster', 'Lower.', (s) => s.replace('left: 48, top: 112', 'left: 48, top: 176'));
  await page.emulateMedia({ forcedColors: 'active' });
  await canvas.label('Launch poster').click();
  const row = page.locator('.dz-layers li[aria-selected="true"]').first();
  const mark = row.locator('.dz-suggested');
  await expect(mark).toHaveText('AI');
  const color = (el: Element) => getComputedStyle(el).color;
  await expect.poll(() => mark.evaluate(color)).toBe(await row.evaluate(color));
});

test('with forced colors what a suggestion changes is marked in black on white', async ({
  canvas,
  page,
}) => {
  canvas.suggest('poster', 'Lower.', (s) => s.replace('left: 48, top: 112', 'left: 48, top: 176'));
  await page.emulateMedia({ forcedColors: 'active', colorScheme: 'dark' });
  await canvas.label('Launch poster').click();
  const mark = page.locator('.dz-change').first();
  await expect(mark).toHaveCSS('outline-color', 'rgb(0, 0, 0)');
  await expect(mark).toHaveCSS('box-shadow', /^rgb\(255, 255, 255\)/);
});

test('a name that is changed has a whole ring around it', async ({ canvas, page }) => {
  await canvas.layers.getByRole('treeitem', { name: 'Launch poster', exact: true }).click();
  await page.keyboard.press('F2');
  const field = page.locator('.dz-layer-said .dz-rename');
  await expect(field).toBeFocused();
  await expect(field).toHaveCSS('outline-offset', '-2px');
  await page.keyboard.press('Escape');
  await page.locator('.dz-title-name').click();
  await expect(page.locator('.dz-title-field input')).toBeFocused();
  await expect(page.locator('.dz-title-field')).toHaveCSS('outline', /2px$|solid 2px|2px solid/);
});

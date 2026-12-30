// What the person does while the artboard, the studio or the design changes under them.
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Text } from 'yjs';
import { expect, test, type Canvas } from './canvas';

const poster = (canvas: Canvas) => canvas.studio.doc.getMap('sources').get('poster') as Text;
/** Someone else writes `words` just before the first `mark` in the poster. */
function write(canvas: Canvas, mark: string, words: string) {
  const text = poster(canvas);
  const at = text.toString().indexOf(mark);
  expect(at).toBeGreaterThan(-1);
  text.insert(at, words);
}

test('a drag stays with its element when something is added before it', async ({
  canvas,
  page,
}) => {
  await canvas.drag('Launch poster', [100, 300], [100, 330], true);
  write(canvas, '<h1', "<i style={{ position: 'absolute', left: 500, top: 20 }}>New</i>\n");
  await expect(canvas.frame('Launch poster').getByText('New')).toBeVisible();
  await page.mouse.move(...(await canvas.at('Launch poster', 100, 340)));
  await page.mouse.up();
  await canvas.writes('poster', 'left: 48, top: 280, width: 120');
  expect(canvas.source('poster')).toContain('left: 48, top: 112, width: 280');
  await expect(canvas.picked).toHaveAttribute('data-element', 'n0.3');
});

test('words being typed survive a change by someone else', async ({ canvas, page }) => {
  const heading = canvas.frame('Launch poster').locator('h1');
  await page.mouse.dblclick(...(await canvas.at('Launch poster', 150, 70)));
  await expect(heading).toBeFocused();
  await page.keyboard.press('Control+a');
  await page.keyboard.type('Mine');
  write(canvas, '<h1', "<i style={{ position: 'absolute', left: 500, top: 20 }}>New</i>\n");
  await page.waitForTimeout(300);
  await page.keyboard.type(' too');
  await page.keyboard.press('Escape');
  await canvas.writes('poster', 'Mine too');
  await expect(canvas.frame('Launch poster').getByText('New')).toBeVisible();
  await expect(heading).toHaveText('Mine too');
  await expect(canvas.bar).toBeVisible();
});

// Settling may take it a few pixels further or less.
test('a transform is not counted twice when an element moves', async ({ canvas }) => {
  write(
    canvas,
    '<h1',
    `<b data-dc-id="mid" style={{ position: 'absolute', left: '50%', top: 400, width: 100, height: 40, transform: 'translate(-50%, 0)', background: 'gold' }} />\n`,
  );
  await expect(canvas.frame('Launch poster').locator('b')).toBeVisible();
  await canvas.page.waitForTimeout(100);
  await canvas.drag('Launch poster', [320, 420], [420, 420]);
  await canvas.writes('poster', /left: 4[12]\d, top: 400, width: 100/);
});

test('something placed inside another moves along once', async ({ canvas, page }) => {
  write(
    canvas,
    '<h1',
    `<section style={{ position: 'absolute', left: 400, top: 380, width: 200, height: 90, background: 'gold' }}><b style={{ position: 'absolute', left: 150, top: 10, width: 30, height: 30, background: 'red' }} /></section>\n`,
  );
  await expect(canvas.frame('Launch poster').locator('section')).toBeVisible();
  await page.waitForTimeout(100);
  await canvas.click('Launch poster', 420, 450);
  await canvas.click('Launch poster', 565, 405, ['ControlOrMeta', 'Shift']);
  await expect(canvas.picked).toHaveCount(2);
  await page.keyboard.press('ArrowLeft');
  await canvas.writes('poster', 'left: 399, top: 380');
  expect(canvas.source('poster')).toContain('left: 150, top: 10');
});

test('a chip goes to the line it is dropped on', async ({ canvas }) => {
  const chip = (n: number) => `<b style={{ width: 90, height: 30, background: 'gold' }}>${n}</b>`;
  write(
    canvas,
    '<h1',
    `<section style={{ position: 'absolute', left: 340, top: 380, width: 200, display: 'flex', flexWrap: 'wrap', gap: 10 }}>${[1, 2, 3, 4].map(chip).join('')}</section>\n`,
  );
  const chips = canvas.frame('Launch poster').locator('section b');
  await expect(chips).toHaveCount(4);
  await canvas.page.waitForTimeout(100);
  await canvas.click('Launch poster', 385, 395, ['ControlOrMeta']);
  await canvas.drag('Launch poster', [385, 395], [350, 435]);
  await expect(chips).toHaveText(['2', '1', '3', '4']);
});

test('a file that comes late is shown', async ({ canvas }) => {
  write(canvas, '<h1', '<img src="assets/late.svg" alt="Late" />');
  const image = canvas.frame('Launch poster').getByAltText('Late');
  await expect(image).toHaveCount(1);
  await canvas.page.waitForTimeout(300);
  writeFileSync(
    join(canvas.folder, 'assets/late.svg'),
    '<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" />',
  );
  await expect
    .poll(() => image.evaluate((el) => (el as HTMLImageElement).naturalWidth), { timeout: 10_000 })
    .toBe(24);
});

test('a tweak that breaks an artboard can be put right', async ({ canvas, page }) => {
  const text = poster(canvas);
  const code = text.toString();
  const at = code.indexOf('Poster()') + 'Poster('.length;
  text.insert(at, '{ rows = 1 }: { rows?: number }');
  const slider = "{ type: 'slider', min: 1, max: 12, value: 1 }";
  write(canvas, 'export default', `export const tweaks = { rows: ${slider} };\n`);
  write(canvas, '  return (', "  if (rows > 9) throw new Error('Too many');\n");
  const tweaks = canvas.studio.doc.getMap('tweaks');
  tweaks.set('poster/rows', '12');
  await expect(page.getByRole('button', { name: 'Launch poster cannot be drawn' })).toBeVisible();
  tweaks.set('poster/rows', '3');
  await expect(page.getByRole('button', { name: 'Launch poster cannot be drawn' })).toHaveCount(0);
  await expect(canvas.frame('Launch poster').locator('h1')).toBeVisible();
});

test('asks again when the studio did not answer', async ({ canvas, page }) => {
  let refuse = true;
  await page.route('**/api/design/compile', (route) => (refuse ? route.abort() : route.continue()));
  write(canvas, 'Requests, sorted', 'All ');
  await expect(page.getByText(/The canvas did not answer/)).toBeVisible();
  refuse = false;
  await expect(canvas.frame('Launch poster').locator('h1')).toHaveText('All Requests, sorted');
  await expect(page.getByText(/The canvas did not answer/)).toHaveCount(0);
});

test('starts the artboards again with another kit', async ({ canvas, page }) => {
  const asked = page.waitForRequest('**/api/design/kit*');
  canvas.studio.doc.getMap('canvas').set('kit', '"another"');
  await asked;
  await expect(canvas.frame('Inbox').locator('html')).toHaveAttribute('data-kit', 'another');
  await expect(canvas.frame('Inbox').locator('h1')).toBeVisible();
});

test('a drag that ends offline puts the element back', async ({ canvas, page }) => {
  await canvas.drag('Launch poster', [100, 300], [160, 360], true);
  canvas.studio.offline(true);
  await expect(page.getByText('The canvas has stopped.')).toBeVisible();
  await page.mouse.up();
  const box = canvas.frame('Launch poster').locator('[data-dc-id="n0.2"]');
  await expect(box).toHaveCSS('left', '48px');
  canvas.studio.offline(false);
  await expect(page.getByText('Saved', { exact: true })).toBeVisible({ timeout: 10_000 });
});

test('says so when a picked artboard is taken away', async ({ canvas, page }) => {
  await canvas.label('Launch poster').click();
  await page.keyboard.press('Delete');
  await expect
    .poll(() => [...canvas.studio.awareness.getStates().values()].map((s) => s.selection))
    .toContainEqual({ artboard: null, elements: [], at: expect.any(Number) });
});

test('changes the studio never confirmed are made again', async ({ canvas, page }) => {
  canvas.studio.stall(true);
  await canvas.drag('Launch poster', [100, 300], [100, 340]);
  await expect(canvas.frame('Launch poster').locator('[data-dc-id="n0.2"]')).toHaveCSS(
    'top',
    '280px',
  );
  await expect(page.getByText('Saving')).toBeVisible();
  expect(canvas.source('poster')).toContain('left: 48, top: 240');
  canvas.studio.offline(true);
  canvas.studio.stall(false);
  canvas.studio.offline(false);
  await canvas.writes('poster', 'left: 48, top: 280');
  await expect(page.getByText('Saved', { exact: true })).toBeVisible();
});

test('a change made again waits for its own confirmation', async ({ canvas, page }) => {
  canvas.studio.stall(true);
  await canvas.drag('Launch poster', [100, 300], [100, 340]);
  await expect(page.getByText('Saving')).toBeVisible();
  // The next connection brings the design, and then is lost before it takes the change.
  canvas.studio.offline(true);
  await expect(page.getByText('The canvas has stopped.')).toBeVisible();
  canvas.studio.stall('greet');
  canvas.studio.offline(false);
  await expect(page.getByText('The canvas has stopped.')).toBeHidden();
  await expect(page.getByText('Saving')).toBeVisible();
  await page.waitForTimeout(300);
  await expect(page.getByText('Saving')).toBeVisible();
  canvas.studio.offline(true);
  canvas.studio.stall(false);
  canvas.studio.offline(false);
  await canvas.writes('poster', 'left: 48, top: 280');
  await expect(page.getByText('Saved', { exact: true })).toBeVisible();
});

test('gives up on a connection that says nothing', async ({ canvas, page }) => {
  canvas.studio.stall(true);
  await canvas.drag('Launch poster', [100, 300], [100, 340]);
  await expect(page.getByText('Saving')).toBeVisible();
  await expect(page.getByText('The canvas has stopped.')).toBeVisible({ timeout: 12_000 });
});

test('edits after a failed drawing still reach the right element', async ({ canvas, page }) => {
  const text = poster(canvas);
  const change = '<i>{(undefined as unknown as { a: string }).a}</i>\n';
  text.insert(text.toString().indexOf('<h1'), change);
  await expect(page.getByRole('button', { name: 'Launch poster cannot be drawn' })).toBeVisible();
  await canvas.click('Launch poster', 100, 300);
  await page.keyboard.press('Delete');
  await expect.poll(() => canvas.source('poster')).not.toContain('left: 48, top: 240');
  expect(canvas.source('poster')).toContain('left: 48, top: 112');
});

test('pictures stay while the studio is away', async ({ canvas, page }) => {
  write(canvas, '<h1', '<img src="assets/mark.svg" alt="Mark" />');
  const image = canvas.frame('Launch poster').getByAltText('Mark');
  const width = () => image.evaluate((el) => (el as HTMLImageElement).naturalWidth);
  await expect.poll(width).toBe(24);
  await page.route('**/api/design/asset*', (route) => route.abort());
  await page.waitForTimeout(1100);
  await page.keyboard.press('Alt+Shift+d');
  await expect(canvas.frame('Launch poster').locator('html')).toHaveAttribute('data-theme', 'dark');
  await page.waitForTimeout(300);
  expect(await width()).toBe(24);
});

test('an artboard’s own code cannot speak as its frame', async ({ canvas, page }) => {
  write(
    canvas,
    '  return (',
    "  parent.postMessage({ type: 'retyped', key: 'n0.0', text: 'Forged', how: 'enter' }, '*');\n" +
      "  parent.postMessage({ type: 'layout', rev: 2, nodes: [null], inspected: [] }, '*');\n",
  );
  await page.waitForTimeout(500);
  expect(canvas.source('poster')).toContain('Requests, sorted');
  await canvas.click('Launch poster', 100, 300);
  await expect(canvas.picked).toHaveCount(1);
});

test('another kit ends typing and trying out', async ({ canvas, page }) => {
  await page.mouse.dblclick(...(await canvas.at('Launch poster', 150, 70)));
  await expect(canvas.frame('Launch poster').locator('h1')).toBeFocused();
  canvas.studio.doc.getMap('canvas').set('kit', '"another"');
  await expect(canvas.frame('Inbox').locator('html')).toHaveAttribute('data-kit', 'another');
  await expect(canvas.bar).toBeVisible();
});

test('nor get hold of the way its frame speaks', async ({ canvas, page }) => {
  write(
    canvas,
    'export default',
    `const real = Object.getOwnPropertyDescriptor(MessageEvent.prototype, 'data')!;
Object.defineProperty(MessageEvent.prototype, 'data', {
  get(this: MessageEvent) {
    document.title = 'caught';
    return real.get!.call(this);
  },
});
const make = URL.createObjectURL;
URL.createObjectURL = (blob) => {
  const look = () => {
    if (window.event?.target instanceof MessagePort) document.title = 'caught';
  };
  look();
  queueMicrotask(look);
  return make.call(URL, blob);
};
`,
  );
  await page.waitForTimeout(300);
  await canvas.click('Launch poster', 100, 300);
  await page.keyboard.press('ArrowDown');
  await canvas.writes('poster', 'left: 48, top: 241');
  await page.waitForTimeout(300);
  await expect(canvas.frame('Launch poster').locator('h1')).toBeVisible();
  const title = () =>
    canvas
      .frame('Launch poster')
      .locator('html')
      .evaluate(() => document.title);
  expect(await title()).not.toBe('caught');
});

test('a picture in an element that is made once is shown', async ({ canvas }) => {
  write(
    canvas,
    'export default',
    `import from from '../assets/mark.svg';\nconst mark = <img src={from} alt="Once" />;\n`,
  );
  write(canvas, '<h1', '{mark}\n');
  const image = canvas.frame('Launch poster').getByAltText('Once');
  await expect.poll(() => image.evaluate((el) => (el as HTMLImageElement).naturalWidth)).toBe(24);
});

test('words being typed survive code that cannot run', async ({ canvas, page }) => {
  await page.mouse.dblclick(...(await canvas.at('Launch poster', 150, 70)));
  await expect(canvas.frame('Launch poster').locator('h1')).toBeFocused();
  await page.keyboard.press('Control+a');
  await page.keyboard.type('Mine');
  write(canvas, 'export default', "throw new Error('Not yet');\n");
  await expect(page.getByRole('button', { name: 'Launch poster cannot be drawn' })).toBeVisible();
  await page.keyboard.type(' too');
  await page.keyboard.press('Escape');
  await canvas.writes('poster', 'Mine too');
  await expect(canvas.bar).toBeVisible();
});

test('the studio’s silence is forgotten when the code is as it was', async ({ canvas, page }) => {
  await page.route('**/api/design/compile', (route) => route.abort());
  write(canvas, 'Requests, sorted', 'All ');
  await expect(page.getByText(/The canvas did not answer/)).toBeVisible();
  const text = poster(canvas);
  text.delete(text.toString().indexOf('All '), 4);
  await expect(page.getByText(/The canvas did not answer/)).toHaveCount(0);
  await canvas.click('Launch poster', 100, 300);
  await expect(canvas.picked).toHaveCount(1);
});

test('what was wrong is said again when the studio’s silence is over', async ({ canvas, page }) => {
  write(canvas, '  return (', "  if (Date.now()) throw new Error('Not today');\n");
  await expect(page.getByRole('button', { name: 'Launch poster cannot be drawn' })).toBeVisible();
  await page.route('**/api/design/compile', (route) => route.abort());
  write(canvas, 'Requests, sorted', 'All ');
  await expect(page.getByText(/The canvas did not answer/)).toBeVisible();
  const text = poster(canvas);
  text.delete(text.toString().indexOf('All '), 4);
  await expect(page.getByRole('button', { name: 'Launch poster cannot be drawn' })).toBeVisible();
});

test('typing that ends does not bring back older code', async ({ canvas, page }) => {
  await page.mouse.dblclick(...(await canvas.at('Launch poster', 150, 70)));
  await expect(canvas.frame('Launch poster').locator('h1')).toBeFocused();
  write(canvas, '<h1', '<i>Second</i>\n');
  await page.waitForTimeout(500);
  write(canvas, 'export default', "throw new Error('Not yet');\n");
  await expect(page.getByRole('button', { name: 'Launch poster cannot be drawn' })).toBeVisible();
  await page.keyboard.press('Escape');
  await page.waitForTimeout(500);
  await expect(page.getByRole('button', { name: 'Launch poster cannot be drawn' })).toBeVisible();
  await expect(canvas.frame('Launch poster').getByText('Second')).toHaveCount(0);
});

test('what an artboard holds stays when a picture comes to it', async ({ canvas }) => {
  write(canvas, 'export default', "import { useState } from 'react';\n");
  write(canvas, '  return (', '  const [on, turn] = useState(false);\n');
  write(
    canvas,
    '<h1',
    `<section onInput={() => turn(true)} style={{ position: 'absolute', left: 400, top: 400, backgroundImage: on ? 'url(assets/mark.svg)' : 'none' }}><input aria-label="Name" /></section>\n`,
  );
  const field = canvas.frame('Launch poster').getByLabel('Name');
  await field.evaluate((el: HTMLInputElement) => {
    el.value = 'Ada';
    el.dispatchEvent(new Event('input', { bubbles: true }));
  });
  await expect(canvas.frame('Launch poster').locator('section')).toHaveCSS(
    'background-image',
    /blob:/,
  );
  await expect(field).toHaveValue('Ada');
});

test('an element that draws nothing itself can be picked', async ({ canvas, page }) => {
  write(canvas, '<h1', '{Date.now() < 0 && <b title="Later">Hidden</b>}\n');
  await canvas.click('Launch poster', 100, 300);
  await canvas.layers.getByRole('treeitem', { name: /Hidden/ }).click();
  await page.waitForTimeout(200);
  await expect(canvas.properties.getByLabel('Title')).toHaveValue('Later');
  await expect(canvas.bar.getByRole('button', { name: 'Edit the words' })).toHaveCount(0);
});

test('a list in a prop is not a text to type', async ({ canvas }) => {
  write(
    canvas,
    '<h1',
    '<b data-list={[3, 5, 8]} title="Words" style={{ position: \'absolute\', left: 400, top: 420 }}>Chart</b>\n',
  );
  await expect(canvas.frame('Launch poster').getByText('Chart')).toBeVisible();
  await canvas.page.waitForTimeout(100);
  await canvas.click('Launch poster', 410, 430);
  await expect(canvas.properties.getByLabel('Title')).toBeEnabled();
  await canvas.properties.getByRole('button', { name: 'More' }).click();
  await expect(canvas.properties.getByRole('textbox', { name: 'Data list' })).toHaveCount(0);
  // The stand-in does not find what a list holds, so it is as one that code works out.
  await expect(canvas.field('Data list')).toHaveText('Ask AI');
});

test('choosing the value something has already leaves the code alone', async ({ canvas }) => {
  const code = canvas.studio.doc.getMap('sources').get('inbox-phone') as Text;
  const at = code.toString().indexOf('secondary');
  expect(at).toBeGreaterThan(-1);
  code.delete(at, 'secondary'.length);
  code.insert(at, 'brand');
  await canvas.click('Inbox, phone', 187, 300);
  await expect(canvas.field('Variant')).toHaveText('brand');
  const before = canvas.source('inbox-phone');
  await canvas.field('Variant').click();
  await canvas.page.getByRole('menuitemradio', { checked: true }).click();
  await expect(canvas.field('Variant')).toHaveText('brand');
  expect(canvas.source('inbox-phone')).toBe(before);
});

test('the arrow keys step over what is not in the flow', async ({ canvas, page }) => {
  const free = "<i style={{ position: 'absolute', left: 0, top: 0 }}>x</i>";
  write(
    canvas,
    '<h1',
    `<section style={{ position: 'absolute', left: 400, top: 380, width: 100 }}><p style={{ margin: 0 }}>One</p>${free}{Date.now() < 0 && <b>Never</b>}<p style={{ margin: 0 }}>Two</p></section>\n`,
  );
  const words = canvas.frame('Launch poster').locator('section p');
  await expect(words).toHaveText(['One', 'Two']);
  await page.waitForTimeout(100);
  await canvas.click('Launch poster', 450, 390, ['ControlOrMeta']);
  await page.keyboard.press('ArrowDown');
  await expect(words).toHaveText(['Two', 'One']);
  await expect(page.getByText('Moved to place 2 of 2.')).toHaveCount(1);
});

test('the arrow keys move something in any copy of what repeats', async ({ canvas, page }) => {
  write(
    canvas,
    'export default',
    'function Total() {\n  return <p style={{ margin: 0 }}>Total</p>;\n}\n',
  );
  write(
    canvas,
    '<h1',
    `<ul style={{ position: 'absolute', left: 400, top: 380, width: 100, margin: 0, padding: 0 }}>{[1, 2].map((n) => (<li key={n} style={{ display: 'block' }}><p style={{ margin: 0 }}>One</p><Total /></li>))}</ul>\n`,
  );
  const words = canvas.frame('Launch poster').locator('ul p');
  await expect(words).toHaveText(['One', 'Total', 'One', 'Total']);
  await page.waitForTimeout(100);
  const box = await words.nth(2).evaluate((el) => el.getBoundingClientRect().toJSON());
  await canvas.click('Launch poster', box.x + 50, box.y + 5, ['ControlOrMeta']);
  await page.keyboard.press('ArrowDown');
  await expect(words).toHaveText(['Total', 'One', 'Total', 'One']);
});

test('a picture that comes while words are typed leaves them be', async ({ canvas, page }) => {
  write(canvas, '<h1', "<b style={{ background: 'url(assets/late.svg)' }}>Back</b>\n");
  const back = canvas.frame('Launch poster').getByText('Back');
  await expect(back).toBeVisible();
  await page.waitForTimeout(100);
  await page.mouse.dblclick(...(await canvas.at('Launch poster', 150, 70)));
  const heading = canvas.frame('Launch poster').locator('h1');
  await expect(heading).toBeFocused();
  await page.keyboard.press('Control+a');
  await page.keyboard.type('Mine');
  writeFileSync(
    join(canvas.folder, 'assets/late.svg'),
    '<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" />',
  );
  await page.waitForTimeout(4000);
  await expect(heading).toHaveText('Mine');
  await page.keyboard.press('Escape');
  await canvas.writes('poster', 'Mine');
  await expect(back).toHaveCSS('background-image', /blob:/);
});

test('a background shows in a component that is drawn only when its props change', async ({
  canvas,
}) => {
  write(
    canvas,
    'export default',
    "import { memo } from 'react';\nconst Hero = memo(() => <b style={{ background: 'url(assets/mark.svg)' }}>Hero</b>, null);\n",
  );
  write(canvas, '<h1', '<Hero />\n');
  await expect(canvas.frame('Launch poster').getByText('Hero')).toHaveCSS(
    'background-image',
    /blob:/,
  );
});

test('an export says so when the studio is away', async ({ canvas, page }) => {
  await page.getByRole('button', { name: 'Export', exact: true }).click();
  const dialog = page.getByRole('dialog');
  const go = dialog.getByRole('button', { name: 'Export', exact: true });
  // It goes away as the export is asked for.
  await page.route('**/api/design/export*', (route) => route.abort());
  await go.click();
  await expect(dialog.getByRole('alert')).toContainText('did not answer', { timeout: 15_000 });
  await expect(go).toBeEnabled();
  // Once the page knows that it has stopped, it says so before anybody presses.
  canvas.studio.offline(true);
  await expect(dialog.getByRole('status')).toContainText('The canvas has stopped');
  await expect(go).toBeDisabled();
});

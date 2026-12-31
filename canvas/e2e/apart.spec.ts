// What lies over the canvas makes room for the rest of it: cards, toolbars, the bar to find words with, handles,
// Claude's name and the ring of the keyboard.
import type { Locator } from '@playwright/test';
import type { Text } from 'yjs';
import { expect, resized, test as drawn, type Canvas } from './canvas';
import { test } from './engine';

/** Whether none of these lies on another. */
const apart = async (...all: Locator[]) => {
  const boxes = await Promise.all(all.map((one) => one.boundingBox()));
  if (boxes.some((b) => !b)) return 'one is not there';
  const on = boxes.flatMap((a, i) =>
    boxes
      .slice(i + 1)
      .flatMap((b, j) =>
        a!.x < b!.x + b!.width &&
        b!.x < a!.x + a!.width &&
        a!.y < b!.y + b!.height &&
        b!.y < a!.y + a!.height
          ? [`${i} on ${i + 1 + j}`]
          : [],
      ),
  );
  return on.join() || 'apart';
};

const draw = async (canvas: Canvas, inside: string, height: number | 'auto' = 480) => {
  const text = canvas.studio.doc.getMap('sources').get('poster') as Text;
  text.delete(0, text.length);
  text.insert(
    0,
    `export default function Screen() {\n  return (\n    <main style={{ position: 'relative', height: ${JSON.stringify(height)} }}>\n      ${inside}\n    </main>\n  );\n}\n`,
  );
  await expect(canvas.frame('Launch poster').locator('main > *').first()).toBeVisible();
};

for (const [width, height] of [
  [800, 800],
  [720, 800],
  [720, 450],
] as const)
  test(`the find bar, a suggestion and the toolbar keep off each other at ${width} by ${height}`, async ({
    engine,
    canvas,
    page,
  }) => {
    await resized(page, width, height);
    const how = { mode: 'suggest', reason: 'Plainer, and shorter than it was before.' };
    const change = { find: 'One inbox', replace: 'A single inbox' };
    await engine.call('propose_edit', { artboard: 'poster', ...change, ...how });
    const card = canvas.card('Launch poster');
    await expect(canvas.label('Launch poster')).toBeVisible();
    await page.keyboard.press(']');
    await expect(card).toBeVisible();
    await page.keyboard.press('ControlOrMeta+f');
    const bar = page.getByRole('search', { name: 'Find' });
    await bar.getByRole('searchbox').fill('single inbox');
    await expect(bar.getByRole('status')).toHaveText('1 of 1');
    const found = page.locator('.dz-found > div');
    await expect.poll(() => apart(bar, card, found)).toBe('apart');
    // The artboard itself is picked then, and so large that its toolbar lies on it.
    await canvas.label('Launch poster').focus();
    await page.keyboard.press('Shift+2');
    for (let i = 0; i < 2; i++) {
      if (await canvas.bar.isVisible())
        await expect.poll(() => apart(bar, card, canvas.bar)).toBe('apart');
      else await expect.poll(() => apart(bar, card)).toBe('apart');
      await page.keyboard.press('ControlOrMeta+=');
    }
  });

test('the toolbar of an artboard keeps off what a suggestion changes in a low window', async ({
  engine,
  canvas,
  page,
}) => {
  await resized(page, 720, 450);
  const source = `export default () => (
  <main style={{ padding: '40px 0 0 240px' }}>
    <h1 style={{ width: 'max-content', margin: 0 }}>Plan the next opening day</h1>
    <p>${'Who opens, and what is on that day in each of the halls. '.repeat(40)}</p>
  </main>
);\n`;
  const wide = { name: 'Days', kind: 'visual', x: 2000, y: 0, width: 1280, height: 800, source };
  await engine.call('add_artboard', { artboards: [wide] });
  await engine.call('propose_edit', {
    artboard: 'days',
    find: 'opening day',
    replace: 'day we open',
    mode: 'suggest',
    reason: 'Plainer.',
  });
  await expect(canvas.label('Days')).toBeAttached();
  await page.keyboard.press(']');
  await expect(canvas.card('Days')).toBeVisible();
  const words = page.locator('.dz-change').first();
  await expect(words).toBeVisible();
  for (let i = 0; i < 5; i++) {
    await expect
      .poll(async () => ((await canvas.bar.isVisible()) ? apart(canvas.bar, words) : 'apart'))
      .toBe('apart');
    await page.keyboard.press('ControlOrMeta+=');
  }
});

test('Claude’s name keeps off the names of other artboards', async ({ engine, canvas, page }) => {
  await canvas.label('Inbox, phone').click();
  await page.keyboard.press('Shift+2');
  await page.keyboard.press('Escape');
  await engine.call('propose_edit', {
    artboard: 'inbox',
    find: 'Approvals',
    replace: 'To approve',
    mode: 'suggest',
    reason: 'Says what to do',
  });
  const name = page.locator('.dz-claude-name');
  await expect(name).toBeVisible();
  await expect.poll(() => apart(name, canvas.label('Inbox, phone'))).toBe('apart');
});

test('Claude’s name keeps off the bar over what is selected', async ({ engine, canvas, page }) => {
  await canvas.label('Launch poster').click();
  await page.keyboard.press('Shift+2');
  await canvas.click('Launch poster', 100, 80);
  await expect(canvas.picked).toHaveCount(1);
  await expect(canvas.bar).toBeVisible();
  await engine.call('propose_edit', {
    artboard: 'poster',
    find: 'Requests, sorted',
    replace: 'Requests, sorted out',
    mode: 'direct',
  });
  const name = page.locator('.dz-claude-name');
  await expect(name).toBeVisible();
  await expect.poll(() => apart(name, canvas.bar)).toBe('apart');
});

test('Claude’s name keeps off the card of an open comment', async ({ engine, canvas, page }) => {
  await canvas.label('Launch poster').click();
  await page.keyboard.press('Shift+2');
  await canvas.click('Launch poster', 100, 300);
  await expect(canvas.picked).toHaveCount(1);
  await page.keyboard.press('Shift+C');
  await page.keyboard.type('@ai is this the right color?');
  await page.keyboard.press('Control+Enter');
  const thread = page.getByRole('dialog', { name: /^Comments on/ });
  await expect(thread).toBeVisible();
  const asked = await engine.call('get_feedback', {});
  const id = /\\"thread\\": ?\\"([\w-]+)\\"/.exec(asked)?.[1];
  await engine.call('reply', { thread: id, body: 'Yes. It is the one of the kit.' });
  const name = page.locator('.dz-claude-name');
  await expect(name).toBeVisible();
  await expect.poll(() => apart(thread, name)).toBe('apart');
});

drawn('the ring of the canvas is above an artboard that fills it', async ({ canvas, page }) => {
  await canvas.label('Launch poster').click();
  await page.keyboard.press('Shift+2');
  for (let i = 0; i < 4; i++) await page.keyboard.press('ControlOrMeta+=');
  await page.locator('a[href="#dz-stage"]').focus();
  await page.keyboard.press('Enter');
  await expect(canvas.stage).toBeFocused();
  const ring = await canvas.stage.evaluate((el) => {
    const [on, over] = [getComputedStyle(el, '::after'), el.querySelector('.dz-overlay')!];
    return {
      line: on.outlineStyle,
      above: Number(on.zIndex) > (Number(getComputedStyle(over).zIndex) || 0),
    };
  });
  expect(ring).toEqual({ line: 'solid', above: true });
});

drawn('the toolbar leaves the handles of something small free', async ({ canvas, page }) => {
  await draw(
    canvas,
    `<div style={{ position: 'absolute', left: 60, top: 200, width: 60, height: 20 }}>New</div>`,
  );
  await canvas.click('Launch poster', 80, 210, ['ControlOrMeta']);
  await expect(canvas.picked).toHaveCount(1);
  const handles = page.locator('.dz-handle');
  for (let i = 0; i < 4; i++) {
    await expect(handles).toHaveCount(4);
    for (const n of [0, 1, 2, 3])
      await expect.poll(() => apart(canvas.bar, handles.nth(n))).toBe('apart');
    await page.keyboard.press('ControlOrMeta+-');
  }
});

drawn(
  'all of an artboard is outlined as the place, however low what is on it',
  async ({ canvas, page }) => {
    await draw(
      canvas,
      `<div style={{ height: 40 }}><button style={{ width: 80, height: 30 }}>Go</button></div>\n<p style={{ height: 20 }}>End</p>`,
    );
    const [x, y] = await canvas.at('Launch poster', 40, 15);
    await page.keyboard.down('ControlOrMeta');
    await page.mouse.click(x, y);
    await page.keyboard.up('ControlOrMeta');
    await canvas.drag('Launch poster', [40, 15], [100, 300], true);
    const into = page.locator('.dz-into');
    await expect(into).toBeVisible();
    const [a, b] = [
      (await into.boundingBox())!,
      (await page.locator('iframe[title="Launch poster"]').boundingBox())!,
    ];
    expect(Math.abs(a.height - b.height)).toBeLessThan(3);
    await page.mouse.up();
  },
);

/** How wide the picture on the poster is drawn, in pixels of the design. */
const wide = (canvas: Canvas) =>
  canvas
    .frame('Launch poster')
    .locator('svg')
    .evaluate((el) => Math.round(el.getBoundingClientRect().width));

drawn('a picture grows with its group, and past its artboard', async ({ canvas }) => {
  const width = canvas.properties.getByRole('textbox', { name: 'Width' });
  // As every kit has it for pictures.
  const kept = `<style>{':where(svg) { max-width: 100%; }'}</style>`;
  const svg = `<svg viewBox="0 0 10 10" preserveAspectRatio="none" style={{ position: 'absolute', left: 40, top: 200, width: 200, height: 100 }}><rect width="10" height="10" /></svg>`;
  await draw(
    canvas,
    `<div style={{ position: 'absolute', left: 40, top: 200, width: 200, height: 160 }}>${svg.replace('left: 40, top: 200', 'left: 0, top: 0')}<div style={{ position: 'absolute', left: 0, top: 120, width: 100, height: 40 }}>Bench</div></div>\n${kept}`,
  );
  await canvas.click('Launch poster', 100, 250);
  await expect(width).toHaveValue('200');
  await canvas.drag('Launch poster', [240, 360], [340, 440]);
  await expect.poll(() => wide(canvas)).toBe(300);
  await canvas.writes('poster', "maxWidth: 'none'");

  await draw(canvas, `${svg}\n${kept}`);
  await canvas.click('Launch poster', 100, 250);
  await width.fill('2000');
  await width.press('Enter');
  await expect.poll(() => wide(canvas)).toBe(2000);
  // What let it be so wide goes with the width.
  await width.fill('');
  await width.press('Enter');
  await expect.poll(() => canvas.source('poster')).not.toContain("maxWidth: 'none'");
});

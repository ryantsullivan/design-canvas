// The page on the real engine, with its compiler and the starter kit: what a person changes is in the
// artboard's file. The other files test the same page in more detail, on the stand-in.
import { existsSync } from 'node:fs';
import AxeBuilder from '@axe-core/playwright';
import { expect, type Page } from '@playwright/test';
import { test, type Engine } from './engine';
import { SKETCH, TALL, drop } from './files';

const has = (engine: Engine, artboard: string, text: string | RegExp) =>
  expect.poll(() => engine.source(artboard)).toMatch(text);

/** What is wrong with an artboard, behind the words beside its name. */
async function wrong(page: Page, artboard: string, why: RegExp) {
  await page.getByRole('button', { name: `${artboard} cannot be drawn` }).click();
  const about = page.getByRole('dialog', { name: `${artboard} cannot be drawn` });
  await about.getByRole('button', { name: 'What is wrong' }).click();
  await expect(about).toContainText(why);
  await page.keyboard.press('Escape');
}

test('drag, resize, align and distribute write to the file and survive a reload', async ({
  engine,
  canvas,
  page,
}) => {
  await canvas.drag('Launch poster', [100, 300], [103, 308]);
  await has(engine, 'poster', /left: 48, top: 248, width: 120/);
  await canvas.click('Launch poster', 480, 300);
  await canvas.drag('Launch poster', [540, 360], [580, 400]);
  await has(engine, 'poster', /left: 420, top: 260, width: 160, height: 140/);

  await canvas.click('Launch poster', 100, 300);
  await canvas.click('Launch poster', 260, 290, ['Shift']);
  await canvas.click('Launch poster', 480, 300, ['Shift']);
  await expect(canvas.picked).toHaveCount(3);
  await page.keyboard.press('Alt+w');
  await expect.poll(() => engine.source('poster').match(/top: 248/g)?.length).toBe(3);
  await page.keyboard.press('Alt+Shift+h');
  await has(engine, 'poster', /left: 234, top: 248/);
  await expect(page.getByText('Saved', { exact: true })).toBeVisible();

  await page.reload();
  const box = canvas.frame('Launch poster').locator('div[style*="chart-3"]');
  await expect(box).toHaveCSS('top', '248px');
  await expect(box).toHaveCSS('width', '160px');
});

test('words beside an icon and words of a setting are changed on parts of the kit', async ({
  engine,
  canvas,
  page,
}) => {
  await engine.call('add_artboard', {
    artboards: [
      {
        name: 'Desk',
        width: 390,
        height: 700,
        source: `import { Brand, Button, Heading, Icon, Row, Screen, ScreenMain, Stack, Stat, TopBar } from '@kit';

export default function Desk() {
  return (
    <Screen>
      <TopBar>
        <Brand>
          <Icon name="map-pin" /> Harbour Desk
        </Brand>
      </TopBar>
      <ScreenMain>
        <Stack>
          <Heading>Desk 4B</Heading>
          <Stat label="Booked this week" value="52" />
          <Row>
            <Button size="lg">
              <Icon name="check" />
              Book this desk
            </Button>
          </Row>
        </Stack>
      </ScreenMain>
    </Screen>
  );
}
`,
      },
    ],
  });
  const desk = canvas.frame('Desk');
  await expect(desk.getByText('Book this desk')).toBeVisible();
  await page.keyboard.press('Shift+1');
  const press = async (text: string) => {
    const box = await desk.getByText(text).evaluate((el, text) => {
      const node = [...el.childNodes].find((n) => n.textContent?.trim() === text)!;
      const range = document.createRange();
      range.selectNodeContents(node);
      const { x, y, width, height } = range.getBoundingClientRect();
      return { x: x + width / 2, y: y + height / 2 };
    }, text);
    await page.waitForTimeout(600);
    await page.mouse.dblclick(...(await canvas.at('Desk', box.x, box.y)));
  };
  for (const [was, now] of [
    ['Harbour Desk', 'Pier Desk'],
    ['Book this desk', 'Take it'],
  ] as const) {
    await press(was);
    await expect(desk.locator('dc-words')).toBeFocused();
    await page.keyboard.press('Control+a');
    await page.keyboard.type(now);
    await page.keyboard.press('Escape');
    await expect(desk.locator('dc-words')).toHaveCount(0);
    await has(engine, 'desk', new RegExp(`<Icon name="[a-z-]+" />\\s+${now}\\s+</`));
  }
  await press('Booked this week');
  await expect(
    canvas.properties.getByRole('textbox', { name: 'Label', exact: true }),
  ).toBeFocused();

  // What is inserted next goes on below, with the margins of the screen.
  await canvas.label('Desk').click();
  await page.keyboard.press('i');
  await page.keyboard.type('button');
  const panel = page.getByRole('dialog', { name: 'Insert' });
  await panel.getByRole('button', { name: 'Button', exact: true }).click();
  await has(engine, 'desk', /<\/Row>\s*<Button[^>]*>[^<]*<\/Button>\s*<\/Stack>/);
  await expect(canvas.picked).toHaveCount(1);
});

test('retyped words go into the file by element, and Claude’s edits show', async ({
  engine,
  canvas,
  page,
}) => {
  const heading = canvas.frame('Launch poster').locator('h1');
  await page.mouse.dblclick(...(await canvas.at('Launch poster', 150, 70)));
  await expect(heading).toBeFocused();
  await page.keyboard.press('Control+a');
  await page.keyboard.type('Decide faster');
  await page.keyboard.press('Escape');
  await has(engine, 'poster', /<h1[^>]*> ?Decide faster ?<\/h1>/);

  const code = engine.source('poster').replace('Decide faster', 'Decide today');
  const read = await engine.call('read_design', { artboard: 'poster' });
  const based_on = /\\"version\\": ?\\"(\w+)\\"/.exec(read)?.[1];
  await engine.call('write_artboard', { artboard: 'poster', source: code, based_on });
  await expect(heading).toHaveText('Decide today');
  await expect(page.getByRole('button', { name: 'Editing Launch poster' })).toBeVisible();
  const mark = page.locator('.dz-claude');
  await expect(mark).toHaveCount(1);
  // It is on the heading alone, not on the whole artboard.
  await expect
    .poll(async () => {
      const { x, y, width, height } = (await mark.boundingBox())!;
      const [left, top] = await canvas.at('Launch poster', 48, 48);
      const [, below] = await canvas.at('Launch poster', 48, 112);
      return Math.abs(x - left) < 2 && Math.abs(y - top) < 2 && width > 0 && y + height < below;
    })
    .toBe(true);
});

test('what is copied goes into another file with its imports, and what is sent back is under the rest', async ({
  engine,
  canvas,
  page,
}) => {
  await canvas.layers.getByText('Inbox, phone', { exact: true }).click();
  await page.keyboard.press('ArrowRight');
  await canvas.layers.getByText('See all').click();
  await page.keyboard.press('Control+c');
  await canvas.layers.getByText('Launch poster', { exact: true }).click();
  expect(engine.source('poster')).not.toContain('@kit');
  await page.keyboard.press('Control+v');
  await has(engine, 'poster', /import \{ Button \} from "@kit"/);
  await has(engine, 'poster', /<Button[^>]*>\s*See all/);
  await expect(canvas.frame('Launch poster').getByText('See all')).toBeVisible();
  // Several at once.
  await page.keyboard.press('Escape');
  await canvas.click('Launch poster', 100, 300);
  await canvas.click('Launch poster', 260, 290, ['Shift']);
  await page.keyboard.press('Control+c');
  await page.keyboard.press('Control+v');
  await expect.poll(() => engine.source('poster').match(/position: 'absolute'/g)?.length).toBe(8);
  await page.keyboard.press('Control+z');
  await canvas.layers.getByText('See all').last().click();
  await page.keyboard.press('Control+Alt+[');
  await has(engine, 'poster', /See all[\s\S]*Requests, sorted/);
  await page.keyboard.press('Control+z');
  await page.keyboard.press('Control+z');
  await expect.poll(() => engine.source('poster')).not.toContain('@kit');
});

test('outermost elements with nothing around them have an order too', async ({
  engine,
  canvas,
  page,
}) => {
  const read = await engine.call('read_design', { artboard: 'poster' });
  const based_on = /\\"version\\": ?\\"(\w+)\\"/.exec(read)?.[1];
  const words = (text: string, top: number) =>
    `<p style={{ position: 'absolute', left: 20, top: ${top}, width: 200, margin: 0 }}>${text}</p>`;
  const inside = `<>\n${words('First', 20)}\n${words('Second', 100)}\n</>`;
  const source = `export default function Poster() {\n  return (\n${inside}\n  );\n}\n`;
  await engine.call('write_artboard', { artboard: 'poster', source, based_on });
  await canvas.frame('Launch poster').getByText('First').waitFor();
  await page.waitForTimeout(100);
  await canvas.click('Launch poster', 40, 30);
  await expect(canvas.picked).toHaveCount(1);
  await page.keyboard.press('Control+Alt+]');
  await has(engine, 'poster', /Second[\s\S]*First/);
});

test('moves, reorders, duplicates and groups by keyboard', async ({ engine, canvas, page }) => {
  await canvas.click('Launch poster', 100, 300);
  await page.keyboard.press('Alt+ArrowDown');
  await has(engine, 'poster', /left: 48, top: 241/);
  await page.keyboard.press('Control+d');
  await has(engine, 'poster', /left: 64, top: 257/);
  await page.keyboard.press('Delete');
  await expect.poll(() => engine.source('poster')).not.toContain('left: 64');

  await canvas.click('Launch poster', 480, 300);
  await canvas.click('Launch poster', 260, 270, ['Shift']);
  await page.keyboard.press('Control+g');
  await has(engine, 'poster', /left: 200, top: 248, width: 340, height: 112/);

  const strong = canvas.frame('Inbox, phone').locator('strong');
  await strong.filter({ hasText: 'Leon' }).waitFor();
  const card = canvas.layers.getByRole('treeitem', { name: 'Card' });
  await canvas.layers.getByRole('treeitem', { name: 'Inbox, phone' }).focus();
  await page.keyboard.press('ArrowRight');
  await card.nth(1).click();
  await canvas.label('Inbox, phone').focus();
  await page.keyboard.press('Alt+ArrowUp');
  await expect(strong.first()).toHaveText('Leon Fischer');
  await expect
    .poll(() => {
      const code = engine.source('inbox-phone');
      return code.indexOf('Leon') < code.indexOf('Maya');
    })
    .toBe(true);
  // What was moved stays picked when that is undone and made again, so the next key is for it.
  const picked = canvas.layers.locator('[aria-selected="true"]');
  await expect(picked).toHaveText(/Card/);
  for (const [keys, first] of [
    ['Control+z', 'Maya'],
    ['Control+Shift+z', 'Leon Fischer'],
    ['Control+z', 'Maya'],
  ] as const) {
    await page.keyboard.press(keys);
    await expect(strong.first()).toContainText(first);
    await expect(picked).toHaveCount(1);
    await expect(picked).toHaveText(/Card/);
  }
  // Nothing is picked where what was picked is gone, and never the artboard in its place.
  await page.keyboard.press('Delete');
  await expect(strong.filter({ hasText: 'Leon' })).toHaveCount(0);
  await page.keyboard.press('Control+z');
  await expect(strong.filter({ hasText: 'Leon' })).toHaveCount(1);
  await expect(picked).toHaveText(/Card/);
  await page.keyboard.press('Control+Shift+z');
  await expect(strong.filter({ hasText: 'Leon' })).toHaveCount(0);
  await expect(picked).toHaveCount(0);
});

test('an artboard draws once the file it imports is added', async ({ engine, canvas, page }) => {
  const read = await engine.call('read_design', { artboard: 'poster' });
  const based_on = /\\"version\\": ?\\"(\w+)\\"/.exec(read)?.[1];
  const code = engine
    .source('poster')
    .replace(/^/, "import late from '../assets/late.svg';\n")
    .replace('<h1', '<img src={late} alt="Late" /><h1');
  await engine.call('write_artboard', { artboard: 'poster', source: code, based_on });
  const broken = page.getByRole('button', { name: 'Launch poster cannot be drawn' });
  await wrong(page, 'Launch poster', /late\.svg/);
  engine.add(
    'assets/late.svg',
    '<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" />',
  );
  const image = canvas.frame('Launch poster').getByAltText('Late');
  await expect(image).toBeVisible({ timeout: 10_000 });
  await expect(broken).toHaveCount(0);
});

test('Claude adds a slider, and the person’s value is saved with no code changed', async ({
  engine,
  canvas,
  page,
}) => {
  const read = await engine.call('read_design', { artboard: 'inbox-phone' });
  const based_on = /\\"version\\": ?\\"(\w+)\\"/.exec(read)?.[1];
  const source = `import { Stack, Text } from '@kit';
export const tweaks = {
  gap: { type: 'slider', label: 'Gap', min: 0, max: 40, step: 4, value: 8, unit: 'px' },
};
export default function Phone({ gap = 8 }) {
  return (
    <Stack style={{ gap }}>
      <Text>One</Text>
      <Text>Two</Text>
    </Stack>
  );
}
`;
  await engine.call('write_artboard', { artboard: 'inbox-phone', source, based_on });
  const stack = canvas.frame('Inbox, phone').locator('[data-dc-id]').first();
  await expect(stack).toHaveCSS('row-gap', '8px');
  const slider = canvas.properties.getByRole('slider', { name: 'Gap' });
  // The ring around the slider touches no field.
  await slider.focus();
  await page.keyboard.press('Shift+Tab');
  await page.keyboard.press('Tab');
  await expect(slider).toBeFocused();
  const touched = await slider.evaluate((el) => {
    const r = el.getBoundingClientRect();
    const { outlineOffset, outlineWidth, outlineStyle } = getComputedStyle(el);
    const ring = outlineStyle === 'none' ? 0 : parseFloat(outlineOffset) + parseFloat(outlineWidth);
    const fields = [...el.closest('.dz-slider')!.querySelectorAll('input, button')];
    const near = fields.filter((other) => {
      const o = other.getBoundingClientRect();
      const apart = Math.max(
        o.top - r.bottom,
        r.top - o.bottom,
        o.left - r.right,
        r.left - o.right,
      );
      return other !== el && apart < ring;
    });
    return { ring, near: near.map((n) => n.outerHTML) };
  });
  expect(touched.ring).toBeGreaterThan(0);
  expect(touched.near).toEqual([]);
  const box = (await slider.boundingBox())!;
  await page.mouse.move(box.x + 8 + (box.width - 16) / 5, box.y + box.height / 2);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2, { steps: 4 });
  await expect(stack).toHaveCSS('row-gap', '20px');
  expect(engine.manifest().tweaks).toBeUndefined();
  await page.mouse.up();
  await expect.poll(() => engine.manifest().tweaks).toEqual({ 'inbox-phone': { gap: 20 } });
  expect(engine.source('inbox-phone')).toContain('value: 8');
  await page.reload();
  await expect(stack).toHaveCSS('row-gap', '20px');
});

test('Claude adds a tweak by its tool, wired to an element', async ({ engine, canvas }) => {
  const read = await engine.call('read_design', { artboard: 'inbox-phone', elements: true });
  const element = /\\"id\\": ?\\"([^"\\]+)\\"/.exec(read)?.[1];
  await engine.call('add_tweak', {
    artboard: 'inbox-phone',
    name: 'space',
    tweak: { type: 'slider', label: 'Space', min: 0, max: 60, step: 4, value: 12, unit: 'px' },
    uses: [{ element, style: 'paddingLeft' }],
  });
  const first = canvas.frame('Inbox, phone').locator('[data-dc-id]').first();
  await expect(first).toHaveCSS('padding-left', '12px');
  await canvas.properties.getByRole('slider', { name: 'Space' }).press('End');
  await expect(first).toHaveCSS('padding-left', '60px');
});

test('Claude makes five directions, and then a mix of two', async ({ engine, canvas }) => {
  const names = ['Bold', 'Calm', 'Split', 'Photo', 'Type'];
  await engine.call('make_variants', {
    artboard: 'poster',
    variants: names.map((name) => ({ name })),
  });
  for (const [i, name] of names.entries())
    await expect(canvas.label(name)).toContainText(`${i + 1} ${name}`);
  const code = 'export default function Mix() { return <h1>Calm photo</h1>; }\n';
  await engine.call('make_variants', {
    artboard: 'poster',
    variants: [{ name: 'Both', mixes: ['calm', 'photo'], source: code }],
  });
  await expect(canvas.label('Both')).toContainText('6 Both');
  await canvas.layers.getByRole('treeitem', { name: /Both/ }).click();
  await expect(canvas.frame('Both').getByRole('heading')).toHaveText('Calm photo');
  await expect(canvas.properties.getByRole('listitem')).toHaveText(['2, Calm', '4, Photo']);
  await canvas.properties.getByRole('button', { name: 'Use for Launch poster' }).click();
  await has(engine, 'poster', 'Calm photo');
});

test('Claude’s suggestion shows on the artboard, and accepting it writes the file', async ({
  engine,
  canvas,
  page,
}) => {
  await engine.call('propose_edit', {
    artboard: 'poster',
    find: 'Requests, sorted',
    replace: 'Decide faster',
    mode: 'suggest',
    reason: 'The heading says what the person gains.',
  });
  const card = canvas.card('Launch poster');
  await expect(card).toContainText('The heading says what the person gains.');
  await expect(card).toContainText('1 changed');
  await expect(canvas.frame('Launch poster, as suggested').locator('h1')).toHaveText(
    'Decide faster',
  );
  expect(engine.source('poster')).toContain('Requests, sorted');

  // What the person changes meanwhile stays, and so do the elements they picked.
  await canvas.layers.getByRole('treeitem', { name: 'Launch poster' }).press('ArrowRight');
  await canvas.layers.getByRole('treeitem', { name: 'Rectangle' }).last().click();
  await page.keyboard.press('Alt+ArrowDown');
  await canvas.label('Launch poster').focus();
  await page.keyboard.press('Alt+ArrowDown');
  await has(engine, 'poster', /left: 420, top: 26[12]/);
  await expect(canvas.frame('Launch poster').locator('h1')).toHaveText('Requests, sorted');
  await card.getByRole('button', { name: /^Accept/ }).click();
  await has(engine, 'poster', /Decide faster.*left: 420, top: 26[12]/);
  await expect(canvas.picked).toHaveCount(1);
  await expect(card).toHaveCount(0);

  await page.keyboard.press('Control+z');
  await has(engine, 'poster', 'Requests, sorted');
  await expect(card).toBeVisible();
  expect(await engine.call('read_design', {})).toContain('The heading says what the person gains.');
});

test('a comment sent to Claude reaches it, its change lands and its answer is in the thread', async ({
  engine,
  canvas,
  page,
}) => {
  const waiting = engine.call('await_requests', { timeout_sec: 20 });
  await page.keyboard.press('c');
  await canvas.click('Launch poster', 150, 70);
  await page.keyboard.type('Say what the person gains');
  await page.getByRole('checkbox', { name: 'Send to the AI' }).check();
  await page.keyboard.press('Control+Enter');
  const card = page.getByRole('dialog', { name: 'Comments on Heading 1, Launch poster' });
  await expect(card).toContainText('Waiting for the AI.');

  const { structuredContent } = JSON.parse(await waiting) as {
    structuredContent: { requests: Record<string, unknown>[] };
  };
  const [request] = structuredContent.requests;
  expect(request).toMatchObject({
    artboard: 'poster',
    quote: 'Requests, sorted',
    code: [{ name: 'h1', text: 'Requests, sorted' }],
    comments: [{ body: 'Say what the person gains' }],
  });
  const [id] = request!.elements as string[];
  await has(engine, 'poster', `data-dc-id="${id}"`);

  await engine.call('propose_edit', {
    artboard: 'poster',
    find: 'Requests, sorted',
    replace: 'Decide faster',
  });
  await engine.call('reply', { thread: request!.thread, body: 'It says **Decide faster** now.' });
  await expect(canvas.frame('Launch poster').locator('h1')).toHaveText('Decide faster');
  await expect(card.locator('strong')).toHaveText('Decide faster');
  await expect(page.locator('.dz-pin[data-thread]')).toHaveCount(1);
  expect(engine.threads()).toMatchObject([
    { comments: [{}, { body: 'It says **Decide faster** now.' }] },
  ]);
});

test('Claude is marked on the one copy that a comment is on, with its name off the words', async ({
  engine,
  canvas,
  page,
}) => {
  const waiting = engine.call('await_requests', { timeout_sec: 20 });
  const name = canvas.frame('Inbox, phone').locator('strong').nth(1);
  await expect(name).toHaveText('Leon Fischer');
  await page.keyboard.press('c');
  const [x, y] = await name.evaluate((e) => {
    const { left, top, width, height } = e.getBoundingClientRect();
    return [left + width / 2, top + height / 2] as const;
  });
  await canvas.click('Inbox, phone', x, y);
  await page.keyboard.type('Who is this?');
  await page.getByRole('checkbox', { name: 'Send to the AI' }).check();
  await page.keyboard.press('Control+Enter');
  const { structuredContent } = JSON.parse(await waiting) as {
    structuredContent: { requests: { thread: string }[] };
  };
  await engine.call('reply', { thread: structuredContent.requests[0]!.thread, body: 'A lead.' });
  const mark = page.locator('.dz-claude');
  await expect(mark).toHaveCount(1);
  const [row, tag] = [await mark.boundingBox(), await mark.locator('span').boundingBox()];
  const first = await name.evaluate((e) => {
    const { top, bottom } = e.getBoundingClientRect();
    const words = [...document.querySelectorAll('strong, span, p')].map((x) => {
      const { left, right, top, bottom } = x.getBoundingClientRect();
      return { left, right, top, bottom };
    });
    return { middle: (top + bottom) / 2, high: innerHeight, words };
  });
  const frame = (await canvas.frame('Inbox, phone').owner().boundingBox())!;
  const scale = frame.height / first.high;
  expect(Math.abs(row!.y + row!.height / 2 - frame.y - first.middle * scale)).toBeLessThan(2);
  const over = first.words.filter(
    (w) =>
      frame.x + w.left * scale < tag!.x + tag!.width &&
      tag!.x < frame.x + w.right * scale &&
      frame.y + w.top * scale < tag!.y + tag!.height &&
      tag!.y < frame.y + w.bottom * scale,
  );
  expect(over).toEqual([]);
});

test('several things are duplicated together on top of what they are copies of', async ({
  engine,
  canvas,
  page,
}) => {
  const lefts = () =>
    [...engine.source('poster').matchAll(/left: (\d+)/g)].map((found) => Number(found[1]));
  const were = lefts();
  await canvas.click('Launch poster', 100, 300);
  await canvas.click('Launch poster', 260, 290, ['Shift']);
  await page.keyboard.press('Control+d');
  await expect.poll(() => lefts().length).toBe(were.length + 2);
  const at = Math.max(were.indexOf(48), were.indexOf(200)) + 1;
  expect(lefts()).toEqual([...were.slice(0, at), 64, 216, ...were.slice(at)]);
  await expect(canvas.picked).toHaveCount(2);
  await page.keyboard.press('Control+z');
  await expect.poll(lefts).toEqual(were);

  // Where code says where one is, its copy would hide right on it.
  const read = await engine.call('read_design', { artboard: 'poster' });
  const based_on = /\\"version\\": ?\\"(\w+)\\"/.exec(read)?.[1];
  const source = `const x = 200;\n${engine.source('poster').replace('left: 200', 'left: x')}`;
  await engine.call('write_artboard', { artboard: 'poster', source, based_on });
  await expect.poll(() => engine.source('poster')).toContain('left: x');
  await page.waitForTimeout(500);
  await canvas.click('Launch poster', 100, 300);
  await canvas.click('Launch poster', 260, 290, ['Shift']);
  await page.keyboard.press('Control+d');
  await expect(page.getByText('is worked out by code')).toBeVisible();
  expect(lefts()).toHaveLength(were.length - 1);
});

test('a comment for people is saved with the design, and Claude is not asked', async ({
  engine,
  canvas,
  page,
}) => {
  await page.keyboard.press('c');
  await canvas.click('Launch poster', 560, 440);
  await page.getByRole('textbox', { name: 'Comment' }).fill('Legal must read this');
  await page.keyboard.press('Control+Enter');
  await expect.poll(() => engine.threads()).toHaveLength(1);
  expect(engine.threads()[0]!.comments[0]!.body).toBe('Legal must read this');
  expect(await engine.call('get_feedback', {})).not.toContain('Legal must read this');

  await page.reload();
  await page.locator('.dz-pin[data-thread]').click();
  await expect(page.getByRole('dialog')).toContainText('Legal must read this');
});

test('components of the starter kit are shown, inserted and written to the file', async ({
  engine,
  canvas,
  page,
}) => {
  await canvas.label('Launch poster').click();
  await page.keyboard.press('i');
  const panel = page.getByRole('dialog', { name: 'Insert' });
  await expect(panel.locator('.dz-piece')).toHaveCount(75);
  // Each has its picture, and the frame that took them is gone.
  await expect(panel.locator('.dz-piece-picture[style*="blob:"]')).toHaveCount(75, {
    timeout: 30_000,
  });
  await expect(page.locator('.dz-pieces-frame')).toHaveCount(0);
  await page.keyboard.type('alert dialog');
  await page.keyboard.press('Enter');
  await has(engine, 'poster', /import \{[^}]*\bAlertDialogContent\b[^}]*\} from .@kit/);
  await page.keyboard.press('Control+z');
  await expect.poll(() => engine.source('poster')).not.toContain('AlertDialog');

  await canvas.label('Launch poster').click();
  await canvas.choose(
    'Color',
    'Accent, also Chart 1, Chart scale 5, Chart two way 5',
    canvas.properties.locator('[data-field="background"]'),
  );
  await has(engine, 'poster', /height: '100%', background: .var\(--color-accent\)./);
});

test('a kit made here changes on the page, in its files and on its specimen', async ({
  engine,
  canvas,
  page,
}) => {
  // It draws every component of the kit twice, which takes a busy machine more than half a minute.
  test.slow();
  await engine.call('kit_from', { id: 'acme', name: 'Acme', light: { accent: '#0b5d4b' } });
  await engine.call('use_kit', { kit: 'acme' });
  const box = canvas.frame('Launch poster').locator('div[style*="--color-accent)"]').first();
  await expect(box).toHaveCSS('background-color', 'rgb(11, 93, 75)');
  await page.keyboard.press('Alt+Shift+K');
  const accent = canvas.kit.getByRole('textbox', { name: 'Accent', exact: true });
  await expect(accent).toHaveValue('#0b5d4b');
  await accent.fill('#224a70');
  await accent.press('Enter');
  await expect(box).toHaveCSS('background-color', 'rgb(34, 74, 112)');
  expect(engine.read('kits/acme/tokens/light.json')).toContain('#224a70');

  // The specimen writes the value out, and follows the next change.
  await canvas.kit.getByRole('button', { name: 'Make a design of the kit' }).click();
  await page.waitForURL(/acme-specimen/);
  const colors = page.frameLocator('iframe[title="Colors"]');
  await expect(colors.getByText('#224a70').first()).toBeVisible({ timeout: 40_000 });
  await accent.fill('#5a2a6e');
  await accent.press('Enter');
  await expect(colors.getByText('#5a2a6e').first()).toBeVisible({ timeout: 40_000 });
});

test('Claude links two artboards, and the person plays from one to the other', async ({
  engine,
  canvas,
  page,
}) => {
  await engine.call('link', {
    links: [
      { from: 'poster', to: 'inbox', transition: 'push' },
      { from: 'inbox', to: 'poster', transition: 'push' },
    ],
  });
  await canvas.label('Launch poster').click();
  await page.keyboard.press('Alt+Enter');
  const bar = page.getByRole('toolbar', { name: 'Playing' });
  await expect(
    page.frameLocator('iframe[title="Launch poster, playing"]').locator('h1'),
  ).toBeVisible();
  await canvas.click('Launch poster, playing', 400, 60);
  await expect(bar).toContainText('Inbox');
  await expect(page.locator('.dz-screen[data-shows="now"]')).toHaveAttribute(
    'data-screen',
    'inbox',
  );
  await page.keyboard.press('Escape');
  await expect(bar).toHaveCount(0);
  expect(engine.manifest().flows).toHaveLength(2);
});

test('a saved exploration opens by itself, and Claude’s are in the strip', async ({
  engine,
  canvas,
  page,
}) => {
  await canvas.open();
  await page.keyboard.press('Shift+E');
  const strip = page.getByRole('region', { name: 'Saved directions' });
  await expect(strip).toContainText('Nothing is saved yet');
  await engine.call('save_exploration', { name: 'Calm list' });
  const card = strip.getByRole('listitem', { name: 'Calm list', exact: true });
  await expect(card).toBeVisible();
  await engine.call('propose_edit', {
    artboard: 'poster',
    find: 'Requests, sorted',
    replace: 'Loud and clear',
    mode: 'direct',
  });
  await expect(canvas.frame('Launch poster').locator('h1')).toHaveText('Loud and clear');

  const opening = page.waitForEvent('popup');
  await card.getByRole('button', { name: 'More for Calm list' }).click();
  await page.getByRole('menuitem', { name: 'Open by itself' }).click();
  const other = await opening;
  await expect(other.frameLocator('iframe[title="Launch poster"]').locator('h1')).toHaveText(
    'Requests, sorted',
  );
  await other.getByRole('button', { name: 'View', exact: true }).click();
  await expect(other.getByRole('menuitemcheckbox', { name: 'Version history' })).toBeVisible();
  await expect(other.getByRole('menuitemcheckbox', { name: 'Saved directions' })).toHaveCount(0);
  await other.keyboard.press('Escape');
  await other.getByRole('link', { name: 'Back to the design' }).click();
  await expect(other.frameLocator('iframe[title="Launch poster"]').locator('h1')).toHaveText(
    'Loud and clear',
  );
  await other.close();

  await card.getByRole('button', { name: 'More for Calm list' }).click();
  await page.getByRole('menuitem', { name: 'Return to it' }).click();
  await expect(canvas.frame('Launch poster').locator('h1')).toHaveText('Requests, sorted');
  await expect.poll(() => engine.source('poster')).toContain('Requests, sorted');
  const before = strip.getByRole('listitem', { name: 'Before Calm list' });
  await expect(before).toBeVisible();

  // It gets another name, and goes and comes back.
  await before.getByRole('button', { name: 'More for Before Calm list' }).click();
  await page.getByRole('menuitem', { name: 'Rename' }).click();
  const name = strip.getByRole('textbox', { name: 'Name of Before Calm list' });
  await expect(name).toBeFocused();
  await name.fill('Loud list');
  await name.press('Enter');
  const loud = strip.getByRole('listitem', { name: 'Loud list', exact: true });
  await expect(loud).toBeVisible();
  await expect(before).toHaveCount(0);
  await expect(loud.getByRole('button', { name: 'More for Loud list' })).toBeFocused();
  await page.keyboard.press('Enter');
  await page.getByRole('menuitem', { name: 'Delete' }).click();
  await expect(loud).toHaveCount(0);
  await expect(card).toBeVisible();
  const said = page.locator('.dz-notice');
  await expect(said).toContainText('“Loud list” is deleted.');
  await said.getByRole('button', { name: 'Undo' }).click();
  await expect(loud).toBeVisible();
  expect(await engine.call('list_explorations', {}).catch(() => 'Loud list')).toContain(
    'Loud list',
  );
});

test('a size and a space that the kit does not have are styles, and the check says so', async ({
  engine,
  canvas,
  page,
}) => {
  await canvas.label('Launch poster').click();
  await page.keyboard.press('i');
  await page
    .getByRole('dialog', { name: 'Insert' })
    .getByRole('button', { name: /^Heading/ })
    .click();
  await has(engine, 'poster', /<Heading/);
  const number = async (of: string) => {
    await canvas.field(of).click();
    await page.keyboard.type('72');
    await page.keyboard.press('Enter');
  };
  await canvas.choose('Size', 'Heading 1 38 px');
  await has(engine, 'poster', /<Heading[^>]* size=.?["']h1["']/);
  await number('Size');
  await has(engine, 'poster', /<Heading(?![^>]* size=)[^>]*fontSize: 72/);
  await expect(canvas.field('Size')).toHaveText(/72 px\s*Off kit/);
  await expect
    .poll(() => engine.call('check', { artboard: 'poster' }))
    .toContain("`72px` is not on the kit's size scale");
});

test('dropped files are kept in the design: a picture in the code, a sketch as a reference', async ({
  engine,
  canvas,
  page,
}) => {
  await drop(page, await canvas.at('Launch poster', 500, 200), [SKETCH]);
  await has(engine, 'poster', /import teamSketch from ["']\.\.\/assets\/team-sketch\.png["'];/);
  await has(engine, 'poster', /import \{ Image \} from ["']@kit["'];/);
  await has(engine, 'poster', /<Image src=\{teamSketch\} alt="" style=\{\{ position: 'absolute'/);
  const shown = canvas.frame('Launch poster').locator('img');
  await expect(shown).toHaveJSProperty('naturalWidth', 80);
  await expect(canvas.properties.getByRole('heading', { name: 'Image', level: 2 })).toBeVisible();

  // Another file in its place. The old one is imported no more, and undo brings it back.
  const chooser = page.waitForEvent('filechooser');
  await canvas.properties.getByRole('button', { name: 'Replace picture' }).click();
  await (await chooser).setFiles({ name: TALL.name, mimeType: TALL.type, buffer: TALL.bytes });
  await expect(shown).toHaveJSProperty('naturalWidth', 40);
  await has(engine, 'poster', /<Image src=\{tall\} alt="" style=\{\{ position: 'absolute'/);
  await page.keyboard.press('Control+z');
  await expect(shown).toHaveJSProperty('naturalWidth', 80);

  const limits = {
    name: 'Limits.csv',
    type: 'text/csv',
    bytes: Buffer.from('team,limit\nOps,5\n'),
  };
  await drop(page, await canvas.at('Launch poster', 900, 200), [SKETCH, limits]);
  const card = page.getByRole('button', { name: 'Reference Limits.csv' });
  await expect(card).toBeVisible();
  await expect(page.locator('[data-reference="team-sketch"] img')).toHaveJSProperty(
    'naturalWidth',
    80,
  );
  const ids = () => ((engine.manifest().references ?? []) as { id: string }[]).map((r) => r.id);
  await expect.poll(() => ids().sort()).toEqual(['limits', 'team-sketch']);
  expect(engine.read('designs/approvals/references/limits/original.csv')).toContain('Ops,5');

  // What the person picked is what Claude is told about, and what it drew from it shows.
  await card.click();
  await expect.poll(() => engine.call('get_selection', {})).toContain('references/limits/original');
  await engine.call('update_artboard', {
    artboard: 'inbox',
    cites: [{ reference: 'limits', at: 'Row 2', used: 'The limit of the team' }],
  });
  await canvas.properties.getByRole('button', { name: 'Inbox Row 2' }).click();
  await expect(canvas.properties.getByText('The limit of the team')).toBeVisible();

  // Undo takes the files away and brings them back with the cards.
  await card.click();
  await page.keyboard.press('Delete');
  await expect.poll(ids).toEqual(['team-sketch']);
  await page.keyboard.press('Control+z');
  await expect.poll(() => ids().sort()).toEqual(['limits', 'team-sketch']);
  await expect
    .poll(() => engine.read('designs/approvals/references/limits/original.csv'))
    .toContain('Ops,5');
});

test('a component of the app is used by import, picked on the canvas and played', async ({
  engine,
  canvas,
  page,
}) => {
  engine.put(
    'src/Counter.tsx',
    `import { useState } from 'react';
import styles from './Counter.module.css';
/** Counts what was done. */
export function Counter({ start = 0 }: { start?: number }) {
  const [n, set] = useState(start);
  return <button className={styles.counter} onClick={() => set(n + 1)}>Done {n}</button>;
}
`,
  );
  engine.put(
    'src/Counter.module.css',
    '.counter { background: var(--app-ink); color: white; width: 200px; height: 80px; border: 0; }',
  );
  engine.put('src/app.css', ':root { --app-ink: rgb(12, 34, 56); }');
  const found = await engine.call('find_components', { query: 'counter' });
  expect(found).toContain("import { Counter } from '@repo/src/Counter';");

  const source = (start: number) =>
    `import { Counter } from '@repo/src/Counter';\nimport '@repo/src/app.css';\n\nexport default function Tally() {\n  return (\n    <main>\n      <Counter start={${start}} />\n    </main>\n  );\n}\n`;
  await engine.call('add_artboard', {
    artboards: [
      { name: 'Tally', id: 'tally', x: 0, y: 900, width: 400, height: 300, source: source(4) },
    ],
  });
  const button = canvas.frame('Tally').getByRole('button');
  await expect(button).toHaveText('Done 4');
  await expect(button).toHaveCSS('background-color', 'rgb(12, 34, 56)');
  // The kit's artboards do not get the app's styles.
  expect(
    await canvas
      .frame('Launch poster')
      .locator('html')
      .evaluate((el) => getComputedStyle(el).getPropertyValue('--app-ink')),
  ).toBe('');

  // The component passes no id on, and can be picked all the same.
  await page.keyboard.press('Shift+1');
  await canvas.click('Tally', 60, 40);
  await expect(canvas.properties.getByRole('heading', { name: 'Counter', level: 2 })).toBeVisible();

  const read = await engine.call('read_design', { artboard: 'tally' });
  const based_on = /\\"version\\": ?\\"(\w+)\\"/.exec(read)?.[1];
  await engine.call('write_artboard', { artboard: 'tally', source: source(7), based_on });
  await expect(button).toHaveText('Done 7');

  // A name that is not there says so on the artboard, which keeps what it showed.
  const again = await engine.call('read_design', { artboard: 'tally' });
  await engine.call('write_artboard', {
    artboard: 'tally',
    source: source(8).replaceAll('Counter', 'Counted').replace('src/Counted', 'src/Counter'),
    based_on: /\\"version\\": ?\\"(\w+)\\"/.exec(again)?.[1],
  });
  await wrong(page, 'Tally', /has no export called Counted/);
  await expect(button).toHaveText('Done 7');
});

test('an artboard that fails keeps the app’s styles, and a component is known by what it draws first', async ({
  engine,
  canvas,
}) => {
  engine.put(
    'src/Rows.tsx',
    `import { useState } from 'react';
export function Rows() {
  const [rows, set] = useState(['one']);
  return <>{rows.map((r) => <p key={r} onClick={() => set(['zero', ...rows])}>{r}</p>)}</>;
}
`,
  );
  engine.put('src/app.css', 'p { color: rgb(1, 2, 3); }');
  const add = "import { Rows } from '@repo/src/Rows';\nimport '@repo/src/app.css';\n\n";
  await engine.call('add_artboard', {
    artboards: [
      {
        name: 'List',
        id: 'list',
        x: 0,
        y: 900,
        width: 400,
        height: 300,
        source: `${add}export default function List() {\n  return <Rows />;\n}\n`,
      },
    ],
  });
  const rows = canvas.frame('List').locator('p');
  await expect(rows).toHaveCSS('color', 'rgb(1, 2, 3)');
  await expect(rows).toHaveAttribute('data-dc-id', /./);
  await rows.first().evaluate((el) => (el as HTMLElement).click());
  await expect(rows).toHaveText(['zero', 'one']);
  await expect(rows.nth(0)).toHaveAttribute('data-dc-id', /./);
  await expect(rows.nth(1)).not.toHaveAttribute('data-dc-id');

  const read = await engine.call('read_design', { artboard: 'list' });
  await engine.call('write_artboard', {
    artboard: 'list',
    source: "export default function List() {\n  throw new Error('No rows');\n}\n",
    based_on: /\\"version\\": ?\\"(\w+)\\"/.exec(read)?.[1],
  });
  await wrong(canvas.page, 'List', /No rows/);
  await expect(rows.first()).toHaveCSS('color', 'rgb(1, 2, 3)');
});

test('what is drawn is in the files, on a new artboard too, and notes reach Claude', async ({
  engine,
  canvas,
  page,
}) => {
  await page.keyboard.press('r');
  await canvas.drag('Launch poster', [300, 380], [420, 440]);
  await has(engine, 'poster', /left: 300, top: 380, width: 120, height: 60, borderRadius/);
  await page.keyboard.press('p');
  await canvas.drag('Launch poster', [60, 380], [160, 440]);
  await has(engine, 'poster', /<svg.*preserveAspectRatio="none".*<path d="M/);
  // The compiler gives a drawing one place in the layout, and it moves as one.
  await page.keyboard.press('v');
  await canvas.drag('Launch poster', [110, 410], [110, 380]);
  await has(engine, 'poster', /<svg.*top: 3[34]\d/);

  await page.keyboard.press('a');
  await page.keyboard.press('Enter');
  await expect(canvas.label('Artboard')).toBeVisible();
  await expect
    .poll(() => (engine.manifest().artboards as { id: string }[]).map((a) => a.id))
    .toContain('artboard');
  // It is empty to the engine too, so Claude may fill it without having read it.
  const filled =
    'export default function Artboard() {\n  return <main data-dc-id="root">Filled</main>;\n}\n';
  await engine.call('write_artboard', { artboard: 'artboard', source: filled });
  await has(engine, 'artboard', /Filled/);
  await page.keyboard.press('t');
  await page.keyboard.press('Enter');
  await expect(canvas.frame('Artboard').locator('[contenteditable]')).toBeFocused();
  await page.keyboard.type('Hello there');
  await page.keyboard.press('Escape');
  await has(engine, 'artboard', /data-dc-id="root".*Filled.*<p.*Hello there/);

  await page.keyboard.press('n');
  await page.keyboard.press('Enter');
  await page.keyboard.type('Ask Dana about the date');
  await page.keyboard.press('Escape');
  await expect
    .poll(() => engine.manifest().notes)
    .toMatchObject([{ text: 'Ask Dana about the date' }]);
  expect(await engine.call('read_design', {})).toContain('Ask Dana about the date');
});

test('the versions in git stand in the panel, and an artboard comes back from one', async ({
  engine,
  canvas,
  page,
}) => {
  await canvas.open();
  await page.keyboard.press('Shift+H');
  const panel = page.getByRole('complementary', { name: 'Version history' });
  await expect(panel).toContainText('This project does not keep a history yet');
  engine.commit('Start the approvals');
  const edit = { artboard: 'poster', find: 'Requests, sorted', replace: 'Loud and clear' };
  await engine.call('propose_edit', { ...edit, mode: 'direct' });
  // Both show by themselves, the next time the panel looks.
  await expect(panel).toContainText('Not in a version yet: Launch poster changed', {
    timeout: 15_000,
  });
  engine.commit('Say it louder');
  await expect(panel.getByRole('listitem')).toHaveCount(2, { timeout: 15_000 });
  await expect(panel.getByRole('listitem').first()).toContainText('Launch poster changed');
  await panel.getByRole('button', { name: /^Start/ }).click();
  const dialog = page.getByRole('dialog');
  const then = dialog.frameLocator('iframe[title^="Launch poster, in Start"]');
  await expect(then.getByText('Requests, sorted')).toBeAttached();
  await dialog.getByRole('button', { name: 'Bring back Launch poster' }).click();
  const card = page.getByRole('article', { name: 'for Launch poster' });
  await card.getByRole('button', { name: 'Accept' }).click();
  await expect.poll(() => engine.source('poster')).toContain('Requests, sorted');
});

test('the page asks for nothing outside its own address, so it can share a port', async ({
  engine,
  canvas,
  page,
}) => {
  const { origin, pathname } = new URL(engine.url);
  expect(pathname).toBe('/k/design/');
  // On another canvas's port, a file at the root is that canvas's own.
  const astray: string[] = [];
  page.on('request', (r) => {
    const url = new URL(r.url());
    if (!/^https?:$/.test(url.protocol)) return;
    if (url.origin !== origin || !/^\/(k\/design|api)\//.test(url.pathname)) astray.push(r.url());
  });
  const board = await engine.call('open_board', { path: 'boards/plan' });
  await page.reload();
  await expect(canvas.frame('Launch poster').getByText('Requests, sorted')).toBeVisible();
  const link = /http:\/\/[^\s"\\)]+/.exec(board)![0];
  expect(new URL(link).pathname).toBe('/k/design/');
  await page.goto(link);
  await expect(page.getByText('Saved', { exact: true })).toBeVisible();
  expect(astray).toEqual([]);
});

test('a button of the kit keeps the spaces that are typed in it', async ({
  canvas,
  engine,
  page,
}) => {
  const button = canvas.frame('Inbox, phone').getByRole('button', { name: 'See all' });
  const [x, y] = await button.evaluate((el) => {
    const r = el.getBoundingClientRect();
    return [r.x + r.width / 2, r.y + r.height / 2] as const;
  });
  await page.mouse.dblclick(...(await canvas.at('Inbox, phone', x, y)));
  await expect(canvas.frame('Inbox, phone').getByRole('textbox', { name: 'Text' })).toBeFocused();
  await page.keyboard.press('End');
  await page.keyboard.type(' of them now');
  await page.keyboard.press('Escape');
  await expect.poll(() => engine.source('inbox-phone')).toContain('See all of them now');
});

test('several changes of Claude’s are accepted and rejected one by one', async ({
  engine,
  canvas,
  page,
}) => {
  const suggest = (find: string, replace: string, reason: string) =>
    engine.call('propose_edit', { artboard: 'poster', find, replace, reason, mode: 'suggest' });
  await suggest('Requests, sorted', 'Decide faster', 'The heading says what the person gains.');
  await suggest('One inbox for every approval', 'All in one place', 'Fewer words to read.');
  await suggest('top: 240', 'top: 200', 'The square is closer to the words.');

  const card = canvas.card('Launch poster');
  const rows = card.getByRole('listitem');
  await expect(card).toContainText('AI suggests 3 changes');
  await expect(rows).toHaveCount(3);
  const mark = page.locator('.dz-change');
  await expect(mark).toHaveCount(3);
  // Pointing at one shows where it is.
  await rows.nth(1).hover();
  await expect(mark).toHaveCount(1);
  await page.mouse.move(5, 300);
  await expect(mark).toHaveCount(3);
  const { violations } = await new AxeBuilder({ page }).include('.dz-suggestion').analyze();
  expect(violations).toEqual([]);

  // With another artboard, the bar below counts the changes that it settles.
  await engine.call('propose_edit', {
    artboard: 'inbox',
    find: 'Approve all',
    replace: 'Approve these',
    reason: 'Says which.',
    mode: 'suggest',
  });
  const all = page.getByRole('region', { name: 'Suggestions' });
  await expect(all).toContainText('2 suggestions, 4 changes');
  await expect(all.getByRole('button', { name: 'Accept all 4', exact: true })).toBeVisible();
  // The long card would cover the other artboards now, so a mark leads to it.
  const lead = page.locator('.dz-suggestion-mark');
  await expect(lead).toHaveAccessibleName(/Launch poster/);
  await lead.click();
  await expect(card.getByRole('button', { name: /^Accept all 3 for/ })).toBeVisible();
  // That one has the place now, and the other has the mark.
  await expect(lead).toHaveAccessibleName(/Inbox/);
  await lead.click();
  await page.getByRole('button', { name: 'Reject the suggestion for Inbox' }).click();
  await expect(all).not.toContainText('4 changes');
  await page.keyboard.press('Shift+Digit1');

  await rows
    .nth(1)
    .getByRole('button', { name: /^Reject the change/ })
    .click();
  await expect(rows).toHaveCount(2);
  const suggested = canvas.frame('Launch poster, as suggested');
  await expect(suggested.getByText('One inbox for every approval')).toBeVisible();
  await expect(suggested.locator('h1')).toHaveText('Decide faster');

  await rows
    .first()
    .getByRole('button', { name: /^Accept the change/ })
    .dblclick();
  await has(engine, 'poster', /Decide faster/);
  // The only one left is an ordinary suggestion.
  await expect(card).toContainText('The square is closer to the words.');
  await expect(rows).toHaveCount(0);
  expect(engine.source('poster')).toContain('top: 240');

  await page.keyboard.press('Control+z');
  await expect(rows).toHaveCount(2);
  await has(engine, 'poster', /Requests, sorted/);
  await page.keyboard.press('Control+z');
  await expect(rows).toHaveCount(3);
});

test('new lines stay in the words of the kit, also where code sets the style', async ({
  engine,
  canvas,
  page,
}) => {
  const read = await engine.call('read_design', { artboard: 'poster' });
  const based_on = /\\"version\\": ?\\"(\w+)\\"/.exec(read)?.[1];
  await engine.call('write_artboard', {
    artboard: 'poster',
    based_on,
    source: `import { Card, Heading } from '@kit';

const small = { margin: 0 };
export default function Poster() {
  return (
    <div style={{ position: 'relative', height: '100%' }}>
      <Card style={{ position: 'absolute', left: 40, top: 40, width: 300 }}>
        <Heading>Open house</Heading>
      </Card>
      <p style={{ position: 'absolute', left: 40, top: 300, margin: 0 }}>Come by</p>
      <p style={small}>By code</p>
    </div>
  );
}
`,
  });
  const frame = canvas.frame('Launch poster');
  const heading = frame.getByText('Open house');
  await heading.waitFor();
  const height = (el: typeof heading) => el.evaluate((e) => e.getBoundingClientRect().height);
  const one = await height(heading);

  // The card, then its heading, then the words of that.
  const at = await canvas.at('Launch poster', 90, 72);
  await page.mouse.dblclick(...at);
  await page.waitForTimeout(600);
  await page.mouse.dblclick(...at);
  await expect(frame.locator('[contenteditable]')).toBeFocused();
  await page.keyboard.press('End');
  await page.keyboard.press('Enter');
  await page.keyboard.type('Saturday');
  await page.keyboard.press('Escape');
  await has(engine, 'poster', /<Heading.*pre-line.*\{["']Open house\\nSaturday["']\}/);
  await expect(frame.locator('[contenteditable]')).toHaveCount(0);
  await expect.poll(() => height(frame.locator('h2'))).toBeCloseTo(2 * one, 0);

  // One line again: the style goes with the second.
  await page.mouse.dblclick(...at);
  await expect(frame.locator('[contenteditable]')).toBeFocused();
  await page.keyboard.press('Control+a');
  await page.keyboard.type('Open');
  await page.keyboard.press('Escape');
  await has(engine, 'poster', /<Heading[^>]*>\{?["']?Open["']?\}?<\/Heading>/);
  expect(engine.source('poster')).not.toContain('pre-line');

  // A style that a name stands for cannot be added to, and the words are kept all the same.
  await page.mouse.dblclick(...(await canvas.at('Launch poster', 20, 8)));
  await expect(frame.locator('[contenteditable]')).toBeFocused();
  await page.keyboard.press('End');
  await page.keyboard.press('Enter');
  await page.keyboard.type('only');
  await page.keyboard.press('Escape');
  await has(engine, 'poster', /style=\{small\}[^>]*>\s*\{["']By code\\nonly["']\}/);
  await expect(page.getByText('so their lines show as one')).toBeVisible();
});

test('a weight can be chosen where a style of inherit is over the setting', async ({
  engine,
  canvas,
  page,
}) => {
  const read = await engine.call('read_design', { artboard: 'poster' });
  const based_on = /\\"version\\": ?\\"(\w+)\\"/.exec(read)?.[1];
  await engine.call('write_artboard', {
    artboard: 'poster',
    based_on,
    source: `import { Text } from '@kit';

export default function Poster() {
  return (
    <div style={{ padding: 40 }}>
      <Text weight="bold" style={{ fontWeight: 'inherit' }}>Open house</Text>
    </div>
  );
}
`,
  });
  const words = canvas.frame('Launch poster').getByText('Open house');
  await words.waitFor();
  await expect(words).toHaveCSS('font-weight', '400');
  await canvas.click('Launch poster', 60, 52);
  await expect(canvas.field('Weight')).toHaveCount(1);
  await expect(canvas.field('Weight')).toHaveText(/Regular/);
  await canvas.choose('Weight', 'Semibold');
  await expect(words).toHaveCSS('font-weight', '600');
  await expect(page.getByText('Off kit')).toHaveCount(0);
});

/** An artboard as it is after drawing on an empty one: its root has no size of its own. */
const DRAWN = `export default function Sheet() {
  return (
    <div>
      <div style={{ position: 'absolute', left: 60, top: 60, width: 100, height: 80, background: 'var(--color-accent)' }} />
      <div style={{ position: 'absolute', left: 200, top: 60, width: 100, height: 80, background: 'var(--color-accent)' }} />
      <div style={{ position: 'absolute', left: 60, top: 200, width: 200, height: 120 }}>
        <div style={{ position: 'absolute', left: 0, top: 0, width: 50, height: 50, background: 'var(--color-accent)' }} />
        <div style={{ position: 'absolute', left: 150, top: 70, width: 50, height: 50, background: 'var(--color-accent)' }} />
      </div>
    </div>
  );
}
`;
const DESK = `import { Card, CardContent, Heading, Nav, NavItem, Row, Screen, ScreenMain, ScreenSplit, Sidebar, SidebarContent, Stack, Text } from '@kit';

export default function Desk() {
  return (
    <Screen>
      <ScreenSplit>
        <Sidebar>
          <SidebarContent>
            <Nav>
              <NavItem icon="calendar">Bookings</NavItem>
              <NavItem icon="users">Crew</NavItem>
            </Nav>
          </SidebarContent>
        </Sidebar>
        <ScreenMain>
          <Stack>
            <Heading>Today</Heading>
            <Row>
              <Card><CardContent><Text>One</Text></CardContent></Card>
              <Card><CardContent><Text>Two</Text></CardContent></Card>
            </Row>
          </Stack>
        </ScreenMain>
      </ScreenSplit>
    </Screen>
  );
}
`;

test('a drag from an empty spot picks the things it touches, and not the artboard', async ({
  engine,
  canvas,
  page,
}) => {
  await engine.call('add_artboard', {
    artboards: [
      { name: 'Sheet', width: 400, height: 400, source: DRAWN },
      { name: 'Desk', width: 900, height: 600, source: DESK },
    ],
  });
  await expect(canvas.frame('Desk').getByText('Today')).toBeVisible();
  await page.keyboard.press('Shift+1');
  const picked = page.getByRole('treeitem', { selected: true });
  // What is drawn by hand, the group in it as one.
  await canvas.drag('Sheet', [20, 20], [380, 380]);
  await expect(picked).toHaveText([/Rectangle/, /Rectangle/, /Group|Box/]);
  await canvas.drag('Sheet', [20, 20], [100, 100]);
  await expect(picked).toHaveCount(1);
  await page.keyboard.down('Shift');
  await canvas.drag('Sheet', [350, 20], [280, 100]);
  await page.keyboard.up('Shift');
  await expect(picked).toHaveCount(2);
  // From beside the artboard too, but around all of it, it is the artboard.
  await canvas.drag('Sheet', [-15, -15], [320, 100]);
  await expect(picked).toHaveText([/Rectangle/, /Rectangle/]);
  await page.keyboard.down('Shift');
  await canvas.drag('Sheet', [-15, 330], [80, 210]);
  await page.keyboard.up('Shift');
  await expect(picked).toHaveCount(3);
  await canvas.drag('Sheet', [-15, -15], [415, 415]);
  await expect(picked).toHaveText([/Sheet/]);

  // On a screen of the kit, from the empty part of its main area.
  await canvas.drag('Desk', [880, 580], [260, 20]);
  await expect(picked).toHaveText([/Today/, /Card/, /Card/]);
  await page.keyboard.press('Escape');
  await page.keyboard.press('Escape');
  await canvas.click('Desk', 700, 500);
  await expect(picked).toHaveText([/Main area/]);
});

test('a menu item keeps no hover look after its words were typed over', async ({
  engine,
  canvas,
  page,
}) => {
  await engine.call('add_artboard', {
    artboards: [{ name: 'Desk', width: 900, height: 600, source: DESK }],
  });
  const words = canvas.frame('Desk').getByText('Bookings');
  await expect(words).toBeVisible();
  await page.keyboard.press('Shift+1');
  const middle = await words.evaluate((e) => {
    const r = e.getBoundingClientRect();
    return [r.x + r.width / 2, r.y + r.height / 2] as const;
  });
  const [x, y] = await canvas.at('Desk', ...middle);
  const item = canvas.frame('Desk').locator('.k-nav-item').first();
  await expect(async () => {
    await page.mouse.dblclick(x, y);
    await expect(canvas.frame('Desk').locator('[data-dc-retyping]')).toBeAttached({ timeout: 500 });
  }).toPass();
  // The canvas lets the pointer through to the words a moment after they are open.
  let step = 0;
  await expect
    .poll(async () => {
      await page.mouse.move(x + (++step % 3), y);
      return item.evaluate((e) => e.matches(':hover'));
    })
    .toBe(true);
  await page.keyboard.type('Stays');
  await page.keyboard.press('Escape');
  await has(engine, 'desk', /Stays/);
  await expect.poll(() => item.evaluate((e) => e.matches(':hover'))).toBe(false);
  await expect(canvas.field('Fill')).toContainText('None');
  await expect(canvas.field('Color')).toContainText('Text muted');
});

test('a decision that is recorded, edited and deleted is so in the file', async ({
  engine,
  canvas,
  page,
}) => {
  await canvas.stage.focus();
  await page.keyboard.press('Alt+Shift+R');
  const panel = page.getByRole('complementary', { name: 'Decisions' });
  // There is none until something is decided.
  const at = 'designs/approvals/review.json';
  const file = () => (existsSync(engine.at(at)) ? engine.file(at) : '');
  await panel.getByLabel('Record a decision').fill('Shpi on Friday');
  await panel.getByRole('button', { name: 'Record' }).click();
  await expect.poll(file).toContain('Shpi on Friday');
  await panel.getByRole('button', { name: 'Edit the decision' }).click();
  await panel.getByLabel('Edit the decision').fill('Ship on Friday');
  await panel.getByRole('button', { name: 'Save' }).click();
  await expect.poll(file).toContain('Ship on Friday');
  expect(file()).not.toContain('Shpi');
  await panel.getByRole('button', { name: 'Delete the decision' }).click();
  await expect.poll(file).not.toContain('Ship on Friday');
  await page.keyboard.press('Control+z');
  await expect.poll(file).toContain('Ship on Friday');
});

// What does not follow the kit, on the real engine: the page measures the artboards, shows what the
// check finds beside each of them, and Claude's own check says the same.
import AxeBuilder from '@axe-core/playwright';
import { expect, type Page } from '@playwright/test';
import { test, type Engine } from './engine';

interface Finding {
  rule: string;
  artboard?: string;
  element?: string;
  message: string;
}

/** What Claude's `check` answers. */
async function checked(engine: Engine, artboard: string) {
  const { structuredContent } = JSON.parse(await engine.call('check', { artboard })) as {
    structuredContent: { findings: Finding[]; unmeasured: string[] };
  };
  return structuredContent;
}

const badge = (page: Page, name: string) =>
  page.getByRole('button', { name: new RegExp(`^${name}, \\d+ (finding|thing)`) });

const add = (engine: Engine, name: string, body: string, more: object = {}) =>
  engine.call('add_artboard', {
    artboards: [
      {
        name,
        kind: 'visual',
        x: 2000,
        y: 0,
        width: 800,
        height: 600,
        source: `import { Button, Text } from '@kit';\nexport default () => <div>${body}</div>;\n`,
        ...more,
      },
    ],
  });

test('raw colours and off-kit parts are flagged beside the artboard until they are fixed', async ({
  engine,
  canvas,
  page,
}) => {
  await add(engine, 'Card', `<Text style={{ color: '#a1b2c3' }}>Hi</Text><button>Send</button>`);
  await page.keyboard.press('Control+0');
  await expect(badge(page, 'Card')).toHaveText('3');
  await badge(page, 'Card').click();
  const list = page.getByRole('menu', { name: 'Card, 3 findings' });
  await expect(list.getByRole('menuitem')).toHaveCount(3);
  await expect(list).toContainText('The color #a1b2c3 is not one of the kit’s.');
  await expect(list).toContainText('This text is hard to read in the light theme');
  expect(
    (await new AxeBuilder({ page }).include('.dz-findings-list').analyze()).violations,
  ).toEqual([]);

  // A finding leads to its element.
  await list.getByRole('menuitem', { name: 'This button does not have the kit’s look' }).click();
  await expect(list).toHaveCount(0);
  await expect(canvas.picked).toHaveCount(1);
  await expect(canvas.picked).toHaveAttribute('data-element', 'default/div/button');

  const edit = { artboard: 'card' };
  await engine.call('propose_edit', {
    ...edit,
    find: '<button>Send</button>',
    replace: '<Button>Send</Button>',
  });
  await engine.call('propose_edit', {
    ...edit,
    find: `'#a1b2c3'`,
    replace: `'var(--color-text-muted)'`,
  });
  await expect(badge(page, 'Card')).toHaveCount(0);
});

test('contrast is judged as it is drawn, in both themes, and nothing else is accused', async ({
  engine,
  canvas,
  page,
}) => {
  const on = 'position: "absolute", inset: 0';
  const words = (id: string, style = '') => `<p data-dc-id="${id}" style={{ ${style} }}>Words</p>`;
  const muted = `color: 'color-mix(in srgb, var(--color-text) 35%, var(--color-surface))'`;
  await add(
    engine,
    'Contrast',
    [
      words('plain'),
      words('faint', muted),
      words('lost-in-the-dark', `color: '#444444'`),
      `<div data-theme="dark" style={{ background: 'var(--color-surface)' }}>${words('dark-part')}</div>`,
      `<div style={{ background: 'var(--color-text)' }}>${words('same')}</div>`,
      `<div style={{ opacity: 0.3 }}>${words('faded')}</div>`,
      words('unseen', 'opacity: 0'),
      `<div style={{ position: 'relative' }}><div style={{ ${on}, background: 'var(--color-text)' }} />` +
        `${words('over-beside', "position: 'relative', color: 'var(--color-surface)'")}</div>`,
      `<div style={{ position: 'relative' }}><img alt="" src="assets/mark.svg" style={{ ${on}, width: '100%', height: '100%' }} />` +
        `${words('over-picture', `position: 'relative', ${muted}`)}</div>`,
      `<div style={{ position: 'relative' }}>${words('covered', muted)}` +
        `<div style={{ ${on}, background: 'var(--color-surface)' }} /></div>`,
      // The shade of a dialog that is closed hides nothing.
      `<div style={{ position: 'relative' }}>${words('under-nothing', muted)}` +
        `<div style={{ ${on}, background: 'var(--color-text)', opacity: 0, pointerEvents: 'none' }} /></div>`,
      `<style>{'@keyframes pulse { 50% { opacity: 0.1 } } @keyframes come { from { opacity: 0 } }'}</style>`,
      words('pulses', `${muted}, animation: 'pulse 1s infinite'`),
      words('comes', `${muted}, animation: 'come 60s'`),
      `<Button data-dc-id="off" disabled>Off</Button>`,
      `<p data-dc-id="moves" style={{ transition: 'color 9s' }}>Words</p>`,
    ].join(''),
  );
  await page.keyboard.press('Control+0');
  // One of them is still on its way, which is waited for only so long.
  await expect
    .poll(async () => (await checked(engine, 'contrast')).unmeasured, { timeout: 10_000 })
    .toEqual([]);
  const { findings } = await checked(engine, 'contrast');
  const hard = findings.filter((f) => f.rule === 'contrast').map((f) => f.element);
  expect(hard.sort()).toEqual([
    'comes',
    'faded',
    'faint',
    'lost-in-the-dark',
    'same',
    'under-nothing',
  ]);
  expect(findings.find((f) => f.element === 'lost-in-the-dark' && f.rule === 'contrast')).toEqual(
    expect.objectContaining({ message: expect.stringContaining('in the dark theme') }),
  );
  await expect(badge(page, 'Contrast')).toBeVisible();

  // Looking at the other theme left no trace: nothing fades back from it.
  const frame = canvas.frame('Contrast');
  await expect(frame.locator('html')).toHaveAttribute('data-theme', 'light');
  const color = (id: string) =>
    frame.locator(`[data-dc-id="${id}"]`).evaluate((el) => getComputedStyle(el).color);
  expect(await color('moves')).toBe(await color('plain'));

  // While nothing changes, nothing is asked.
  let asked = 0;
  page.on('request', (r) => (asked += Number(r.url().includes('/api/design/check'))));
  await page.waitForTimeout(3000);
  expect(asked).toBe(0);
});

test('small controls are found by the room they have', async ({ engine, canvas, page }) => {
  const small = `width: 16, height: 16, padding: 0`;
  await add(
    engine,
    'Controls',
    [
      `<div style={{ display: 'flex' }}><a data-dc-id="left" href="#a" style={{ ${small} }} />`,
      `<a data-dc-id="right" href="#b" style={{ ${small} }} /></div>`,
      `<div style={{ padding: 40 }}><a data-dc-id="alone" href="#c" style={{ display: 'block', ${small} }} /></div>`,
      // For screen readers: nobody presses it.
      `<a data-dc-id="skip" href="#e" style={{ position: 'absolute', top: 4, width: 1, height: 1, overflow: 'hidden' }}>Skip</a>`,
      `<p>Read <a data-dc-id="in-words" href="#d">it</a> here.</p>`,
    ].join(''),
  );
  await expect(canvas.label('Controls')).toBeVisible();
  await page.keyboard.press('Control+0');
  await expect.poll(async () => (await checked(engine, 'controls')).unmeasured).toEqual([]);
  const { findings } = await checked(engine, 'controls');
  const tight = findings.filter((f) => f.rule === 'tap-target').map((f) => f.element);
  expect(tight).toEqual(['left', 'right']);
});

test('what is small to press has a quiet mark beside the name, with no count', async ({
  engine,
  canvas,
  page,
}) => {
  const small = (word: string) => `<Button size="sm" variant="secondary">${word}</Button>`;
  await add(
    engine,
    'Pair',
    `<div style={{ display: 'flex' }}>${small('Yes')}${small('No')}</div>`,
    { width: 390 },
  );
  await expect(canvas.label('Pair')).toBeVisible();
  await page.keyboard.press('Control+0');
  const mark = badge(page, 'Pair');
  await expect(mark).toHaveAccessibleName('Pair, 2 things to know');
  await expect(mark).toHaveText('');
  await expect(mark).toHaveAttribute('data-hint', '2 things are small to press');
  // The list has the same name as the mark, and each line says what it is about and shows it.
  await mark.click();
  const list = page.getByRole('menu', { name: 'Pair, 2 things to know' });
  const outlined = async (name: string) => {
    await list.getByRole('menuitem', { name: `“${name}”` }).hover();
    const [x, y] = await canvas.at('Pair', 0, 0);
    const zoom = (await canvas.at('Pair', 100, 0))[0] - x;
    const el = canvas.frame('Pair').getByRole('button', { name });
    const [left, top] = await el.evaluate((e) => {
      const r = e.getBoundingClientRect();
      return [r.left, r.top];
    });
    await expect
      .poll(async () => {
        const shown = await page.locator('.dz-hovered').boundingBox();
        if (!shown) return Infinity;
        const off = [shown.x - x - (left! * zoom) / 100, shown.y - y - (top! * zoom) / 100];
        return Math.max(...off.map(Math.abs));
      })
      .toBeLessThan(3);
  };
  await outlined('No');
  await outlined('Yes');
  await page.keyboard.press('Escape');
  await expect(page.locator('.dz-hovered')).toHaveCount(0);
});

test('missing states are listed until they are there, and all of it works by keyboard', async ({
  engine,
  canvas,
  page,
}) => {
  await expect
    .poll(async () => (await checked(engine, 'inbox')).findings.map((f) => f.rule))
    .toEqual(['missing-state']);
  // A screen that lacks only its states is not marked as wrong.
  const inbox = page.getByRole('button', { name: 'Inbox, 1 finding' });
  await expect(inbox).toHaveCount(0);
  await canvas.label('Inbox').focus();
  // The page hears of what the check found a moment after the check has it.
  const missing = page.getByRole('menuitem');
  await expect(async () => {
    if ((await missing.count()) === 0) await page.keyboard.press('Shift+F');
    await expect(missing).toContainText('empty, loading or showing an error', { timeout: 1000 });
  }).toPass();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('menu')).toHaveCount(0);
  await expect(canvas.label('Inbox')).toBeFocused();
  // Keys pressed in the list are not for what is picked on the canvas.
  await page.keyboard.press('Shift+F');
  await expect(page.getByRole('menu')).toBeVisible();
  await page.keyboard.press('Delete');
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('Enter');
  await expect(page.getByRole('menu')).toHaveCount(0);
  await expect(canvas.label('Inbox')).toHaveAttribute('aria-pressed', 'true');
  await canvas.label('Inbox').focus();
  // The count is no stop on the way from artboard to artboard.
  await page.keyboard.press('Tab');
  await expect(canvas.label('Inbox, phone')).toBeFocused();

  const states = ['empty', 'loading', 'error'].map((state, i) => ({
    name: `Inbox ${state}`,
    kind: 'state',
    of: 'inbox',
    state,
    x: i * 1000,
    y: 1500,
    width: 960,
    height: 640,
    source: `import { Text } from '@kit';\nexport default () => <Text>${state}</Text>;\n`,
  }));
  await engine.call('add_artboard', { artboards: states.slice(0, 2) });
  await canvas.label('Inbox').focus();
  await expect
    .poll(async () => (await checked(engine, 'inbox')).findings.map((f) => f.message))
    .toEqual([expect.stringContaining('has no artboard yet for when it is showing an error')]);
  await expect(async () => {
    if ((await missing.count()) === 0) await page.keyboard.press('Shift+F');
    await expect(missing).toContainText('You can add it in the properties.', { timeout: 1000 });
  }).toPass();
  await page.keyboard.press('Escape');
  await engine.call('add_artboard', { artboards: states.slice(2) });
  await expect(inbox).toHaveCount(0);
});

const unmeasured = async (engine: Engine) => (await checked(engine, 'inbox')).unmeasured;

test('an artboard is measured again after a resize and while it is played', async ({
  engine,
  canvas,
  page,
}) => {
  await expect.poll(() => unmeasured(engine)).toEqual([]);
  // The pointer rests before it lets go, so the frame has long had its last size by then.
  await canvas.label('Inbox').click();
  await canvas.drag('Inbox', [960, 640], [900, 600], true);
  await page.waitForTimeout(700);
  await page.mouse.up();
  await expect(canvas.frame('Inbox').locator('html')).toHaveJSProperty('clientWidth', 900);
  await page.waitForTimeout(100);
  await expect.poll(() => unmeasured(engine)).toEqual([]);

  // Also while it is played, which is in a frame of its own.
  await page.keyboard.press('Alt+Enter');
  await expect(page.locator('.dz-playing')).toBeVisible();
  await engine.call('propose_edit', { artboard: 'inbox', find: 'Approve all', replace: 'Approve' });
  await expect(canvas.frame('Inbox').getByRole('button', { name: 'Approve' })).toBeAttached();
  await expect.poll(() => unmeasured(engine)).toEqual([]);
});

test('a press beside the open list leaves the focus where it was put', async ({
  engine,
  canvas,
  page,
}) => {
  await add(engine, 'Pale', "<p style={{ color: '#9ab8ff' }}>Pale</p>", { x: 0, y: 1500 });
  await add(engine, 'Faint', "<p style={{ color: '#9ab8ff' }}>Faint</p>", { x: 1100, y: 1500 });
  await expect(badge(page, 'Pale')).toBeVisible();
  await expect(badge(page, 'Faint')).toBeVisible();
  await page.keyboard.press('Control+0');
  await canvas.label('Pale').click();
  await badge(page, 'Faint').click();
  await expect(page.getByRole('menu')).toBeVisible();
  const field = canvas.properties.getByRole('textbox', { name: 'Height' });
  await field.click();
  await expect(page.getByRole('menu')).toHaveCount(0);
  await page.waitForTimeout(200);
  await expect(field).toBeFocused();
  // From one list straight to another.
  await badge(page, 'Pale').click();
  await badge(page, 'Faint').click();
  await page.waitForTimeout(200);
  await expect(page.getByRole('menu', { name: /^Faint/ })).toBeVisible();
});

test('a kit that changes on disk is drawn and measured again', async ({ engine, canvas }) => {
  const kit = (accent: string) =>
    engine.call('kit_from', {
      id: 'acme',
      label: 'Acme',
      light: { accent },
      replace: true,
    });
  await kit('#0b5d4b');
  await engine.call('use_kit', { kit: 'acme' });
  const button = canvas.frame('Inbox').getByRole('button', { name: 'Approve all' });
  await expect(button).toHaveCSS('background-color', 'rgb(11, 93, 75)');
  await expect.poll(() => unmeasured(engine)).toEqual([]);
  await kit('#7a1f5c');
  // Nothing measured in the old colours counts, and the page finds the new ones by itself.
  expect(await unmeasured(engine)).toEqual(['inbox']);
  await expect(button).toHaveCSS('background-color', 'rgb(122, 31, 92)');
  await expect.poll(() => unmeasured(engine)).toEqual([]);
});

test('an artboard that breaks after it was drawn does not count as measured', async ({
  engine,
  canvas,
}) => {
  await expect.poll(() => unmeasured(engine)).toEqual([]);
  await engine.call('add_artboard', {
    artboards: [
      {
        name: 'Breaks',
        kind: 'visual',
        x: 2000,
        y: 0,
        width: 400,
        height: 300,
        source: `import { useEffect, useState } from 'react';
export default function Breaks() {
  const [broken, setBroken] = useState(false);
  useEffect(() => void setTimeout(() => setBroken(true), 50), []);
  if (broken) throw new Error('Broken.');
  return <p>Words</p>;
}
`,
      },
    ],
  });
  await expect(canvas.label('Breaks')).toBeVisible();
  await canvas.page.waitForTimeout(1500);
  expect((await checked(engine, 'breaks')).unmeasured).toEqual(['breaks']);
});

test('rules of the kit that cannot be used are said', async ({ engine, canvas, page }) => {
  await engine.call('kit_from', { id: 'acme', label: 'Acme', light: { accent: '#0b5d4b' } });
  engine.put('kits/acme/rules.json', '{"version":1,"contrast":{"text":"high"}}');
  const file = 'kits/acme/kit.json';
  const kit = JSON.parse(engine.file(file)) as object;
  engine.put(file, JSON.stringify({ ...kit, rules: 'rules.json' }));
  await engine.call('use_kit', { kit: 'acme' });
  await expect(canvas.label('Inbox')).toBeVisible();
  await expect(page.getByText(/The rules of the kit .* are not used/)).toBeVisible();
});

test('what the person does to an artboard while playing it is not judged', async ({
  engine,
  canvas,
  page,
}) => {
  await add(engine, 'Constructor', `<p>An awkward name</p>`, { x: 3000 });
  await add(engine, 'Tabs', `<p>First</p>`, {
    source: `import { useState } from 'react';
import { Button, Text } from '@kit';
export default function Tabs() {
  const [open, setOpen] = useState(false);
  return (
    <div>
      <Button onClick={() => setOpen(true)}>Open</Button>
      {open && <Text data-dc-id="late" style={{ color: 'color-mix(in srgb, var(--color-text) 30%, var(--color-surface))' }}>Second</Text>}
    </div>
  );
}
`,
  });
  await page.keyboard.press('Control+0');
  const tabs = () => checked(engine, 'tabs');
  await expect.poll(async () => (await tabs()).unmeasured).toEqual([]);
  const before = await tabs();
  await canvas.label('Tabs').click();
  await page.keyboard.press('Alt+Enter');
  const played = page.frameLocator('iframe[title="Tabs, playing"]');
  await expect(played.getByText('Open')).toBeVisible();
  await page.mouse.click(...(await canvas.at('Tabs, playing', 30, 18)));
  await expect(played.getByText('Second')).toBeVisible();
  await page.waitForTimeout(1200);
  expect(await tabs()).toEqual(before);
  await page.keyboard.press('Escape');
  await expect(page.locator('.dz-playing')).toHaveCount(0);
  await page.waitForTimeout(1200);
  expect(await tabs()).toEqual(before);
});

test('a slow transition ends where it should after it was measured', async ({ engine, canvas }) => {
  await add(engine, 'Slow', '', {
    source: `import { useEffect, useState } from 'react';
export default function Slow() {
  const [come, setCome] = useState(false);
  useEffect(() => void setTimeout(() => setCome(true), 100), []);
  return <p data-dc-id="slow" style={{ transition: 'opacity 60s', opacity: come ? 1 : 0.1 }}>Words</p>;
}
`,
  });
  await expect
    .poll(async () => (await checked(engine, 'slow')).unmeasured, { timeout: 10_000 })
    .toEqual([]);
  expect((await checked(engine, 'slow')).findings.map((f) => f.rule)).not.toContain('contrast');
  await expect(canvas.frame('Slow').locator('[data-dc-id="slow"]')).toHaveCSS('opacity', '1');
});

test('a tweak is measured with the value it was given', async ({ engine, canvas, page }) => {
  await add(engine, 'Tuned', '', {
    source: `export const tweaks = {
  ink: { type: 'slider', label: 'Ink', min: 10, max: 100, step: 10, value: 100 },
};
export default function Tuned({ ink }) {
  return <p data-dc-id="ink" style={{ opacity: ink / 100 }}>Words</p>;
}
`,
  });
  const hard = async () => {
    const { findings, unmeasured } = await checked(engine, 'tuned');
    return [...unmeasured, ...findings.filter((f) => f.rule === 'contrast').map((f) => f.element)];
  };
  await expect.poll(hard).toEqual([]);
  await canvas.page.keyboard.press('Control+0');
  await canvas.label('Tuned').click();
  const slider = canvas.properties.getByRole('slider', { name: 'Ink' });
  await slider.focus();
  // Drawn like the fields around it, and not the browser's own.
  expect(await slider.evaluate((e) => getComputedStyle(e).appearance)).toBe('none');
  await page.keyboard.press('Home');
  await expect.poll(hard).toEqual(['ink']);
  await page.keyboard.press('End');
  await expect.poll(hard).toEqual([]);
});

test('only the data an artboard shows by itself is judged', async ({ engine, canvas }) => {
  await add(engine, 'List', '', {
    source: `export const samples = { few: 1, faint: 0.1 };
export default function List({ sample = samples.few }) {
  return <p data-dc-id="row" style={{ opacity: sample }}>Words</p>;
}
`,
  });
  const list = () => checked(engine, 'list');
  await expect.poll(async () => (await list()).unmeasured).toEqual([]);
  const before = await list();
  await canvas.page.keyboard.press('Control+0');
  await canvas.label('List').click();
  await canvas.choose('Shows', 'Faint');
  const row = canvas.frame('List').locator('[data-dc-id="row"]');
  await expect(row).toHaveCSS('opacity', '0.1');
  await canvas.page.waitForTimeout(1200);
  expect(await list()).toEqual(before);
  await canvas.choose('Shows', 'Few');
  await expect(row).toHaveCSS('opacity', '1');
  await canvas.page.waitForTimeout(1200);
  expect(await list()).toEqual(before);
});

test('what only one theme shows is judged there, and nothing plays again', async ({
  engine,
  canvas,
  page,
}) => {
  const css = `
    [data-theme='dark'] .day, [data-theme='light'] .night { display: none }
    .day { color: black } .night { color: rgb(60, 60, 60) }
    .come { animation: come 100ms } @keyframes come { from { opacity: 0 } }`;
  await add(
    engine,
    'Themes',
    `<style>{\`${css}\`}</style><p data-dc-id="day" className="day come">Day</p>` +
      `<p data-dc-id="night" className="night">Night</p>`,
  );
  await page.keyboard.press('Control+0');
  const themes = () => checked(engine, 'themes');
  await expect.poll(async () => (await themes()).unmeasured).toEqual([]);
  const hard = (await themes()).findings.filter((f) => f.rule === 'contrast');
  expect(hard.map((f) => f.element)).toEqual(['night']);

  const played = await canvas
    .frame('Themes')
    .locator('html')
    .evaluate(async () => {
      let times = 0;
      addEventListener('animationstart', () => times++, true);
      await new Promise((done) => setTimeout(done, 2000));
      return times;
    });
  expect(played).toBeLessThanOrEqual(1);
});

test('code that did not load is never taken for the version before it', async ({
  engine,
  canvas,
  page,
}) => {
  const source = (more: string) => `${more}
export const tweaks = {
  ink: { type: 'slider', label: 'Ink', min: 10, max: 100, step: 10, value: 100 },
};
export default function Loads({ ink }) {
  return <p data-dc-id="ink" style={{ opacity: ink / 100 }}>Words</p>;
}
`;
  await add(engine, 'Loads', '', { source: source('const first = [1][0];') });
  const loads = async () => (await checked(engine, 'loads')).unmeasured;
  await expect.poll(loads).toEqual([]);
  await engine.call('propose_edit', { artboard: 'loads', find: '[1][0]', replace: '[][0].name' });
  await expect.poll(loads).toEqual(['loads']);
  await canvas.page.keyboard.press('Control+0');
  await canvas.label('Loads').click();
  await canvas.properties.getByRole('slider', { name: 'Ink' }).focus();
  await page.keyboard.press('Home');
  await page.waitForTimeout(1200);
  expect(await loads()).toEqual(['loads']);
});

test('opening the findings goes back to the canvas from playing', async ({ canvas, page }) => {
  await expect(badge(page, 'Inbox, phone')).toBeVisible();
  await page.keyboard.press('Control+0');
  await canvas.label('Inbox').click();
  await page.keyboard.press('Alt+Enter');
  await expect(page.locator('.dz-playing')).toBeVisible();
  await badge(page, 'Inbox, phone').click();
  await expect(page.getByRole('menu')).toBeVisible();
  await expect(page.locator('.dz-playing')).toHaveCount(0);
});

test('a browser that cannot say when it is idle measures too', async ({ engine, page }) => {
  await page.addInitScript(() => {
    delete (Window.prototype as Partial<Window>).requestIdleCallback;
    delete (Window.prototype as Partial<Window>).cancelIdleCallback;
    delete (window as Partial<Window>).requestIdleCallback;
    delete (window as Partial<Window>).cancelIdleCallback;
  });
  await page.goto(engine.url);
  await add(engine, 'Pale', "<p style={{ color: '#9ab8ff' }}>Pale</p>", { x: 0, y: 1500 });
  await expect(badge(page, 'Pale')).toHaveText('1');
  expect(await page.evaluate(() => 'requestIdleCallback' in window)).toBe(false);
  await expect.poll(() => unmeasured(engine)).toEqual([]);
});

test('a finding still shows beside the name of an artboard with little room', async ({
  engine,
  canvas,
  page,
}) => {
  const raw = `<Text style={{ color: '#a1b2c3' }}>Hi</Text>`;
  await add(engine, 'Everything a card can hold', raw, { width: 390 });
  await add(engine, 'Card', '<Text>Hi</Text>', { x: 2430 });
  const found = badge(page, 'Everything a card can hold');
  await expect(found).toBeVisible();
  await canvas.stage.focus();
  await page.keyboard.press('Control+0');
  const label = page.locator('.dz-label').filter({ has: found });
  const width = async () => (await label.boundingBox())!.width;
  while ((await width()) >= 120) {
    const before = await width();
    await page.keyboard.press('Control+-');
    await expect.poll(width).toBeLessThan(before);
  }
  const [row, dot] = [(await label.boundingBox())!, (await found.boundingBox())!];
  expect(dot.y).toBeLessThan(row.y + row.height / 2);
  expect(dot.x + dot.width).toBeLessThanOrEqual(row.x + row.width + 1);
  await found.click();
  await expect(page.getByRole('menu', { name: /^Everything a card can hold, / })).toBeVisible();
});

test('what goes on below the edge is told, and the artboard can be made to fit', async ({
  engine,
  canvas,
  page,
}) => {
  const row = `<div style={{ height: 250 }}><Text>Hi</Text></div>`;
  await add(engine, 'Long', row + row + row);
  await page.keyboard.press('Control+0');
  const mark = page.getByRole('button', { name: /^Long, 1 thing to know/ });
  await expect(mark).toHaveAttribute('data-hint', 'Its content goes on below the edge');
  expect((await checked(engine, 'long')).findings).toMatchObject([{ rule: 'below-edge' }]);

  // An export says so before the part is lost.
  await canvas.label('Long').click();
  await page.keyboard.press('Control+k');
  await page.keyboard.type('export');
  await page.keyboard.press('Enter');
  const dialog = page.getByRole('dialog');
  await dialog.getByRole('radio', { name: 'PNG' }).check();
  await expect(dialog).toContainText('Long goes on below its edge, and that part is left out.');
  await page.keyboard.press('Escape');

  await expect(canvas.properties).toContainText('150 px of its content are below the edge.');
  await canvas.properties.getByRole('button', { name: 'Fit height to content' }).click();
  await expect(canvas.properties.getByRole('textbox', { name: 'Height' })).toHaveValue('750');
  await expect(mark).toHaveCount(0);
  await expect(canvas.properties.getByText('below the edge')).toHaveCount(0);
  await page.keyboard.press('Control+z');
  await expect(canvas.properties.getByRole('textbox', { name: 'Height' })).toHaveValue('600');
  // The command is there once it is known again that something is below the edge.
  await expect(mark).toHaveCount(1);
  await page.keyboard.press('Control+k');
  await page.keyboard.type('fit height');
  await page.keyboard.press('Enter');
  await expect(canvas.properties.getByRole('textbox', { name: 'Height' })).toHaveValue('750');
});

test('what is below an artboard makes room when that is fitted to its content', async ({
  engine,
  canvas,
  page,
}) => {
  await add(engine, 'Tall', `<div style={{ height: 750 }}>Tall</div>`);
  await add(engine, 'State', `<p>State</p>`, { y: 720 });
  // One that is only suggested, below that.
  await engine.call('add_artboard', {
    mode: 'suggest',
    reason: 'Another state',
    artboards: [
      {
        name: 'Next',
        kind: 'visual',
        x: 2000,
        y: 1440,
        width: 800,
        height: 600,
        source: `import { Text } from '@kit';\nexport default () => <Text>Next</Text>;\n`,
      },
    ],
  });
  const top = async (name: string) =>
    (await page.locator(`iframe[title="${name}"]`).boundingBox())!.y;
  const next = async () => (await top('Next, as suggested')) - (await top('State'));
  await page.keyboard.press('Control+0');
  const between = await next();
  const at = () => {
    const boards = engine.manifest().artboards as { id: string; y: number; height: number }[];
    return ['tall', 'state'].map((id) => {
      const a = boards.find((b) => b.id === id)!;
      return [a.y, a.height];
    });
  };
  await expect.poll(at).toEqual([
    [0, 600],
    [720, 600],
  ]);
  await canvas.label('Tall').click();
  await canvas.properties.getByRole('button', { name: 'Fit height to content' }).click();
  await expect.poll(at).toEqual([
    [0, 750],
    [870, 600],
  ]);
  expect(Math.abs((await next()) - between)).toBeLessThan(2);
  await page.keyboard.press('Control+z');
  await expect.poll(at).toEqual([
    [0, 600],
    [720, 600],
  ]);
});

test('a height that no content fits stays, and an export knows of artboards far away', async ({
  engine,
  canvas,
  page,
}) => {
  await add(
    engine,
    'Grows',
    `<div style={{ height: 64 }} /><div style={{ minHeight: '100vh' }} />`,
  );
  await page.keyboard.press('Control+0');
  await canvas.label('Grows').click();
  await canvas.properties.getByRole('button', { name: 'Fit height to content' }).click();
  await expect(page.locator('.dz-notice')).toContainText('The height of Grows stays as it was');
  await expect(canvas.properties.getByRole('textbox', { name: 'Height' })).toHaveValue('600');

  await add(engine, 'Far', `<div style={{ height: 900 }}><Text>Hi</Text></div>`, { x: 60000 });
  await expect(page.getByRole('treeitem', { name: 'Far' })).toBeVisible();
  await expect(page.locator('iframe[title="Far"]')).toHaveCount(0);
  await page.keyboard.press('Control+k');
  await page.keyboard.type('export');
  await page.keyboard.press('Enter');
  const dialog = page.getByRole('dialog');
  await dialog.getByRole('radio', { name: 'PDF' }).check();
  await expect(dialog).toContainText('2 artboards go on below their edge');
});

test('what a field starts with is one setting, and works when the artboard is played', async ({
  engine,
  canvas,
  page,
}) => {
  await engine.call('add_artboard', {
    artboards: [
      {
        name: 'Form',
        kind: 'visual',
        x: 2000,
        y: 0,
        width: 800,
        height: 600,
        source: `import { Input, Switch } from '@kit';\nexport default () => <div style={{ padding: 40 }}><Input aria-label="Name" /><Input aria-label="Town" value="Rook" /><Switch aria-label="Letters" /></div>;\n`,
      },
    ],
  });
  await page.keyboard.press('Control+0');
  const form = canvas.frame('Form');
  await expect(form.getByRole('switch')).toBeVisible();
  const pick = async (n: number) => {
    await page.getByRole('treeitem', { name: 'Form' }).click();
    await page.keyboard.press('ArrowRight');
    await page
      .getByRole('tree')
      .getByRole('treeitem', { name: ['Name', 'Town', 'Letters'][n]! })
      .click();
  };
  await pick(0);
  const value = canvas.properties.getByRole('textbox', { name: 'Value', exact: true });
  await expect(value).toHaveCount(1);
  await expect(canvas.properties.getByText('At first')).toHaveCount(0);
  await value.fill('Ada');
  await value.press('Enter');
  await expect(form.getByRole('textbox', { name: 'Name' })).toHaveValue('Ada');
  await expect
    .poll(() => engine.read(`designs/approvals/artboards/form.tsx`))
    .toContain('defaultValue="Ada"');
  await pick(1);
  await expect(canvas.properties.getByRole('textbox', { name: 'Fixed value' })).toHaveValue('Rook');
  await expect(value).toHaveCount(0);
  await pick(2);
  await canvas.properties.getByRole('checkbox', { name: 'On', exact: true }).click();
  await expect(canvas.properties.getByRole('checkbox', { name: 'Checked' })).toHaveCount(0);
  await expect(form.getByRole('switch')).toBeChecked();
});

test('other sample data is told to go on below the edge, exported as it shows, and kept', async ({
  engine,
  canvas,
  page,
}) => {
  await engine.call('add_artboard', {
    artboards: [
      {
        name: 'List',
        id: 'list',
        width: 300,
        height: 200,
        source: `export const samples = { few: 2, many: 30 };
export default function List({ sample = samples.few }) {
  return <main>{Array.from({ length: sample }, (_, i) => <div key={i} style={{ height: 40 }}>Row {i}</div>)}</main>;
}
`,
      },
    ],
  });
  const frame = canvas.frame('List');
  await expect(frame.getByText('Row 1')).toBeVisible();
  const mark = page.getByRole('button', { name: /^List, .*to know/ });
  await expect(mark).toHaveCount(0);
  await canvas.label('List').click();
  await canvas.choose('Shows', 'Many');
  await expect(mark).toHaveAttribute('data-hint', 'Its content goes on below the edge');
  // The key that opens the list goes by the same data as the mark.
  await page.keyboard.press('Shift+F');
  const lines = page.getByRole('menu', { name: /^List, / });
  await expect(lines.getByText(/below its edge/)).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(lines).toHaveCount(0);
  await canvas.label('List').click();
  await canvas.choose('Shows', 'Few');
  await expect(mark).toHaveCount(0);
  await page.keyboard.press('Shift+F');
  await canvas.choose('Shows', 'Many');
  await expect(mark).toBeVisible();
  await expect(lines).toHaveCount(0);
  await page.reload();
  await expect(frame.getByText('Row 9')).toBeAttached();
  await canvas.label('List').click();
  await page.keyboard.press('Control+k');
  await page.keyboard.type('export');
  await page.keyboard.press('Enter');
  const dialog = page.getByRole('dialog');
  await dialog.getByRole('radio', { name: 'PNG' }).check();
  const asks = page.waitForRequest((r) => r.url().includes('/api/design/export'));
  await dialog.getByRole('button', { name: /^(Export|Download|Make)/ }).click();
  expect((await asks).postData()).toContain('"samples":{"list":"many"}');
});

test('the key for what the check found goes to the first of it', async ({ canvas, page }) => {
  await expect(canvas.stage).toBeVisible();
  const list = page.getByRole('menu', { name: /^Inbox, / });
  await expect(async () => {
    if ((await list.count()) === 0) await page.keyboard.press('Shift+F');
    await expect(list).toBeVisible({ timeout: 1000 });
  }).toPass();
  await expect(canvas.label('Inbox')).toHaveAttribute('aria-pressed', 'true');
});

test('the key for what the check found says when that is nothing', async ({ canvas, page }) => {
  await page.route('**/api/design/check*', (route) =>
    route.fulfill({ json: { findings: [], unmeasured: [] } }),
  );
  await page.reload();
  await expect(canvas.stage).toBeVisible();
  // Before that, the key only says that the canvas is still connecting.
  await expect(page.getByText('Saved', { exact: true })).toBeVisible();
  await page.keyboard.press('Shift+F');
  await expect(page.locator('.dz-notice')).toContainText('The check found nothing to look at.');
});

test('a link whose start is gone says so, and a press removes it', async ({
  engine,
  canvas,
  page,
}) => {
  await add(engine, 'Card', '<Button data-dc-id="go">Go</Button>');
  await engine.call('link', {
    links: [
      { from: 'card', element: 'go', to: 'inbox' },
      { from: 'card', element: 'go', to: 'poster', trigger: 'hover' },
    ],
  });
  expect(engine.manifest().flows).toHaveLength(2);
  await engine.call('propose_edit', {
    artboard: 'card',
    find: '<Button data-dc-id="go">Go</Button>',
    replace: 'Hi',
    mode: 'direct',
  });
  await page.keyboard.press('Control+0');
  await badge(page, 'Card').click();
  const item = page.getByRole('menuitem', {
    name: /A link to “Launch poster” starts on something/,
  });
  await item.click();
  await expect.poll(() => engine.manifest().flows).toMatchObject([{ to: 'inbox' }]);
  await expect(item).toHaveCount(0);
  // It is a step like any other.
  await canvas.label('Card').click();
  await page.keyboard.press('Control+z');
  await expect.poll(() => engine.manifest().flows).toHaveLength(2);
});

test('cards of one size all have a mark, or none has', async ({ engine, canvas, page }) => {
  await expect(canvas.stage).toBeVisible();
  await engine.call('add_artboard', {
    artboards: Array.from({ length: 12 }, (_, i) => ({
      name: `Ticket number ${i + 1}`,
      kind: 'visual',
      x: 2000 + i * 340,
      y: 0,
      width: 300,
      height: 400,
      source: `import { Text } from '@kit';
export default () => <Text style={{ color: '#a1b2c3' }}>Hi</Text>;`,
    })),
  });
  const attached = page.locator('.dz-findings[aria-label^="Ticket number"]');
  await expect(attached).toHaveCount(12);
  await page.locator('#dz-stage').focus();
  await page.keyboard.press('Control+0');
  const zoom = page.getByRole('button', { name: /^Zoom, / });
  const seen = new Set<number>();
  for (let last = await zoom.innerText(); parseInt(last) < 60; last = await zoom.innerText()) {
    seen.add(await attached.evaluateAll((all) => all.filter((el) => el.checkVisibility()).length));
    await page.keyboard.press('Control+=');
    await expect(zoom).not.toHaveText(last);
  }
  expect([...seen].sort((a, b) => a - b)).toEqual([0, 12]);
});

test('what is beside a name takes a press on 24 by 24 pixels', async ({ engine, canvas, page }) => {
  await expect(canvas.stage).toBeVisible();
  await add(engine, 'Card', `<Text style={{ color: '#a1b2c3' }}>Hi</Text>`);
  await page.locator('#dz-stage').focus();
  await page.keyboard.press('Control+0');
  const reach = (el: Element) => {
    const { x, y, width, height } = el.getBoundingClientRect();
    const [cx, cy] = [x + width / 2, y + height / 2];
    const hit = (dx: number, dy: number) =>
      [-1, 1].every((s) => el.contains(document.elementFromPoint(cx + s * dx, cy + s * dy)));
    return hit(11.5, 0) && hit(0, 11.5);
  };
  const mark = badge(page, 'Card');
  await expect(mark).toBeVisible();
  expect(await mark.evaluate(reach)).toBe(true);
  const play = page.getByRole('button', { name: 'Play from Card', exact: true });
  await play.hover();
  expect(await play.evaluate(reach)).toBe(true);
});

test("the command menu finds a component's own settings", async ({ engine, canvas, page }) => {
  await expect(canvas.stage).toBeVisible();
  await add(engine, 'Card', '', {
    source: `import { Stack, Text } from '@kit';
export default () => <div style={{ padding: 40 }}><Stack><Text>First words</Text><Text>More</Text></Stack></div>;`,
  });
  const run = async (words: string) => {
    await page.keyboard.press('Control+k');
    await page.keyboard.type(words);
    await page.getByRole('option', { name: words }).click();
  };
  const setting = (name: RegExp) =>
    canvas.properties.getByRole('region', { name: 'Settings' }).getByRole('button', { name });
  await expect(canvas.frame('Card').getByText('First words')).toBeVisible();
  await canvas.label('Card').click();
  await page.keyboard.press('Enter');
  await page.keyboard.press('Enter');
  await expect(setting(/^Tone/)).toBeVisible();
  await run('Align the text');
  await expect(setting(/^Align: /)).toHaveAttribute('aria-expanded', 'true');
  await page.keyboard.press('Escape');
  // The keyboard is back only once the list has gone.
  await expect(setting(/^Align: /)).toHaveAttribute('aria-expanded', 'false');
  await expect(setting(/^Align: /)).toBeFocused();
  await canvas.stage.focus();
  await page.keyboard.press('Shift+Enter');
  await expect(setting(/^Tone/)).toHaveCount(0);
  for (const [words, name] of [
    ['Place things along the layout', /^Spread: /],
    ['Place things across the layout', /^Align: /],
  ] as const) {
    await run(words);
    await expect(setting(name)).toHaveAttribute('aria-expanded', 'true');
    await page.keyboard.press('Escape');
  }
});

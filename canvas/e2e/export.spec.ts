// What the engine exports, opened from the disk by somebody who has neither the project nor a network.
import AxeBuilder from '@axe-core/playwright';
import { expect, test as base, type Page } from '@playwright/test';
import { pathToFileURL } from 'node:url';
import { startEngine, type Engine } from './engine';

const test = base.extend<{ engine: Engine }>({
  // eslint-disable-next-line no-empty-pattern
  engine: async ({}, run) => {
    const engine = await startEngine();
    await run(engine);
    await engine.stop();
  },
});

const FOLDER = '.design-canvas/exports/designs/approvals';
const name = (page: Page) => page.locator('.dz-playbar-name');
const playing = (page: Page, artboard: string) =>
  page.frameLocator(`iframe[title="${artboard}, playing"]`);

/** Open an export with no network. Gives what it asked for beside itself, and what went wrong. */
async function open(page: Page, engine: Engine, file: string) {
  const asked: string[] = [];
  const url = pathToFileURL(engine.at(`${FOLDER}/${file}`)).href;
  page.on('request', (r) => {
    if (r.url() !== url && !/^(blob|data|about):/.test(r.url())) asked.push(r.url());
  });
  page.on('console', (m) => {
    if (m.type() === 'error') asked.push(m.text());
  });
  page.on('pageerror', (e) => asked.push(e.message));
  await page.context().setOffline(true);
  await page.goto(url);
  return asked;
}

test('a prototype plays from one file, offline', async ({ engine, page }) => {
  const mark = `import mark from '../assets/mark.svg';
export default function Mark() { return <><a href="#end">Down</a><div style={{ height: 3000 }} /><img id="end" src={mark} alt="The mark" /></>; }`;
  await engine.call('add_artboard', { artboards: [{ name: 'Mark', source: mark }] });
  await engine.call('link', {
    links: [
      { from: 'poster', to: 'inbox', transition: 'push' },
      { from: 'inbox', to: 'mark', trigger: 'delay', delay: 1500, transition: 'fade' },
    ],
  });
  await engine.call('export', { format: 'prototype', start: 'poster' });
  const asked = await open(page, engine, 'approvals-prototype.html');
  await expect(page).toHaveTitle('Approvals');

  const poster = playing(page, 'Launch poster');
  await expect(poster.locator('h1')).toBeVisible();
  // The kit is there, in the theme that is asked for.
  const back = poster.locator('div[style*="--color-accent-soft"]').first();
  const light = await back.evaluate((el) => getComputedStyle(el).backgroundColor);
  await page.getByRole('button', { name: 'Show in dark' }).click();
  await expect(back).not.toHaveCSS('background-color', light);
  await expect(page.getByRole('button', { name: 'Show in light' })).toBeVisible();

  const { violations } = await new AxeBuilder({ page }).exclude('iframe').analyze();
  expect(violations).toEqual([]);

  await poster.locator('h1').click();
  await expect(name(page)).toHaveText('Inbox');
  await expect(playing(page, 'Inbox').locator('h1')).toBeVisible();
  // A picture of the design came along, and so did a link that waits.
  await expect(name(page)).toHaveText('Mark');
  const drawn = playing(page, 'Mark').getByRole('img', { name: 'The mark' });
  await expect.poll(() => drawn.evaluate((el: HTMLImageElement) => el.naturalWidth)).not.toBe(0);
  // A link to a place on the same screen goes there, and nowhere else.
  await expect(drawn).not.toBeInViewport();
  await playing(page, 'Mark').getByRole('link', { name: 'Down' }).click();
  await expect(drawn).toBeInViewport();
  await page.keyboard.press('Escape');
  // There is no canvas to go back to.
  await expect(name(page)).toHaveText('Mark');
  await expect(page.getByRole('button', { name: 'Stop playing' })).toHaveCount(0);
  await page.getByRole('button', { name: 'Start again' }).click();
  await expect(name(page)).toHaveText('Launch poster');
  expect(asked).toEqual([]);
});

test('a component of the app comes along, with its styles', async ({ engine, page }) => {
  engine.put(
    'src/Counter.tsx',
    `import { useState } from 'react';
export function Counter() {
  const [n, set] = useState(1);
  return <button onClick={() => set(n + 1)}>Done {n}</button>;
}
`,
  );
  engine.put('src/app.css', 'button { background: rgb(12, 34, 56); }');
  const source = `import { Counter } from '@repo/src/Counter';
import '@repo/src/app.css';
import { motion } from 'motion/react';
export default function Tally() {
  return <motion.div data-moves="yes"><Counter /></motion.div>;
}`;
  await engine.call('add_artboard', { artboards: [{ name: 'Tally', id: 'tally', source }] });
  // Claude sees it too, with the library beside the component.
  const seen = JSON.parse(await engine.call('look', { artboards: ['tally'] })) as {
    structuredContent: { artboards: object[] };
  };
  expect(seen.structuredContent.artboards).toEqual([expect.objectContaining({ picture: 1 })]);
  expect(seen.structuredContent.artboards[0]).not.toHaveProperty('errors');
  await engine.call('export', { format: 'page', artboards: ['tally'] });
  const asked = await open(page, engine, 'approvals-tally.html');
  const button = page.frameLocator('iframe').getByRole('button');
  await expect(page.frameLocator('iframe').locator('[data-moves] button')).toBeVisible();
  await expect(button).toHaveCSS('background-color', 'rgb(12, 34, 56)');
  await button.click();
  await expect(button).toHaveText('Done 2');
  expect(asked).toEqual([]);
});

test('a prototype on a phone leaves the device around it out', async ({ engine, page }) => {
  await engine.call('export', { format: 'prototype', start: 'inbox-phone' });
  await page.setViewportSize({ width: 390, height: 780 });
  await open(page, engine, 'approvals-prototype.html');
  const frame = page.locator('iframe[title="Inbox, phone, playing"]');
  await expect(frame).toBeVisible();
  await expect(page.locator('.dz-device')).toHaveAttribute('data-device', 'none');
  expect((await frame.boundingBox())!.width).toBeCloseTo(375, 0);
});

test('a prototype can show the states of a screen and its other data', async ({ engine, page }) => {
  const source = `export const samples = { few: ['Leon'], farTooMany: ['Leon', 'Priya'] };
export default function List({ sample = samples.few }) { return <h1>{sample.join(', ')}</h1>; }`;
  await engine.call('add_artboard', {
    artboards: [
      { name: 'List', kind: 'screen', source, width: 375, height: 700 },
      {
        name: 'List, empty',
        kind: 'state',
        of: 'list',
        state: 'empty',
        source: 'export default () => <h1>Nobody yet</h1>;',
        width: 375,
        height: 700,
      },
    ],
  });
  await engine.call('link', { links: [{ from: 'list', to: 'list-empty' }] });
  await engine.call('export', { format: 'prototype', start: 'list' });
  await page.setViewportSize({ width: 390, height: 780 });
  const asked = await open(page, engine, 'approvals-prototype.html');
  await expect(playing(page, 'List').getByText('Leon', { exact: true })).toBeVisible();
  const bar = page.getByRole('toolbar', { name: 'Playing' });
  // All of it fits on a phone.
  expect(await bar.evaluate((el) => el.scrollWidth - el.clientWidth)).toBe(0);
  const { x, width } = (await bar.boundingBox())!;
  expect([x >= 0, x + width <= 390]).toEqual([true, true]);
  const choose = async (name: string, option: string) => {
    await bar.getByRole('button', { name: new RegExp(`^${name}: `) }).click();
    await page.getByRole('menuitemradio', { name: option, exact: true }).click();
  };
  await choose('Sample data', 'Far too many');
  await expect(playing(page, 'List').getByText('Leon, Priya')).toBeVisible();
  await choose('State', 'Empty');
  await expect(playing(page, 'List, empty').getByText('Nobody yet')).toBeVisible();
  expect(asked).toEqual([]);
});

test('a page is the artboard alone: a screen fills the window, a visual keeps its size', async ({
  engine,
  page,
}) => {
  const artboards = ['inbox', 'inbox-phone', 'poster'];
  // A variant of the poster is one too, also without it.
  await engine.call('add_artboard', {
    artboards: [
      {
        ...{ name: 'Blue', kind: 'variant', of: 'poster', x: 5000, y: 0, width: 1400, height: 900 },
        source: 'export default () => <h1>Blue</h1>;',
      },
    ],
  });
  await engine.call('export', { format: 'page', artboards: [...artboards, 'blue'] });
  const asked = await open(page, engine, 'approvals-inbox.html');
  await expect(page).toHaveTitle('Inbox, Approvals');
  await expect(playing(page, 'Inbox').locator('h1')).toBeVisible();
  const frame = page.locator('iframe');
  expect(await frame.boundingBox()).toEqual({ x: 0, y: 0, width: 1440, height: 900 });
  await page.setViewportSize({ width: 1100, height: 700 });
  await expect.poll(async () => (await frame.boundingBox())!.width).toBe(1100);
  await expect(page.getByRole('toolbar')).toHaveCount(0);
  expect(asked).toEqual([]);

  await page.setViewportSize({ width: 412, height: 860 });
  await open(page, engine, 'approvals-inbox-phone.html');
  await expect(playing(page, 'Inbox, phone').locator('h1')).toBeVisible();
  expect(await frame.boundingBox()).toEqual({ x: 0, y: 0, width: 412, height: 860 });

  await page.setViewportSize({ width: 1100, height: 700 });
  await open(page, engine, 'approvals-launch-poster.html');
  await expect(playing(page, 'Launch poster').locator('h1')).toBeVisible();
  expect(await frame.boundingBox()).toEqual({ x: 230, y: 110, width: 640, height: 480 });
  await open(page, engine, 'approvals-blue.html');
  await expect(playing(page, 'Blue').locator('h1')).toBeVisible();
  expect(await frame.boundingBox()).toMatchObject({ width: 1400, height: 900 });
});

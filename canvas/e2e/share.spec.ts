// Exporting from the canvas, and what reviewers said coming back, with the real engine.
import AxeBuilder from '@axe-core/playwright';
import { readFileSync } from 'node:fs';
import type { Download, Page } from '@playwright/test';
import { expect } from '@playwright/test';
import { test } from './engine';
import { openExport, share } from './bar';

const axe = async (page: Page) =>
  expect((await new AxeBuilder({ page }).exclude('iframe').analyze()).violations).toEqual([]);

const dialog = (page: Page) => page.getByRole('dialog', { name: 'Export the design' });

async function openDialog(page: Page) {
  await openExport(page);
  await expect(dialog(page)).toBeVisible();
}

async function run(page: Page): Promise<Download> {
  const file = page.waitForEvent('download');
  await dialog(page).getByRole('button', { name: 'Export', exact: true }).click();
  return file;
}

test('the person exports the artboard they chose and it downloads', async ({ page, canvas }) => {
  await canvas.label('Inbox').click();
  await openDialog(page);
  await axe(page);

  await dialog(page).getByRole('radio', { name: 'PNG' }).check();
  await dialog(page).getByRole('checkbox', { name: 'Only the selected artboard' }).check();
  await canvas.choose('Size', 'As designed', dialog(page));
  const one = await run(page);
  // The keyboard is where it was, while the files are made and after.
  await expect(dialog(page).getByRole('button', { name: 'Export', exact: true })).toBeFocused();
  expect(one.suggestedFilename()).toMatch(/^approvals-.*inbox\.png$/);
  const png = readFileSync(await one.path());
  expect(png.subarray(1, 4).toString()).toBe('PNG');
  await expect(dialog(page).getByRole('status')).toContainText('is ready and downloads now');
  await axe(page);
  // Also when Enter in the options began it.
  const again = page.waitForEvent('download');
  await dialog(page).getByRole('radio', { name: 'PNG' }).press('Enter');
  await again;
  await expect(dialog(page).getByRole('button', { name: 'Export', exact: true })).toBeFocused();
});

test('the whole design comes as a .zip, which downloads again', async ({ page, canvas }) => {
  await expect(canvas.stage).toBeVisible();
  await openDialog(page);
  await dialog(page).getByRole('radio', { name: 'PNG' }).check();
  await canvas.choose('Size', 'As designed', dialog(page));
  const all = await run(page);
  expect(all.suggestedFilename()).toBe('approvals-pictures.zip');
  const again = page.waitForEvent('download');
  await dialog(page).getByRole('button', { name: 'Download again' }).click();
  expect((await again).suggestedFilename()).toBe('approvals-pictures.zip');

  await page.keyboard.press('Escape');
  await expect(dialog(page)).toHaveCount(0);
  await page.keyboard.press('Control+Shift+E');
  await expect(dialog(page)).toBeVisible();
});

test('the dialog says what the files leave out, in words about the design', async ({
  page,
  canvas,
  engine,
}) => {
  // It draws two exports, which takes most of the usual time on a small computer.
  test.slow();
  const source = `import { Badge, Button, Card, Text } from '@kit';
export default function Pass() {
  return <Card><Text data-dc-id="t" style={{ margin: 0 }}>Day pass</Text><Badge>New</Badge><Button>Buy</Button></Card>;
}`;
  await engine.call('add_artboard', { artboards: [{ name: 'Pass', id: 'pass', source }] });
  await expect(canvas.frame('Pass').getByText('Day pass')).toBeVisible();
  await canvas.label('Pass').click();
  await openDialog(page);
  await dialog(page).getByRole('radio', { name: 'PNG' }).check();
  await dialog(page).getByRole('checkbox', { name: 'Only the selected artboard' }).check();
  await run(page);
  await expect(dialog(page).getByRole('status')).toContainText('is ready and downloads now');
  // The kit has styles that no picture can have, and none of them is on this artboard.
  await expect(dialog(page).getByText('What may look different')).toHaveCount(0);
  await expect(dialog(page).getByText('not included')).toHaveCount(0);

  await engine.call('propose_edit', {
    artboard: 'pass',
    find: 'margin: 0',
    replace: "writingMode: 'vertical-rl'",
    mode: 'direct',
  });
  await engine.call('propose_edit', {
    artboard: 'pass',
    find: 'Day pass',
    replace: 'One day',
    reason: 'Shorter.',
    mode: 'suggest',
  });
  await expect(dialog(page).getByText('1 suggestion is not included.')).toBeVisible();
  await run(page);
  await dialog(page).getByText('What may look different from the canvas').click();
  await expect(
    dialog(page).getByText('The layout of “Day pass” may look different.'),
  ).toBeVisible();
  await axe(page);
});

test('a prototype begins where the person says, and what it leaves out is named', async ({
  page,
  canvas,
  engine,
}) => {
  const source = 'export default function Screen() { return <h1>A screen</h1>; }';
  await engine.call('add_artboard', {
    artboards: ['One', 'Two', 'Three'].map((name) => ({ name, id: name.toLowerCase(), source })),
  });
  // A state has the links of its screen and nothing leads to it, and it is not where this begins.
  const busy = {
    name: 'One, busy',
    id: 'one-busy',
    of: 'one',
    kind: 'state',
    x: -2000,
    y: 0,
    source,
  };
  await engine.call('add_artboard', { artboards: [busy] });
  await engine.call('link', {
    links: [
      { from: 'one', to: 'two' },
      { from: 'two', to: 'one' },
      { from: 'three', to: 'inbox' },
      { from: 'one-busy', to: 'two' },
    ],
  });
  await expect(canvas.label('Three')).toBeVisible();
  await openDialog(page);
  await dialog(page).getByRole('radio', { name: 'Prototype' }).check();
  const begins = canvas.field('Begins on', dialog(page));
  await expect(begins).toHaveText('One');
  await expect(
    dialog(page).getByText(/^No links from there lead to .* and 2 more, so they are left out/),
  ).toBeVisible();
  await axe(page);
  await canvas.choose('Begins on', 'Three', dialog(page));
  await expect(begins).toHaveText('Three');
  await expect(
    dialog(page).getByText(/^No links from there lead to .*“One” and 2 more, so they are left out/),
  ).toBeVisible();
  const file = await run(page);
  const html = readFileSync(await file.path(), 'utf8');
  expect(html).toContain('Three');
  expect(html).not.toContain('"Two"');
});

test('a secret stops an export until the person lets it go', async ({ page, canvas, engine }) => {
  const key = `AKIA${'ABCDEFGHIJKLMNOP'}`;
  const source = `export default function Key() { return <h1>${key}</h1>; }`;
  await engine.call('add_artboard', { artboards: [{ name: 'Key', source }] });
  await expect(canvas.frame('Key').locator('h1')).toBeVisible();
  await openDialog(page);
  await dialog(page).getByRole('radio', { name: 'Pages' }).check();
  await dialog(page).getByRole('button', { name: 'Export', exact: true }).click();
  const why = dialog(page).getByRole('alert');
  await expect(why).toContainText('artboards/key.tsx');
  await axe(page);
  const file = page.waitForEvent('download');
  await why.getByRole('button', { name: 'Export it anyway' }).click();
  expect((await file).suggestedFilename()).toBe('approvals-pages.zip');
});

test('comments from a copy come back onto the canvas', async ({ page, canvas }) => {
  const said = (id: string, body: string) => ({
    id,
    author: { kind: 'human', name: 'Dana Reyes' },
    body,
    createdAt: '2026-12-01T10:00:00.000Z',
  });
  const saved = {
    format: 'design-canvas-comments',
    version: 1,
    threads: [{ id: 't-1', anchor: { artboard: 'inbox' }, comments: [said('c-1', 'Too tall')] }],
  };
  const bring = async (content: string) => {
    const chooser = page.waitForEvent('filechooser');
    await share(page, /^Bring comments back/);
    const file = { name: 'said.json', mimeType: 'application/json', buffer: Buffer.from(content) };
    await (await chooser).setFiles(file);
  };
  const note = page.locator('.dz-notice');
  await expect(canvas.stage).toBeVisible();
  await bring(JSON.stringify(saved));
  await expect(note).toContainText('1 comment came back.');
  await expect(page.getByText('Too tall').first()).toBeVisible();
  await bring(JSON.stringify(saved));
  await expect(note).toContainText('on the canvas already');
  await bring('{}');
  await expect(note).toContainText('does not hold comments');
});

test('comments that cannot be attached yet say why, and are attached later', async ({
  page,
  canvas,
  engine,
}) => {
  const source = `export default function Trip() { return <main><h1>Trip</h1></main>; }`;
  await engine.call('add_artboard', { artboards: [{ name: 'Your trip', source }] });
  await expect(canvas.frame('Your trip').locator('h1')).toBeVisible();
  const code = engine.source('your-trip');
  const read = async () =>
    /"version":\s*"([^"]+)"/.exec(
      await engine.call('read_design', { path: 'designs/approvals', artboard: 'your-trip' }),
    )![1];
  const saved = JSON.stringify({
    format: 'design-canvas-comments',
    version: 1,
    sources: { 'your-trip': code },
    threads: [
      {
        id: 't-1',
        anchor: {
          artboard: 'your-trip',
          elements: [await canvas.frame('Your trip').locator('h1').getAttribute('data-dc-id')],
        },
        comments: [
          {
            id: 'c-1',
            author: { kind: 'human', name: 'Dana Reyes' },
            body: 'Name the town',
            createdAt: '2026-12-01T10:00:00.000Z',
          },
        ],
      },
    ],
  });
  const bring = async () => {
    const chooser = page.waitForEvent('filechooser');
    await share(page, 'Bring comments back');
    const file = { name: 'said.json', mimeType: 'application/json', buffer: Buffer.from(saved) };
    await (await chooser).setFiles(file);
  };
  const note = page.locator('.dz-notice');
  const suggest = {
    path: 'designs/approvals',
    artboard: 'your-trip',
    source: code.replace('Trip</h1>', 'Your trip</h1>'),
    based_on: await read(),
    mode: 'suggest',
    reason: 'So',
  };
  const id = /"suggestion":\s*"([^"]+)"/.exec(await engine.call('write_artboard', suggest))![1];
  await bring();
  await expect(note).toContainText(
    '1 comment came back. 1 comment is not attached to what it is about yet, because a suggestion is open on Your trip. Accept or reject it, then choose the file again.',
  );
  const answer = { path: 'designs/approvals', suggestion: id, accept: false };
  await engine.call('resolve_suggestion', answer);
  await bring();
  await expect(note).toContainText('1 comment is attached to what it is about again.');
});

test('the design is handed off by asking Claude', async ({ page, canvas, engine }) => {
  await expect(canvas.stage).toBeVisible();
  await share(page, /^Hand off to Claude Code/);
  await expect(page.locator('.dz-thread')).toContainText('Waiting for the AI.');
  const asked = () => engine.threads().flatMap((t) => t.comments.map((c) => c.body));
  await expect.poll(asked).toEqual(['Hand the whole design off, with /design-canvas:handoff.']);
});

test('says which file is ready when the dialog is closed by then', async ({ page, canvas }) => {
  await canvas.label('Inbox').click();
  await openDialog(page);
  await dialog(page).getByRole('radio', { name: 'PNG' }).check();
  let go = () => {};
  const held = new Promise<void>((done) => (go = done));
  await page.route('**/export', async (route) => {
    await held;
    await route.continue();
  });
  const asked = page.waitForRequest('**/export');
  const file = page.waitForEvent('download');
  await dialog(page).getByRole('button', { name: 'Export', exact: true }).click();
  await asked;
  await page.keyboard.press('Escape');
  await expect(dialog(page)).toHaveCount(0);
  go();
  await file;
  await expect(page.getByText(/(is|are) ready and downloads? now/).first()).toBeVisible();
});

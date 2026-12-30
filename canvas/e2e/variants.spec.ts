import AxeBuilder from '@axe-core/playwright';
import * as Y from 'yjs';
import { expect, test, type Canvas } from './canvas';

/** Put variants of the poster on the canvas, as Claude's tool does. */
async function variants(canvas: Canvas, ...list: [id: string, name: string, more?: object][]) {
  const { doc } = canvas.studio;
  const from = canvas.artboard('poster')!;
  doc.transact(() => {
    const order = JSON.parse(String(doc.getMap('canvas').get('artboards'))) as string[];
    list.forEach(([id, name, more], i) => {
      const x = Number(from.x) + (i + 1) * (Number(from.width) + 80);
      const board = { ...from, id, name, kind: 'variant', of: 'poster', x, ...more };
      const code = `export default function V() {\n  return <h1>${name}</h1>;\n}\n`;
      doc.getMap('sources').set(id, new Y.Text(code));
      doc.getMap('artboards').set(id, JSON.stringify(board));
      order.push(id);
    });
    doc.getMap('canvas').set('artboards', JSON.stringify(order));
  });
  await expect(canvas.label(list.at(-1)![1])).toBeVisible();
}

test('numbers the variants of an artboard and shows them side by side', async ({
  canvas,
  page,
}) => {
  await variants(canvas, ['bold', 'Bold'], ['calm', 'Calm']);
  await variants(canvas, ['mixed', 'A mix', { x: 2160, mixes: ['bold', 'calm', 'gone'] }]);
  await expect(canvas.label('Calm')).toContainText('2 Calm');
  await expect(canvas.layers.getByRole('treeitem', { name: /Variant\s+3\s+A mix/ })).toBeVisible();

  await canvas.label('Launch poster').click();
  await page.keyboard.press('Shift+3');
  for (const name of ['Launch poster', 'Bold', 'Calm', 'A mix']) {
    await expect(page.locator(`iframe[title="${name}"]`)).toBeInViewport({ ratio: 0.99 });
    if (name !== 'Launch poster')
      await expect(canvas.frame(name).getByRole('heading', { name })).toBeVisible();
  }

  await canvas.label('A mix').click();
  await expect(canvas.properties.getByRole('listitem')).toHaveText(['1, Bold', '2, Calm']);
  const { violations } = await new AxeBuilder({ page })
    .exclude('iframe')
    .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'])
    .analyze();
  expect(violations.map((v) => v.id)).toEqual([]);
});

test('uses a variant for its artboard in one step to undo', async ({ canvas, page }) => {
  await variants(canvas, ['bold', 'Bold', { width: 700, fidelity: 'wireframe' }]);
  const before = canvas.source('poster');
  await canvas.label('Bold').click();
  await expect(canvas.frame('Bold').locator('h1')).toBeVisible();
  await canvas.properties.getByRole('button', { name: 'Use for Launch poster' }).click();
  await expect(canvas.frame('Launch poster').locator('h1')).toHaveText('Bold');
  expect(canvas.artboard('poster')).toMatchObject({
    name: 'Launch poster',
    width: 700,
    fidelity: 'wireframe',
  });
  expect(canvas.artboard('poster')).not.toHaveProperty('of');
  await expect(canvas.label('Bold')).toBeVisible();
  await expect(canvas.label('Launch poster')).toHaveAttribute('aria-pressed', 'true');

  await page.keyboard.press('Control+z');
  await expect.poll(() => canvas.source('poster')).toBe(before);
  expect(canvas.artboard('poster')).toMatchObject({ width: 640 });
});

test('the keyboard goes along to the artboard that took the look of a variant', async ({
  canvas,
  page,
}) => {
  await variants(canvas, ['bold', 'Bold', {}]);
  await canvas.label('Bold').click();
  await expect(canvas.frame('Bold').locator('h1')).toBeVisible();
  await page.keyboard.press('Alt+Shift+U');
  await expect(canvas.frame('Launch poster').locator('h1')).toHaveText('Bold');
  await expect(canvas.label('Launch poster')).toBeFocused();
});

test('switches every artboard between wireframe and full in one action', async ({
  canvas,
  page,
}) => {
  const looks = () =>
    ['inbox', 'inbox-phone', 'poster'].map((id) => canvas.artboard(id)!.fidelity ?? 'full');
  await page.keyboard.press('Shift+W');
  await expect.poll(looks).toEqual(['wireframe', 'wireframe', 'wireframe']);
  await expect(canvas.frame('Inbox').locator('[data-fidelity="wireframe"]').first()).toBeAttached();
  await page.keyboard.press('Shift+W');
  await expect.poll(looks).toEqual(['full', 'full', 'full']);
  await expect(canvas.frame('Inbox').locator('[data-fidelity="wireframe"]')).toHaveCount(0);

  // With one picked, it is about that one.
  await canvas.label('Launch poster').click();
  await canvas.choose('Drawn in', 'Wireframe');
  await expect.poll(looks).toEqual(['full', 'full', 'wireframe']);
  await page.keyboard.press('Control+z');
  await expect.poll(looks).toEqual(['full', 'full', 'full']);
});

test('a variant is used as it shows, with a suggestion and the last edit in it', async ({
  canvas,
  page,
}) => {
  await variants(canvas, ['bold', 'Bold']);
  await expect(canvas.frame('Bold').locator('h1')).toHaveText('Bold');
  canvas.suggest('bold', 'Louder.', (source) => source.replace('>Bold<', '>Louder<'));
  await expect(canvas.card('Bold')).toContainText('1 changed');
  await canvas.label('Bold').click();
  const use = canvas.properties.getByRole('button', { name: 'Use for Launch poster' });
  await use.click();
  await canvas.writes('poster', '>Louder<');
  await page.keyboard.press('Control+z');
  await canvas.writes('poster', 'Requests, sorted');

  await canvas.label('Bold').click();
  await page.keyboard.press('Shift+B');
  await canvas.layers.getByRole('treeitem', { name: /Bold/ }).first().press('ArrowRight');
  await canvas.layers.getByRole('treeitem', { name: 'Bold Heading 1' }).click();
  await page.keyboard.press('Shift+F6');
  await canvas.choose('Weight', 'Regular');
  await canvas.label('Bold').click();
  await use.click();
  await canvas.writes('poster', /fontWeight: '?400/);
});

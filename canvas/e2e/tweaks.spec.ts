import type { Page } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import type { Text } from 'yjs';
import { expect, test, type Canvas } from './canvas';

const TUNED = `import { useState } from 'react';
import { Button } from '@kit';

export const tweaks = {
  gap: { type: 'slider', label: 'Gap', min: 4, max: 40, step: 4, value: 8, unit: 'px' },
  tone: { type: 'color', label: 'Tone', value: 'var(--color-accent)' },
  look: { type: 'select', label: 'Look', options: ['calm', 'loud', 'broken'], value: 'calm' },
  dense: { type: 'toggle', label: 'Dense', value: false },
};

export default function Tuned({ gap = 8, tone, look, dense }) {
  const [count, setCount] = useState(0);
  if (look === 'broken') throw new Error('No such look.');
  return (
    <div style={{ display: 'grid', gap, padding: 24, color: tone }}>
      <h1>{look}</h1>
      <p>{dense ? 'dense' : 'roomy'}</p>
      <Button onClick={() => setCount(count + 1)}>Pressed {count}</Button>
    </div>
  );
}
`;

async function tuned(canvas: Canvas) {
  const text = canvas.studio.doc.getMap('sources').get('poster') as Text;
  canvas.studio.doc.transact(() => {
    text.delete(0, text.length);
    text.insert(0, TUNED);
  });
  const frame = canvas.frame('Launch poster');
  await expect(frame.locator('h1')).toHaveText('calm');
  await canvas.label('Launch poster').click();
  const box = frame.locator('div[data-dc-id]').first();
  return { frame, box, slider: canvas.properties.getByRole('slider', { name: 'Gap' }) };
}
const chosen = (canvas: Canvas) =>
  Object.fromEntries(
    [...canvas.studio.doc.getMap('tweaks')].map(([k, v]) => [
      k,
      JSON.parse(v as string) as unknown,
    ]),
  );
/** Move the slider to a part of its length and hold it there. */
async function slide(page: Page, canvas: Canvas, to: number) {
  const slider = canvas.properties.getByRole('slider', { name: 'Gap' });
  const b = (await slider.boundingBox())!;
  await page.mouse.move(b.x + 8 + (b.width - 16) * (4 / 36), b.y + b.height / 2);
  await page.mouse.down();
  await page.mouse.move(b.x + 8 + (b.width - 16) * to, b.y + b.height / 2, { steps: 4 });
}

test('a letter picks a tool right after a slider was moved', async ({ canvas, page }) => {
  await tuned(canvas);
  await slide(page, canvas, 1);
  await page.mouse.up();
  await expect(canvas.properties.getByRole('slider', { name: 'Gap' })).toBeFocused();
  await page.keyboard.press('ArrowLeft');
  await expect(canvas.properties.getByRole('slider', { name: 'Gap' })).toHaveValue('36');
  await page.keyboard.press('t');
  await expect(page.getByRole('button', { name: 'Text', exact: true })).toHaveAttribute(
    'aria-pressed',
    'true',
  );
});

test('a slider changes the design as it moves, and saves when it is let go', async ({
  canvas,
  page,
}) => {
  const { frame, box } = await tuned(canvas);
  await expect(box).toHaveCSS('row-gap', '8px');
  // What the artboard is in the middle of goes on while it is tuned.
  await page.keyboard.press('Alt+Enter');
  await frame.getByRole('button').dispatchEvent('click');
  await expect(frame.getByRole('button')).toHaveText('Pressed 1');
  await page.keyboard.press('Escape');

  const asked: string[] = [];
  // Every page also asks now and then whether its kit changed, and after a change has the design checked
  // and written to its files, and asks what Claude did that can be undone. Coming back from the frame, it
  // asks where all files are. Drawing it waits for none of that. The code of other artboards may still start in their frames.
  page.on(
    'request',
    (r) =>
      /^blob:|\/(kit\/look|check|unsaved|written|claude|home\/where)(\?|$)/.test(r.url()) ||
      asked.push(r.url()),
  );
  await slide(page, canvas, 0.5);
  await expect(box).toHaveCSS('row-gap', '24px');
  expect(chosen(canvas)).toEqual({});
  await page.mouse.up();
  await expect.poll(() => chosen(canvas)).toEqual({ 'poster/gap': 24 });
  await expect(box).toHaveCSS('row-gap', '24px');
  await expect(frame.getByRole('button')).toHaveText('Pressed 1');
  expect(asked).toEqual([]);
  expect(canvas.source('poster')).toContain('value: 8');

  await page.keyboard.press('Control+z');
  await expect.poll(() => chosen(canvas)).toEqual({});
  await expect(box).toHaveCSS('row-gap', '8px');
  await page.keyboard.press('Control+Shift+z');
  await expect(box).toHaveCSS('row-gap', '24px');

  await page.waitForTimeout(400);
  await page.reload();
  await expect(box).toHaveCSS('row-gap', '24px');
});

test('a slider works by keyboard and by number', async ({ canvas, page }) => {
  const { box, slider } = await tuned(canvas);
  await slider.focus();
  await page.keyboard.press('ArrowRight');
  await page.keyboard.press('ArrowRight');
  await expect(box).toHaveCSS('row-gap', '16px');
  await expect(slider).toHaveAttribute('aria-valuetext', '16 px');
  const number = canvas.properties.getByRole('textbox', { name: 'Gap, value' });
  await number.fill('300');
  await number.press('Enter');
  await expect(box).toHaveCSS('row-gap', '40px');
  await expect.poll(() => chosen(canvas)).toEqual({ 'poster/gap': 40 });
  await number.fill('21');
  await number.press('Enter');
  await expect(box).toHaveCSS('row-gap', '20px');

  // Its keys are its own: this deletes no artboard.
  await slider.focus();
  await page.keyboard.press('Backspace');
  await page.keyboard.press('Delete');
  await expect(canvas.label('Launch poster')).toBeVisible();
});

test('a slider let go where it began follows what is set after', async ({ canvas, page }) => {
  const { box, slider } = await tuned(canvas);
  await slide(page, canvas, 0.5);
  const b = (await slider.boundingBox())!;
  await page.mouse.move(b.x + 8 + (b.width - 16) * (4 / 36), b.y + b.height / 2);
  await page.mouse.up();
  await expect(box).toHaveCSS('row-gap', '8px');
  canvas.studio.doc.getMap('tweaks').set('poster/gap', '32');
  await expect(slider).toHaveValue('32');
  await expect(box).toHaveCSS('row-gap', '32px');
});

test('a colour, a choice and a switch, and back to the defaults', async ({ canvas, page }) => {
  const { frame, box } = await tuned(canvas);
  await canvas.properties.getByRole('button', { name: 'Tone: Accent' }).click();
  await page.getByRole('menuitemradio', { name: 'Chart 4' }).click();
  await canvas.choose('Look', 'loud');
  await canvas.properties.getByRole('checkbox', { name: 'Dense' }).check();
  await expect(frame.locator('h1')).toHaveText('loud');
  await expect(frame.locator('p')).toHaveText('dense');
  await expect
    .poll(() => chosen(canvas))
    .toEqual({
      'poster/tone': 'var(--color-chart-4)',
      'poster/look': 'loud',
      'poster/dense': true,
    });
  await expect(box).toHaveAttribute('style', /chart-4/);

  // Its default is no choice.
  await canvas.properties.getByRole('checkbox', { name: 'Dense' }).uncheck();
  await expect.poll(() => Object.keys(chosen(canvas))).toHaveLength(2);
  await canvas.properties.getByRole('button', { name: 'Reset the tweaks' }).click();
  await expect.poll(() => chosen(canvas)).toEqual({});
  await expect(frame.locator('h1')).toHaveText('calm');
});

test('a value the artboard cannot draw leaves the last look, and the next one works', async ({
  canvas,
}) => {
  const { frame } = await tuned(canvas);
  await canvas.choose('Look', 'loud');
  await canvas.choose('Look', 'broken');
  await canvas.properties.getByRole('button', { name: 'What is wrong' }).click();
  await expect(canvas.properties).toContainText('No such look.');
  await expect(frame.locator('h1')).toHaveText('loud');
  await canvas.choose('Look', 'calm');
  await expect(frame.locator('h1')).toHaveText('calm');
  await expect(canvas.properties).not.toContainText('cannot be drawn');
});

test('the tweaks of every artboard show when nothing is selected', async ({ canvas, page }) => {
  await tuned(canvas);
  await page.keyboard.press('Escape');
  const section = canvas.properties.getByRole('region', { name: 'Tweaks of Launch poster' });
  await expect(section.getByRole('slider', { name: 'Gap' })).toBeVisible();
  for (const colorScheme of ['light', 'dark'] as const) {
    await page.emulateMedia({ colorScheme });
    const { violations } = await new AxeBuilder({ page })
      .include('.dz-properties')
      .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'])
      .analyze();
    expect(violations.map((v) => v.id)).toEqual([]);
  }
});

test('undo of a new state picks the screen again, and no field has the keys', async ({
  canvas,
  page,
}) => {
  // Without anything picked, the panel would begin with a tweak of the poster.
  await tuned(canvas);
  await canvas.label('Inbox, phone').click();
  await page.getByRole('button', { name: 'Add loading' }).click();
  const made = canvas.label('Inbox, phone, loading');
  await expect(made).toBeVisible();
  await page.keyboard.press('Control+z');
  await expect(made).toHaveCount(0);
  await expect(canvas.label('Inbox, phone')).toHaveAttribute('aria-pressed', 'true');
  expect(await page.evaluate(() => document.activeElement?.matches('input'))).toBe(false);
  await page.keyboard.press('Control+Shift+z');
  await expect(made).toBeVisible();
});

test('a list of the colors of the kit has their names and swatches', async ({ canvas, page }) => {
  const text = canvas.studio.doc.getMap('sources').get('poster') as Text;
  const code = TUNED.replace(
    "options: ['calm', 'loud', 'broken'], value: 'calm'",
    "options: ['var(--color-accent)', 'var(--color-text)', 'currentColor'], value: 'var(--color-accent)'",
  );
  canvas.studio.doc.transact(() => {
    text.delete(0, text.length);
    text.insert(0, code);
  });
  await canvas.label('Launch poster').click();
  const field = canvas.properties.getByRole('button', { name: 'Look: Accent' });
  await expect(field.locator('.dz-swatch')).toBeVisible();
  await field.click();
  const items = page.getByRole('menuitemradio');
  await expect(items).toHaveText([/Accent$/, /Text$/, /currentColor$/]);
  await expect(page.getByRole('menu').locator('.dz-swatch')).toHaveCount(2);
  await items.nth(1).click();
  await expect(canvas.properties.getByRole('button', { name: 'Look: Text' })).toBeVisible();
  expect(chosen(canvas)).toEqual({ 'poster/look': 'var(--color-text)' });
});

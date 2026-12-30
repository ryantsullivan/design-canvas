// Names of artboards where there is little room.
import { expect, type Page } from '@playwright/test';
import { test } from './engine';

const source = 'export default () => <h1>Your stay</h1>;';
const label = (page: Page, name: string) =>
  page
    .locator('.dz-label')
    .filter({ has: page.getByRole('button', { name: `${name}, artboard` }) });

test('an artboard close under another keeps its name, clear of the one above', async ({
  engine,
  page,
}) => {
  const at = { width: 390, height: 844, source };
  await engine.call('add_artboard', {
    artboards: [
      { ...at, name: 'Your stay', x: 3500, y: 0 },
      { ...at, name: 'Your stay, empty', x: 3500, y: 924 },
      { ...at, name: 'Your stay, loading', x: 3500, y: 1848 },
    ],
  });
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto(engine.url);
  await expect(label(page, 'Your stay, loading')).toBeAttached();
  await page.locator('#dz-stage').focus();
  await page.keyboard.press('Control+0');
  const zoom = page.getByRole('button', { name: /^Zoom, / });
  const percent = async () => parseInt((await zoom.textContent())!, 10);
  const above = page.locator('iframe[title="Your stay"]');
  await expect.poll(percent).toBeLessThan(25);
  for (let n = 0; n < 4; n++) {
    const size = await percent();
    const name = label(page, 'Your stay, empty');
    const [row, over] = [(await name.boundingBox())!, (await above.boundingBox())!];
    if (size >= 15) {
      await expect(name).toHaveCSS('opacity', '1');
      expect(row.y, `at ${size}%`).toBeGreaterThanOrEqual(over.y + over.height - 1);
    }
    await page.keyboard.press('Control+=');
    await expect.poll(percent).toBeGreaterThan(size);
  }
});

test('the first artboard of an empty design fits the window', async ({ engine, page }) => {
  await engine.call('open_design', { path: 'designs/empty' });
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto(engine.url.replace(/doc=[^&]*/, 'doc=design:designs/empty'));
  await page.getByRole('button', { name: 'Add an artboard' }).click();
  const frame = page.locator('iframe').first();
  await expect(frame).toBeVisible();
  const stage = (await page.locator('#dz-stage').boundingBox())!;
  await expect
    .poll(async () => {
      const box = (await frame.boundingBox())!;
      return (
        box.x >= stage.x &&
        box.y >= stage.y &&
        box.x + box.width <= stage.x + stage.width &&
        box.y + box.height <= stage.y + stage.height
      );
    })
    .toBe(true);

  // The next one leaves the view where it is.
  await page.keyboard.press('Control+=');
  const wide = (await frame.boundingBox())!.width;
  await page.keyboard.press('a');
  const [x, y] = [stage.x + stage.width / 2, stage.y + stage.height - 160];
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x + 90, y + 60, { steps: 4 });
  await page.mouse.up();
  await expect(page.locator('iframe')).toHaveCount(2);
  expect(Math.abs((await frame.boundingBox())!.width - wide)).toBeLessThan(1);
});

test('a new name lies over the names beside it', async ({ canvas, page }) => {
  await page.keyboard.press('Control+0');
  await canvas.label('Launch poster').dblclick();
  const field = page.getByRole('textbox', { name: 'Artboard name' });
  await field.fill('Launch poster for the spring workshop in the large hall');
  const over = await field.evaluate((el) => {
    const { left, right, top, bottom } = el.getBoundingClientRect();
    const at = (x: number) => document.elementFromPoint(x, (top + bottom) / 2) === el;
    return [left + 4, (left + right) / 2, right - 4].map(at);
  });
  expect(over).toEqual([true, true, true]);
});

test('a name that is given from the layers leaves the keyboard on its row', async ({
  canvas,
  page,
}) => {
  const row = (name: string) => page.getByRole('treeitem', { name, exact: true });
  await row('Inbox').click();
  const place = await canvas.label('Inbox').boundingBox();
  await page.keyboard.press('F2');
  const field = page.getByRole('textbox', { name: 'Artboard name' });
  await field.fill('Requests');
  await page.keyboard.press('Enter');
  await expect(row('Requests')).toBeFocused();
  await page.keyboard.press('F2');
  await expect(field).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(row('Requests')).toBeFocused();
  await page.keyboard.press('ArrowDown');
  await expect(row('Inbox, phone')).toBeFocused();
  expect((await canvas.label('Requests').boundingBox())!.x).toBe(place!.x);
});

test('a pin stays on its own artboard when zoomed out, and what it will be about is outlined', async ({
  engine,
  page,
}) => {
  const source = `import { Button, Card, Heading, Text } from '@kit';
export default () => <div style={{ padding: 40 }}><Heading>Choose a tour</Heading>
<Card style={{ marginTop: 40 }}><Text>Lake passage</Text><Button>Book this tour</Button></Card></div>;`;
  const at = { y: 0, width: 1280, height: 800, source };
  await engine.call('add_artboard', {
    artboards: [
      { ...at, name: 'Tours', x: 5000 },
      { ...at, name: 'Bookings', x: 6360 },
      { ...at, name: 'Bookings, empty', x: 6360, y: 880 },
      // Beside it, so that a pin at its corner has to come in, and then lies under the one above.
      { ...at, name: 'Guides', x: 7720, y: 880 },
    ],
  });
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto(engine.url);
  await page
    .getByRole('tree', { name: 'Layers' })
    .getByRole('treeitem', { name: 'Tours', exact: true })
    .click();
  await page.locator('#dz-stage').focus();
  await page.keyboard.press('Shift+2');
  const tours = page.frameLocator('iframe[title="Tours"]');
  await expect(tours.getByText('Book this tour')).toBeVisible();
  await page.waitForTimeout(300);
  const middle = async (words: string) => {
    const own = (await page.locator('iframe[title="Tours"]').boundingBox())!;
    const on = await tours
      .getByText(words)
      .last()
      .evaluate((el) => {
        const b = el.getBoundingClientRect();
        return [b.x + b.width / 2, b.y + b.height / 2, innerWidth] as const;
      });
    const zoom = own.width / on[2];
    return [own.x + on[0] * zoom, own.y + on[1] * zoom] as const;
  };

  // The card is what a press would pick, and the button what a comment would be about.
  await page.mouse.move(...(await middle('Book this tour')));
  const outlined = page.locator('.dz-hovered');
  await expect(outlined).toBeVisible();
  const card = (await outlined.boundingBox())!;
  await page.keyboard.press('c');
  await expect
    .poll(async () => (await outlined.boundingBox())!.height)
    .toBeLessThan(card.height / 2);

  await page.mouse.click(...(await middle('Choose a tour')));
  await page.getByRole('textbox', { name: 'Comment' }).fill('Which day?');
  await page.keyboard.press('Control+Enter');
  await page.keyboard.press('Escape');
  await page.locator('#dz-stage').focus();
  await page.keyboard.press('Control+0');
  const pin = page.locator('.dz-pin[data-thread]');
  const next = page.locator('iframe[title="Bookings"]');
  await expect.poll(async () => (await next.boundingBox())!.width).toBeLessThan(400);
  const [a, b] = [(await pin.boundingBox())!, (await next.boundingBox())!];
  expect(a.x + a.width).toBeLessThanOrEqual(b.x + 1);

  // Nor on the one above, for a comment on all of an artboard in the next row.
  await page
    .getByRole('tree', { name: 'Layers' })
    .getByRole('treeitem', { name: 'Bookings, empty', exact: true })
    .click();
  await page.keyboard.press('Alt+m');
  await page.getByRole('textbox', { name: 'Comment' }).fill('And this?');
  await page.keyboard.press('Control+Enter');
  await page.keyboard.press('Escape');
  await page.locator('#dz-stage').focus();
  await page.keyboard.press('Control+0');
  await expect(pin).toHaveCount(2);
  const low = (await pin.last().boundingBox())!;
  const above = (await next.boundingBox())!;
  expect(low.y >= above.y + above.height - 2 || low.x >= above.x + above.width - 1).toBe(true);
});

test('with little room the name of a variant goes before the dot of what was found', async ({
  engine,
  page,
}) => {
  const at = {
    y: 0,
    width: 390,
    height: 844,
    source: `import { Text } from '@kit';
export default () => <Text style={{ color: '#a1b2c3' }}>Hi</Text>;`,
  };
  await engine.call('add_artboard', {
    artboards: [
      { ...at, name: 'Ticket', x: 5000 },
      { ...at, name: 'Code first', x: 5470, kind: 'variant', of: 'ticket' },
      { ...at, name: 'Map first', x: 5940, kind: 'variant', of: 'ticket' },
    ],
  });
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto(engine.url);
  const row = page
    .locator('.dz-label')
    .filter({ has: page.getByRole('button', { name: 'Variant 1 Code first, artboard' }) });
  const found = row.locator('.dz-findings');
  await expect(found).toBeAttached();
  await page.locator('#dz-stage').focus();
  await page.keyboard.press('Control+0');
  const width = async () => (await row.boundingBox())!.width;
  while ((await width()) >= 94) {
    const before = await width();
    await page.keyboard.press('Control+-');
    await expect.poll(width).toBeLessThan(before);
  }
  await expect(found).toBeHidden();
  await expect(row.locator('.dz-variant')).toHaveText('1');
  const words = row.locator('.dz-label-words');
  if ((await width()) > 56) await expect(words).toBeVisible();
  else await expect(words).toBeHidden();
});

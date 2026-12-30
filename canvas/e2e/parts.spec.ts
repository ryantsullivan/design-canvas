// Parts that an artboard writes for itself and uses several times, and components that take no style.
import { expect, type Page } from '@playwright/test';
import type { Canvas } from './canvas';
import { test, type Engine } from './engine';

const HOSTS = `import { Avatar, Button, Card, CardContent, Heading, Row, Stack, Text } from '@kit';

function HostCard({ name, show }) {
  return (
    <Card>
      <CardContent>
        <Stack gap={2}>
          <Avatar name={name} />
          <Text weight="semibold">{name}</Text>
          <Text tone="muted">{show}</Text>
          <Button variant="secondary">Write to them</Button>
        </Stack>
      </CardContent>
    </Card>
  );
}

export default function Hosts() {
  return (
    <Stack gap={5} padding={6}>
      <Heading level={1}>Hosts</Heading>
      <Row gap={4} align="start">
        <HostCard name="Maren Oduya" show="Harbor breakfast" />
        <HostCard name="Tobias Lind" show="The slow kettle" />
        <HostCard name="Ines Calloway" show="Lunchtime brass" />
      </Row>
    </Stack>
  );
}
`;

async function make(engine: Engine, canvas: Canvas, page: Page, source = HOSTS) {
  await engine.call('add_artboard', {
    artboards: [{ name: 'Hosts', x: 4000, y: 0, width: 900, height: 560, source }],
  });
  await expect(page.locator('iframe[title="Hosts"]')).toBeAttached();
  await canvas.layers.getByRole('treeitem', { name: 'Hosts', exact: true }).click();
  await page.keyboard.press('Shift+2');
  await page.waitForTimeout(500);
}
/** Some words on the artboard, in the window. */
async function at(page: Page, words: string, n = 0) {
  const outer = page.locator('iframe[title="Hosts"]');
  const { x, y, width } = (await outer.boundingBox())!;
  const [left, top, wide] = await page
    .frameLocator('iframe[title="Hosts"]')
    .getByText(words, { exact: true })
    .nth(n)
    .evaluate((el) => {
      const r = el.getBoundingClientRect();
      return [r.x + Math.min(20, r.width / 2), r.y + r.height / 2, innerWidth] as const;
    });
  const zoom = width / wide;
  return [x + left * zoom, y + top * zoom] as const;
}
const cards = (engine: Engine) =>
  [...engine.source('hosts').matchAll(/<HostCard[^>]*name="(\w+)/g)].map(([, name]) => name);
const panel = (page: Page) => page.getByRole('complementary', { name: 'Properties' });

test('one of several is picked, copied, moved and deleted by itself', async ({
  engine,
  canvas,
  page,
}) => {
  await make(engine, canvas, page);
  await page.mouse.click(...(await at(page, 'Tobias Lind')));
  await expect(panel(page).getByRole('heading', { level: 2 })).toHaveText('Host card');
  await expect(page.locator('.dz-picked')).toHaveCount(1);
  await page.keyboard.press('Control+d');
  await expect.poll(() => cards(engine)).toEqual(['Maren', 'Tobias', 'Tobias', 'Ines']);
  await page.keyboard.press('Control+z');
  await expect.poll(() => cards(engine)).toEqual(['Maren', 'Tobias', 'Ines']);

  await page.waitForTimeout(400);
  const [x, y] = await at(page, 'Tobias Lind');
  await page.mouse.click(x, y);
  await page.mouse.move(x, y);
  await page.mouse.down();
  const [to] = await at(page, 'Ines Calloway');
  await page.mouse.move(to + 160, y, { steps: 12 });
  await page.mouse.up();
  await expect.poll(() => cards(engine)).toEqual(['Maren', 'Ines', 'Tobias']);

  await page.waitForTimeout(400);
  await page.keyboard.press('Delete');
  await expect.poll(() => cards(engine)).toEqual(['Maren', 'Ines']);
});

test('a double click on words that a part is given leads to their field', async ({
  engine,
  canvas,
  page,
}) => {
  await make(engine, canvas, page);
  await page.mouse.dblclick(...(await at(page, 'The slow kettle')));
  await expect(panel(page).getByRole('heading', { level: 2 })).toHaveText('Host card');
  await expect(page.locator(':focus')).toHaveValue('The slow kettle');
  await page.keyboard.press('Control+a');
  await page.keyboard.type('The quick kettle');
  await page.keyboard.press('Enter');
  await expect.poll(() => engine.source('hosts')).toContain('show="The quick kettle"');
});

test('what is inside a part says that it is shown several times', async ({
  engine,
  canvas,
  page,
}) => {
  await make(engine, canvas, page);
  await page.keyboard.down('Control');
  await page.mouse.click(...(await at(page, 'Write to them', 1)));
  await page.keyboard.up('Control');
  await expect(panel(page).getByText('Shown 3 times. A change here applies to all')).toBeVisible();
  // And the layers say whose inside it is, after the artboard's own.
  const inside = canvas.layers.getByRole('treeitem', { name: /in every host card/ });
  await expect(inside).toHaveCount(1);
  await inside.click();
  await page.keyboard.press('Delete');
  await expect(page.getByText('This holds everything in “Host card”.')).toBeVisible();
  expect(cards(engine)).toHaveLength(3);
});

test('a component that takes no style says so and is not changed', async ({
  engine,
  canvas,
  page,
}) => {
  await make(engine, canvas, page);
  const before = engine.source('hosts');
  await page.mouse.click(...(await at(page, 'Tobias Lind')));
  await expect(panel(page).getByRole('heading', { level: 2 })).toHaveText('Host card');
  await expect(page.locator('.dz-handle')).toHaveCount(0);
  await panel(page)
    .getByRole('textbox', { name: /^(W|Width)/ })
    .fill('300');
  await page.keyboard.press('Enter');
  const note = page.getByText('“Host card” decides its own size and look.');
  await expect(note).toBeVisible();
  await expect(page.getByRole('button', { name: 'Ask AI' }).first()).toBeVisible();
  await page.waitForTimeout(500);
  expect(engine.source('hosts')).toBe(before);
});

test('undo takes back that a saved direction was deleted, before what was done earlier', async ({
  engine,
  canvas,
  page,
}) => {
  await make(engine, canvas, page);
  await page.keyboard.press('Shift+E');
  const strip = page.getByRole('region', { name: 'Saved directions' });
  await strip.getByLabel('Keep this direction').fill('Three hosts');
  await page.keyboard.press('Enter');
  const saved = strip.getByRole('listitem', { name: 'Three hosts', exact: true });
  await expect(saved).toBeVisible();
  await page.mouse.click(...(await at(page, 'Tobias Lind')));
  await page.keyboard.press('Delete');
  await expect.poll(() => cards(engine)).toHaveLength(2);
  const remove = async () => {
    await saved.getByRole('button', { name: /^More/ }).click();
    await page.getByRole('menuitem', { name: 'Delete' }).click();
    await expect(saved).toHaveCount(0);
  };
  await remove();
  await page.keyboard.press('Control+z');
  await expect(saved).toBeVisible();
  expect(cards(engine)).toHaveLength(2);
  // And again, and then the change before it.
  await page.keyboard.press('Control+Shift+z');
  await expect(saved).toHaveCount(0);
  await page.locator('.dz-stage').focus();
  await page.keyboard.press('Control+z');
  await expect(saved).toBeVisible();
  await page.keyboard.press('Control+z');
  await expect.poll(() => cards(engine)).toHaveLength(3);
  await remove();
  await page.locator('.dz-notice').getByRole('button', { name: 'Undo' }).click();
  await expect(saved).toBeVisible();
});

test('while nothing is in view there is a way back', async ({ engine, canvas, page }) => {
  await make(engine, canvas, page);
  const back = page.getByRole('button', { name: 'Back to content' });
  await expect(back).toHaveCount(0);
  await page.mouse.move(600, 400);
  for (let i = 0; i < 12; i++) await page.mouse.wheel(0, 4000);
  await back.click();
  await expect(back).toHaveCount(0);
  await expect(page.locator('.dz-stage :focus')).toBeVisible();
});

test('an artboard that is all one part still takes a background and what is drawn on it', async ({
  engine,
  canvas,
  page,
}) => {
  const whole = `function Page() {
  return (
    <div style={{ minHeight: '100%', padding: 24 }}>
      <p>Harbor breakfast</p>
    </div>
  );
}
export default function Hosts() {
  return <Page />;
}
`;
  await make(engine, canvas, page, whole);
  await page.keyboard.press('r');
  const { x, y } = (await page.locator('iframe[title="Hosts"]').boundingBox())!;
  await page.mouse.move(x + 200, y + 200);
  await page.mouse.down();
  await page.mouse.move(x + 320, y + 300, { steps: 4 });
  await page.mouse.up();
  await expect.poll(() => engine.source('hosts')).toMatch(/<\/p>\s*<div\s/);
  expect(engine.source('hosts')).toContain('return <Page />');
});

test('words that are written in a part open where they are, whatever its look is given by', async ({
  engine,
  canvas,
  page,
}) => {
  const source = HOSTS.replace('{ name, show }', '{ name, show, look }')
    .replace('variant="secondary"', 'variant={look}')
    .replaceAll('<HostCard ', '<HostCard look="secondary" ');
  await make(engine, canvas, page, source);
  await page.keyboard.down('Control');
  await page.mouse.click(...(await at(page, 'Write to them', 1)));
  await page.keyboard.up('Control');
  await page.keyboard.press('Enter');
  await page.keyboard.type('Say hello');
  await page.keyboard.press('Escape');
  await expect.poll(() => engine.source('hosts')).toContain('>Say hello<');
});

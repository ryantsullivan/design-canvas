// Where what is dragged lands: at the end of a card, in a narrower one, on another artboard, and in a card
// that lies freely.
import type { Page } from '@playwright/test';
import type { Text } from 'yjs';
import { expect, test, type Canvas } from './canvas';

/** Put code of its own on an artboard. */
const draw = async (canvas: Canvas, inside: string, id = 'poster', name = 'Launch poster') => {
  const text = canvas.studio.doc.getMap('sources').get(id) as Text;
  text.delete(0, text.length);
  text.insert(
    0,
    `import { Button, Card, CardContent, CardHeader } from '@kit';\n\nexport default function Screen() {\n  return (\n    <main style={{ padding: 40 }}>\n      ${inside}\n    </main>\n  );\n}\n`,
  );
  await expect(canvas.frame(name).locator('main > *').first()).toBeVisible();
};

/** A place in something on an artboard, as parts of its width and height. */
const at = async (
  canvas: Canvas,
  selector: string,
  [x, y] = [0.5, 0.5],
  name = 'Launch poster',
): Promise<[number, number]> => {
  const b = await canvas
    .frame(name)
    .locator(selector)
    .evaluate((el) => el.getBoundingClientRect().toJSON());
  return [b.x + b.width * x, b.y + b.height * y];
};

/** Picks something by itself, whatever it is in. */
const pick = async (canvas: Canvas, place: [number, number]) => {
  await canvas.click('Launch poster', ...place, ['ControlOrMeta']);
  await expect(canvas.picked).toHaveCount(1);
};

const key = (canvas: Canvas) => canvas.picked.getAttribute('data-element');

const said = (page: Page) => page.getByText(/^(Into |Stays )/);

/** A card whose padding at its sides is that of its parts. */
const card = (inside: string, style = 'width: 300') =>
  `<Card id="card" style={{ display: 'flex', flexDirection: 'column', gap: 16, padding: '20px 0', ${style} }}><CardHeader>Plan</CardHeader><CardContent id="content">${inside}</CardContent></Card>`;

test('what is dropped at the end of a card lines up with what is in it', async ({
  canvas,
  page,
}) => {
  await draw(canvas, `<Button>Go</Button>\n<div style={{ height: 30 }} />\n${card('Words')}`);
  await pick(canvas, await at(canvas, 'button'));
  // In the padding at the bottom of the card, which is its own.
  const end = await at(canvas, '#card', [0.5, 0.97]);
  await canvas.drag('Launch poster', await at(canvas, 'button'), end, true);
  await expect(said(page)).toBeVisible();
  await page.mouse.up();
  await canvas.writes(
    'poster',
    /<CardContent[^>]*>\s*Words\s*<Button[^>]*>Go<\/Button>\s*<\/CardContent>/,
  );
  const wide = (selector: string) =>
    canvas
      .frame('Launch poster')
      .locator(selector)
      .evaluate((el) => el.clientWidth);
  expect(await wide('button')).toBeLessThan((await wide('#card')) / 2);
  // Undo is one step.
  await page.keyboard.press('Control+z');
  await canvas.writes('poster', /<CardContent[^>]*>\s*Words\s*<\/CardContent>/);
});

test('a wide button goes into a narrower card, and between two others in a row', async ({
  canvas,
}) => {
  await draw(
    canvas,
    `<Button style={{ width: 460 }}>Wide</Button>
     <div style={{ display: 'flex', gap: 60, marginTop: 40 }} id="row"><Button>One</Button><Button>Two</Button></div>
     <div style={{ height: 30 }} />
     ${card('<p>Words</p><p>More</p>', 'width: 220')}`,
  );
  const wide = await at(canvas, 'button >> nth=0');
  await pick(canvas, wide);
  await canvas.drag('Launch poster', wide, await at(canvas, '#card'));
  await canvas.writes('poster', /<CardContent[^>]*>.*Wide<\/Button>.*<\/CardContent>/);
  await canvas.writes('poster', "maxWidth: '100%'");
  await canvas.page.keyboard.press('Control+z');
  await canvas.writes('poster', /<main[^>]*>\s*<Button[^>]*>Wide/);
  await expect.poll(() => at(canvas, 'button >> nth=0')).toEqual(wide);

  // Just after the first one, in the gap.
  await canvas.drag('Launch poster', wide, await at(canvas, '#row button >> nth=0', [1.3, 0.5]));
  await canvas.writes('poster', /One<\/Button>\s*<Button[^>]*>Wide<\/Button>\s*<Button[^>]*>Two/);
});

test('something goes to the artboard that it is dropped on, in one step', async ({
  canvas,
  page,
}) => {
  await draw(canvas, `<Button>Go</Button>\n<p>Stays</p>`);
  await draw(canvas, `<p>First</p>\n<p>Second</p>`, 'inbox-phone', 'Inbox, phone');
  const from = await at(canvas, 'button');
  await pick(canvas, from);
  const element = (await canvas.picked.getAttribute('data-element'))!;
  const link = canvas.link('poster', 'inbox', { from: { artboard: 'poster', element } });
  const flow = () =>
    JSON.parse(String(canvas.studio.doc.getMap('flows').get(link))) as { from: object };
  const [ax, ay] = await canvas.at('Launch poster', ...from);
  const over = async (y: number) =>
    canvas.at('Inbox, phone', ...(await at(canvas, 'p >> nth=1', [0.3, y], 'Inbox, phone')));
  const drag = async ([x, y]: [number, number]) => {
    await page.mouse.move(ax, ay);
    await page.mouse.down();
    await page.mouse.move((ax + x) / 2, (ay + y) / 2, { steps: 3 });
    await page.mouse.move(x, y, { steps: 3 });
  };
  await drag(await over(0.1));
  await expect(page.getByText('Into Inbox, phone', { exact: true })).toBeVisible();
  await expect(page.locator('.dz-carried')).toHaveCount(1);
  await page.mouse.up();
  await canvas.writes('inbox-phone', /First<\/p>\s*<Button[^>]*>Go<\/Button>\s*<p>Second/);
  await canvas.writes('inbox-phone', 'import { Button');
  await expect.poll(() => canvas.source('poster')).not.toContain('>Go<');
  await expect(canvas.picked).toHaveCount(1);
  // Its link goes along.
  await expect
    .poll(flow)
    .toMatchObject({ from: { artboard: 'inbox-phone', element: await key(canvas) } });

  await page.keyboard.press('Control+z');
  await canvas.writes('poster', '>Go</Button>');
  await expect.poll(() => canvas.source('inbox-phone')).not.toContain('>Go<');
  await expect.poll(flow).toMatchObject({ from: { artboard: 'poster' } });
  await expect.poll(() => key(canvas)).toBe(element);

  // Beside every artboard it stays where it was, and says so.
  await pick(canvas, from);
  const before = canvas.source('poster');
  const stage = (await canvas.stage.boundingBox())!;
  await drag([stage.x + 6, stage.y + 6]);
  await expect(page.getByText('Stays where it was')).toBeVisible();
  await page.mouse.up();
  await page.waitForTimeout(200);
  expect(canvas.source('poster')).toBe(before);
});

test('what lies freely goes into the card it is dropped on, and is part of it then', async ({
  canvas,
  page,
}) => {
  await draw(
    canvas,
    `${card('Words', "position: 'absolute', left: 60, top: 60, width: 300")}
     <Button style={{ position: 'absolute', left: 60, top: 300 }}>Go</Button>`,
  );
  const from = await at(canvas, 'button');
  await pick(canvas, from);
  // With Control it only moves, exactly to there.
  await canvas.drag('Launch poster', from, await at(canvas, '#content'), true);
  await expect(page.locator('.dz-into')).toBeVisible();
  await page.keyboard.down('Control');
  await page.mouse.move(
    ...(await canvas.at('Launch poster', ...(await at(canvas, '#card', [0.5, 0.9])))),
  );
  await expect(page.locator('.dz-into')).toHaveCount(0);
  await page.keyboard.up('Control');
  await page.mouse.move(...(await canvas.at('Launch poster', ...(await at(canvas, '#content')))));
  await expect(page.locator('.dz-into')).toBeVisible();
  await page.mouse.up();
  await canvas.writes(
    'poster',
    /<CardContent[^>]*>\s*Words\s*<Button[^>]*>Go<\/Button>\s*<\/CardContent>/,
  );
  expect(canvas.source('poster')).not.toContain('top: 300');
  expect(canvas.source('poster').match(/position: 'absolute'/g)).toHaveLength(1);
});

test('what is dropped into a drawn shape stays where it is let go', async ({ canvas, page }) => {
  for (const [radius, name] of [
    ['8px', 'Rectangle'],
    ['50%', 'Ellipse'],
  ] as const) {
    await draw(
      canvas,
      `<div id="shape" style={{ position: 'absolute', left: 300, top: 60, width: 400, height: 300, borderRadius: '${radius}', background: 'silver' }} />
       <p id="words" style={{ position: 'absolute', left: 40, top: 90, margin: 0 }}>Open night</p>`,
    );
    const was = await canvas
      .frame('Launch poster')
      .locator('#words')
      .evaluate((el) => el.clientWidth);
    const from = await at(canvas, '#words');
    const to = await at(canvas, '#shape');
    await pick(canvas, from);
    await canvas.drag('Launch poster', from, to, true);
    await expect(page.getByText(`Into ${name}`, { exact: true })).toBeVisible();
    await page.mouse.up();
    await canvas.writes('poster', /<div id="shape"[^>]*[^/>]>\s*<p id="words"/);
    // In the middle of it still, and as wide as it was. Its place and its width are written in whole pixels,
    // each up to half a pixel off in the middle, by how wide the letters of this computer are.
    await expect
      .poll(async () => {
        const [x, y] = await at(canvas, '#words');
        return Math.max(Math.abs(x - to[0]), Math.abs(y - to[1]));
      })
      .toBeLessThanOrEqual(1);
    const now = await canvas
      .frame('Launch poster')
      .locator('#words')
      .evaluate((el) => el.clientWidth);
    expect(Math.abs(now - was)).toBeLessThan(3);
    // It keeps its name with something in it, and that can be placed by numbers.
    await expect(
      page.locator('.dz-layers').getByRole('treeitem', { name: new RegExp(`^${name}`) }),
    ).toBeVisible();
    await expect(
      canvas.properties.getByRole('textbox', { name: 'Left', exact: true }),
    ).toBeVisible();
  }
});

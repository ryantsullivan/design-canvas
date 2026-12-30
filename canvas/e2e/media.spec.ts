// Film, a shader, a 3D scene and motion in artboards, from the libraries that come with the canvas. On
// the real engine, with nothing from the network.
import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { expect, type Page } from '@playwright/test';
import type { Canvas } from './canvas';
import { test, type Engine } from './engine';

const media = (name: string) => new URL(`./media/${name}`, import.meta.url);
const NAMES = {
  film: 'Film',
  shader: 'Shader',
  scene: 'Scene',
  entrance: 'Entrance',
  labelled: 'Labelled',
};

async function add(engine: Engine, ...ids: (keyof typeof NAMES)[]): Promise<void> {
  engine.add('assets/two-colours.webm', readFileSync(media('two-colours.webm')));
  const artboards = ids.map((id) => ({
    id,
    name: NAMES[id],
    width: 400,
    height: 300,
    source: readFileSync(media(`${id}.tsx`), 'utf8'),
  }));
  const said = JSON.parse(await engine.call('add_artboard', { artboards })) as {
    structuredContent: { added: { errors: unknown[] }[] };
  };
  expect(said.structuredContent.added.flatMap((a) => a.errors)).toEqual([]);
}

/** The colour a picture has at a place, as red, green and blue. */
const colourIn = (page: Page, png: string, x: number, y: number): Promise<number[]> =>
  page.evaluate(
    async ([data, x, y]) => {
      const image = new Image();
      image.src = data;
      await image.decode();
      const pen = document.createElement('canvas').getContext('2d')!;
      pen.drawImage(image, -x, -y);
      return [...pen.getImageData(0, 0, 1, 1).data].slice(0, 3);
    },
    [`data:image/png;base64,${png}`, x, y] as const,
  );

/** The colour the page has at a place. */
async function colour(page: Page, [x, y]: [number, number]): Promise<number[]> {
  const png = await page.screenshot({ clip: { x, y, width: 1, height: 1 } });
  return colourIn(page, png.toString('base64'), 0, 0);
}

/** What a colour of the kit is in an artboard. */
const token = (canvas: Canvas, artboard: string, name: string) =>
  canvas
    .frame(artboard)
    .locator('html')
    .evaluate(async (html, name) => {
      // The kit comes a moment after the frame.
      while (!getComputedStyle(html).getPropertyValue(name))
        await new Promise((done) => setTimeout(done, 20));
      const pen = document.createElement('canvas').getContext('2d')!;
      pen.fillStyle = getComputedStyle(html).getPropertyValue(name);
      pen.fillRect(0, 0, 1, 1);
      return [...pen.getImageData(0, 0, 1, 1).data].slice(0, 3);
    }, name);

/** Look at an artboard up close. */
async function bring(canvas: Canvas, name: string) {
  await canvas.label(name).click();
  await canvas.page.keyboard.press('Shift+2');
}

const near = (one: number[], other: number[]) => one.every((n, i) => Math.abs(n - other[i]!) <= 24);

test('plays a film of the project, and goes on to its next picture', async ({
  engine,
  canvas,
  page,
}) => {
  await add(engine, 'film');
  await bring(canvas, 'Film');
  const seen = new Set<string>();
  await expect
    .poll(
      async () => {
        const now = await colour(page, await canvas.at('Film', 200, 150));
        if (near(now, [16, 64, 224])) seen.add('blue');
        if (near(now, [224, 64, 16])) seen.add('red');
        return seen.size;
      },
      { intervals: [100], timeout: 10_000 },
    )
    .toBe(2);
});

test('draws a shader in the colours of the kit', async ({ engine, canvas, page }) => {
  await add(engine, 'shader');
  await bring(canvas, 'Shader');
  // Its left half has the accent, and its right half the colour for danger.
  const colourAt = async (x: number) => colour(page, await canvas.at('Shader', x, 150));
  const [accent, danger] = await Promise.all(
    ['--color-accent', '--color-danger'].map((name) => token(canvas, 'Shader', name)),
  );
  await expect.poll(async () => near(await colourAt(100), accent!)).toBe(true);
  await expect.poll(async () => near(await colourAt(300), danger!)).toBe(true);
});

test('draws a 3D scene with the library and its parts', async ({ engine, canvas, page }) => {
  await add(engine, 'scene');
  await bring(canvas, 'Scene');
  const accent = await token(canvas, 'Scene', '--color-accent');
  const colourAt = async (x: number, y: number) => colour(page, await canvas.at('Scene', x, y));
  // The box in the middle, and nothing beside it.
  // The first drawing takes a slow machine without a graphics card many seconds.
  await expect
    .poll(async () => near(await colourAt(200, 145), accent), { timeout: 20_000 })
    .toBe(true);
  expect(near(await colourAt(20, 145), accent)).toBe(false);
  await expect(canvas.frame('Scene').getByText('The new sensor')).toBeVisible();
});

test('moves with the motion library, also when it is played', async ({ engine, canvas, page }) => {
  await add(engine, 'entrance');
  await bring(canvas, 'Entrance');
  const box = canvas.frame('Entrance').locator('div[style*="accent"]');
  await expect(box).toHaveCSS('transform', 'matrix(1, 0, 0, 1, 40, 0)');
  await canvas.bar.getByRole('button', { name: 'Play' }).click();
  const played = canvas.frame('Entrance, playing').locator('div[style*="accent"]');
  await expect(played).toHaveCSS('transform', 'matrix(1, 0, 0, 1, 40, 0)');
  await page.keyboard.press('Escape');
});

test('Claude sees them as far as they can be drawn without a browser', async ({ engine }) => {
  // Each is drawn by an engine that is built for tests, which takes its time.
  test.slow();
  await add(engine, 'film', 'shader', 'scene', 'entrance');
  const artboards = ['film', 'shader', 'scene', 'entrance'];
  // One after another, since each look has a limit of time for all it draws.
  for (const id of artboards) {
    const said = JSON.parse(await engine.call('look', { artboards: [id] })) as {
      structuredContent: { artboards: { errors?: string[]; problem?: string }[] };
    };
    const [one] = said.structuredContent.artboards;
    expect(one!.problem).toBeUndefined();
    expect(one!.errors).toBeUndefined();
  }
  // None of it breaks a rule of the kit: the colours come from there, also in the shader.
  const checked = await engine.call('check', { artboards });
  expect(checked).not.toMatch(/raw-color|unknown-component|broken-code/);
});

test('what a 3D scene places beside itself is in the same spot for Claude', async ({
  engine,
  canvas,
  page,
}) => {
  await add(engine, 'labelled');
  await bring(canvas, 'Labelled');
  const mark = canvas.frame('Labelled').locator('div[style*="danger"]');
  await expect(mark).toHaveCSS('left', '269px');
  const danger = await token(canvas, 'Labelled', '--color-danger');
  // The scene on the canvas would take the time that drawing it here needs.
  test.slow();
  await page.goto('about:blank');
  const { content } = JSON.parse(await engine.call('look', { artboards: ['labelled'] })) as {
    content: { type: string; data: string }[];
  };
  const { data } = content.find((c) => c.type === 'image')!;
  // Twice as sharp as the artboard.
  expect(near(await colourIn(page, data, 2 * 289, 2 * 150), danger)).toBe(true);
  expect(near(await colourIn(page, data, 2 * 20, 2 * 150), danger)).toBe(false);
});

test('one that no longer compiles still plays as it last was', async ({ engine, canvas }) => {
  await add(engine, 'entrance');
  await bring(canvas, 'Entrance');
  const settled = 'matrix(1, 0, 0, 1, 40, 0)';
  const box = canvas.frame('Entrance').locator('div[style*="accent"]');
  await expect(box).toHaveCSS('transform', settled);
  engine.add('artboards/entrance.tsx', 'export default function Entrance() { return <div; }');
  await expect(canvas.page.locator('.dz-errors').first()).toBeVisible();
  await canvas.bar.getByRole('button', { name: 'Play' }).click();
  const played = canvas.frame('Entrance, playing').locator('div[style*="accent"]');
  await expect(played).toHaveCSS('transform', settled);
});

test('they go along in an export, which plays them offline', async ({ engine, browser }) => {
  test.slow();
  const page = await browser.newPage();
  await page.context().setOffline(true);
  const open = (name: string) =>
    page.goto(
      pathToFileURL(engine.at(`.design-canvas/exports/designs/approvals/approvals-${name}.html`))
        .href,
    );
  const settled = 'matrix(1, 0, 0, 1, 40, 0)';
  // A copy to review shows all artboards at once. A scene beside this one would slow it down a lot on
  // a computer without a graphics card, so that comes later.
  await add(engine, 'entrance');
  await engine.call('export', { format: 'review' });
  await open('review');
  const reviewed = page.frameLocator('iframe[title="Entrance"]').locator('div[style*="accent"]');
  await expect(reviewed).toHaveCSS('transform', settled);

  await add(engine, 'scene');
  await engine.call('export', { format: 'page', artboards: ['scene', 'entrance'] });
  await open('entrance');
  const box = page.frameLocator('iframe').locator('div[style*="accent"]');
  await expect(box).toHaveCSS('transform', settled);
  await open('scene');
  await expect(page.frameLocator('iframe').locator('canvas')).toHaveCSS('width', '400px', {
    timeout: 30_000,
  });
  await page.close();
});

test('a component of the app that draws in 3D with its own library', async ({
  engine,
  canvas,
  page,
}) => {
  test.slow();
  // As a package manager puts it there. The app has its own `three`, which can be another version.
  const three = new URL('../node_modules/three/', import.meta.url);
  for (const file of ['package.json', 'build/three.module.js', 'build/three.core.js'])
    engine.put(`node_modules/three/${file}`, readFileSync(new URL(file, three), 'utf8'));
  const scene = readFileSync(media('scene.tsx'), 'utf8');
  const box = scene
    .replace(/^import .*(addons|@kit).*\n/gm, '')
    .replace(/^.*(light|scene\.environment|OrbitControls|controls\.).*\n/gm, '')
    .replace('RoundedBoxGeometry(1, 1, 1, 4, 0.1)', 'THREE.BoxGeometry(1, 1, 1)')
    .replace('<Text>The new sensor</Text>', '<p>The new sensor</p>');
  engine.put('src/Scene.tsx', box);
  const source =
    "import Scene from '@repo/src/Scene';\nexport default function Sensor() {\n  return <Scene />;\n}\n";
  await engine.call('add_artboard', {
    artboards: [{ id: 'scene', name: 'Scene', width: 400, height: 300, source }],
  });
  await bring(canvas, 'Scene');
  const accent = await token(canvas, 'Scene', '--color-accent');
  const middle = async () => colour(page, await canvas.at('Scene', 200, 145));
  await expect.poll(async () => near(await middle(), accent)).toBe(true);

  const said = JSON.parse(await engine.call('look', { artboards: ['scene'] })) as {
    structuredContent: { artboards: { errors?: string[]; problem?: string; missing?: string[] }[] };
  };
  const [one] = said.structuredContent.artboards;
  expect(one).toMatchObject({ picture: 1 });
  expect(one!.errors).toBeUndefined();
  expect(one!.missing?.join(' ')).toMatch(/canvas/);
});

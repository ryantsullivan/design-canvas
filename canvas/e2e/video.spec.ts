// Animations as MP4 files, recorded by the open page of the real engine.
import { readFileSync } from 'node:fs';
import AxeBuilder from '@axe-core/playwright';
import { expect, type Page } from '@playwright/test';
import { test, type Engine } from './engine';
import { openExport } from './bar';

const media = (name: string) => new URL(`./media/${name}`, import.meta.url);
const FOLDER = '.design-canvas/exports/designs/approvals';

// Every picture is drawn and encoded, which takes a while without a graphics card.
test.slow();

async function add(engine: Engine, id: string, name: string, seconds?: number, size = [400, 300]) {
  engine.add('assets/two-colours.webm', readFileSync(media('two-colours.webm')));
  const [width, height] = size;
  const source = readFileSync(media(`${id}.tsx`), 'utf8');
  const board = { id, name, width, height, source };
  const artboards = [{ ...board, ...(seconds ? { animation: { seconds } } : {}) }];
  expect(await engine.call('add_artboard', { artboards })).toContain('"errors":[]');
}

interface Video {
  width: number;
  height: number;
  duration: number;
  /** The colours at some places at some moments, by moment and then by place. */
  colours: number[][][];
}

/** Play an MP4 in a page of its own and look at it. Places are parts of its sides, from 0 to 1. */
async function watch(page: Page, file: Buffer, times: number[], places: [number, number][]) {
  const other = await page.context().newPage();
  const video = await other.evaluate(
    async ([data, times, places]): Promise<Video> => {
      const film = document.createElement('video');
      film.muted = true;
      film.src = `data:video/mp4;base64,${data}`;
      await new Promise((done, fail) => {
        film.onloadeddata = done;
        film.onerror = () => fail(new Error(film.error?.message));
      });
      const { videoWidth: width, videoHeight: height, duration } = film;
      const canvas = Object.assign(document.createElement('canvas'), { width, height });
      const pen = canvas.getContext('2d', { willReadFrequently: true })!;
      const colours = [];
      for (const time of times) {
        // `seeked` can come while the film still draws the picture from before.
        const shown = new Promise<void>((done) => {
          const look = () =>
            film.requestVideoFrameCallback((_, { mediaTime }) =>
              Math.abs(mediaTime - time) < 0.03 ? done() : look(),
            );
          look();
        });
        film.currentTime = time;
        await shown;
        pen.drawImage(film, 0, 0);
        colours.push(
          places.map(([x, y]) => [
            ...pen
              .getImageData(Math.floor(x * width), Math.floor(y * height), 1, 1)
              .data.slice(0, 3),
          ]),
        );
      }
      return { width, height, duration, colours };
    },
    [file.toString('base64'), times, places] as const,
  );
  await other.close();
  return video;
}

const near = (one: number[], other: number[]) => one.every((n, i) => Math.abs(n - other[i]!) <= 30);
const WHITE = [255, 255, 255];
const read = (engine: Engine, name: string) => readFileSync(engine.at(`${FOLDER}/${name}`));

test('every way to move is at the same place at the same time', async ({
  engine,
  canvas,
  page,
}) => {
  // What the person has set for their own screen is not for those who watch the video.
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await add(engine, 'lanes', 'Lanes', 2);
  await expect(canvas.frame('Lanes').locator('main')).toBeVisible();
  const said = await engine.call('export', { format: 'mp4', artboards: ['lanes'] });
  expect(said).toContain(`${FOLDER}/approvals-lanes.mp4`);
  expect(said).not.toContain('remarks');
  // Each mark is 30 wide and goes 170 in a second. Look just inside its two sides, and just outside.
  const lanes = [15, 45, 75, 105, 135, 165, 195, 225];
  const around = (x: number) =>
    lanes.flatMap((y) => [6, 24, -6, 36].map((by): [number, number] => [(x + by) / 400, y / 300]));
  const times = [0.51, 1.01, 1.51];
  const accent = [35, 87, 199];
  const file = read(engine, 'approvals-lanes.mp4');
  for (const time of times) {
    const video = await watch(
      page,
      file,
      [time],
      [...around((170 * Math.floor(time * 30)) / 30), [0.5, 0.9]],
    );
    expect([video.width, video.height]).toEqual([1200, 900]);
    expect(video.duration).toBeCloseTo(2, 1);
    const colours = video.colours[0]!;
    const seen = lanes.map((_, n) => colours.slice(4 * n, 4 * n + 4));
    // The last one sets off after half a second, and takes one.
    const last = seen.pop()!;
    for (const [n, [left, right, before, after]] of seen.entries()) {
      expect(near(left!, accent) && near(right!, accent), `lane ${n} at ${time}`).toBe(true);
      expect(near(before!, WHITE) && near(after!, WHITE), `beside lane ${n} at ${time}`).toBe(true);
    }
    if (time === 1.01) expect(near(last[0]!, accent)).toBe(true);
    // The film shows its first colour for a second, and then its second.
    expect(
      near(colours.at(-1)!, time < 1 ? [16, 64, 224] : [224, 64, 16]),
      `the film at ${time}: ${colours.at(-1)}`,
    ).toBe(true);
  }
});

test('shows what only the running page knows', async ({ engine, canvas, page }) => {
  await add(engine, 'odd', 'Odd', 0.7);
  await expect(canvas.frame('Odd').getByText('376 px, seen, later')).toBeVisible();
  await engine.call('export', {
    format: 'mp4',
    artboards: ['odd'],
    fps: 60,
    scale: 1,
    theme: 'dark',
  });
  // A dial that fills by a registered property, and a list that is scrolled past its red rows.
  const early: [number, number] = [213 / 400, 118 / 300];
  const late: [number, number] = [213 / 400, 140 / 300];
  const list: [number, number] = [0.8, 0.12];
  const { width, height, colours } = await watch(
    page,
    read(engine, 'approvals-odd-dark.mp4'),
    [0.01, 0.21, 0.61],
    [early, late, list],
  );
  expect([width, height]).toEqual([400, 300]);
  const [start, soon, end] = colours as [number[][], number[][], number[][]];
  expect(near(start[0]!, soon[0]!)).toBe(false);
  expect(near(start[1]!, soon[1]!)).toBe(true);
  expect(near(soon[0]!, end[1]!)).toBe(true);
  // In dark, red would have been much more than this.
  expect(end[2]![0]).toBeLessThan(100);
});

test('follows what an artboard does with things that move already', async ({
  engine,
  canvas,
  page,
}) => {
  await add(engine, 'turns', 'Turns', 1.1);
  await expect(canvas.frame('Turns').locator('canvas')).toBeVisible();
  await engine.call('export', { format: 'mp4', artboards: ['turns'], scale: 1 });
  const places: Record<string, [number, number]> = {
    held: [60, 10],
    faster: [160, 40],
    sought: [30, 80],
    again: [110, 80],
    long: [30, 145],
    heading: [150, 125],
    // It is 80 down in the list, which is scrolled by 40.
    chart: [130, 175],
    under: [130, 205],
    fixed: [320, 220],
  };
  const { colours } = await watch(
    page,
    read(engine, 'approvals-turns.mp4'),
    [0.11, 0.41, 1.01],
    Object.values(places).map(([x, y]) => [x / 400, y / 300]),
  );
  const [early, soon, late] = colours.map((all) =>
    Object.fromEntries(Object.keys(places).map((name, n) => [name, all[n]!])),
  );
  const [red, green, blue] = [
    [192, 0, 0],
    [0, 160, 0],
    [0, 0, 192],
  ];
  const [first, second] = [
    [16, 64, 224],
    [224, 64, 16],
  ];
  const expected: [string, number[] | undefined, number[]][] = [
    ['a film that was put further on', early!.sought, second],
    ['a film near its end', early!.again, second],
    ['the same film, played again', late!.again, first],
    ['a smooth scroll half way', soon!.long, green!],
    ['a smooth scroll at its end', late!.long, blue!],
    ['a heading that stays', late!.heading, red!],
    ['a drawing in a list', late!.chart, green!],
    ['where that was before', late!.under, WHITE],
    ['a fixed box in a list', late!.fixed, blue!],
    ['an animation held by its style', late!.held, red!],
    ['an animation that got faster', late!.faster, red!],
  ];
  for (const [what, is, should] of expected)
    expect.soft(near(is!, should), `${what}: ${is}`).toBe(true);
});

test('films, shaders and 3D are in a video', async ({ engine, page, canvas }) => {
  test.slow();
  for (const [id, name] of [
    ['shader', 'Shader'],
    ['scene', 'Scene'],
  ] as const)
    await add(engine, id, name, 0.2);
  // The first picture of a 3D scene takes many seconds on a busy computer without a graphics card.
  const label = canvas.frame('Scene').getByText('The new sensor');
  await expect(label).toBeVisible({ timeout: 30_000 });
  // Without names, all that move are recorded.
  const said = await engine.call('export', { format: 'mp4' });
  expect(said).toContain('approvals-shader.mp4');
  const [accent, danger] = [
    [35, 87, 199],
    [166, 26, 30],
  ];
  const shader = await watch(
    page,
    read(engine, 'approvals-shader.mp4'),
    [0.1],
    [
      [0.25, 0.5],
      [0.75, 0.5],
    ],
  );
  expect(near(shader.colours[0]![0]!, accent!)).toBe(true);
  expect(near(shader.colours[0]![1]!, danger!)).toBe(true);
  const scene = await watch(
    page,
    read(engine, 'approvals-scene.mp4'),
    [0.1],
    [
      [0.5, 0.48],
      [0.05, 0.48],
    ],
  );
  expect(near(scene.colours[0]![0]!, accent!)).toBe(true);
  expect(near(scene.colours[0]![1]!, WHITE)).toBe(true);
});

const dialog = (page: Page) => page.getByRole('dialog', { name: 'Export the design' });
async function openDialog(page: Page) {
  await openExport(page);
  await expect(dialog(page)).toBeVisible();
}
const axe = async (page: Page) =>
  expect((await new AxeBuilder({ page }).exclude('iframe').analyze()).violations).toEqual([]);

test('the person gives an artboard a length and exports the video', async ({
  engine,
  canvas,
  page,
}) => {
  await openDialog(page);
  const video = dialog(page).getByRole('radio', { name: 'Video' });
  await expect(video).toBeDisabled();
  await page.keyboard.press('Escape');

  await add(engine, 'entrance', 'Entrance');
  await canvas.label('Entrance').click();
  const length = page.getByRole('textbox', { name: 'Length, seconds in a video' });
  await length.fill('0,5');
  await length.press('Enter');
  await expect
    .poll(() => JSON.stringify(engine.manifest()))
    .toContain('"animation":{"seconds":0.5}');

  await openDialog(page);
  await video.check();
  await canvas.choose('Motion', '60 pictures a second, smoother', dialog(page));
  // What went wrong says more than that no file came.
  const wrong = dialog(page)
    .getByRole('alert')
    .innerText({ timeout: 0 })
    .then((words) => Promise.reject(new Error(words)));
  const download = Promise.race([page.waitForEvent('download'), wrong]);
  download.catch(() => {});
  await dialog(page).getByRole('button', { name: 'Export', exact: true }).click();
  await expect(dialog(page).getByRole('progressbar', { name: 'Recording Entrance' })).toBeVisible();
  await axe(page);
  const file = await download;
  expect(file.suggestedFilename()).toBe('approvals-entrance.mp4');
  const made = await watch(
    page,
    readFileSync(await file.path()),
    [0.02, 0.48],
    [[80 / 400, 60 / 300]],
  );
  expect(made.duration).toBeCloseTo(0.5, 1);
  // It is still coming in at first, and is there at the end.
  expect(near(made.colours[0]![0]!, WHITE)).toBe(true);
  expect(near(made.colours[1]![0]!, [35, 87, 199])).toBe(true);
  await expect(page.locator('.dz-recording')).toHaveCount(0);
  await axe(page);
});

test('a recording can be stopped, also when Claude asked for it', async ({
  engine,
  canvas,
  page,
}) => {
  await add(engine, 'entrance', 'Entrance', 60);
  await expect(canvas.frame('Entrance').locator('div').first()).toBeAttached();
  const asked = engine
    .call('export', { format: 'mp4', artboards: ['entrance'] })
    .catch((e: Error) => e.message);
  const card = page.getByRole('region', { name: 'Recording Entrance' });
  await expect(card.getByText(/^[1-9]\d?%$/)).toBeVisible();
  await axe(page);
  await card.getByRole('button', { name: 'Stop' }).click();
  expect(await asked).toContain('Recording was stopped.');
  await expect(card).toHaveCount(0);
});

test('Claude hears why there is no video', async ({ engine, canvas, page }) => {
  await expect(canvas.label('Inbox').first()).toBeVisible();
  const ask = (artboard?: string) =>
    engine.call('export', { format: 'mp4', ...(artboard ? { artboards: [artboard] } : {}) });
  await expect(ask()).rejects.toThrow('No artboard of this design is an animation yet');
  await expect(ask('inbox')).rejects.toThrow('does not say how long it runs');
  const source = `import { useEffect, useState } from 'react';
export default function Late() {
  const [n, setN] = useState(0);
  useEffect(() => { const t = setTimeout(() => setN(1), 100); return () => clearTimeout(t); }, []);
  if (n) throw new Error('It fell over');
  return <p>Fine so far</p>;
}`;
  const artboards = [{ id: 'late', name: 'Late', source, animation: { seconds: 1 } }];
  await engine.call('add_artboard', { artboards });
  await expect(ask('late')).rejects.toThrow('Late could not be recorded: It fell over');
  await page.close();
  await expect(ask('late')).rejects.toThrow('not open anywhere');
});

test('a video has the sample data that is asked for, whatever goes meanwhile', async ({
  engine,
  canvas,
  page,
}) => {
  const source = `export const samples = { red: '#e04010', blue: '#1040e0' };
export default ({ sample = samples.red }) => <main style={{ height: 100, background: sample }} />;
`;
  const made = (id: string, more = {}) => ({
    id,
    name: id,
    width: 200,
    height: 100,
    source,
    ...more,
  });
  const artboards = [made('moves', { animation: { seconds: 0.5 } }), made('other')];
  await engine.call('add_artboard', { artboards });
  await expect(canvas.frame('moves').locator('main')).toBeVisible();
  const colour = async () => {
    const file = read(engine, 'approvals-moves.mp4');
    return (await watch(page, file, [0.2], [[0.5, 0.5]])).colours[0]![0]!;
  };
  const film = (samples: object) =>
    engine.call('export', { format: 'mp4', artboards: ['moves'], samples });
  // What the open page shows is the person's, so Claude gets the first set unless it names one.
  await canvas.label('moves').click();
  await canvas.choose('Shows', 'Blue');
  await film({});
  expect(near(await colour(), [224, 64, 16])).toBe(true);
  // An artboard that is not in the video can go while it is made.
  await page.route('**/api/design/film/**', async (route) => {
    await new Promise((done) => setTimeout(done, 300));
    await route.continue();
  });
  // The card of the first video is not taken for that of this one.
  const card = page.getByRole('region', { name: 'Recording moves' });
  await expect(card).toHaveCount(0);
  const said = film({ moves: 'blue', other: 'blue' });
  await expect(card).toBeVisible();
  await engine.call('remove_artboard', { artboard: 'other' });
  expect(await said).toContain('approvals-moves.mp4');
  expect(near(await colour(), [16, 64, 224])).toBe(true);
});

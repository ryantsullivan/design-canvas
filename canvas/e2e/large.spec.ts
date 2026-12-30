// A board as large as they get: it opens, pans and zooms without dropped frames, and what is moved
// along as a picture ends up as if it had been drawn there.
import { expect, test, type Page } from '@playwright/test';
import { startEngine, type Engine } from './engine';

const WORDS =
  'the person who joins gets a laptop on the first day and asks a colleague for access to what they need so that nobody waits'.split(
    ' ',
  );
/** 3,000 items in 3.5 MB: notes full of words, shapes, drawings, sections and arrows. */
function large(): string {
  let seed = 7;
  const next = (n: number) => (seed = (seed * 48271) % 2147483647) % n;
  const words = (n: number) => Array.from({ length: n }, () => WORDS[next(WORDS.length)]).join(' ');
  const colors = ['yellow', 'blue', 'green', 'red', 'white'];
  const items: object[] = [];
  const across = 60;
  for (let i = 0; i < 2300; i++) {
    const at = { x: (i % across) * 300, y: Math.floor(i / across) * 300 };
    const color = colors[next(5)];
    if (i % 11 === 0)
      items.push({
        id: `i${i}`,
        type: 'stroke',
        ...at,
        width: 200,
        height: 200,
        color: 'red',
        points: Array.from({ length: 200 }, (_, k) => [
          k,
          Math.round(100 + 90 * Math.sin(k / 9 + i)),
        ]),
      });
    else
      items.push({
        id: `i${i}`,
        type: i % 3 ? 'note' : 'shape',
        ...at,
        width: 220,
        height: 220,
        color,
        ...(i % 3 ? {} : { shape: ['rounded', 'ellipse', 'diamond'][next(3)] }),
        text: words(275),
        z: i,
      });
  }
  for (let i = 0; i < 40; i++)
    items.push({
      id: `s${i}`,
      type: 'section',
      x: (i % 10) * 1800 - 40,
      y: Math.floor(i / 10) * 3000 - 60,
      width: 1780,
      height: 2900,
      text: `Theme ${i}`,
      color: 'white',
    });
  for (let i = 0; i < 660; i++) {
    let [a, b] = [next(2300), next(2300)];
    if (i % 10) b = Math.min(2299, a + [1, across, across + 1, 3][next(4)]!);
    if (a % 11 === 0) a++;
    if (b % 11 === 0) b++;
    if (a === b) b += 1;
    items.push({
      id: `a${i}`,
      type: 'arrow',
      from: { item: `i${a}` },
      to: { item: `i${b}` },
      text: i % 4 ? undefined : 'then',
    });
  }
  return (
    [{ type: 'board', version: 1, title: 'Large', kit: 'starter', mode: 'auto' }, ...items]
      .map((l) => JSON.stringify(l))
      .join('\n') + '\n'
  );
}

const stage = '#dz-stage';

/** Turn the wheel once in each frame, and give how long the frames took, the longest first. */
const wheeling = (page: Page, frames: number, turn: { x?: number; y?: number; zoom?: number }) =>
  page.locator(stage).evaluate(
    async (el, { frames, turn }) => {
      const frame = () => new Promise<number>((done) => requestAnimationFrame(done));
      const took: number[] = [];
      let last = await frame();
      for (let i = 0; i < frames; i++) {
        // There and back, so that as much stays in view.
        const way = i % 40 < 20 ? 1 : -1;
        el.dispatchEvent(
          new WheelEvent('wheel', {
            bubbles: true,
            cancelable: true,
            clientX: 700,
            clientY: 400,
            deltaX: way * (turn.x ?? 0),
            deltaY: way * (turn.zoom ?? turn.y ?? 0),
            ctrlKey: turn.zoom !== undefined,
          }),
        );
        const now = await frame();
        took.push(now - last);
        last = now;
      }
      return took.sort((a, b) => b - a);
    },
    { frames, turn },
  );

const picture = (page: Page) =>
  page.locator('.dz-sheet').evaluate((el) => (el as HTMLCanvasElement).toDataURL());

/** Wait until the board is drawn whole, with every line and word. */
async function settled(page: Page): Promise<string> {
  let last = '';
  await expect
    .poll(
      async () => {
        const now = await picture(page);
        const same = now === last;
        last = now;
        return same;
      },
      { intervals: [400], timeout: 30_000 },
    )
    .toBe(true);
  return last;
}

test.describe('a board of 3,000 items', () => {
  let engine: Engine;
  test.beforeEach(async ({ page }) => {
    test.setTimeout(90_000);
    engine = await startEngine();
    const board = large();
    expect(board.length).toBeGreaterThan(3_500_000);
    engine.put('boards/large/board.jsonl', board);
    const made = await engine.call('open_board', { path: 'boards/large' });
    await page.goto(/http:\/\/[^\s"\\)]+/.exec(made)![0]);
    await expect(page.getByText('3,000 items')).toBeVisible({ timeout: 30_000 });
  });
  test.afterEach(() => engine.stop());

  test('pans and zooms without dropped frames', async ({ page }) => {
    // The tests beside this one take the processor away now and then. So a few slow frames in a hundred
    // are let go, and a run that others slowed is made again. A board that is slow itself fails each time.
    const smooth = async (turn: Parameters<typeof wheeling>[2]) => {
      const slow: number[] = [];
      while (slow.length < 3) {
        await settled(page);
        const took = await wheeling(page, 120, turn);
        const slowest = took[Math.floor(took.length / 20)]!;
        if (slowest < 25) return;
        slow.push(slowest);
      }
      expect(slow, 'milliseconds for a slow frame, three times over').toEqual([]);
    };
    await settled(page);
    // All of it in view, then as many notes as have words to show, then only some.
    for (const closer of [0, 14, 12]) {
      if (closer) await wheeling(page, closer, { zoom: -8 });
      await smooth({ x: 12, y: 7 });
      await smooth({ zoom: 2 });
    }
  });

  test('is drawn whole once it is still', async ({ page }) => {
    const before = await settled(page);
    await wheeling(page, 10, { x: 12, y: 7 });
    const moved = await settled(page);
    expect(moved).not.toBe(before);
    // Another window size and back, so that nothing of an earlier picture is left.
    await page.setViewportSize({ width: 1200, height: 900 });
    await settled(page);
    await page.setViewportSize({ width: 1440, height: 900 });
    expect(await settled(page)).toBe(moved);
  });
});

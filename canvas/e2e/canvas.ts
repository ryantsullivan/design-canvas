// The canvas page on a stand-in studio, with one design of its own for every test.
import { cpSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { test as base, expect, type Locator, type Page } from '@playwright/test';
import { start, type StandIn } from '../stand-in/studio';

/** The color of what Claude does, in light. */
export const CLAUDE = 'rgb(122, 16, 120)';

const sample = fileURLToPath(new URL('../stand-in/sample', import.meta.url));

export class Canvas {
  constructor(
    readonly page: Page,
    private readonly served: StandIn | { url: string },
    readonly folder = '',
  ) {}

  /** The stand-in this page runs on. */
  get studio(): StandIn {
    return this.served as StandIn;
  }

  async open(page = this.page) {
    await page.addInitScript(() => {
      const own = Object.getOwnPropertyDescriptor(MessagePort.prototype, 'onmessage')!;
      Object.defineProperty(MessagePort.prototype, 'onmessage', {
        ...own,
        set(this: MessagePort, hear: ((e: MessageEvent<{ type?: string }>) => void) | null) {
          own.set!.call(this, (e: MessageEvent<{ type?: string }>) => {
            const late = 'late' in window ? Number(window.late) : 0;
            if (late && e.data?.type === 'layout') setTimeout(() => hear?.(e), late);
            else hear?.(e);
          });
        },
      });
    });
    await page.goto(this.served.url);
    for (const frame of ['Inbox', 'Launch poster'])
      await expect(page.frameLocator(`iframe[title="${frame}"]`).locator('h1')).toBeVisible();
    // Laid out, so a press finds what is under it.
    await page.waitForTimeout(100);
  }

  /** From now on the frames take this many milliseconds longer to say where everything is. */
  async slowLayouts(late: number) {
    await this.page.evaluate((late) => Object.assign(window, { late }), late);
  }

  frame(name: string) {
    return this.page.frameLocator(`iframe[title="${name}"]`);
  }
  get stage(): Locator {
    return this.page.locator('#dz-stage');
  }
  get layers(): Locator {
    return this.page.getByRole('tree', { name: 'Layers' });
  }
  get properties(): Locator {
    return this.page.getByRole('complementary', { name: 'Properties' });
  }
  /** A choice in the properties, which opens a list. */
  field(name: string, within = this.properties): Locator {
    return within.getByRole('button', { name: new RegExp(`^${name}: `) });
  }
  async choose(name: string, option: string, within = this.properties) {
    await this.field(name, within).click();
    await this.page.getByRole('menuitemradio', { name: option, exact: true }).click();
  }
  get kit(): Locator {
    return this.page.getByRole('complementary', { name: 'Kit' });
  }
  get bar(): Locator {
    return this.page.getByRole('toolbar', { name: 'Selection' });
  }
  get picked(): Locator {
    return this.page.locator('.dz-picked[data-element]');
  }
  label(name: string): Locator {
    return this.page.getByRole('button', { name: `${name}, artboard` });
  }

  /** Choose something in the View menu. */
  async view(name: string) {
    const bar = this.page.locator('.dz-top');
    const folded = bar.getByRole('button', { name: 'More', exact: true });
    const view = bar.getByRole('button', { name: 'View', exact: true });
    await expect(folded.or(view)).toBeVisible();
    await folded.or(view).click();
    const item = this.page.getByRole('menu').getByText(name, { exact: true });
    const inner = this.page.getByRole('menuitem', { name: 'On the artboards' });
    await expect(inner).toBeVisible();
    if (!(await item.isVisible())) await inner.press('ArrowRight');
    await item.click();
  }

  /** Where a point of an artboard is on the screen. */
  async at(artboard: string, x: number, y: number): Promise<[number, number]> {
    const frame = this.page.locator(`iframe[title="${artboard}"]`);
    const box = (await frame.boundingBox())!;
    const width = await frame.evaluate((el) => (el as HTMLElement).offsetWidth);
    const zoom = box.width / width;
    return [box.x + x * zoom, box.y + y * zoom];
  }
  async click(
    artboard: string,
    x: number,
    y: number,
    modifiers?: ('Shift' | 'ControlOrMeta')[],
    button: 'left' | 'right' = 'left',
  ) {
    const [cx, cy] = await this.at(artboard, x, y);
    for (const m of modifiers ?? []) await this.page.keyboard.down(m);
    await this.page.mouse.click(cx, cy, { button });
    for (const m of modifiers ?? []) await this.page.keyboard.up(m);
  }
  /** Drag from one point of an artboard to another, and let go unless told to hold. */
  async drag(artboard: string, from: [number, number], to: [number, number], hold = false) {
    const [ax, ay] = await this.at(artboard, ...from);
    const [bx, by] = await this.at(artboard, ...to);
    await this.page.mouse.move(ax, ay);
    await this.page.mouse.down();
    await this.page.mouse.move((ax + bx) / 2, (ay + by) / 2, { steps: 3 });
    await this.page.mouse.move(bx, by, { steps: 3 });
    if (!hold) await this.page.mouse.up();
  }

  /** The code of an artboard as the studio has it now, however its lines are broken. */
  source(id: string): string {
    return String(this.studio.doc.getMap('sources').get(id)).replace(/\s+/g, ' ');
  }
  async writes(id: string, text: string | RegExp) {
    const poll = expect.poll(() => this.source(id));
    await (typeof text === 'string' ? poll.toContain(text) : poll.toMatch(text));
  }
  artboard(id: string): Record<string, unknown> | null {
    const text = this.studio.doc.getMap('artboards').get(id);
    return typeof text === 'string' ? (JSON.parse(text) as Record<string, unknown>) : null;
  }
  /** Link an artboard, or an element of it, to another artboard, as Claude's tool does. */
  link(from: string, to: string, how: Record<string, unknown> = {}): string {
    const [artboard, element] = from.split('#');
    const { doc } = this.studio;
    const id = `f${doc.getMap('flows').size + 1}`;
    const flow = {
      id,
      from: { artboard, ...(element ? { element } : {}) },
      to,
      trigger: 'click',
      transition: 'instant',
      ...how,
    };
    doc.getMap('flows').set(id, JSON.stringify(flow));
    return id;
  }

  /**
   * Leave a suggestion of Claude's for an artboard as it is now, as its tools do. `to` changes the
   * code, and null takes the artboard away.
   */
  suggest(
    id: string,
    reason: string,
    to: ((source: string) => string) | null,
    board: Record<string, unknown> = {},
  ): string {
    const { doc } = this.studio;
    const now = this.artboard(id);
    const source = String(doc.getMap('sources').get(id) ?? '');
    const key = `${id}-${doc.getMap('suggestions').size + 1}`;
    const suggestion = {
      author: { kind: 'claude', name: 'Claude' },
      createdAt: new Date().toISOString(),
      reason,
      artboard: id,
      ...(now ? { before: { board: now, source } } : {}),
      ...(to ? { after: { board: { ...now, id, ...board }, source: to(source) } } : {}),
    };
    doc.getMap('suggestions').set(key, JSON.stringify(suggestion));
    return key;
  }
  get suggestions(): string[] {
    return [...this.studio.doc.getMap('suggestions').keys()];
  }
  /** The card of the suggestion for an artboard. */
  card(name: string): Locator {
    return this.page.getByRole('article', { name: `Suggestion from AI for ${name}` });
  }

  file(path: string): string {
    this.studio.save();
    return readFileSync(join(this.folder, path), 'utf8');
  }
}

export const test = base.extend<{ canvas: Canvas }>({
  canvas: async ({ page }, run) => {
    const folder = mkdtempSync(join(tmpdir(), 'design-e2e-'));
    cpSync(sample, folder, { recursive: true });
    const studio = await start(folder);
    const problems: string[] = [];
    page.on('pageerror', (e) => problems.push(e.message));
    const canvas = new Canvas(page, studio, folder);
    await canvas.open();
    await run(canvas);
    await studio.stop();
    rmSync(folder, { recursive: true, force: true });
    expect(problems).toEqual([]);
  },
});
export { expect };

/** The controls of the top bar and the dock that are cut off or lie over one another. */
export const crowded = (page: Page) =>
  page.evaluate(() => {
    const wrong: string[] = [];
    if (document.documentElement.scrollWidth > innerWidth) wrong.push('the page scrolls sideways');
    for (const bar of ['.dz-top', '.dz-dock']) {
      const all = [...document.querySelectorAll(`${bar} :is(button, nav, .dc-connection)`)];
      const boxes = all
        .map((el) => ({ el, r: el.getBoundingClientRect() }))
        .filter(({ r }) => r.width > 0)
        .sort((a, b) => a.r.left - b.r.left);
      boxes.forEach(({ el, r }, i) => {
        const name = el.getAttribute('aria-label') ?? el.textContent;
        const before = boxes[i - 1]?.r.right ?? 0;
        // The arrow of a split button leans on it.
        if (r.right > innerWidth || r.left < before - 5) wrong.push(`${bar}: ${name}`);
      });
    }
    return wrong;
  });

/** Give the window another size, and wait until the page has heard of it, which is a moment later. */
export const resized = async (page: Page, width: number, height: number) => {
  await page.setViewportSize({ width, height });
  await page.evaluate(
    () => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))),
  );
};

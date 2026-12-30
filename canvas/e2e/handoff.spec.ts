// A design that was handed off, built into an app that knows nothing of the canvas: each screen has to
// be laid out there as it is on the canvas.
import { writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { expect, test, type Locator } from '@playwright/test';
import { build } from 'vite';
import { Canvas } from './canvas';
import { startEngine } from './engine';

const require = createRequire(import.meta.url);
const folder = (name: string) => dirname(require.resolve(`${name}/package.json`));

const APP = `import { createRoot } from 'react-dom/client';
import './handoff/approvals/kit/kit.css';
import './handoff/approvals/kit/page.css';
import Inbox from './handoff/approvals/screens/inbox';
import Phone from './handoff/approvals/screens/inbox-phone';
import Poster from './handoff/approvals/screens/poster';

const screens = { inbox: Inbox, 'inbox-phone': Phone, poster: Poster };
const Screen = screens[location.hash.slice(1) as keyof typeof screens];
createRoot(document.getElementById('root')!).render(<Screen />);
`;
const PAGE = `<!doctype html><html data-kit="starter" data-theme="light"><body><div id="root"></div>
<script type="module" src="./app.tsx"></script></body></html>`;

/** Every element with its place, its words and the colours it has. */
const drawn = (root: Locator) =>
  root.evaluate((el) =>
    [...el.querySelectorAll('*')].map((part) => {
      const { x, y, width, height } = part.getBoundingClientRect();
      const { color, backgroundColor, fontFamily } = getComputedStyle(part);
      const own = [...part.childNodes].filter((n) => n.nodeType === Node.TEXT_NODE);
      const place = [x, y, width, height].map(Math.round).join(' ');
      const words = own.map((n) => n.textContent).join('');
      return `${part.tagName} ${place} ${color} ${backgroundColor} ${fontFamily} ${words}`;
    }),
  );

test('a screen that is handed off looks the same in an app', async ({ page, context }) => {
  test.setTimeout(90_000);
  const engine = await startEngine();
  try {
    await engine.call('handoff', { acceptance: { inbox: ['The oldest request is first.'] } });
    expect(engine.read('handoff/approvals/README.md')).toContain('The oldest request is first.');

    writeFileSync(join(engine.root, 'app.tsx'), APP);
    writeFileSync(join(engine.root, 'index.html'), PAGE);
    await build({
      root: engine.root,
      configFile: false,
      logLevel: 'error',
      resolve: { alias: { react: folder('react'), 'react-dom': folder('react-dom') } },
      build: { outDir: 'built' },
    });

    const canvas = new Canvas(page, engine);
    await canvas.open();
    const app = await context.newPage();
    await app.route('http://app.example/**', (route) =>
      route.fulfill({ path: join(engine.root, 'built', new URL(route.request().url()).pathname) }),
    );
    for (const [id, name, width, height] of [
      ['inbox', 'Inbox', 960, 640],
      ['inbox-phone', 'Inbox, phone', 375, 640],
      ['poster', 'Launch poster', 640, 480],
    ] as const) {
      await app.setViewportSize({ width, height });
      await app.goto('about:blank');
      await app.goto(`http://app.example/index.html#${id}`);
      const built = app.locator('#root');
      await expect(built.locator('h1')).toBeVisible();
      await app.evaluate(() => document.fonts.ready);
      const designed = await drawn(canvas.frame(name).locator('#artboard'));
      expect(designed.length).toBeGreaterThan(5);
      await expect.poll(() => drawn(built)).toEqual(designed);
    }
  } finally {
    await engine.stop();
  }
});

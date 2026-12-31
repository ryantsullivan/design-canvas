#!/usr/bin/env node
// @ts-check
/**
 * What is particular to this plugin, for the release and check scripts that all canvases share. Those are in
 * vendor/canvas-design/plugin, and docs/PLUGIN.md there explains them:
 *
 *   node scripts/plugin.mjs assemble     put the installable plugin together, in out/plugin
 *   node scripts/plugin.mjs check        install it as a person does, and use it
 *   node scripts/plugin.mjs advisories   security notices for what is built in; needs a network
 *   node scripts/plugin.mjs names        names that must stay out; its list is in FORBIDDEN_TERMS
 *   node scripts/plugin.mjs readme       what changed since the README was last held against the plugin
 *   node scripts/plugin.mjs publish      only for the release workflow
 *
 * And one of its own, for the licence of everything by others that the plugin or this repository holds:
 *
 *   node scripts/plugin.mjs notices           write THIRD-PARTY-NOTICES.txt
 *   node scripts/plugin.mjs notices --check   fail when it is out of date (CI)
 *
 * The shared script finds what the engines and the page contain. Its own file cannot be used, since it stops at
 * a crate that comes without its licence and has none beside it, as those of swc. This adds those, the starter
 * kit, and what is committed as built files, such as fonts. Run `pnpm install` first.
 */
import {
  cpSync,
  existsSync,
  readFileSync,
  readdirSync,
  realpathSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { run } from '../vendor/canvas-design/plugin/canvas.mjs';
import { crates, npm } from '../vendor/canvas-design/plugin/notices.mjs';

/** @import { Package } from '../vendor/canvas-design/plugin/notices.mjs' */

const repo = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const FILE = join(repo, 'THIRD-PARTY-NOTICES.txt');
const RULE = `\n\n${'-'.repeat(96)}\n\n`;
const DESIGN = 'vendor/canvas-design';
const LOOK = `${DESIGN}/engine/crates/canvas-look/fonts`;

/** Packages in files that are built from outside the page: the starter kit, and the engine's renderer. */
const BUILT_IN = [
  { from: 'starter-kit', names: ['cmdk', 'radix-ui', 'react-day-picker', 'sonner', 'esbuild'] },
  { from: DESIGN, names: ['linkedom', 'esbuild'] },
];

/** Security notices for {@link BUILT_IN} that do not matter here, each with why. */
const UNUSED = 'linkedom only takes the parser of htmlparser2, which never calls domutils.';
/** @type {Record<string, string>} */
const LOOKED_AT = {
  'GHSA-42h4-gpjh-8xhf': UNUSED,
  'GHSA-5pwf-qwq7-cwxj': UNUSED,
  'GHSA-67qx-9g9r-35qr': UNUSED,
  'GHSA-f3vc-4w2g-4762': UNUSED,
  'GHSA-pvqx-4ghw-x6gp': UNUSED,
  'GHSA-qx47-vpjg-465w': UNUSED,
};

/** What is not a package, with the file that has its licence. */
const PARTS = [
  { what: 'Inter, in the engine', file: `${LOOK}/LICENSE-inter.txt` },
  { what: 'JetBrains Mono, in the engine', file: `${LOOK}/LICENSE-jetbrains-mono.txt` },
  { what: 'Noto Sans Symbols 2, in the engine', file: `${LOOK}/LICENSE-noto-sans-symbols-2.txt` },
  { what: 'Twemoji, in the engine', file: `${LOOK}/LICENSE-twemoji.txt` },
  {
    what: 'Geist and Geist Mono, in the starter kit',
    file: 'starter-kit/kit/fonts/geist-LICENSE.txt',
  },
  {
    what: 'Source Serif 4, in the starter kit',
    file: 'starter-kit/kit/fonts/source-serif-4-LICENSE.txt',
  },
  { what: 'Lucide, the icons of the starter kit', file: 'starter-kit/kit/icons/LICENSE.txt' },
  {
    what: 'shadcn/ui, whose names and structure the starter kit follows',
    file: 'scripts/notices/shadcn-ui.txt',
  },
];

/** The licence of crates that come without it: a file here, or the package that has the same one. */
const WITHOUT = [
  { crate: /^swc_sourcemap$/, file: 'scripts/notices/swc-sourcemap.txt' },
  { crate: /^Inflector$/, file: 'scripts/notices/inflector.txt' },
  { crate: /^selectors$/, like: 'cssparser' },
  { crate: /^lightningcss-derive$/, like: 'lightningcss' },
  {
    crate: /^(swc_.+|bytes-str|from_variant|better_scoped_tls|ast_node|string_enum|par-core)$/,
    file: 'scripts/notices/swc.txt',
  },
];
/** What the compilers themselves link in, which canvas-design keeps by hand. */
const COMPILERS = ['rust.txt', 'musl.txt', 'mingw.txt'];
const TARGETS = ['x86_64-unknown-linux-musl', 'x86_64-pc-windows-gnu'];
const LICENCE = /^(licen[cs]e|copying|copyright|notice|unlicense)/i;

/**
 * The folder of a package, as Node finds it from another.
 * @param {string} name
 * @param {string} from
 */
function folderOf(name, from) {
  for (let dir = from; ; dir = dirname(dir)) {
    const at = join(dir, 'node_modules', name);
    if (existsSync(at)) return realpathSync(at);
    if (dir === dirname(dir)) throw new Error(`${name}, used by ${from}, is not installed`);
  }
}

/** The packages of {@link BUILT_IN} and all they depend on. */
function builtIn() {
  /** @type {Map<string, Package>} */
  const found = new Map();
  /** @type {(name: string, from: string) => void} */
  const visit = (name, from) => {
    const dir = folderOf(name, from);
    if (found.has(dir)) return;
    const manifest = JSON.parse(readFileSync(join(dir, 'package.json'), 'utf8'));
    const author = manifest.author?.name ?? manifest.author;
    found.set(dir, {
      name: manifest.name,
      version: manifest.version,
      licence: manifest.license ?? 'see below',
      authors: author ? [author] : [],
      dir,
    });
    const optional = Object.keys(manifest.peerDependenciesMeta ?? {});
    const needs = [
      ...Object.keys(manifest.dependencies ?? {}),
      ...Object.keys(manifest.peerDependencies ?? {}).filter((peer) => !optional.includes(peer)),
    ];
    for (const next of needs) if (!next.startsWith('@types/')) visit(next, dir);
  };
  for (const { from, names } of BUILT_IN) for (const name of names) visit(name, join(repo, from));
  return [...found.values()];
}

/** @param {string} path */
const read = (path) =>
  readFileSync(path, 'utf8')
    .replace(/^\uFEFF/, '')
    .replace(/\r\n?/g, '\n')
    .replace(/[ \t]+$/gm, '')
    .replace(/^\n+|\n+$/g, '');

/** The licence files of a package. Vite's goes on to list its own tools, which are not in the page. @param {string} dir */
const filesOf = (dir) =>
  readdirSync(dir, { withFileTypes: true })
    .filter(({ name }) => LICENCE.test(name) && !/\.(html|rs|js)$/i.test(name))
    // Some have a folder of them.
    .flatMap((at) =>
      at.isDirectory()
        ? readdirSync(join(dir, at.name)).map((file) => join(at.name, file))
        : [at.name],
    )
    .sort()
    .map((file) => ({
      file,
      text: read(join(dir, file)).split('\n# Licenses of bundled dependencies')[0] ?? '',
    }));

/**
 * @param {Package} p
 * @param {Package[]} all
 */
function licenceOf(p, all) {
  const own = filesOf(p.dir);
  // MIT is taken where it is one of several. Files that name other people's work stay.
  const mit = !/ AND /.test(p.licence) && /\bMIT\b(?!-)/.test(p.licence);
  const taken =
    mit && own.some(({ file }) => /mit/i.test(file))
      ? own.filter(({ file }) => /mit|notice|copyright|third.?party/i.test(file))
      : own;
  if (taken.length > 0) return taken.map(({ text }) => text).join('\n\n');
  const known = WITHOUT.find(({ crate }) => crate.test(p.name));
  if (known?.file) return read(join(repo, known.file));
  const like = known && all.find(({ name }) => name === known.like);
  if (like) return licenceOf(like, all);
  if (!mit) {
    throw new Error(
      `${p.name} ${p.version} (${p.licence}) has no licence file. Add it to WITHOUT.`,
    );
  }
  const by = p.authors.map((author) => author.replace(/\s*<[^>]*>/, '')).join(', ');
  const [, terms] = read(join(repo, 'scripts/notices/shadcn-ui.txt')).split(/^Copyright .*\n+/m);
  return `MIT License\n\nCopyright (c) ${by || `the ${p.name} authors`}\n\n${terms}`;
}

const INTRO = `Third-party notices

design-canvas includes the software, fonts and icons below, each part under its own license. This file is
written by scripts/plugin.mjs. Where a part may be used under one of several licenses, MIT is taken, or
else any but the GPL. The parts under the Mozilla Public License 2.0 are used unchanged. Their source is at
https://crates.io/crates/<name>/<version>, and that of mediabunny at https://www.npmjs.com/package/mediabunny.
The emoji of Twemoji are used in the form of a font, under CC BY 4.0.`;

export function notices() {
  const all = [
    ...TARGETS.flatMap((target) => crates(repo, 'design-canvas', target)),
    ...npm(join(repo, 'canvas')),
    ...builtIn(),
  ];
  /** @type {Map<string, Set<string>>} */
  const byText = new Map();
  for (const p of all) {
    const text = licenceOf(p, all);
    const names = byText.get(text) ?? new Set();
    byText.set(text, names.add(`${p.name} ${p.version} (${p.licence})`));
  }
  const packages = [...byText]
    .map(([text, names]) => `${[...names].sort().join('\n')}\n\n${text}`)
    .sort((a, b) => (a < b ? -1 : 1));
  const parts = PARTS.map(({ what, file }) => `${what}\n\n${read(join(repo, file))}`);
  const compilers = COMPILERS.map((file) => read(join(repo, DESIGN, 'plugin/notices', file)));
  return [INTRO, ...packages, ...parts, ...compilers].join(RULE) + '\n';
}

/** The starter kit's built files. They are not in git; `pnpm install` makes them. */
const KIT = ['kit.js', 'kit.css', 'components.css'].map((file) => `starter-kit/kit/dist/${file}`);

/** @type {import('../vendor/canvas-design/plugin/canvas.mjs').Canvas} */
export const canvas = {
  repo,
  name: 'design-canvas',
  ships: ['starter-kit/kit'],
  needs: ['LICENSE', ...KIT],
  builds: TARGETS.map((target) => ['design-canvas', target]),
  accepted: {
    'RUSTSEC-2026-0235':
      'It is about archives with shared pointers. rkyv is only here for the stored source maps of parcel_sourcemap, which have none and which nothing reads or writes.',
  },
  check: {
    // A design in which a comment waits.
    prepare: (project) => {
      const design = join(project, 'designs/approvals');
      cpSync(join(repo, 'examples/approvals'), design, { recursive: true });
      const comment = {
        id: 'c-1',
        author: { kind: 'person', name: 'Dana' },
        body: 'Make the title larger.',
        createdAt: '2026-12-22T09:14:00.000Z',
        toClaude: true,
      };
      const thread = {
        version: 1,
        anchor: { artboard: 'inbox', at: { x: 40, y: 40 } },
        status: 'open',
        comments: [comment],
      };
      writeFileSync(join(design, 'comments/larger-title.json'), JSON.stringify(thread));
    },
    says: /designs\/approvals/,
    // That a new comment wakes Claude is for start-check.mjs, since nothing listens in a session of this check.
    use: async ({ engine, project, expect }) => {
      const at = { path: 'designs/check' };
      const { link } = await engine.call('open_design', { ...at, title: 'Check' });
      const page = await fetch(link);
      const has = page.ok && /<script[^>]+src=/.test(await page.text());
      expect(has, 'the installed engine serves the canvas page');
      const { artboards } = await engine.call('read_design', { path: 'designs/approvals' });
      expect(artboards.length > 0, 'it reads a design');
      const { files } = await engine.call('export', { path: 'designs/approvals', format: 'png' });
      const start = readFileSync(join(project, files[0].file)).subarray(1, 4).toString();
      expect(start === 'PNG', 'it draws a design with the starter kit');
    },
  },
};

/**
 * On Windows a program can be named without its ending, and only the engine for Windows is built there. So the
 * commands of the README put the plugin together on both systems.
 * @param {string[]} args
 */
export function forThisSystem(args) {
  const at = args.indexOf('--engine');
  const given = args[at + 1];
  if (args[0] !== 'assemble' || at < 0 || !given) return args;
  const is = (/** @type {string} */ path) =>
    statSync(path, { throwIfNoEntry: false })?.isFile() ?? false;
  const engine = !is(given) && is(`${given}.exe`) ? `${given}.exe` : given;
  if (!engine.endsWith('.exe') || args.includes('--windows-engine')) return args;
  // The page is still needed, since assembling stops when the folder that `--web` names is not there.
  return args
    .with(at, '--windows-engine')
    .with(at + 1, engine)
    .map((arg) => (arg === '--require-built' ? '--for-windows' : arg));
}

/**
 * Whether no security notice is out for the packages of {@link BUILT_IN}. The shared script looks up only those
 * of the page.
 */
async function builtInIsClear() {
  /** @type {Record<string, string[]>} */
  const asked = {};
  for (const { name, version } of builtIn()) (asked[name] ??= []).push(version);
  const answer = await fetch('https://registry.npmjs.org/-/npm/v1/security/advisories/bulk', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(asked),
    signal: AbortSignal.timeout(60_000),
  });
  if (!answer.ok) throw new Error(`The npm registry answered ${answer.status}.`);
  /** @type {Record<string, { url: string, title: string, severity: string }[]>} */
  const notices = await answer.json();
  const all = Object.entries(notices).flatMap(([name, list]) =>
    list.map(({ url, title, severity }) => {
      const id = url.split('/').at(-1) ?? url;
      return { why: LOOKED_AT[id], what: `${name}: ${title}, ${severity} (${id})` };
    }),
  );
  for (const { what, why } of all) if (why) console.log(`Note: ${what} Accepted: ${why}`);
  const open = all.filter(({ why }) => !why);
  for (const { what } of open) console.error(what);
  if (open.length === 0) {
    const count = Object.keys(asked).length;
    console.log(
      `Nothing else stands in the way, for the ${count} packages in the starter kit and the engine's renderer.`,
    );
  }
  return open.length === 0;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2);
  if (args[0] !== 'notices') {
    await run(canvas, forThisSystem(args));
    if (args[0] === 'advisories' && !(await builtInIsClear())) process.exitCode = 1;
  } else if (!args.includes('--check')) {
    const text = notices();
    writeFileSync(FILE, text);
    console.log(`Wrote THIRD-PARTY-NOTICES.txt (${Math.round(text.length / 1024)} KB)`);
  } else if (!existsSync(FILE) || readFileSync(FILE, 'utf8') !== notices()) {
    console.error('THIRD-PARTY-NOTICES.txt is out of date. Run: node scripts/plugin.mjs notices');
    process.exit(1);
  }
}

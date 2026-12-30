#!/usr/bin/env node
// @ts-check
/**
 * Builds the kit from its sources:
 *
 *   kit/components/icons.generated.ts   the drawings in kit/icons (committed)
 *   kit/components/catalog.json         every component with its props (committed)
 *   kit/dist/kit.js                     the components as one ES module; React stays outside
 *   kit/dist/components.css             the component styles alone, for a kit that has only tokens
 *   kit/dist/kit.css                    fonts, tokens and component styles together
 *
 *   node scripts/build.mjs           write them all
 *   node scripts/build.mjs --dist    write only dist/ (runs after `pnpm install`)
 *   node scripts/build.mjs --check   fail when a committed file is out of date, and write nothing there
 */
import { mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { build } from 'esbuild';
import { catalog } from './catalog.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const kit = path.join(root, 'kit');
const dist = path.join(kit, 'dist');
const check = process.argv.includes('--check');
// An install must leave committed files alone, or CI would refresh them just before checking them.
const distOnly = process.argv.includes('--dist');

/** @type {string[]} */
const stale = [];
/** Writes a committed file, or with --check notes that it differs. @param {string} file @param {string} text */
function commit(file, text) {
  if (distOnly) return;
  const target = path.join(kit, file);
  let before = '';
  try {
    before = readFileSync(target, 'utf8');
  } catch {
    // Not there yet.
  }
  if (before === text) return;
  if (check) stale.push(`kit/${file}`);
  else writeFileSync(target, text);
}

/** @param {string} file */
const json = (file) => JSON.parse(readFileSync(path.join(kit, file), 'utf8'));

const names = readdirSync(path.join(kit, 'icons'))
  .filter((f) => f.endsWith('.svg'))
  .map((f) => f.slice(0, -4))
  .sort();
const drawings = names.map((name) => {
  const svg = readFileSync(path.join(kit, 'icons', `${name}.svg`), 'utf8');
  const inner = /<svg[^>]*>([\s\S]*)<\/svg>/.exec(svg)?.[1];
  if (inner === undefined || /<script|<foreignObject|\son\w+=|href=/i.test(inner)) {
    throw new Error(`icons/${name}.svg is not a plain drawing.`);
  }
  return `  '${name}': '${inner
    .trim()
    .replace(/>\s+</g, '><')
    .replace(/\s+\/>/g, '/>')
    .replaceAll("'", "\\'")}',`;
});
commit(
  'components/icons.generated.ts',
  [
    '// Written by scripts/build.mjs from the SVG files in icons/. Change those, then run `pnpm build`.',
    'export const icons = {',
    ...drawings,
    '} as const;',
    '',
    'export type IconName = keyof typeof icons;',
    '',
  ].join('\n'),
);

if (!distOnly) commit('components/catalog.json', `${JSON.stringify(catalog(root), null, 2)}\n`);

mkdirSync(dist, { recursive: true });
const REACT = ['react', 'react-dom', 'react-dom/client', 'react/jsx-runtime'];
await build({
  entryPoints: [path.join(kit, 'components/index.ts')],
  outfile: path.join(dist, 'kit.js'),
  bundle: true,
  format: 'esm',
  target: 'es2022',
  jsx: 'automatic',
  minify: true,
  external: REACT,
  define: { 'process.env.NODE_ENV': '"production"' },
  legalComments: 'none',
  logLevel: 'warning',
  plugins: [
    {
      // This package is CommonJS and calls require('react'), which a browser module cannot do. React
      // has had the hook itself since version 18.
      name: 'store-shim',
      setup(b) {
        b.onResolve({ filter: /^use-sync-external-store(\/shim.*)?$/ }, () => ({
          path: 'store',
          namespace: 'store-shim',
        }));
        b.onLoad({ filter: /.*/, namespace: 'store-shim' }, () => ({
          contents: "export { useSyncExternalStore } from 'react';",
          resolveDir: root,
        }));
      },
    },
  ],
});
if (/Dynamic require of/.test(readFileSync(path.join(dist, 'kit.js'), 'utf8'))) {
  throw new Error(
    'dist/kit.js calls require(), which a browser cannot run. Find the CommonJS package.',
  );
}

// The shared kit module writes the token variables, the same way every canvas does.
const shared = path.join(tmpdir(), `kit-module-${process.pid}.mjs`);
await build({
  stdin: { contents: "export * from '@canvas/design/kit';", resolveDir: root },
  outfile: shared,
  bundle: true,
  format: 'esm',
  platform: 'node',
  logLevel: 'warning',
});
const module = await import(pathToFileURL(shared).href);
rmSync(shared);
const manifest = module.validateKit(json('kit.json'));
if (!manifest.ok) throw new Error(manifest.errors.join('\n'));
const tokens = {
  light: json('tokens/light.json'),
  dark: json('tokens/dark.json'),
  base: json('tokens/base.json'),
};

/** One rule. @param {string} selector @param {[string, string][]} pairs @param {string} [indent] */
const rule = (selector, pairs, indent = '') =>
  `${indent}${selector} {\n${pairs.map(([k, v]) => `${indent}  ${k}: ${v};`).join('\n')}\n${indent}}\n`;

/**
 * The roles this kit adds to the shared ones, at no specificity. A kit that has only the shared roles
 * can then use these components, and one that sets a role itself always wins.
 * @param {Record<string, unknown>} file @param {Record<string, unknown>} neutral
 */
function added(file, neutral) {
  const known = new Set(module.flattenTokens(neutral).map(([/** @type {string} */ name]) => name));
  return module.flattenTokens(file).filter(([/** @type {string} */ name]) => !known.has(name));
}
const neutral = module.neutralTokens;
const light = [...added(tokens.base, neutral.base), ...added(tokens.light, neutral.light)];
const dark = added(tokens.dark, neutral.dark);
const defaults = [
  rule(':where(:root)', light),
  rule(":where(:root[data-theme='dark'])", dark),
  `@media (prefers-color-scheme: dark) {\n${rule(":where(:root:not([data-theme='light']))", dark, '  ')}}\n`,
].join('\n');
const components = `${defaults}\n${readFileSync(path.join(kit, 'components/styles.css'), 'utf8')}`;
writeFileSync(path.join(dist, 'components.css'), components);
const themed = module.kitCss({
  kit: manifest.kit,
  tokens,
  fileUrl: (/** @type {string} */ file) => `../${file}`,
});
writeFileSync(path.join(dist, 'kit.css'), `${themed}\n${components}`);

if (stale.length) {
  console.error(`Out of date: ${stale.join(', ')}. Run \`pnpm -C starter-kit build\` and commit.`);
  process.exit(1);
}

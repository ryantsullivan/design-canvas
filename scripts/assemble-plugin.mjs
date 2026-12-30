#!/usr/bin/env node
// @ts-check
/**
 * Assembles the installable plugin tree: the plugin files from the repo root plus the built engines
 * (`scripts/design-canvas-engine-linux`, and `scripts/design-canvas-engine.exe` for Windows) and canvas
 * page (`web/`), and nothing a developer needs (sources, tests, CLAUDE.md, node_modules, vendor). CI validates this tree with
 * `claude plugin validate --strict`, and the release workflow pushes it to the `release` branch.
 *
 *   node scripts/assemble-plugin.mjs [--out out/plugin] [--engine <binary>] [--web <dir>]
 *                                    [--require-built] [--build <n>]
 *
 * `--engine` can be given twice. A file that ends in `.exe` is the engine for Windows.
 * `--build` sets the patch number of the manifest version to the release build number (`0.1.0`
 * becomes `0.1.57`), so each release compares as newer and installs from the release branch update.
 */
import {
  chmodSync,
  cpSync,
  existsSync,
  lstatSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { dirname, isAbsolute, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

/** What ships, relative to the repo root. Directories are copied whole, minus {@link EXCLUDE}. */
export const SHIPPED = [
  '.claude-plugin',
  '.mcp.json',
  'assets',
  'skills',
  'agents',
  'hooks',
  'starter-kit/kit',
  'evals',
  'README.md',
  'LICENSE',
  'THIRD-PARTY-NOTICES.txt',
];

/** The few lines of shell that every canvas plugin starts, which start the engine for Linux beside them. */
const START = 'vendor/canvas-design/plugin/engine.sh';
/** Where they go. */
export const ENGINE = 'scripts/design-canvas-engine';
/** Where the built engines and the canvas page go in the plugin. Never a top-level bin/. */
export const LINUX_ENGINE = `${ENGINE}-linux`;
/** Windows starts this one when the plugin names {@link ENGINE}. */
export const WINDOWS_ENGINE = `${ENGINE}.exe`;
export const WEB = 'web';
/** The starter kit's built files. They are not in git; `pnpm install` makes them. */
export const KIT = 'starter-kit/kit/dist';

/** Paths inside shipped folders that stay behind. */
export const EXCLUDE = [/^hooks\/test(\/|$)/, /^evals\/results(\/|$)/, /(^|\/)\.DS_Store$/];

/** A single shipped file larger than this is a mistake (the static engine is tens of MB at most). */
const MAX_FILE_BYTES = 100 * 1024 * 1024;

/**
 * Copies the plugin into `out` and returns the problems found in the result (empty when it is fine).
 * @param {string} repo
 * @param {string} out
 * @param {{ requireBuilt?: boolean, build?: string, engines?: string[], web?: string }} [options]
 * @returns {string[]}
 */
export function assemble(repo, out, options = {}) {
  // The output folder is emptied first, so it must be outside the repo or under its out/ folder.
  const fromOut = relative(out, repo);
  const fromRepo = relative(repo, out);
  const holdsRepo = fromOut === '' || (!fromOut.startsWith('..') && !isAbsolute(fromOut));
  const inRepo = !fromRepo.startsWith('..') && !isAbsolute(fromRepo);
  if (holdsRepo || (inRepo && !/^out([\\/]|$)/.test(fromRepo))) {
    throw new Error(
      `Refusing to assemble into ${out}: use a folder under out/ or outside the repo.`,
    );
  }
  // Outside the repo, replace only an earlier plugin tree, never a folder of something else.
  if (
    !inRepo &&
    existsSync(out) &&
    readdirSync(out).length > 0 &&
    (existsSync(join(out, '.git')) ||
      readJson(join(out, '.claude-plugin/plugin.json'))?.name !== 'design-canvas')
  ) {
    throw new Error(`Refusing to empty ${out}: it is not a plugin tree this script made.`);
  }
  rmSync(out, { recursive: true, force: true });
  mkdirSync(out, { recursive: true });
  for (const entry of SHIPPED) {
    const from = join(repo, entry);
    if (!existsSync(from)) continue;
    cpSync(from, join(out, entry), {
      recursive: true,
      filter: (source) => {
        const rel = relative(repo, source).split('\\').join('/');
        return !EXCLUDE.some((pattern) => pattern.test(rel));
      },
    });
  }
  const readme = join(out, 'README.md');
  if (existsSync(readme)) writeFileSync(readme, forPlugin(readFileSync(readme, 'utf8')));
  mkdirSync(join(out, dirname(ENGINE)), { recursive: true });
  cpSync(join(repo, START), join(out, ENGINE));
  chmodSync(join(out, ENGINE), 0o755);
  for (const engine of options.engines ?? []) {
    const to = join(out, engine.endsWith('.exe') ? WINDOWS_ENGINE : LINUX_ENGINE);
    cpSync(engine, to);
    chmodSync(to, 0o755);
  }
  if (options.web) cpSync(options.web, join(out, WEB), { recursive: true });
  if (options.build) stampVersion(out, options.build);
  return checkTree(out, options);
}

/**
 * The README as the plugin ships it, without the parts that only developers need.
 * @param {string} text
 */
export function forPlugin(text) {
  return (
    text.replace(/<!-- source-only -->[\s\S]*?<!-- \/source-only -->\n*/g, '').trimEnd() + '\n'
  );
}

/**
 * @param {string} out
 * @param {string} build
 */
function stampVersion(out, build) {
  if (!/^\d+$/.test(build)) throw new Error(`Bad build number "${build}"`);
  const path = join(out, '.claude-plugin/plugin.json');
  const manifest = JSON.parse(readFileSync(path, 'utf8'));
  const [major = '0', minor = '0'] = String(manifest.version ?? '0.0.0').split(/[.+-]/);
  manifest.version = `${major}.${minor}.${build}`;
  writeFileSync(path, JSON.stringify(manifest, null, 2) + '\n');
}

/**
 * Checks an assembled tree: no node_modules, links or oversized files, no top-level bin/, no network
 * hosts, and every file the MCP config and hooks run is present.
 * @param {string} root
 * @param {{ requireBuilt?: boolean }} [options]
 * @returns {string[]}
 */
export function checkTree(root, options = {}) {
  const problems = [];
  for (const file of walk(root)) {
    const rel = relative(root, file).split('\\').join('/');
    const stat = lstatSync(file);
    if (rel.split('/').includes('node_modules'))
      problems.push(`${rel}: node_modules must not ship`);
    else if (stat.isSymbolicLink()) problems.push(`${rel}: symbolic links do not survive install`);
    else if (stat.size > MAX_FILE_BYTES) problems.push(`${rel}: ${stat.size} bytes is too large`);
  }
  if (existsSync(join(root, 'bin'))) problems.push('bin/: a top-level bin/ folder is not allowed');
  const engines = [LINUX_ENGINE, WINDOWS_ENGINE].filter((path) => existsSync(join(root, path)));
  if (options.requireBuilt && engines.length === 0) {
    problems.push(`${LINUX_ENGINE}: there is no engine. Give one with --engine`);
  }
  if (options.requireBuilt && !existsSync(join(root, WEB, 'index.html'))) {
    problems.push(`${WEB}/index.html: the canvas page is missing`);
  }

  for (const built of ['kit.js', 'kit.css', 'components.css']) {
    if (options.requireBuilt && !existsSync(join(root, KIT, built))) {
      problems.push(`${KIT}/${built}: missing. Run \`pnpm -C starter-kit build\` first`);
    }
  }

  const readme = join(root, 'README.md');
  if (existsSync(readme)) {
    const text = readFileSync(readme, 'utf8');
    for (const [, target] of text.matchAll(/(?:\]\(|src=")(?!https?:|#)([^)#"]+)/g)) {
      if (!existsSync(join(root, target)))
        problems.push(`${target}: the README leads there but it is not shipped`);
    }
  }

  const manifest = readJson(join(root, '.claude-plugin/plugin.json'));
  if (!manifest) problems.push('.claude-plugin/plugin.json: missing or not valid JSON');
  else if (!Array.isArray(manifest.network?.hosts) || manifest.network.hosts.length > 0) {
    problems.push('.claude-plugin/plugin.json: network.hosts must be an empty list');
  }
  if (manifest?.icon && !existsSync(join(root, manifest.icon))) {
    problems.push(`${manifest.icon}: the icon the manifest names is not shipped`);
  }

  /** @type {string[]} */
  const runs = [];
  const mcp = readJson(join(root, '.mcp.json'));
  if (!Object.keys(mcp?.mcpServers ?? {}).length) {
    problems.push('.mcp.json: missing, not valid JSON, or without a server');
  }
  for (const server of Object.values(mcp?.mcpServers ?? {})) {
    runs.push(server.command, ...(server.args ?? []));
  }
  const hooks = readJson(join(root, 'hooks/hooks.json'));
  if (!hooks && existsSync(join(root, 'hooks/hooks.json'))) {
    problems.push('hooks/hooks.json: not valid JSON');
  }
  for (const groups of Object.values(hooks?.hooks ?? {})) {
    for (const group of /** @type {any[]} */ (groups)) {
      for (const hook of group.hooks ?? []) runs.push(hook.command, ...(hook.args ?? []));
    }
  }
  for (const arg of runs) {
    if (typeof arg !== 'string') continue;
    // A path ends at the closing quote when it is quoted, and otherwise at a space.
    const path = /"\$\{CLAUDE_PLUGIN_ROOT\}\/?([^"]+)"|\$\{CLAUDE_PLUGIN_ROOT\}"?\/?([^\s"]*)/.exec(
      arg,
    );
    if (!path) continue;
    const rel = path[1] ?? path[2] ?? '';
    const built = rel === WEB || rel.startsWith(`${WEB}/`);
    if (built && !options.requireBuilt) continue;
    if (!existsSync(join(root, rel))) problems.push(`${rel}: run by the plugin but not shipped`);
  }
  return problems;
}

/**
 * On Windows a program can be named without its ending, so one command builds the plugin everywhere.
 * @param {string} engine
 */
function built(engine) {
  return existsSync(`${engine}.exe`) && !existsSync(engine) ? `${engine}.exe` : engine;
}

/**
 * @param {string} dir
 * @returns {Generator<string>}
 */
function* walk(dir) {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const path = join(dir, entry.name);
    yield path;
    if (entry.isDirectory()) yield* walk(path);
  }
}

/**
 * @param {string} path
 * @returns {any}
 */
function readJson(path) {
  try {
    return JSON.parse(readFileSync(path, 'utf8'));
  } catch {
    return null;
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2);
  const repo = resolve(dirname(fileURLToPath(import.meta.url)), '..');
  /** @param {string} flag */
  const values = (flag) =>
    args.flatMap((arg, i) => {
      if (arg !== flag) return [];
      const given = args[i + 1];
      if (!given || given.startsWith('--')) {
        console.error(`${flag} needs a value`);
        process.exit(1);
      }
      return [given];
    });
  /** @param {string} flag */
  const value = (flag) => values(flag)[0];
  const out = resolve(value('--out') ?? 'out/plugin');
  const web = value('--web');
  const problems = assemble(repo, out, {
    requireBuilt: args.includes('--require-built'),
    build: value('--build'),
    engines: values('--engine').map((path) => built(resolve(path))),
    web: web && resolve(web),
  });
  if (problems.length > 0) {
    console.error(`The plugin tree in ${out} has ${problems.length} problem(s):`);
    for (const problem of problems) console.error(`- ${problem}`);
    process.exit(1);
  }
  console.log(`Assembled the plugin in ${out}`);
}

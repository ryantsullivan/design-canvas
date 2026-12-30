import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { after, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { assemble, checkTree, forPlugin } from './assemble-plugin.mjs';

const repo = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const work = mkdtempSync(join(tmpdir(), 'design-canvas-'));
after(() => rmSync(work, { recursive: true, force: true }));

test('assembles a tree without problems, and again over itself', () => {
  const out = join(work, 'plugin');
  assert.deepEqual(assemble(repo, out), []);
  assert.deepEqual(assemble(repo, out), []);
});

test('never empties a folder of something else', () => {
  const out = join(work, 'papers');
  mkdirSync(out);
  writeFileSync(join(out, 'letter.txt'), 'Dear Sam');
  assert.throws(() => assemble(repo, out), /Refusing to empty/);
});

test('reports a broken server list and a hook that is not there', () => {
  const out = join(work, 'broken');
  assemble(repo, out);
  writeFileSync(join(out, '.mcp.json'), '{');
  mkdirSync(join(out, 'hooks'), { recursive: true });
  const command = (/** @type {string} */ c) => ({ hooks: [{ type: 'command', command: c }] });
  writeFileSync(join(out, 'hooks/there.sh'), '');
  writeFileSync(
    join(out, 'hooks/hooks.json'),
    JSON.stringify({
      hooks: {
        Stop: [
          command('"${CLAUDE_PLUGIN_ROOT}/hooks/there.sh" --quiet'),
          command('"${CLAUDE_PLUGIN_ROOT}"/hooks/there.sh'),
          command('"${CLAUDE_PLUGIN_ROOT}"/hooks/lost.sh'),
          command('node ${CLAUDE_PLUGIN_ROOT}/hooks/gone.mjs now'),
        ],
      },
    }),
  );
  assert.deepEqual(checkTree(out), [
    '.mcp.json: missing, not valid JSON, or without a server',
    'hooks/lost.sh: run by the plugin but not shipped',
    'hooks/gone.mjs: run by the plugin but not shipped',
  ]);
});

test('holds the engine for each system, and starts the one for Linux', () => {
  const [linux, windows] = [join(work, 'engine'), join(work, 'engine.exe')];
  writeFileSync(linux, '#!/bin/sh\n[ "$1" = --version ] || echo "started with $*"\n');
  writeFileSync(windows, 'MZ');
  const out = join(work, 'both');
  assert.deepEqual(assemble(repo, out, { engines: [linux, windows] }), []);
  assert.ok(existsSync(join(out, 'scripts/design-canvas-engine.exe')));

  const run = spawnSync(join(out, 'scripts/design-canvas-engine'), ['hook', 'listen'], {
    encoding: 'utf8',
  });
  assert.equal(run.stdout, 'started with hook listen\n');
});

test('a release needs the built starter kit', () => {
  const out = join(work, 'release');
  assemble(repo, out);
  rmSync(join(out, 'starter-kit/kit/dist'), { recursive: true, force: true });
  const problems = checkTree(out, { requireBuilt: true });
  assert.ok(problems.some((p) => p.startsWith('starter-kit/kit/dist/kit.js: missing')));
  assert.ok(problems.some((p) => p.startsWith('scripts/design-canvas-engine-linux: there is no')));
});

test('reports an icon that is named but not there', () => {
  const out = join(work, 'plain');
  assemble(repo, out);
  rmSync(join(out, 'assets/icon.png'));
  assert.deepEqual(checkTree(out), [
    'assets/icon.png: the README leads there but it is not shipped',
    './assets/icon.png: the icon the manifest names is not shipped',
  ]);
});

test('ships the pictures of the README', () => {
  const out = join(work, 'plain');
  assemble(repo, out);
  assert.deepEqual(checkTree(out), []);
  rmSync(join(out, 'assets/readme/canvas.png'));
  assert.deepEqual(checkTree(out), [
    'assets/readme/canvas.png: the README leads there but it is not shipped',
  ]);
});

test('ships the README without what only developers need', () => {
  assert.equal(
    forPlugin('# A\n\n<!-- source-only -->\n\n## Develop\n\n<!-- /source-only -->\n\n## License\n'),
    '# A\n\n## License\n',
  );
});

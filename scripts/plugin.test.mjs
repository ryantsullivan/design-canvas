import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, test } from 'node:test';
import { assemble, check } from '../vendor/canvas-design/plugin/tree.mjs';
import { canvas, forThisSystem } from './plugin.mjs';

// What the shared scripts do has its tests in canvas-design. Here is what is particular to this plugin.
const work = mkdtempSync(join(tmpdir(), 'design-canvas-'));
after(() => rmSync(work, { recursive: true, force: true }));

test('assembles a tree without problems, and again over itself', () => {
  const out = join(work, 'plugin');
  assert.deepEqual(assemble(canvas, out), []);
  assert.deepEqual(assemble(canvas, out), []);
});

test('ships no marketplace of its own, since canvas-suite lists the plugin', () => {
  const out = join(work, 'alone');
  assemble(canvas, out);
  assert.ok(!existsSync(join(out, '.claude-plugin/marketplace.json')));
});

test('holds the engine for each system, and starts the one for Linux', () => {
  const [linux, windows] = [join(work, 'engine'), join(work, 'engine.exe')];
  writeFileSync(linux, '#!/bin/sh\n[ "$1" = --version ] || echo "started with $*"\n');
  writeFileSync(windows, 'MZ');
  const out = join(work, 'both');
  assert.deepEqual(assemble(canvas, out, { engine: linux, windowsEngine: windows }), []);
  assert.ok(existsSync(join(out, 'scripts/design-canvas-engine.exe')));

  const run = spawnSync(join(out, 'scripts/design-canvas-engine'), ['hook', 'listen'], {
    encoding: 'utf8',
  });
  assert.equal(run.stdout, 'started with hook listen\n');
});

test('needs the built starter kit, and for a release both engines and the page', () => {
  const out = join(work, 'release');
  assemble(canvas, out);
  rmSync(join(out, 'starter-kit/kit/dist'), { recursive: true, force: true });
  const problems = check(canvas, out, { requireBuilt: true, forWindows: true });
  assert.deepEqual(problems, [
    'starter-kit/kit/dist/kit.js: missing',
    'starter-kit/kit/dist/kit.css: missing',
    'starter-kit/kit/dist/components.css: missing',
    'web/index.html: the page is missing',
    'scripts/design-canvas-engine-linux: the engine is missing',
    'scripts/design-canvas-engine.exe: the engine is missing',
  ]);
});

test('ships the pictures of the README', () => {
  const out = join(work, 'pictures');
  assemble(canvas, out);
  rmSync(join(out, 'assets/readme/canvas.png'));
  assert.deepEqual(check(canvas, out), [
    'README.md: links to assets/readme/canvas.png, which is not shipped',
  ]);
});

test('takes the engine that was built on this system, named without its ending', () => {
  const folder = join(work, 'target');
  mkdirSync(folder);
  const engine = join(folder, 'design-canvas-engine');
  const args = ['assemble', '--require-built', '--web', 'canvas/dist', '--engine', engine];
  writeFileSync(`${engine}.exe`, 'MZ');
  const windows = ['assemble', '--for-windows', '--web', 'canvas/dist'];
  assert.deepEqual(forThisSystem(args), [...windows, '--windows-engine', `${engine}.exe`]);
  writeFileSync(engine, '');
  assert.deepEqual(forThisSystem(args), args);
});

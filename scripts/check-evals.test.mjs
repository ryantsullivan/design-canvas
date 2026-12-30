// The free check of the eval suite: the real suite passes, and each kind of mistake is caught.
import assert from 'node:assert/strict';
import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { checkEvals } from './check-evals.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

/**
 * The problems found in a copy of the suite after `change` has edited one of its files.
 * @param {import('node:test').TestContext} t
 * @param {string} file
 * @param {(text: string) => string} change
 */
function problemsAfter(t, file, change) {
  const copy = mkdtempSync(path.join(tmpdir(), 'design-canvas-evals-'));
  t.after(() => rmSync(copy, { recursive: true, force: true }));
  for (const dir of ['skills', 'evals']) {
    cpSync(path.join(root, dir), path.join(copy, dir), { recursive: true });
  }
  const before = readFileSync(path.join(copy, file), 'utf8');
  const after = change(before);
  assert.notEqual(after, before, `${file} did not change, so the test proves nothing`);
  writeFileSync(path.join(copy, file), after);
  return checkEvals(copy).problems.join('\n');
}

test('the suite passes', () => {
  const { problems, stats } = checkEvals(root);
  assert.deepEqual(problems, []);
  assert.ok(stats.cases >= 7);
});

test('a skill cannot name a tool that the engine does not have', (t) => {
  const file = 'skills/design-canvas/SKILL.md';
  assert.match(
    problemsAfter(t, file, (s) => `${s}\nUse \`make_posters {path}\`.\n`),
    /names the tool "make_posters"/,
  );
});

test('a skill cannot offer a command that does not exist', (t) => {
  const file = 'skills/design-canvas/SKILL.md';
  assert.match(
    problemsAfter(t, file, (s) => `${s}\nTry /design-canvas:posters.\n`),
    /offers \/design-canvas:posters/,
  );
});

test('a full tool name must exist too', (t) => {
  const file = 'skills/new/SKILL.md';
  assert.match(
    problemsAfter(t, file, (s) => `${s}\nmcp__plugin_design-canvas_engine__stare\n`),
    /engine__stare, which is not in/,
  );
});

test('a mock cannot answer with an argument the tool does not take', (t) => {
  const file = 'evals/mocks/engine/update_artboard.md';
  assert.match(
    problemsAfter(t, file, (s) => `${s}{{input.zoom}}\n`),
    /zoom.* is not an argument of update_artboard/,
  );
});

test('a grader with a broken pattern is caught', (t) => {
  const file = 'evals/app-code-not-canvas/graders/fixed.md';
  assert.match(
    problemsAfter(t, file, (s) => s.replace('6px', '(6px')),
    /pattern does not compile/,
  );
});

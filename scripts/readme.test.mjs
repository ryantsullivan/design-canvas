// The README keeps up with the plugin: its pictures are there and used, its links lead to files of the
// repository (assemble-plugin.mjs checks the ones inside the plugin), and it names every command the plugin has and no other.
import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));
const readme = readFileSync(join(root, 'README.md'), 'utf8');

test('every picture is used, and has words for people who cannot see it', () => {
  const shown = [...readme.matchAll(/!\[([^\]]*)\]\(assets\/readme\/([^)]+)\)/g)];
  for (const [, words, file] of shown) assert.ok(words, `${file} has no description`);
  const used = shown.map(([, , file]) => file).sort();
  assert.deepEqual(used, readdirSync(join(root, 'assets/readme')).sort());
});

test('every link to a file of the repository leads somewhere', () => {
  const own = /https:\/\/github\.com\/ryantsullivan\/design-canvas\/(?:blob|tree)\/main\/([^)#]+)/g;
  for (const [, target] of readme.matchAll(own))
    assert.ok(existsSync(join(root, target)), `${target} is not there`);
});

test('every command has a line, and no other', () => {
  const named = [...readme.matchAll(/^\| `\/design-canvas:([\w-]+)`/gm)].map(([, name]) => name);
  // The skill named after the plugin is what Claude knows, not a command to type.
  const there = readdirSync(join(root, 'skills')).filter((name) => name !== 'design-canvas');
  assert.deepEqual(named.sort(), there.sort());
});

// The format every canvas plugin shares: docs/README-TEMPLATE.md in canvas-design.
test('it has the sections all the canvas plugins share, in order', () => {
  const headings = [...readme.matchAll(/^#{2,3} (.+)$/gm)].map(([, words]) => words);
  const shared = [
    'Install',
    'Your first design',
    'What it does',
    'Work with Claude on the same designs',
    'Ask Claude about anything',
    'Export',
    'Your own brand',
    'Light and dark',
    'Commands',
    'Keys',
    'Where a design is kept',
    'Good to know',
    'When something is wrong',
    'Develop',
    'License',
  ];
  assert.deepEqual(
    headings.filter((words) => shared.includes(words)),
    shared,
  );
});

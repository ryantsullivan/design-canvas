// Windows takes `Home.tsx` and `home.ts` for the same name, so an import of one can find the other.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));

test('no two source files have names that differ only in case', () => {
  const files = execFileSync('git', ['ls-files', '-co', '--exclude-standard', ':!vendor'], {
    cwd: root,
    encoding: 'utf8',
  });
  /** @type {Map<string, string>} */
  const seen = new Map();
  const clashes = [];
  for (const file of files.split('\n').filter((name) => /\.[cm]?[jt]sx?$/.test(name))) {
    const name = file.replace(/\.[cm]?[jt]sx?$/, '');
    const other = seen.get(name.toLowerCase());
    if (other && other !== name) clashes.push(`${other} and ${name}`);
    seen.set(name.toLowerCase(), name);
  }
  assert.deepEqual(clashes, []);
});

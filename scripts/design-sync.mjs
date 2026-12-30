#!/usr/bin/env node
// Vendors the shared design system (github.com/ryantsullivan/canvas-design-system) into vendor/canvas-design
// at a given tag or commit, so builds and CI never need access to a second repository. The copy holds
// the design system (for the page) and the shared engine (linked by crates/design-canvas).
//
//   node scripts/design-sync.mjs <tag-or-commit>
//
// The copy is the repository's tracked files minus its CI and agent files, plus VENDORED.json, which
// records the ref and the exact commit. Review the diff, run `cargo test` and `pnpm check`, then commit
// it. Never edit vendor/canvas-design by hand: change canvas-design and sync again.
import { execFileSync } from 'node:child_process';
import { cpSync, mkdtempSync, renameSync, rmSync, writeFileSync, mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const REPO = 'https://github.com/ryantsullivan/canvas-design-system';
// Its own pnpm lockfile and workspace file would fight this repository's; the plugin's own lockfiles cover it.
const SKIP = new Set([
  '.github',
  'CLAUDE.md',
  'AGENTS.md',
  '.claude',
  'pnpm-lock.yaml',
  'pnpm-workspace.yaml',
  // What comes next for the whole suite, which is nothing a build needs.
  'docs/PLAN.md',
]);

const ref = process.argv[2];
if (!ref || !/^[\w.][\w./-]*$/.test(ref)) {
  process.stderr.write(
    'Give the tag or commit to vendor, for example: node scripts/design-sync.mjs v0.2.0\n',
  );
  process.exit(1);
}

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const dest = path.join(root, 'vendor', 'canvas-design');
const work = mkdtempSync(path.join(tmpdir(), 'canvas-design-'));
/** @param {string[]} args */
const git = (...args) => execFileSync('git', args, { cwd: work, encoding: 'utf8' }).trim();

try {
  git('init', '-q');
  git('remote', 'add', 'origin', REPO);
  git('fetch', '-q', '--depth', '1', 'origin', '--', ref);
  git('checkout', '-q', 'FETCH_HEAD');
  const commit = git('rev-parse', 'HEAD');
  const files = git('ls-files', '-z').split('\0').filter(Boolean);

  // Copy into a staging folder beside the destination and swap it in only once every file is
  // there, so a failed copy leaves the old vendored tree as it was.
  const staging = `${dest}.staging`;
  rmSync(staging, { recursive: true, force: true });
  mkdirSync(staging, { recursive: true });
  let copied = 0;
  for (const file of files) {
    if (SKIP.has(file) || SKIP.has(file.split('/')[0] ?? '')) continue;
    const to = path.join(staging, file);
    mkdirSync(path.dirname(to), { recursive: true });
    cpSync(path.join(work, file), to, { recursive: true });
    copied++;
  }
  writeFileSync(
    path.join(staging, 'VENDORED.json'),
    `${JSON.stringify({ repository: REPO, ref, commit }, null, 2)}\n`,
  );
  rmSync(dest, { recursive: true, force: true });
  renameSync(staging, dest);
  process.stdout.write(
    `Vendored canvas-design ${ref} (${commit.slice(0, 12)}): ${copied} files.\n`,
  );
} finally {
  rmSync(work, { recursive: true, force: true });
}

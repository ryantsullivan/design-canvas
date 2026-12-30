// @ts-check
/**
 * Finds names that must never appear in a canvas's repository. The list comes from the variable
 * FORBIDDEN_TERMS, one name per line, which CI fills from a secret, or from `scripts/names.sha256`, a file with
 * the SHA-256 of each name's words in lower case, with a space between them and eight words at most. Neither is printed: a finding gives only its place.
 *
 *   node scripts/plugin.mjs names                                 every tracked file, its path too
 *   git log --format=%B | node scripts/plugin.mjs names --stdin   commit messages, or a pull request's text
 *
 * Words are runs of letters and digits, split where a capital follows a small letter or a digit, so `a-b`,
 * `a_b`, `A B` and `aB` are the same two words. A name is found as whole words, however they are joined.
 */
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

/** Vendored code is checked in its own repository. */
const LEFT = [
  /^vendor\//,
  /(^|\/)(Cargo\.lock|pnpm-lock\.yaml|names\.sha256)$/,
  /\.(png|jpe?g|gif|webp|ico|woff2?|ttf|otf|pptx|xlsx|parquet|wasm|mp4)$/,
];

/** @param {string} text */
const wordsOf = (text) =>
  (text.match(/[\p{L}\p{N}]+/gu) ?? []).flatMap((run) =>
    run.split(/(?<=[\p{Ll}\p{N}])(?=\p{Lu})/u).map((word) => word.toLowerCase()),
  );

/** How many words a name may be split into when the list has it as fewer. */
const MOST_PARTS = 4;
/** How many words a name can have when only its hash is known, which does not tell. */
const MOST_HASHED = 8;
/** A shorter name is not looked for across words, where it would turn up by chance. */
const SHORTEST_SPLIT = 5;

/** Whether these words, one after the other, are a name. @typedef {(words: string[]) => boolean} IsName */

/** @type {Map<string, string>} */
const hashes = new Map();
/** @param {string} text */
function sha(text) {
  let hash = hashes.get(text);
  if (!hash) hashes.set(text, (hash = createHash('sha256').update(text).digest('hex')));
  return hash;
}

/**
 * Reads a list of names and one of hashes, each with a line for each name. A line of the second that begins with
 * `#` is a note. There is nothing to check when both are empty.
 * @param {string} list
 * @param {string} [hashList]
 * @returns {{ isName: IsName, longest: number } | undefined}
 */
export function readNames(list, hashList = '') {
  /** @type {Map<string, number>} */
  const names = new Map();
  const hashed = new Set();
  for (const line of list.split('\n')) {
    if (wordsOf(line).length) names.set(wordsOf(line).join(''), wordsOf(line).length);
  }
  for (const [i, line] of hashList.split('\n').entries()) {
    const hash = line.trim().toLowerCase();
    if (!hash || hash.startsWith('#')) continue;
    if (!/^[0-9a-f]{64}$/.test(hash)) {
      throw new Error(`Line ${i + 1} of the hashed names is not a SHA-256 in hexadecimal digits.`);
    }
    hashed.add(hash);
  }
  if (!names.size && !hashed.size) return undefined;
  const isName = (/** @type {string[]} */ words) => {
    const joined = words.join('');
    const whole = names.get(joined) === words.length || hashed.has(sha(words.join(' ')));
    const may = words.length === 1 || joined.length >= SHORTEST_SPLIT;
    return whole || (may && (names.has(joined) || hashed.has(sha(joined))));
  };
  return { isName, longest: Math.max(hashed.size ? MOST_HASHED : MOST_PARTS, ...names.values()) };
}

/**
 * The numbers of the lines where a name starts, from 1. Words are taken across the ends of lines, so a name
 * of two words is found where it is wrapped.
 * @param {string} text
 * @param {NonNullable<ReturnType<typeof readNames>>} names
 * @returns {number[]}
 */
export function findLines(text, names) {
  // In source code the `n` of a `\\n` is no part of the word after it. In a path it can be, so both are read.
  const lines = [text, text.replace(/\\[a-z]/g, ' ')].flatMap((each) => search(each, names));
  return [...new Set(lines)].sort((a, b) => a - b);
}

/** @type {typeof findLines} */
function search(text, { isName, longest }) {
  const words = text
    .split('\n')
    .flatMap((line, i) => wordsOf(line).map((word) => ({ word, line: i + 1 })));
  return words
    .filter((_, i) => {
      const next = words.slice(i, i + longest).map(({ word }) => word);
      return next.some((_, n) => isName(next.slice(0, n + 1)));
    })
    .map(({ line }) => line);
}

/**
 * @param {string} repo
 * @param {string[]} args
 * @returns {boolean} whether there is none
 */
export function checkNames(repo, args) {
  const file = join(repo, 'scripts/names.sha256');
  const kept = existsSync(file) ? readFileSync(file, 'utf8') : '';
  const names = readNames(process.env.FORBIDDEN_TERMS ?? '', kept);
  if (!names) {
    const note = 'There is no list of names (FORBIDDEN_TERMS), so names were not checked.';
    console.log(process.env.GITHUB_ACTIONS ? `::warning title=Names::${note}` : note);
    return true;
  }
  /** @type {string[]} */
  const found = [];
  if (args.includes('--stdin')) {
    found.push(...findLines(readFileSync(0, 'utf8'), names).map((line) => `stdin:${line}`));
  } else {
    const list = execFileSync('git', ['ls-files', '-z'], { cwd: repo, encoding: 'utf8' });
    for (const [i, path] of list.split('\0').filter(Boolean).entries()) {
      // A path with a name in it is given by its place in `git ls-files`, so it is not printed.
      const hidden = findLines(path, names).length > 0;
      const shown = hidden ? `tracked file ${i + 1}` : path;
      if (hidden) found.push(`${shown}: its path`);
      if (LEFT.some((pattern) => pattern.test(path))) continue;
      const text = readFileSync(join(repo, path), 'utf8');
      if (text.includes('\0')) continue;
      found.push(...findLines(text, names).map((line) => `${shown}:${line}`));
    }
  }
  for (const place of found) console.log(`${place} uses a name that must stay out of this repo`);
  if (found.length > 0) {
    console.log(
      'Use generic words, such as "a brand kit" or "a sandboxed, ephemeral cloud dev environment".',
    );
  }
  return found.length === 0;
}

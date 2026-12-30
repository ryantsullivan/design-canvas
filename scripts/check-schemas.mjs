#!/usr/bin/env node
// Checks every design and board under examples/ against the schemas of its files, and that each
// artboard has its file, so the files, the schema and docs/FORMAT.md cannot drift apart.
//
//   node scripts/check-schemas.mjs [folder...]
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import Ajv from 'ajv/dist/2020.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (file) => JSON.parse(readFileSync(file, 'utf8'));
const ajv = new Ajv({ allErrors: true });
const schema = (name) => ajv.compile(read(path.join(root, 'schemas', `${name}.v1.schema.json`)));
const validate = schema('canvas');
const line = schema('board');
const comments = schema('comment');
const review = schema('review');
const ofDesign = { comments, suggestions: schema('suggestion') };
const ofBoard = { comments, suggestions: schema('board-suggestion') };

const examples = path.join(root, 'examples');
const given = process.argv.slice(2);
const folders = given.length
  ? given
  : readdirSync(examples).map((name) => path.join(examples, name));
const having = (file) => folders.filter((folder) => existsSync(path.join(folder, file)));
const explorations = (design) => {
  const inside = path.join(design, 'explorations');
  return existsSync(inside) ? readdirSync(inside).map((name) => path.join(inside, name)) : [];
};
const designs = having('canvas.json').flatMap((design) => [design, ...explorations(design)]);
const boards = having('board.jsonl');

const problems = given
  .filter((folder) => !designs.includes(folder) && !boards.includes(folder))
  .map((folder) => `${folder}: no canvas.json or board.jsonl`);
function checkBeside(folder, checks) {
  for (const [name, check] of Object.entries(checks)) {
    const inside = path.join(folder, name);
    for (const entry of existsSync(inside) ? readdirSync(inside) : []) {
      const file = path.join(inside, entry);
      if (check(read(file))) continue;
      for (const error of check.errors) {
        problems.push(`${file}${error.instancePath}: ${error.message}`);
      }
    }
  }
}
for (const board of boards) {
  const file = path.join(board, 'board.jsonl');
  const lines = readFileSync(file, 'utf8').trimEnd().split('\n');
  const ids = lines.map((text, n) => {
    const value = JSON.parse(text);
    if (!line(value)) {
      for (const error of line.errors) {
        problems.push(`${file}:${n + 1}${error.instancePath}: ${error.message}`);
      }
    }
    if ((n === 0) !== (value.type === 'board')) {
      problems.push(`${file}:${n + 1}: only the first line is the board`);
    }
    return n ? value.id : '';
  });
  if (ids.some((id, n) => n && id <= ids[n - 1])) {
    problems.push(`${file}: the items are not sorted by id, or two have the same`);
  }
  checkBeside(board, ofBoard);
}
for (const design of designs) {
  const manifest = read(path.join(design, 'canvas.json'));
  if (!validate(manifest)) {
    for (const error of validate.errors) {
      problems.push(`${design}/canvas.json${error.instancePath}: ${error.message}`);
    }
    continue;
  }
  for (const { id } of manifest.artboards) {
    const file = path.join(design, 'artboards', `${id}.tsx`);
    if (!existsSync(file)) problems.push(`${file}: missing`);
  }
  checkBeside(design, ofDesign);
  const file = path.join(design, 'review.json');
  if (existsSync(file) && !review(read(file))) {
    for (const error of review.errors) {
      problems.push(`${file}${error.instancePath}: ${error.message}`);
    }
  }
}
if (problems.length || !(designs.length + boards.length)) {
  console.error(problems.join('\n') || 'No designs or boards to check.');
  process.exit(1);
}
console.log(`${designs.length} designs and ${boards.length} boards follow the schemas.`);

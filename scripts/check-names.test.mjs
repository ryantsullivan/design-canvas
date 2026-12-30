import assert from 'node:assert/strict';
import { test } from 'node:test';
import { findLines, readNames, sha } from './check-names.mjs';

// A name is given as it is, or as its hash.
const names = readNames(`Acme\n\n${sha('blue harbor')}\n`);

test('finds a name on its own, in an identifier and across a line break', () => {
  for (const text of ['Acme', 'acmeButton', 'AcmeCorp', 'ACMEButton', 'acme2', 'my_acme-kit']) {
    assert.deepEqual(findLines(`one\n${text}`, names), [2], text);
  }
  assert.deepEqual(findLines('the blue\nharbor kit', names), [1]);
  assert.deepEqual(findLines('BlueHarbor', names), [1]);
});

test('leaves other words alone', () => {
  assert.deepEqual(findLines('acmeology, a blue boat in a harbor', names), []);
});

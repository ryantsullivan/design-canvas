import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { Checks } from '../src/checks';
import type { Finding, Look, Measured, Report } from '../src/studio';

const look = (source: string): Look => ({
  source,
  width: 10,
  height: 10,
  fidelity: 'full',
  tweaks: {},
  kit: 'starter',
  kit_look: '1',
});
const FINDING: Finding = { rule: 'contrast', severity: 'error', message: 'Hard to read.' };

let now: Look | null;
let answer: (measured: Measured[]) => Promise<Report>;
let asked: string[][];
let shown: Finding[][];
let checks: Checks;

beforeEach(() => {
  vi.useFakeTimers();
  now = look('a');
  [asked, shown] = [[], []];
  answer = () => Promise.resolve({ findings: [FINDING], unmeasured: [] });
  checks = new Checks(
    (measured) => {
      asked.push(measured.map((m) => m.look.source));
      return answer(measured);
    },
    () => now,
    () => (findings) => shown.push(findings),
  );
});
afterEach(() => {
  checks.close();
  vi.useRealTimers();
});
const pass = (ms: number) => vi.advanceTimersByTimeAsync(ms);

test('changes close together are checked once, with what was measured', async () => {
  checks.soon();
  await pass(200);
  checks.measured('a', look('a'), []);
  await pass(1000);
  expect(asked).toEqual([['a']]);
  expect(shown).toEqual([[FINDING]]);
  // What the studio has is not sent again, until it may have forgotten.
  checks.soon();
  await pass(1000);
  checks.forgotten();
  checks.soon();
  await pass(1000);
  expect(asked).toEqual([['a'], [], ['a']]);
});

test('a measurement that came before its change is sent again, but not for ever', async () => {
  answer = () => Promise.resolve({ findings: [], unmeasured: ['a'] });
  checks.measured('a', look('a'), []);
  await pass(60_000);
  expect(asked).toHaveLength(5);
});

test('what is measured while the studio is at work is sent next', async () => {
  let done = (_: Report) => {};
  answer = () => new Promise((resolve) => (done = resolve));
  checks.measured('a', look('a'), []);
  await pass(500);
  checks.measured('a', look('a'), [{ dark: true, texts: [], controls: [] }]);
  await pass(500);
  done({ findings: [], unmeasured: [] });
  await pass(2000);
  expect(asked).toEqual([['a'], ['a']]);
});

test('what was measured of an older version is not sent', async () => {
  now = look('b');
  checks.measured('a', look('a'), []);
  await pass(1000);
  expect(asked).toEqual([[]]);
});

test('a studio that is away is asked again, and what was found stays', async () => {
  answer = () => Promise.reject(new Error('away'));
  checks.soon();
  await pass(500);
  expect(shown).toEqual([]);
  answer = () => Promise.resolve({ findings: [FINDING], unmeasured: [] });
  await pass(2000);
  expect(shown).toEqual([[FINDING]]);
});

test('a studio that takes long is asked less often', async () => {
  answer = () =>
    new Promise((done) => setTimeout(() => done({ findings: [], unmeasured: [] }), 1000));
  checks.soon();
  await pass(1500);
  checks.soon();
  await pass(1500);
  expect(asked).toHaveLength(1);
  await pass(1000);
  expect(asked).toHaveLength(2);
});

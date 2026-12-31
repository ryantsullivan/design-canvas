#!/usr/bin/env node
// Puts every question that the tests of canvas-metrics have to the native build and to the WebAssembly one,
// through the loader the canvas pages use (src/metrics), and fails unless the answers are the same.
//
//   cd engine
//   cargo build --release -p canvas-metrics --example wire
//   cargo build --profile page -p canvas-metrics-wasm --target wasm32-unknown-unknown
//   node ../scripts/metrics-parity.mjs
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const native = path.join(root, 'engine/target/release/examples/wire');
const wasm = path.join(root, 'engine/target/wasm32-unknown-unknown/page/canvas_metrics_wasm.wasm');
const { createMetrics, MetricsError } = await import(path.join(root, 'src/metrics/index.ts'));

const fixture = (name) =>
  JSON.parse(readFileSync(path.join(root, 'engine/crates/canvas-metrics/tests', name), 'utf8'));

/** Requests as [method of the page's metrics, its one argument]. */
const requests = [];
for (const set of [fixture('twelve.json'), ...fixture('random.json')]) {
  requests.push(['model', set.model.join('\n')]);
  for (const table of set.tables) requests.push(['table', table]);
  requests.push(['check']);
  for (const { question } of set.cases) {
    requests.push(['ask', question]);
    for (const metric of question.metrics) {
      requests.push(['behind', { metric, where: question.where ?? [], limit: 20 }]);
    }
  }
}
// Fields that are worked out, clock times, and a link by weekday.
{
  const n = 40;
  const values = (of) => Array.from({ length: n }, (_, i) => of(i));
  const day = (i) => new Date(Date.UTC(2026, 0, 1 + i)).toISOString().slice(0, 10);
  const model = [
    'table Runs date:Date',
    'link Runs[Rota], Calendar[Weekday] -> Menu[Rota], Menu[Day]',
    'Runs[Band] = IF(Runs[Days] <= 5, "To 5", IF(Runs[Days] <= 12, "6 to 12", "Over 12"))',
    'Runs[Days] = Runs[End] - Runs[Date]',
    'Runs[Hour] = HOUR(Runs[Clock])',
    'Runs[Round] = Runs[Round] + 1',
    'runs = COUNT(Runs)',
    'late = AVERAGE(SECONDS(Runs[Clock], Runs[Left])) / 60',
  ];
  requests.push(['model', model.join('\n')]);
  const clocks = ['07:45', '7:50:10', '11:05 pm', '1:05.32', null];
  requests.push([
    'table',
    {
      name: 'Runs',
      columns: [
        { name: 'Date', kind: 'date', values: values(day) },
        { name: 'End', kind: 'date', values: values((i) => (i % 6 ? day(i + (i % 17)) : null)) },
        { name: 'Rota', kind: 'text', values: values((i) => 'AB'[i % 2]) },
        { name: 'Clock', kind: 'text', values: values((i) => clocks[i % 5 === 3 ? 4 : i % 5]) },
        { name: 'Left', kind: 'text', values: values((i) => clocks[(i * 3) % 5]) },
      ],
    },
  ]);
  const days = ['Mon', 'Tues', 'Wednesday', 'thu', 'Fri.'];
  requests.push([
    'table',
    {
      name: 'Menu',
      columns: [
        { name: 'Rota', kind: 'text', values: [...days.map(() => 'A'), ...days.map(() => 'B')] },
        { name: 'Day', kind: 'text', values: [...days, ...days] },
        { name: 'Dish', kind: 'text', values: [...'abcdefghij'] },
      ],
    },
  ]);
  requests.push(['wrongFields']);
  for (const field of ['Runs[Band]', 'Runs[Hour]', 'Menu[Dish]', 'Runs[Round]']) {
    requests.push(['ask', { metrics: ['runs', 'late'], by: [field] }]);
  }
}
// Numbers in ranges, and the rows behind some.
{
  const amounts = Array.from({ length: 200 }, (_, i) =>
    i % 11 ? ((i * 73) % 409) / 4 - 30 : null,
  );
  requests.push([
    'model',
    'Orders[Third] = Orders[Value] / 3\norders = COUNT(Orders)\nmean = AVERAGE(Orders[Value])',
  ]);
  requests.push([
    'table',
    { name: 'Orders', columns: [{ name: 'Value', kind: 'number', values: amounts }] },
  ]);
  for (const field of ['Orders[Value]', 'Orders[Third]']) {
    for (const ranges of [
      'auto',
      10,
      { width: 2.5, from: 0, to: 40 },
      { to: 30 },
      0.7,
      0,
      0.0001,
    ]) {
      requests.push(['ask', { metrics: ['orders', 'mean'], by: [{ field, ranges }] }]);
    }
    const where = [
      { field, is: [{ least: -10, below: 2.5 }, { least: 20, below: 22.5 }, { below: -20 }, null] },
    ];
    requests.push(['ask', { metrics: ['orders'], where }]);
    requests.push(['behind', { metric: 'orders', where, limit: 20 }]);
  }
}
// A metric for each of something, taken together, and filters by one.
{
  const count = 300;
  const values = (of) => Array.from({ length: count }, (_, i) => of(i));
  requests.push([
    'model',
    `table Orders date:Placed
link Orders[Customer] -> Customers[Name]
orders = COUNT(Orders)
revenue = SUM(Orders[Value])
each = AVERAGE(revenue BY Orders[Customer])
spread = STDEV(revenue / 3 BY Orders[Customer], Calendar[Month] WHERE orders > 1)
again = COUNTUNIQUE(Orders[Customer] WHERE orders > 4)
never = COUNTUNIQUE(Customers[Name] WHERE orders = 0)
best = MAX(revenue BY Calendar[Month])`,
  ]);
  requests.push([
    'table',
    {
      name: 'Orders',
      columns: [
        {
          name: 'Placed',
          kind: 'date',
          values: values((i) => `202${4 + (i % 2)}-0${1 + ((i * 7) % 9)}-1${i % 10}`),
        },
        {
          name: 'Customer',
          kind: 'text',
          values: values((i) => (i % 17 ? `C${(i * i) % 61}` : null)),
        },
        { name: 'Value', kind: 'number', values: values((i) => ((i * 37) % 101) / 4) },
      ],
    },
  ]);
  requests.push([
    'table',
    {
      name: 'Customers',
      columns: [
        { name: 'Name', kind: 'text', values: Array.from({ length: 50 }, (_, i) => `C${i}`) },
        {
          name: 'Kind',
          kind: 'text',
          values: Array.from({ length: 50 }, (_, i) => ['Home', 'Trade', null][i % 3]),
        },
      ],
    },
  ]);
  const metrics = ['each', 'spread', 'again', 'best'];
  for (const by of [[], ['Customers[Kind]'], ['Calendar[Quarter]'], ['Orders[Customer]']]) {
    for (const where of [[], ['orders > 5 BY Orders[Customer]', 'Calendar[Year] = 2025']]) {
      requests.push(['ask', { metrics, by, where, total: true }]);
    }
  }
  requests.push(['ask', { metrics: ['never'], by: ['Customers[Kind]'] }]);
  requests.push(['behind', { metric: 'again', limit: 20 }], ['describe', 'each']);
  // A link from many to many: each customer has some of five tags.
  const tags = (of) => Array.from({ length: 70 }, (_, i) => of(i));
  requests.push([
    'table',
    {
      name: 'Tags',
      columns: [
        { name: 'Customer', kind: 'text', values: tags((i) => `C${(i * i) % 53}`) },
        { name: 'Tag', kind: 'text', values: tags((i) => `T${i % 5}`) },
      ],
    },
  ]);
  requests.push([
    'model',
    `link Orders[Customer] -> Customers[Name]
link Customers[Name] <-> Tags[Customer]
orders = COUNT(Orders)
revenue = SUM(Orders[Value])
by_tag = SUM(revenue BY Tags[Tag])
last_year = revenue AT LAST YEAR`,
  ]);
  for (const by of [[], ['Tags[Tag]'], ['Tags[Tag]', 'Calendar[Year]'], ['Customers[Kind]']]) {
    for (const where of [[], ['Tags[Tag] IN ("T1", "T3")'], ['orders > 9 BY Tags[Tag]']]) {
      requests.push(['ask', { metrics: ['orders', 'revenue', 'by_tag'], by, where, total: true }]);
    }
  }
  requests.push(['ask', { metrics: ['last_year'], by: ['Tags[Tag]', 'Calendar[Year]'] }]);
  requests.push(['behind', { metric: 'orders', where: ['Tags[Tag] = "T1"'], limit: 20 }]);
}
// Problems, and formulas as deep as they may be, and deeper: the stack is smaller in a page.
for (const is of ['SUM(Sales[Nothing])', 'revenue +', '1 / 0']) {
  requests.push(['ask', { metrics: [{ name: 'm', is }] }]);
}
for (const n of [30, 60, 95, 195, 2000]) {
  const chain = Array.from(
    { length: n },
    (_, i) => `m${i} = ${i ? `-(m${i - 1} + 1)` : 'COUNT(Sales)'}`,
  );
  requests.push(['model', chain.join('\n')], ['ask', { metrics: [`m${n - 1}`] }]);
  const back = Array(n).fill('AT LAST YEAR').join(' ');
  requests.push([
    'ask',
    { metrics: [{ name: 'm', is: `COUNT(Sales) ${back}` }], by: ['Calendar[Year]'] },
  ]);
  requests.push(['describe', `x = ${'('.repeat(n)}COUNT(Sales)${')'.repeat(n)}`]);
  requests.push(['describe', `x = ${'-('.repeat(n)}COUNT(Sales)${')'.repeat(n)}`]);
  requests.push([
    'ask',
    {
      metrics: [
        {
          name: 'm',
          is: Array(n * 4)
            .fill('COUNT(Sales)')
            .join(' + '),
        },
      ],
    },
  ]);
}

const names = {
  model: 'text',
  drop: 'name',
  describe: 'metric',
  read: 'line',
  write: 'parts',
  ask: 'question',
};
const ops = { wrongFields: 'wrong_fields' };
const run = spawnSync(native, {
  input: requests
    .map(([op, value]) => JSON.stringify({ op: ops[op] ?? op, [names[op] ?? op]: value }))
    .join('\n'),
  encoding: 'utf8',
  maxBuffer: 1 << 28,
});
if (run.status !== 0) throw new Error(`The native build failed: ${run.stderr || run.error}`);
const expected = run.stdout.trimEnd().split('\n');
if (expected.length !== requests.length) throw new Error('The native build skipped a request.');

const module = readFileSync(wasm);
const metrics = await createMetrics(await WebAssembly.compile(module));
let failed = 0;
requests.forEach(([op, value], i) => {
  let got;
  try {
    got = { ok: metrics[op](value) };
  } catch (error) {
    if (!(error instanceof MetricsError) || error.fatal) throw error;
    got = { error: error.problem };
  }
  const [a, b] = [JSON.stringify(JSON.parse(expected[i])), JSON.stringify(got)];
  if (a === b) return;
  failed++;
  if (failed <= 5) console.error(`${op} ${JSON.stringify(value)}\n  native ${a}\n  page   ${b}`);
});

const limit = 1_000_000;
if (module.length > limit) {
  failed++;
  console.error(`The module is ${module.length} bytes, and may be ${limit} at most.`);
}
if (failed) {
  console.error(`${failed} of ${requests.length} answers differ, or the module is too large.`);
  process.exit(1);
}
console.warn(
  `${requests.length} answers are the same in the native build and in WebAssembly, which is ${module.length} bytes.`,
);

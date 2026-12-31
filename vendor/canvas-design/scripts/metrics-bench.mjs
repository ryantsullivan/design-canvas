#!/usr/bin/env node
// How long the metrics module takes in a page, on a million rows. Build it as metrics-parity.mjs says.
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const { createMetrics } = await import(path.join(root, 'src/metrics/index.ts'));
const wasm = path.join(root, 'engine/target/wasm32-unknown-unknown/page/canvas_metrics_wasm.wasm');
const metrics = await createMetrics(await WebAssembly.compile(readFileSync(wasm)));

const rows = 1_000_000;
let seed = 7;
const random = (n) => {
  seed = (Math.imul(seed, 1103515245) + 12345) & 0x7fffffff;
  return Math.floor((seed / 0x80000000) * n);
};
const fill = (array, value) => {
  for (let i = 0; i < rows; i++) array[i] = value();
  return array;
};
const shops = Array.from({ length: 40 }, (_, i) => `Shop ${i}`);
const items = Array.from({ length: 500 }, (_, i) => `Item ${i}`);
const customers = Array.from({ length: 50_000 }, (_, i) => `Customer ${i}`);
const sales = {
  name: 'Sales',
  rows,
  columns: [
    { name: 'Date', kind: 'date', values: fill(new Int32Array(rows), () => 19723 + random(1090)) },
    {
      name: 'Shop',
      kind: 'text',
      values: fill(new Uint32Array(rows), () => random(40)),
      words: shops,
    },
    {
      name: 'Item',
      kind: 'text',
      values: fill(new Uint32Array(rows), () => random(500)),
      words: items,
    },
    {
      name: 'Customer',
      kind: 'text',
      values: fill(new Uint32Array(rows), () => random(50_000)),
      words: customers,
    },
    {
      name: 'Revenue',
      kind: 'decimal',
      values: fill(new BigInt64Array(rows), () => BigInt(random(100000))),
    },
    { name: 'Orders', kind: 'number', values: fill(new Float64Array(rows), () => 1 + random(9)) },
  ],
};
const time = (name, work) => {
  const start = performance.now();
  work();
  console.warn(`${name.padEnd(48)} ${(performance.now() - start).toFixed(0).padStart(5)} ms`);
};

time('a million rows go in', () => metrics.load(sales));
metrics.table({
  name: 'Shops',
  columns: [
    { name: 'Shop', kind: 'text', values: shops },
    {
      name: 'Region',
      kind: 'text',
      values: shops.map((_, i) => ['North', 'South', 'East'][i % 3]),
    },
  ],
});
metrics.model(`link Sales[Shop] -> Shops[Shop]
revenue = SUM(Sales[Revenue])
average = revenue / SUM(Sales[Orders])
items = COUNTUNIQUE(Sales[Item])
part = revenue SHARE OF ALL Shops
before = revenue AT LAST YEAR
rolling = revenue OVER LAST 28 DAYS
middle = MEDIAN(Sales[Revenue])
sold = COUNT(Sales)
each = AVERAGE(revenue BY Sales[Customer])
again = COUNTUNIQUE(Sales[Customer] WHERE sold > 20)`);

const month = 'Calendar[Month]';
const shop = 'Shops[Shop]';
for (const [name, question] of [
  ['one number', { metrics: ['revenue'] }],
  [
    'by month, one region',
    { metrics: ['revenue'], by: [month], where: ['Shops[Region] = "South"'] },
  ],
  [
    'by month, another region',
    { metrics: ['revenue'], by: [month], where: ['Shops[Region] = "East"'] },
  ],
  [
    'by shop, half a year',
    {
      metrics: ['average'],
      by: [shop],
      where: ['Calendar[Date] BETWEEN 2025-01-01 AND 2025-06-30'],
    },
  ],
  ['by shop, one item', { metrics: ['revenue'], by: [shop], where: ['Sales[Item] = "Item 9"'] }],
  [
    'by shop, over an amount',
    { metrics: ['revenue'], by: [shop], where: ['Sales[Revenue] > 500'] },
  ],
  ['by month, against last year', { metrics: ['revenue', 'before'], by: [month] }],
  ['by day, the last 28 days', { metrics: ['rolling'], by: ['Calendar[Date]'] }],
  ['by shop, shares', { metrics: ['part'], by: [shop] }],
  ['by shop, different items', { metrics: ['items'], by: [shop] }],
  ['in ranges of 50', { metrics: ['revenue'], by: [{ field: 'Sales[Revenue]', ranges: 50 }] }],
  [
    'in ranges the engine picks, one region',
    {
      metrics: ['revenue'],
      by: [{ field: 'Sales[Revenue]', ranges: 'auto' }],
      where: ['Shops[Region] = "South"'],
    },
  ],
  [
    'by shop, one range',
    {
      metrics: ['revenue'],
      by: [shop],
      where: [{ field: 'Sales[Revenue]', is: [{ least: 100, below: 150 }] }],
    },
  ],
  ['by shop, medians', { metrics: ['middle'], by: [shop] }],
  ['an average of 50,000 customers', { metrics: ['each'] }],
  ['by month, an average of customers', { metrics: ['each'], by: [month] }],
  ['by month, customers with more than 20', { metrics: ['again'], by: [month] }],
  [
    'by shop, only customers with more than 20',
    { metrics: ['revenue'], by: [shop], where: ['sold > 20 BY Sales[Customer]'] },
  ],
  [
    'by shop, the best month',
    { metrics: [{ name: 'x', is: 'MAX(revenue BY Calendar[Month])' }], by: [shop] },
  ],
  [
    'five of 500 items and the rest',
    {
      metrics: ['revenue'],
      by: ['Sales[Item]'],
      top: { field: 'Sales[Item]', count: 5, by: 'revenue', rest: true },
    },
  ],
]) {
  time(name, () => metrics.ask(question));
}
time('twelve widgets after one filter changed', () => {
  for (let i = 0; i < 12; i++) {
    metrics.ask({
      metrics: [['revenue', 'average', 'items', 'before'][i % 4]],
      by: [[month, shop, 'Shops[Region]'][i % 3]],
      where: ['Shops[Region] IN ("East", "North")', 'Calendar[Year] = 2026'],
    });
  }
});

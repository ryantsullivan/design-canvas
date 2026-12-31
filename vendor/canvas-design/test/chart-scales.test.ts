import { describe, expect, it } from 'vitest';
import { canShareScale, scaleName, sharedScales } from '../src/charts/scales';
import type { ChartAsked, PageCharts } from '../src/charts';

/** Its own axis ends at its largest value. */
let drawn = 0;
const charts = {
  draw: ({ kind, data }: ChartAsked) => {
    drawn++;
    const values = data.series.flatMap(({ values }) => values as number[]);
    return kind === 'pie' ? {} : { scale: [Math.min(0, ...values), Math.max(...values)] };
  },
} as unknown as PageCharts;
const asked = (most: number, value: object = { same: 'a' }, more: object = {}): ChartAsked => ({
  ...{ kind: 'column', chart: { value, ...more } },
  data: {
    categories: [{ text: 'Harbour' }],
    series: [{ text: 'Revenue', format: '$#,##0', values: [most] }],
  },
});
const scales = (...all: ChartAsked[]) => {
  const found = sharedScales(charts, new Map(all.map((one, i) => [String(i), [one]])));
  return all.map((_, i) => found.get(String(i)));
};
const orders = (one: ChartAsked): ChartAsked => ({
  ...one,
  data: { ...one.data, series: [{ text: 'Orders', format: '#,##0', values: [9] }] },
});

describe('one scale for several charts', () => {
  it('holds the values of all that have the same name', () => {
    expect(scales(asked(5), asked(-3), asked(90, { same: 'b' }), asked(70, {}))).toEqual([
      ...[[-3, 5], [-3, 5], undefined, undefined],
    ]);
    // Alone there is nobody to share it with.
    expect(scales(asked(5))).toEqual([undefined]);
  });
  it('ends where one of them says', () => {
    expect(scales(asked(5, { same: 'a', max: 3, min: 1 }), asked(9))).toEqual([
      ...[
        [1, 3],
        [1, 3],
      ],
    ]);
  });
  it('is only for numbers of one unit, on an axis', () => {
    const cents = asked(5);
    cents.data.series[0]!.format = '$#,##0.00';
    expect(canShareScale(charts, [cents, asked(9)])).toBe(true);
    expect(canShareScale(charts, [asked(5), orders(asked(9))])).toBe(false);
    expect(canShareScale(charts, [asked(5), { ...asked(9), kind: 'pie' }])).toBe(false);
    expect(canShareScale(charts, [asked(5), asked(9, {}, { stack: 'share' })])).toBe(false);
    expect(canShareScale(charts, [asked(5), asked(9, {}, { bars: { mirror: true } })])).toBe(false);
    expect(scales(asked(5), orders(asked(9)))).toEqual([undefined, undefined]);
  });
  it('is worked out once for each chart', () => {
    const [one, other] = [asked(1), asked(2)];
    drawn = 0;
    scales(one, other);
    scales(one, other);
    expect(drawn).toBe(2);
  });
  it('gets a name that is free', () => {
    expect(scaleName([asked(1)], ['revenue', 'revenue 2'])).toBe('revenue 3');
    const two = asked(1);
    two.data.series.push({ text: 'Cost', values: [1] });
    expect(scaleName([two], [])).toBe('scale');
    expect(scaleName([two, asked(1)], [])).toBe('revenue');
  });
});

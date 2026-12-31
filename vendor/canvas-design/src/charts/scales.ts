// One scale for several charts on a page, so that a bar in one can be compared with a bar in another. Charts share it when
// their files have the same name under `value.same`, whatever their kinds and sizes.
import type { ChartAsked, PageCharts } from './index';
import type { ChartLook } from './look';

/** Where a value axis begins and ends. */
export type Scale = readonly [least: number, most: number];

/** Where an axis ends goes by no color and no font. */
const PLAIN: ChartLook = { dark: false, font: 'Inter', colors: {} };
const known = new WeakMap<PageCharts, WeakMap<ChartAsked, { unit: string; reach: Scale } | null>>();

/** What the numbers of a chart are and where its own axis ends. Null for one that has no scale to share. */
function reachOf(charts: PageCharts, asked: ChartAsked): { unit: string; reach: Scale } | null {
  const of = known.get(charts) ?? new WeakMap();
  known.set(charts, of);
  const had = of.get(asked);
  if (had !== undefined) return had;
  let found: { unit: string; reach: Scale } | null = null;
  // Shares end at 100% anyway, and bars back to back have two scales in one.
  if (
    settingOf(asked, 'stack') !== 'share' &&
    settingOf(asked, 'bars.mirror') !== true &&
    settingOf(asked, 'each.scale') !== 'own'
  )
    try {
      const reach = charts.draw(asked, PLAIN, 400, 300)?.scale;
      // Dollars and orders have nothing to compare. How many decimals they have makes no difference.
      const unit = (asked.data.series[0]?.format ?? '').split(';')[0]!.replace(/[#0?.,\s]/g, '');
      if (reach) found = { unit, reach };
    } catch {
      // It says so in its own place.
    }
  of.set(asked, found);
  return found;
}

/** Whether charts can have one scale: each has a value axis, and their numbers are of one unit. */
export function canShareScale(charts: PageCharts, all: readonly ChartAsked[]): boolean {
  const units = all.map((asked) => reachOf(charts, asked)?.unit);
  return units.every((unit) => unit !== undefined && unit === units[0]);
}

/**
 * The scale of each chart of a page that shares one, for `draw`. A chart is there under its name in the page, with all of its
 * small ones. An end that one of them has in its settings is that of all.
 */
export function sharedScales(
  charts: PageCharts,
  all: ReadonlyMap<string, readonly ChartAsked[]>,
): Map<string, Scale> {
  const groups = new Map<string, { ids: string[]; asked: ChartAsked[] }>();
  for (const [id, asked] of all) {
    const same = asked[0] && settingOf(asked[0], 'value.same');
    if (typeof same !== 'string' || !same || !canShareScale(charts, asked)) continue;
    const key = JSON.stringify([same, reachOf(charts, asked[0]!)!.unit]);
    const group = groups.get(key) ?? { ids: [], asked: [] };
    groups.set(key, { ids: [...group.ids, id], asked: [...group.asked, ...asked] });
  }
  const scales = new Map<string, Scale>();
  for (const { ids, asked } of groups.values()) {
    if (ids.length < 2) continue;
    const reaches = asked.map((one) => reachOf(charts, one)!.reach);
    const set = (key: 'min' | 'max') =>
      asked
        .map((one) => settingOf(one, `value.${key}`))
        .filter((n): n is number => typeof n === 'number');
    const least = Math.min(...(set('min').length ? set('min') : reaches.map(([one]) => one)));
    const most = Math.max(...(set('max').length ? set('max') : reaches.map(([, one]) => one)));
    if (least < most) for (const id of ids) scales.set(id, [least, most]);
  }
  return scales;
}

/** What the chart has for a setting, or what it starts from. */
function settingOf({ chart, base }: ChartAsked, key: string): unknown {
  const [part = '', name] = key.split('.');
  const [own, under] = [chart, base].map((all) => {
    const found = (all as Record<string, unknown> | undefined)?.[part];
    return name ? (found as Record<string, unknown> | undefined)?.[name] : found;
  });
  return own ?? under;
}

/** A name for a scale that no chart of the page has yet: what the first chart of only one thing is about. */
export function scaleName(all: readonly ChartAsked[], taken: readonly string[]): string {
  const one = all.map(({ data }) => data.series).find(({ length }) => length === 1)?.[0];
  const name = (one?.text ?? one?.name ?? 'scale').toLowerCase();
  let [free, n] = [name, 2];
  while (taken.includes(free)) free = `${name} ${n++}`;
  return free;
}

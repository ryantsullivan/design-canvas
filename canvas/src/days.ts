// Days as people write them, and the days of a month in weeks. A day is kept as `2030-05-14`.

const MONTHS = 'jan feb mar apr may jun jul aug sep oct nov dec'.split(' ');

const two = (n: number) => String(n).padStart(2, '0');
/** The day with these numbers, or null when there is none such, as with February 30. */
function dayOf(year: number, month: number, day: number): string | null {
  const at = new Date(Date.UTC(year, month - 1, day));
  const same = at.getUTCMonth() === month - 1 && at.getUTCDate() === day;
  return same && year >= 1000 && year <= 9999 ? `${year}-${two(month)}-${two(day)}` : null;
}

const read = (iso: string) => new Date(`${iso}T00:00:00Z`);

/** Today, where the person is. */
export const todayIs = (): string => new Date().toLocaleDateString('sv');

/** A day some days later, or with fewer than none, earlier. */
export function daysOn(iso: string, by: number): string {
  const at = read(iso);
  at.setUTCDate(at.getUTCDate() + by);
  const next = at.toISOString();
  return /^[1-9]\d{3}-/.test(next) ? next.slice(0, 10) : iso;
}

/** The same day some months later, or the last one of a shorter month. */
export function monthsOn(iso: string, by: number): string {
  const [year, month, day] = iso.split('-').map(Number) as [number, number, number];
  const at = new Date(Date.UTC(year, month - 1 + by, 1));
  const [y, m] = [at.getUTCFullYear(), at.getUTCMonth() + 1];
  const last = new Date(Date.UTC(y, m, 0)).getUTCDate();
  return dayOf(y, m, Math.min(day, last)) ?? iso;
}

/** How a day is shown, such as May 14, 2030. */
export const saysDay = (
  iso: string,
  how: Intl.DateTimeFormatOptions = { month: 'short' },
): string =>
  read(iso).toLocaleDateString('en-US', {
    day: 'numeric',
    year: 'numeric',
    ...how,
    timeZone: 'UTC',
  });

/**
 * The day that somebody wrote: 2030-05-14, 5/14/2030, 14.5.2030, May 14, 2030, 14 May, today. One without a year
 * is in the year of `near`. Null when it is none.
 */
export function dayIn(text: string, near = todayIs()): string | null {
  const said = text.trim().toLowerCase();
  const around = Number(near.slice(0, 4));
  if (said === 'today') return todayIs();
  if (said === 'tomorrow') return daysOn(todayIs(), 1);
  if (said === 'yesterday') return daysOn(todayIs(), -1);
  const year = (y: string | undefined) =>
    y === undefined
      ? around
      : y.length === 2
        ? Math.floor(around / 100) * 100 + Number(y)
        : Number(y);
  const iso = /^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})$/.exec(said);
  if (iso) return dayOf(Number(iso[1]), Number(iso[2]), Number(iso[3]));
  const numbers = /^(\d{1,2})([-/.])(\d{1,2})(?:\2(\d{4}|\d{2}))?$/.exec(said);
  if (numbers) {
    const [first, second] = [Number(numbers[1]), Number(numbers[3])];
    // With points the day is first, and where the first number is no month.
    const turned = numbers[2] === '.' || first > 12;
    const [month, day] = turned ? [second, first] : [first, second];
    return dayOf(year(numbers[4]), month, day);
  }
  const words = said.replace(/(\d)(st|nd|rd|th)\b/, '$1').replace(/^[a-z]+day,?\s+/, '');
  const named =
    /^(?<month>[a-z]{3,9})\.?\s+(?<day>\d{1,2})(?:,?\s+(?<year>\d{4}))?$/.exec(words) ??
    /^(?<day>\d{1,2})\.?\s+(?<month>[a-z]{3,9})\.?(?:,?\s+(?<year>\d{4}))?$/.exec(words);
  if (!named) return null;
  const { month = '', day, year: y } = named.groups!;
  const at = MONTHS.indexOf(month.slice(0, 3));
  const whole = new Date(Date.UTC(2030, at, 1))
    .toLocaleDateString('en-US', { month: 'long', timeZone: 'UTC' })
    .toLowerCase();
  const known = at >= 0 && (whole.startsWith(month) || month === 'sept');
  return known ? dayOf(year(y), at + 1, Number(day)) : null;
}

/** The weeks of the month a day is in, from Sunday on, with the days around it that fill them. */
export function weeksOf(iso: string): string[][] {
  const first = `${iso.slice(0, 8)}01`;
  const start = daysOn(first, -read(first).getUTCDay());
  const weeks: string[][] = [];
  for (let day = start; weeks.length < 6; day = daysOn(day, 7)) {
    if (weeks.length > 0 && day.slice(0, 7) !== first.slice(0, 7)) break;
    weeks.push(Array.from({ length: 7 }, (_, i) => daysOn(day, i)));
  }
  return weeks;
}

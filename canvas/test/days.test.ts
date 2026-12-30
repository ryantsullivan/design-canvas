import { describe, expect, it } from 'vitest';
import { dayIn, daysOn, monthsOn, saysDay, todayIs, weeksOf } from '../src/days';

describe('a day that somebody writes', () => {
  it('is read in the ways that people write one', () => {
    const all = [
      '2030-05-14',
      '2030/5/14',
      '5/14/2030',
      '14/5/2030',
      '14.5.2030',
      '5/14/30',
      '5/14',
      'May 14, 2030',
      'may 14',
      'May 14th, 2030',
      '14 May 2030',
      '14. May',
      'Tuesday, May 14, 2030',
    ];
    for (const one of all) expect(dayIn(one, '2030-01-01'), one).toBe('2030-05-14');
    expect(dayIn('Sept 3, 2031')).toBe('2031-09-03');
    expect(dayIn('today')).toBe(todayIs());
    expect(dayIn('Tomorrow')).toBe(daysOn(todayIs(), 1));
  });

  it('is none where there is no such day', () => {
    for (const one of [
      '',
      'weekends',
      '2030-02-30',
      '13/13/2030',
      'Mai 3',
      'march',
      '0203-01-01',
      '5/20/203',
    ])
      expect(dayIn(one), one).toBeNull();
  });
});

it('days and months go on over the ends of months and years', () => {
  expect(daysOn('2030-12-31', 1)).toBe('2031-01-01');
  expect(monthsOn('2031-01-31', 1)).toBe('2031-02-28');
  expect(monthsOn('2030-01-15', -1)).toBe('2029-12-15');
  expect(saysDay('2030-05-14')).toBe('May 14, 2030');
});

it('the weeks of a month hold all of it', () => {
  const weeks = weeksOf('2030-05-14');
  expect(weeks[0]).toEqual([
    '2030-04-28',
    '2030-04-29',
    '2030-04-30',
    '2030-05-01',
    '2030-05-02',
    '2030-05-03',
    '2030-05-04',
  ]);
  expect(weeks.at(-1)).toContain('2030-05-31');
  expect(weeksOf('2026-02-10')).toHaveLength(4);
});

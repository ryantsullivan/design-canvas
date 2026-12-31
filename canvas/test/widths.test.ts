import { expect, it } from 'vitest';
import type { KitInfo } from '../src/studio';
import { widthsFor } from '../src/widths';

const kit = (breakpoint?: Record<string, unknown>) =>
  ({ tokens: { light: {}, dark: {}, base: breakpoint ? { breakpoint } : {} } }) as KitInfo;

it('shows a screen at the widths of the kit and at its own, from narrow to wide', () => {
  const names = (k: KitInfo | null, own: number) =>
    widthsFor(k, own).map((w) => `${w.name} ${w.width}`);
  const ours = kit({
    $type: 'dimension',
    desktop: { $value: '1280px' },
    'small-phone': { $value: '20rem' },
    same: { $value: '1280px' },
    odd: { $value: 'calc(1px + 2px)' },
    huge: { $value: '90000px' },
  });
  expect(names(ours, 1000)).toEqual(['Small phone 320', 'As drawn 1000', 'Desktop 1280']);
  expect(names(ours, 1280)).toEqual(['Small phone 320', 'Desktop 1280']);
  expect(names(kit(), 390)).toEqual(['Phone 390', 'Tablet 834', 'Desktop 1280']);
  expect(names(null, 390)).toHaveLength(3);
  expect(names(kit({ mobile: { $value: '390px' } }), 390)).toEqual(['Phone 390']);
});

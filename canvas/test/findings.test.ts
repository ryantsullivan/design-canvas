import { expect, it } from 'vitest';
import { inWords } from '../src/findings';

const said = (rule: string, message: string) => inWords({ rule, severity: 'warning', message });

it('says what the check found in the words of the panels', () => {
  expect(
    said(
      'off-scale',
      "`600` is not on the kit's weight scale. Use `var(--weight-semibold)`, which is the same.",
    ),
  ).toBe('The text weight 600 is not one of the kit’s. Use Semibold, which is the same.');
  expect(
    said(
      'raw-color',
      "`#777` is written out, not a color of the kit. Use one of the kit's. The closest is `var(--color-text-muted)`.",
    ),
  ).toBe('The color #777 is not one of the kit’s. The closest is Text muted.');
  expect(
    said(
      'off-scale',
      "`-5px` is not on the kit's space scale. The closest is `calc(-1 * var(--space-1))`, -4px.",
    ),
  ).toBe('The spacing -5 px is not one of the kit’s. The closest is -4 px.');
  const near = (value: string, group: string, hint: string) =>
    said('off-scale', `\`${value}\` is not on the kit's ${group} scale. ${hint}`);
  expect(near('6px', 'space', 'The closest is `var(--space-1)`, 0.25rem.')).toBe(
    'The spacing 6 px is not one of the kit’s. The closest is 4 px.',
  );
  expect(near('5px', 'radius', 'The closest is `var(--radius-sm)`, 0.25rem.')).toBe(
    'The corner size 5 px is not one of the kit’s. The closest is Small, 4 px.',
  );
  expect(near('4px', 'space', 'Use `var(--space-1)`, which is the same.')).toBe(
    'The spacing 4 px is typed in. The kit has the same one to choose.',
  );
  expect(near('5%', 'space', 'Use `var(--space-1)`, `var(--space-2)` or `var(--space-3)`.')).toBe(
    'The spacing 5% is not one of the kit’s. Choose one of those.',
  );
  expect(
    said(
      'tap-target',
      'This is 28 px high to press, and a finger needs at least 44 px each way. Give it `size="lg"`.',
    ),
  ).toContain('Set its size to large in the properties.');
});

it('says of a link without its start no name that only the code has', () => {
  expect(
    said(
      'broken-flow',
      'This flow starts on the element `button-a95d42`, which is not in `done` any more. Link it from another element.',
    ),
  ).toBe('A link starts on something that is not here any more.');
});

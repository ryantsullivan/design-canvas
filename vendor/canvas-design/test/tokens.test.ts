import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { buildTokensCss, flatten, tokens } from '../scripts/tokens.mjs';
import { CONTRAST_PAIRS, contrastRatio } from '../src/kit';

const css = readFileSync(new URL('../src/styles/tokens.css', import.meta.url), 'utf8');

describe('design tokens', () => {
  it('tokens.css is generated from the JSON (run `pnpm tokens`)', () => {
    expect(css).toBe(buildTokensCss());
  });

  it('both themes define the same colour roles', () => {
    const { light, dark } = tokens();
    expect(flatten(dark).map(([k]) => k)).toEqual(flatten(light).map(([k]) => k));
  });

  // WCAG 2.2 AA: 4.5:1 for text, 3:1 for focus rings and other non-text marks. The pairs live in
  // src/kit/contrast.ts so a brand kit is held to exactly the same list.
  for (const theme of ['light', 'dark'] as const) {
    const colors = Object.fromEntries(flatten(tokens()[theme])) as Record<string, string>;
    for (const { foreground, background, minimum } of CONTRAST_PAIRS) {
      it(`${theme}: ${foreground} on ${background} reaches ${minimum}:1`, () => {
        const ratio = contrastRatio(
          colors[`--color-${foreground}`]!,
          colors[`--color-${background}`]!,
        );
        expect(ratio).toBeGreaterThanOrEqual(minimum);
      });
    }
  }
});

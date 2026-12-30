import { describe, expect, it } from 'vitest';
import { typedLength } from '../src/Another';
import { lengthOps, lengthWritten } from '../src/lengths';
import type { KitInfo, SourceElement } from '../src/studio';
import { spacesOf } from '../src/tokens';

const space = { type: 'enum', options: [0, 2, 4], token: 'space' };
const kit = {
  tokens: {
    base: {
      space: { 2: { $value: '0.5rem' }, 4: { $value: '16px' } },
      size: { body: { $value: '16px' }, h1: { $value: '38px' } },
    },
    light: {},
    dark: {},
  },
  components: {
    Stack: { props: { gap: space, padding: space, paddingX: space } },
    Heading: { props: { size: { options: ['h1'], token: 'size' } } },
    Button: { props: { size: { options: ['sm'], token: 'control' } } },
  },
} as unknown as KitInfo;
const element = (name: string, more: Partial<SourceElement> = {}) =>
  ({ id: 'a', name, props: {}, style: {}, ...more }) as SourceElement;
const prop = (name: string, value: unknown) => ({ op: 'setProp', id: 'a', name, value });
const style = (style: object) => ({ op: 'setStyle', id: 'a', style });

it('reads a length as people type it', () => {
  expect(['72', '72px', '7,5', ' 12.25 PX '].map((t) => typedLength(t, 1))).toEqual([
    72, 72, 7.5, 12.25,
  ]);
  for (const t of ['', '0', '-3', 'big', '2em', '99999']) expect(typedLength(t, 1)).toBeNull();
  expect(typedLength('0', 0)).toBe(0);
  expect(['1.5', '.9', '0.2', '5', '6'].map((t) => typedLength(t, 0.5, 5))).toEqual([
    1.5,
    0.9,
    null,
    5,
    null,
  ]);
});

it('names spaces by how large they are', () => {
  expect(spacesOf(kit).map((t) => [t.value, t.label, t.detail])).toEqual([
    ['0', 'None', undefined],
    ['var(--space-2)', '8 px', 'Step 2'],
    ['var(--space-4)', '16 px', 'Step 4'],
  ]);
});

describe('a space or a text size', () => {
  it('is a setting of the component when the kit has it, and a style when not', () => {
    const stack = element('Stack', { props: { gap: { value: 2 } } });
    expect(lengthOps(kit, stack, 'gap', 'var(--space-4)')).toEqual([prop('gap', 4)]);
    expect(lengthOps(kit, stack, 'gap', '0')).toEqual([prop('gap', 0)]);
    expect(lengthOps(kit, stack, 'gap', 10)).toEqual([prop('gap', null), style({ gap: 10 })]);
    const styled = element('Stack', { style: { gap: { value: 10 } } });
    expect(lengthOps(kit, styled, 'gap', 'var(--space-4)')).toEqual([
      prop('gap', 4),
      style({ gap: null }),
    ]);
    expect(lengthOps(kit, styled, 'gap', null)).toEqual([style({ gap: null })]);
  });
  it('is a style on what has no such setting', () => {
    expect(lengthOps(kit, element('div'), 'gap', 'var(--space-2)')).toEqual([
      style({ gap: 'var(--space-2)' }),
    ]);
    expect(lengthOps(kit, element('div'), 'padding', '0')).toEqual([style({ padding: 0 })]);
    // A size of a control is not one of its words, and this heading takes no size of body text.
    expect(lengthOps(kit, element('Button'), 'fontSize', 72)).toEqual([style({ fontSize: 72 })]);
    expect(lengthOps(kit, element('Heading'), 'fontSize', 'var(--size-body)')).toEqual([
      style({ fontSize: 'var(--size-body)' }),
    ]);
  });
  it('is for all four sides as a padding in pixels', () => {
    const both = element('Stack', { props: { padding: { value: 2 }, paddingX: { value: 4 } } });
    expect(lengthOps(kit, both, 'padding', 10)).toEqual([
      prop('padding', null),
      prop('paddingX', null),
      style({ padding: 10 }),
    ]);
    // Also when the kit has that many pixels.
    expect(lengthOps(kit, both, 'padding', 'var(--space-4)')).toEqual([
      prop('padding', 4),
      prop('paddingX', null),
    ]);
    const box = element('div', {
      style: { padding: { value: 16 }, paddingInline: { value: 24 }, paddingTop: { value: 2 } },
    });
    expect(lengthOps(kit, box, 'padding', 10)).toEqual([
      style({ padding: 10, paddingInline: null, paddingTop: null }),
    ]);
    // The settings no longer count once a padding is written.
    const written = element('Stack', { style: { padding: { value: 10 } } });
    expect(lengthOps(kit, written, 'paddingInline', 'var(--space-4)')).toEqual([
      style({ paddingInline: 'var(--space-4)' }),
    ]);
  });
  it('leaves a padding that code works out to the code', () => {
    const row = element('Stack', {
      props: { padding: { value: 2 } },
      style: { paddingBlock: { code: 'rowPadding' } },
    });
    expect(lengthOps(kit, row, 'padding', 10)).toEqual([
      prop('padding', null),
      style({ paddingInline: 10 }),
    ]);
  });
  it('is read back from either', () => {
    const read = (e: SourceElement, of: 'gap' | 'fontSize' = 'gap') => lengthWritten(kit, [e], of);
    expect(read(element('Stack', { props: { gap: { value: 4 } } }))).toEqual({
      value: 'var(--space-4)',
    });
    expect(read(element('Stack', { props: { gap: { code: 'n' } } }))).toEqual({ code: 'n' });
    expect(read(element('div', { style: { fontSize: { value: '72px' } } }), 'fontSize')).toEqual({
      value: 72,
    });
    expect(read(element('Stack'))).toBeNull();
  });
});

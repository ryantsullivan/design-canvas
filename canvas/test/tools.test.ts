import { describe, expect, it } from 'vitest';
import { BOARD_TOOLS, DESIGN_TOOLS, fitting } from '../src/tools';

const ids = (room: number, tool: (typeof DESIGN_TOOLS)[number]['id'] = 'select') =>
  fitting(DESIGN_TOOLS, tool, () => false, false, room).map((t) => t.id);

describe('fitting', () => {
  it('shows every tool when there is room', () => {
    expect(ids(800)).toHaveLength(DESIGN_TOOLS.length);
    expect(ids(Infinity)).toHaveLength(DESIGN_TOOLS.length);
  });

  it('leaves out the last ones first', () => {
    const some = ids(390);
    expect(some.length).toBeLessThan(DESIGN_TOOLS.length);
    expect(some).toEqual(DESIGN_TOOLS.slice(0, some.length).map((t) => t.id));
  });

  it('always shows the tool in hand, in no more room', () => {
    expect(ids(390, 'comment').at(-1)).toBe('comment');
    expect(ids(100, 'pen')).toContain('pen');
  });

  it('counts the menus of tools and the button after them', () => {
    const kinds = (id: string) => id === 'shape' || id === 'sticker';
    const fits = (room: number, also: boolean) =>
      fitting(BOARD_TOOLS, 'select', kinds, also, room).length;
    expect(fits(440, false)).toBe(BOARD_TOOLS.length);
    expect(fits(440, true)).toBeLessThan(BOARD_TOOLS.length);
  });
});

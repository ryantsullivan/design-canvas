import { describe, expect, it } from 'vitest';
import { spanOf, tracksOf } from '../frame/grid';

describe('the tracks of a grid', () => {
  const at = (align: string, turned = false) =>
    tracksOf('100px 100px 100px', '10px', align, 40, 440, turned).map((t) => t.from);
  it('begin where the grid puts them', () => {
    expect(at('normal')).toEqual([40, 150, 260]);
    expect(at('center')).toEqual([100, 210, 320]);
    expect(at('end')).toEqual([160, 270, 380]);
    expect(at('space-between')).toEqual([40, 210, 380]);
    expect(at('space-around')).toEqual([60, 210, 360]);
    expect(at('space-evenly')).toEqual([70, 210, 350]);
    expect(at('normal', true)).toEqual([380, 270, 160]);
  });
  it('have no size in a subgrid', () => {
    expect(tracksOf('subgrid [a] [b]', '10px', 'normal', 0, 440)).toEqual([]);
  });
});

describe('how many tracks something takes', () => {
  it('goes by its lines', () => {
    const all = () => 3;
    expect(spanOf('auto', 'auto', all)).toBe(1);
    expect(spanOf('span 2', 'auto', all)).toBe(2);
    expect(spanOf('1', '3', all)).toBe(2);
    expect(spanOf('1', '-1', all)).toBe(3);
    expect(spanOf('side', 'side', all)).toBeNull();
  });
});

import { describe, expect, it } from 'vitest';
import { placeMenu, placeToolbar, type Box } from '../src/components/placement';

const box = (left: number, top: number, width: number, height: number): Box => ({
  left,
  top,
  right: left + width,
  bottom: top + height,
});
const view = box(0, 0, 1000, 600);
const size = { width: 200, height: 40 };

describe('where a toolbar stands', () => {
  it('is above the selection, in the middle', () => {
    expect(placeToolbar({ over: [box(300, 200, 400, 100)], view, size })).toEqual({
      left: 400,
      top: 146,
    });
  });

  it('is above all of several', () => {
    const over = [box(100, 200, 100, 50), box(500, 300, 100, 50)];
    expect(placeToolbar({ over, view, size })).toEqual({ left: 250, top: 146 });
  });

  it('goes to an end of the selection rather than cover words', () => {
    const over = [box(100, 200, 800, 300)];
    const title = box(100, 130, 500, 40);
    expect(placeToolbar({ over, view, size, avoid: [title] })).toEqual({ left: 700, top: 146 });
    const right = box(400, 130, 500, 40);
    expect(placeToolbar({ over, view, size, avoid: [right] })).toEqual({ left: 100, top: 146 });
  });

  it('goes below when words fill the line above', () => {
    const over = [box(100, 200, 800, 300)];
    const avoid = [box(100, 130, 800, 40)];
    expect(placeToolbar({ over, view, size, avoid })).toEqual({ left: 400, top: 514 });
  });

  it('keeps out from under a button in a corner', () => {
    const over = [box(700, 200, 290, 300)];
    const avoid = [box(300, 130, 700, 40)];
    const covers = [box(850, 520, 140, 36)];
    expect(placeToolbar({ over, view, size, avoid, covers })).toEqual({ left: 642, top: 514 });
    // Rather over words than under the button.
    expect(placeToolbar({ over, view, size, avoid: [view], covers })).toEqual({
      left: 745,
      top: 146,
    });
  });

  it('stays at the selection when the button in the corner is not in the way', () => {
    const over = [box(100, 200, 200, 100)];
    const avoid = [box(90, 130, 300, 40)];
    const covers = [box(850, 520, 140, 36)];
    expect(placeToolbar({ over, view, size, avoid, covers })).toEqual({ left: 100, top: 314 });
  });

  it('stays above when every place covers something', () => {
    const over = [box(100, 200, 800, 300)];
    expect(placeToolbar({ over, view, size, avoid: [view] })).toEqual({ left: 400, top: 146 });
  });

  it('covers as little as it can when every place covers something', () => {
    const over = [box(100, 200, 800, 300)];
    const avoid = [box(100, 0, 800, 170), box(100, 540, 800, 60)];
    expect(placeToolbar({ over, view, size, avoid })).toEqual({ left: 400, top: 514 });
  });

  it('goes beside the selection, or past what is in the way, rather than cover it', () => {
    const over = [box(400, 200, 200, 100)];
    const avoid = [box(300, 130, 400, 60), box(300, 310, 400, 60)];
    expect(placeToolbar({ over, view, size, avoid })).toEqual({ left: 614, top: 230 });
    const wide = [box(100, 200, 800, 100)];
    const lines = [box(100, 130, 800, 60), box(100, 310, 800, 60)];
    expect(placeToolbar({ over: wide, view, size, avoid: lines })).toEqual({ left: 400, top: 84 });
  });

  it('goes below without room above, and to the top of the view without room there', () => {
    expect(placeToolbar({ over: [box(300, 20, 400, 100)], view, size })?.top).toBe(134);
    expect(placeToolbar({ over: [box(300, -50, 400, 700)], view, size })?.top).toBe(8);
  });

  it('comes closer above when it would cover something below', () => {
    const over = [box(100, 56, 800, 40)];
    expect(placeToolbar({ over, view, size })?.top).toBe(110);
    expect(placeToolbar({ over, view, size, avoid: [box(0, 110, 1000, 300)] })?.top).toBe(10);
  });

  it('never leaves the view', () => {
    expect(placeToolbar({ over: [box(0, 200, 40, 40)], view, size })?.left).toBe(8);
    expect(placeToolbar({ over: [box(980, 200, 40, 40)], view, size })?.left).toBe(792);
  });

  it('hides while the selection is out of sight, or there is none', () => {
    expect(placeToolbar({ over: [box(300, -200, 100, 100)], view, size })).toBeNull();
    expect(placeToolbar({ over: [], view, size })).toBeNull();
  });

  it('stands above the whole content in a narrow view', () => {
    const narrow = box(0, 0, 500, 900);
    const over = [box(50, 400, 400, 100)];
    const content = box(20, 300, 460, 260);
    expect(placeToolbar({ over, view: narrow, size, content })?.top).toBe(246);
    expect(placeToolbar({ over, view, size, content })?.top).toBe(346);
  });
});

describe('a menu that keeps off what it is about', () => {
  const view = { width: 1440, height: 900 };
  const size = { width: 320, height: 340 };
  const place = (button: Box, keep: Box, on = view) => placeMenu(button, keep, size, on);

  it('opens under its button when nothing is there, and over it when that is free', () => {
    expect(place(box(600, 500, 32, 32), box(500, 400, 300, 40))).toEqual({
      side: 'bottom',
      sideOffset: 6,
    });
    expect(place(box(600, 400, 32, 32), box(500, 450, 300, 40))).toEqual({
      side: 'top',
      sideOffset: 6,
    });
  });
  it('goes past it on the nearest side when there is no room over it', () => {
    expect(place(box(600, 70, 32, 32), box(500, 120, 300, 40))).toEqual({
      side: 'bottom',
      sideOffset: 64,
    });
    // Something high has no room under it, and most beside it on the left.
    expect(place(box(1000, 70, 32, 32), box(900, 120, 400, 700))).toEqual({
      side: 'left',
      sideOffset: 106,
    });
  });
  it('stays under its button when that is near, also with less of a way to a side', () => {
    expect(place(box(520, 70, 32, 32), box(500, 120, 300, 40))?.side).toBe('bottom');
    expect(place(box(520, 70, 32, 32), box(500, 120, 300, 300))?.side).toBe('left');
  });
  it('goes to the side that is away from it, and past it whichever way is nearer', () => {
    const high = { width: 320, height: 500 };
    expect(placeMenu(box(1000, 440, 32, 32), box(500, 440, 300, 40), high, view)).toEqual({
      side: 'right',
      sideOffset: 6,
    });
    expect(place(box(520, 70, 32, 32), box(150, 120, 850, 90))?.side).toBe('bottom');
  });
  it('has its usual place when it fits nowhere', () => {
    expect(place(box(600, 70, 32, 32), box(0, 120, 1440, 780))).toBeNull();
  });
});

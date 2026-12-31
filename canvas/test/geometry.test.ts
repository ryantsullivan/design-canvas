import { describe, expect, it } from 'vitest';
import {
  aligned,
  clearOf,
  distances,
  distributed,
  dropIndex,
  makeRoom,
  resized,
  settleMove,
  settleResize,
  type Box,
} from '../src/geometry';

const box = (x: number, y: number, w: number, h: number): Box => ({ x, y, w, h });
const how = { reach: 6, step: 4, origin: { x: 0, y: 0 } };
const page = box(0, 0, 640, 480);

describe('settling a move', () => {
  it('lines up with a neighbour’s edge and shows the line', () => {
    const { delta, guides } = settleMove(
      box(200, 248, 120, 80),
      { x: 3, y: -10 },
      { others: [box(48, 240, 120, 120)], within: page },
      how,
    );
    expect(delta.y).toBe(-8);
    expect(guides).toContainEqual({
      kind: 'line',
      axis: 'y',
      at: 240,
      size: 0,
      from: 48,
      to: 320 + delta.x,
    });
  });

  it('shows one line for something flat, whose top, middle and bottom are at one place', () => {
    const { guides } = settleMove(
      box(200, 300, 120, 0),
      { x: 3, y: 57 },
      { others: [box(48, 240, 120, 120), box(400, 300, 120, 120)], within: page },
      how,
    );
    const down = guides.filter((g) => g.axis === 'y' && g.kind === 'line');
    expect(down.map((g) => g.at)).toEqual([360]);
  });

  it('stays on its axis when it is held to one', () => {
    const { delta } = settleMove(
      box(200, 240, 120, 80),
      { x: 43, y: 0 },
      { others: [box(400, 243, 60, 60)], within: page },
      how,
    );
    expect(delta.y).toBe(0);
  });

  it('finds the centre of what it sits in', () => {
    const { delta } = settleMove(
      box(0, 0, 100, 100),
      { x: 268, y: 100 },
      { others: [], within: page },
      how,
    );
    expect(delta.x).toBe(270);
  });

  it('makes gaps equal', () => {
    const others = [box(0, 0, 50, 50), box(200, 0, 50, 50)];
    const { delta, guides } = settleMove(box(90, 110, 50, 50), { x: 12, y: -87 }, { others }, how);
    expect(90 + delta.x).toBe(100);
    expect(guides.filter((g) => g.kind === 'gap').map((g) => g.size)).toEqual([50, 50]);
  });

  it('falls on the step when nothing is near, and stays put on an axis it does not move along', () => {
    const { delta, guides } = settleMove(
      box(11, 300.5, 10, 10),
      { x: 50, y: 0 },
      { others: [] },
      how,
    );
    expect(delta).toEqual({ x: 49, y: 0 });
    expect(guides).toEqual([]);
  });
});

describe('resizing', () => {
  it('keeps the far side, a least size and the shape', () => {
    expect(resized(box(10, 10, 100, 50), { x: 20, y: 0 }, { left: true })).toEqual(
      box(30, 10, 80, 50),
    );
    expect(resized(box(10, 10, 100, 50), { x: 200, y: 0 }, { left: true }).w).toBe(4);
    expect(
      resized(box(0, 0, 100, 50), { x: 100, y: 3 }, { right: true, bottom: true }, true),
    ).toEqual(box(0, 0, 200, 100));
  });
  it('settles the side that moves', () => {
    const out = settleResize(
      box(0, 0, 100, 50),
      { x: 47, y: 9 },
      { right: true },
      { others: [box(150, 0, 9, 9)] },
      how,
    );
    expect(out.delta).toEqual({ x: 50, y: 0 });
    expect(out.guides).toHaveLength(1);
  });
});

describe('arranging', () => {
  it('aligns and distributes', () => {
    const boxes = [box(0, 0, 10, 10), box(30, 5, 10, 20), box(100, 0, 10, 10)];
    expect(aligned(boxes, 'bottom', box(0, 0, 110, 25)).map((d) => d.y)).toEqual([15, 0, 15]);
    expect(distributed(boxes, 'x').map((d) => d.x)).toEqual([0, 20, 0]);
  });
  it('measures to a neighbour and to what it sits in', () => {
    expect(distances(box(0, 0, 10, 10), box(30, 0, 10, 10))).toEqual([
      { axis: 'x', from: 10, to: 30, at: 5 },
    ]);
    expect(distances(box(10, 20, 10, 10), box(0, 0, 100, 100)).map((d) => d.to - d.from)).toEqual([
      10, 80, 20, 70,
    ]);
  });
  it('finds the place for a drop', () => {
    const row = [box(0, 0, 10, 10), box(20, 0, 10, 10), box(0, 20, 10, 10)];
    expect(dropIndex(row.slice(0, 2), { x: 12, y: 0 }, 'row')).toBe(1);
    expect(dropIndex(row, { x: 28, y: 5 }, 'grid')).toBe(2);
    expect(dropIndex(row, { x: 28, y: 50 }, 'column')).toBe(3);
  });
});

describe('a card about something', () => {
  const room = { w: 1000, h: 800 };
  const usual = box(400, 700, 200, 80);
  const around = box(400, 0, 200, 900);
  it('is where it always is while it hides nothing', () => {
    expect(clearOf(usual, [box(420, 100, 50, 50)], around, room)).toBe(usual);
  });
  it('goes beside, or else over, what it would hide', () => {
    const mark = box(420, 720, 160, 40);
    expect(clearOf(usual, [mark], around, room)).toEqual(box(608, 720, 200, 80));
    const wide = box(0, 0, 1000, 900);
    expect(clearOf(usual, [mark], wide, room)).toEqual(box(400, 632, 200, 80));
  });
  it('is never on the bar at the top, and goes under it only where nothing better is free', () => {
    const bar = box(500, 12, 320, 40);
    const at = box(400, 0, 200, 80);
    // Under the bar it would hide its mark, so it goes to the side that is free.
    expect(clearOf(at, [box(420, 100, 50, 50)], around, room, bar)).toEqual(box(608, 100, 200, 80));
    expect(clearOf(at, [box(0, 0, 1000, 900)], around, room, bar)).toEqual(box(400, 60, 200, 80));
  });
  it('keeps off other words where it can, and stays where it is when it cannot', () => {
    const mark = box(420, 100, 50, 50);
    const words = box(420, 720, 100, 40);
    expect(clearOf(usual, [mark], around, room, undefined, [words])).toEqual(
      box(608, 100, 200, 80),
    );
    const all = [box(0, 0, 1000, 800)];
    expect(clearOf(usual, [mark], around, room, undefined, all)).toBe(usual);
  });
  it('stays when there is no room anywhere', () => {
    expect(clearOf(usual, [box(0, 0, 1000, 900)], box(0, 0, 1000, 900), room)).toBe(usual);
  });
});

describe('room for what gets higher', () => {
  it('moves what is below it, and what is below that, by as much', () => {
    const others = [box(0, 920, 1280, 800), box(100, 1900, 200, 100), box(1400, 920, 1280, 800)];
    const grown = [{ box: box(0, 0, 1280, 800), height: 1153 }];
    expect(makeRoom(grown, others)).toEqual([0, 353, 353, 0]);
  });
  it('moves nothing that is far enough away, and what is nearer only as far as it needs', () => {
    const grown = [{ box: box(0, 0, 400, 300), height: 400 }];
    expect(makeRoom(grown, [box(0, 700, 400, 300)])).toEqual([0, 0]);
    expect(makeRoom(grown, [box(0, 480, 400, 300)])).toEqual([0, 40]);
    // What lies on it already goes nowhere.
    expect(makeRoom(grown, [box(0, 200, 400, 300)])).toEqual([0, 0]);
  });
  it('makes room for several at once', () => {
    const [one, two] = [box(0, 0, 400, 300), box(0, 420, 400, 300)];
    const grown = [
      { box: two, height: 350 },
      { box: one, height: 400 },
    ];
    expect(makeRoom(grown, [box(0, 840, 400, 300)])).toEqual([100, 0, 150]);
  });
});

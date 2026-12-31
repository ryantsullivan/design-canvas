// Where the card of a suggestion goes when little of its artboard is free.
import { expect, it } from 'vitest';
import { meets, type Box } from '../src/geometry';
import { cardAt } from '../src/Suggestions';

/** As `COUNTS` in Suggestions.tsx has them. */
const [SEEN, WANTED] = [7, 8];
const room = { w: 860, h: 680 };

it('covers a chart before it covers a word that the suggestion changes', () => {
  const title: Box = { x: 60, y: 40, w: 90, h: 18 };
  const label: Box = { x: 500, y: 90, w: 60, h: 14 };
  const seen = [
    { box: { x: 40, y: 150, w: 800, h: 230 }, counts: SEEN },
    { box: { x: 40, y: 390, w: 800, h: 260 }, counts: SEEN },
  ];
  const keep = [title, label].map((box) => ({ box, counts: WANTED }));
  // More of it is over the window each time, as when somebody scrolls.
  for (let up = 0; up < 2400; up += 50) {
    const at = { x: -100, y: 10 - up, w: 1200, h: 2600 };
    const card = cardAt(at, room, true, 120, [...keep, ...seen])!;
    expect([title, label].filter((b) => meets(b, card))).toEqual([]);
    expect(card.y).toBeGreaterThanOrEqual(8);
  }
});

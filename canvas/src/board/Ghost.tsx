// What a press would put down, faintly, where the pointer is. It has a sheet of its own, so that a large
// board is not drawn again each time the pointer moves.
import { useLayoutEffect, useRef } from 'react';
import type { Size, View } from '../view';
import { hasFill, type Look } from './colors';
import type { BoardEditor } from './editor';
import type { Item } from './items';
import { paint } from './paint';
import type { Mark } from './review';

const NONE: readonly string[] = [];
const PLAIN = { marks: new Map<string, Mark>(), picked: NONE, hovered: NONE };

export function Ghost({
  editor,
  item,
  view,
  room,
  look,
}: {
  editor: BoardEditor;
  item: Item;
  view: View;
  room: Size;
  look: Look;
}) {
  const sheet = useRef<HTMLCanvasElement>(null);
  const ratio = devicePixelRatio;
  useLayoutEffect(() => {
    const pen = sheet.current?.getContext('2d');
    if (!pen) return;
    // What a text will look like can only be seen by its words.
    const shown = item.type === 'text' ? { ...item, text: 'Write something' } : item;
    const under = item.type === 'text' ? editor.getState().order.filter(hasFill) : [];
    const scene = { media: editor.media, pictures: 0, order: [shown], boxes: null, extra: [] };
    const how = { view, moving: false, size: room, ratio, look, lines: editor.lines };
    paint(pen, { ...scene, ...how, writing: null, ...PLAIN, bare: true, under });
  });
  return (
    <canvas
      ref={sheet}
      className="dz-sheet dz-ghost"
      data-kind={item.type}
      width={Math.round(room.w * ratio)}
      height={Math.round(room.h * ratio)}
      aria-hidden="true"
    />
  );
}

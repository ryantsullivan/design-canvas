// Shapes and stickers to choose from in a menu, as pictures in rows with their names.
import type { KeyboardEvent, ReactNode } from 'react';
import { DropdownMenu } from 'radix-ui';
import type { Shape } from './items';
import { outline } from './shapes';
import { STICKERS } from './stickers';

export const SHAPES: { id: Shape; label: string }[] = [
  { id: 'rectangle', label: 'Rectangle' },
  { id: 'rounded', label: 'Rounded' },
  { id: 'ellipse', label: 'Ellipse' },
  { id: 'diamond', label: 'Diamond' },
  { id: 'triangle', label: 'Triangle' },
  { id: 'parallelogram', label: 'Parallelogram' },
  { id: 'hexagon', label: 'Hexagon' },
  { id: 'cylinder', label: 'Cylinder' },
];

const [W, H] = [32, 22];

/** A small picture of a shape, by the outline it has on the board. */
function ShapePicture({ shape }: { shape: Shape }) {
  const box = { x: 1, y: 1, w: W - 2, h: H - 2 };
  const corners = () =>
    outline({ id: '', type: 'shape', shape }, box)
      .map((p) => `${p.x},${p.y}`)
      .join(' ');
  return (
    <svg width={W} height={H} viewBox={`0 0 ${W} ${H}`} aria-hidden="true">
      {shape === 'rounded' ? (
        <rect x="1" y="1" width={box.w} height={box.h} rx="7" />
      ) : shape === 'cylinder' ? (
        <path d="M6 5v12c0 2 4.5 4 10 4s10-2 10-4V5M6 5c0 2 4.5 4 10 4s10-2 10-4-4.5-4-10-4S6 3 6 5" />
      ) : (
        <polygon points={corners()} />
      )}
    </svg>
  );
}

/** What the menu has after or before some tiles. */
function beside(tiles: HTMLElement, by: number): HTMLElement | undefined {
  const items = tiles
    .closest('[role="menu"]')!
    .querySelectorAll<HTMLElement>('[role^="menuitem"]:not([data-disabled])');
  const side = by > 0 ? Node.DOCUMENT_POSITION_FOLLOWING : Node.DOCUMENT_POSITION_PRECEDING;
  const there = [...items].filter(
    (item) => !tiles.contains(item) && tiles.compareDocumentPosition(item) & side,
  );
  return there.at(by > 0 ? 0 : -1);
}

function Tiles({
  value,
  across,
  onValue,
  tiles,
}: {
  value: string;
  /** How many there are in a row. */
  across: number;
  onValue: (value: string) => void;
  tiles: { id: string; label: string; picture: ReactNode }[];
}) {
  /** The arrow keys go the way they point. At an edge, the menu does what it does with them. */
  const keys = (e: KeyboardEvent<HTMLDivElement>) => {
    const all = [...e.currentTarget.querySelectorAll<HTMLElement>('[role="menuitemradio"]')];
    const at = all.indexOf(document.activeElement as HTMLElement);
    if (at < 0) return;
    const by = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -across, ArrowDown: across }[e.key];
    if (!by) return;
    if (e.key === 'ArrowLeft' && at % across === 0) return;
    e.preventDefault();
    e.stopPropagation();
    if (e.key === 'ArrowRight' && at % across === across - 1) return;
    const to = all[at + by] ?? beside(e.currentTarget, by);
    to?.focus();
  };
  return (
    <DropdownMenu.RadioGroup
      className="dz-tiles"
      style={{ gridTemplateColumns: `repeat(${across}, 1fr)` }}
      value={value}
      onValueChange={onValue}
      onKeyDownCapture={keys}
    >
      {tiles.map(({ id, label, picture }) => (
        <DropdownMenu.RadioItem key={id} value={id} className="dz-tile">
          <span className="dz-tile-picture">{picture}</span>
          {label}
        </DropdownMenu.RadioItem>
      ))}
    </DropdownMenu.RadioGroup>
  );
}

export function ShapeTiles({ value, onShape }: { value: string; onShape: (shape: Shape) => void }) {
  return (
    <Tiles
      value={value}
      across={4}
      onValue={(shape) => onShape(shape as Shape)}
      tiles={SHAPES.map(({ id, label }) => ({ id, label, picture: <ShapePicture shape={id} /> }))}
    />
  );
}

export function StickerTiles({
  value,
  onSticker,
}: {
  value: string;
  onSticker: (sticker: string) => void;
}) {
  return (
    <Tiles
      value={value}
      across={5}
      onValue={onSticker}
      tiles={STICKERS.map(({ name, label, shapes }) => ({
        id: name,
        label,
        // The shapes are in the plugin itself.
        picture: (
          <svg
            className="dz-sticker"
            viewBox="0 0 24 24"
            aria-hidden="true"
            dangerouslySetInnerHTML={{ __html: shapes }}
          />
        ),
      }))}
    />
  );
}

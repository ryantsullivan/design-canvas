// What an empty board can start with. They are the engine's own templates, the ones Claude uses too.
import brainstorm from '../../../crates/design-canvas/templates/brainstorm.jsonl?raw';
import journey from '../../../crates/design-canvas/templates/journey-map.jsonl?raw';
import priorities from '../../../crates/design-canvas/templates/priorities.jsonl?raw';
import retro from '../../../crates/design-canvas/templates/retro.jsonl?raw';
import roadmap from '../../../crates/design-canvas/templates/roadmap.jsonl?raw';
import type { Empty } from '../first';
import { Start, StartWith } from '../Start';
import { LIGHT, usual } from './colors';
import { aroundAll, type BoardEditor } from './editor';
import { boxOf, inOrder, readItem, type Item } from './items';

/** The items in a template's file, whose first line is about the board itself. */
export const itemsIn = (file: string): Item[] =>
  file
    .split('\n')
    .slice(1)
    .flatMap((line) => (line.trim() ? (readItem(line) ?? []) : []));

export const TEMPLATES = [
  { name: 'Brainstorm', detail: 'Many ideas, then the best', file: brainstorm },
  { name: 'Retro', detail: 'What went well, and what next', file: retro },
  { name: 'Roadmap', detail: 'Now, next and later', file: roadmap },
  { name: 'Journey map', detail: 'What people do and feel', file: journey },
  { name: 'Priorities', detail: 'Value against effort', file: priorities },
].map(({ file, ...rest }) => ({ ...rest, items: itemsIn(file) }));

/** A template drawn small: its colours and places, with a line where words are. */
function Small({ items }: { items: Item[] }) {
  const around = aroundAll(items);
  if (!around) return null;
  const { x, y, w, h } = around;
  return (
    <svg viewBox={`${x - 8} ${y - 8} ${w + 16} ${h + 16}`}>
      {inOrder(new Map(items.map((i) => [i.id, i]))).map((item) => {
        const { type, text = '' } = item;
        const box = boxOf(item);
        const color = item.color ?? usual(type);
        const place = { x: box.x, y: box.y, width: box.w, height: box.h, rx: 12 };
        if (type === 'section') {
          const style = { fill: LIGHT[color].wash, stroke: LIGHT[color].edge };
          return <rect key={item.id} {...place} style={style} strokeWidth={6} />;
        }
        if (type === 'text') {
          const line = { ...place, width: Math.min(box.w, text.length * 9), height: 14, rx: 7 };
          return <rect key={item.id} {...line} style={{ fill: LIGHT[color].edge }} opacity={0.5} />;
        }
        if (type !== 'note' && type !== 'shape') return null;
        return <rect key={item.id} {...place} style={{ fill: LIGHT[color].fill }} />;
      })}
    </svg>
  );
}

export function StartBoard({
  editor,
  of,
  onAsked,
  onClose,
}: {
  editor: BoardEditor;
  of: Empty;
  onAsked: () => Promise<void>;
  onClose: () => void;
}) {
  return (
    <Start
      title="Nothing is on this board yet."
      of={of}
      example="how a new customer gets started, from signing up to the first order"
      disabled={!editor.editable}
      byHand="Or begin by hand: double-click to write a note, pick a tool below, or take a template."
      onAsked={onAsked}
      onClose={onClose}
    >
      <div className="dz-start-choices">
        {TEMPLATES.map(({ name, detail, items }) => (
          <StartWith
            key={name}
            look={<Small items={items} />}
            name={name}
            detail={detail}
            disabled={!editor.editable}
            onStart={() => editor.start(items, name)}
          />
        ))}
      </div>
    </Start>
  );
}

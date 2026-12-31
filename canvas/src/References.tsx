// What a design is drawn from, as cards on the canvas and in the properties panel, with what each
// artboard took from it.
import { type PointerEvent, type ReactNode } from 'react';
import { Button, IconButton } from '@canvas/design';
import { boxOf, drawnFrom, type Artboard, type Reference } from './design';
import type { Editor, State } from './editor';
import { Section } from './Fields';
import { download } from './files';
import type { Box } from './geometry';
import { ArrowDownToLine, FileSpreadsheet, FileText, Image, Presentation, Trash2 } from './icons';
import { fileUrl } from './studio';
import { toScreen } from './view';

type Props = { editor: Editor; state: State };

const KINDS: Record<string, { says: string; Icon: typeof FileText; parts?: string }> = {
  picture: { says: 'Picture', Icon: Image },
  pdf: { says: 'PDF', Icon: FileText, parts: 'page' },
  document: { says: 'Word document', Icon: FileText },
  slides: { says: 'Slides', Icon: Presentation, parts: 'slide' },
  sheet: { says: 'Spreadsheet', Icon: FileSpreadsheet, parts: 'sheet' },
  text: { says: 'Text', Icon: FileText },
};
const kindOf = (r: Reference) => KINDS[r.kind] ?? { says: 'File', Icon: FileText };

/** What a reference is, such as "PDF, 12 pages". */
function saysOf(r: Reference): string {
  const { says, parts } = kindOf(r);
  return parts && r.parts ? `${says}, ${r.parts} ${parts}${r.parts === 1 ? '' : 's'}` : says;
}

/** How many artboards are drawn from a reference, in words. */
function usedBy({ design }: State, r: Reference): string {
  const count = new Set(drawnFrom(design, r.id).map(({ artboard }) => artboard.id)).size;
  if (count === 0) return 'not used yet';
  return `used in ${count} ${count === 1 ? 'artboard' : 'artboards'}`;
}

/** What a card goes by among everything that is dragged, where an artboard goes by its id. */
export const cardOf = (id: string) => `reference ${id}`;

/** The cards, under the artboards. `boxes` has where the ones are that are being dragged. */
export function References({
  editor,
  state,
  boxes,
  onPress,
}: Props & {
  boxes: Record<string, Box>;
  onPress: (e: PointerEvent<HTMLElement>, reference: Reference) => void;
}) {
  const { design, view, references } = state;
  return design.references.map((r) => {
    const { x, y } = toScreen(view, boxes[cardOf(r.id)] ?? boxOf(r));
    const { Icon } = kindOf(r);
    const on = references.includes(r.id);
    return (
      <button
        key={r.id}
        type="button"
        className="dz-reference"
        data-reference={r.id}
        data-kind={r.kind}
        data-on={on || undefined}
        aria-pressed={on}
        aria-label={`Reference ${r.name} ${saysOf(r)}, ${usedBy(state, r)}`}
        style={{
          width: r.width,
          height: r.height,
          transform: `translate(${x}px, ${y}px) scale(${view.zoom})`,
        }}
        onPointerDown={(e) => onPress(e, r)}
        onFocus={(e) => {
          if (!e.currentTarget.matches(':focus-visible')) return;
          if (editor.getState().references.includes(r.id)) return;
          editor.selectReferences([r.id]);
          editor.reveal();
        }}
      >
        {r.kind === 'picture' ? (
          <img src={fileUrl(editor.path, r.file)} alt="" draggable={false} />
        ) : (
          <>
            <Icon size={20} aria-hidden="true" />
            {/* The space keeps the two apart for a screen reader. */}
            <span className="dz-reference-name">{r.name}</span>{' '}
            <span className="dz-reference-kind">{saysOf(r)}</span>
          </>
        )}
      </button>
    );
  });
}

/** One thing taken from a reference, with a button to what is at its other end. */
function Taken({
  name,
  at,
  used,
  onGo,
}: {
  name: ReactNode;
  at?: string;
  used?: string;
  onGo: () => void;
}) {
  return (
    <li>
      <button type="button" className="dz-taken" onClick={onGo}>
        <b>{name}</b>
        {at && <span className="dz-quiet">{at}</span>}
        {used && <span>{used}</span>}
      </button>
    </li>
  );
}

/** What an artboard is drawn from. */
export function DrawnFrom({ editor, state, artboard }: Props & { artboard: Artboard }) {
  const { references } = state.design;
  const cites = (artboard.cites ?? []).flatMap((cite) => {
    const reference = references.find((r) => r.id === cite.reference);
    return reference ? [{ cite, reference }] : [];
  });
  if (cites.length === 0) return null;
  return (
    <Section title="Drawn from">
      <ul className="dz-takens">
        {cites.map(({ cite, reference: r }, i) => (
          <Taken
            key={i}
            name={r.name}
            at={cite.at}
            used={cite.used}
            onGo={() => {
              editor.selectReferences([r.id]);
              editor.reveal();
            }}
          />
        ))}
      </ul>
    </Section>
  );
}

/** The properties of the picked references. */
export function ReferenceProperties({ editor, state }: Props) {
  const picked = state.design.references.filter((r) => state.references.includes(r.id));
  const [r, ...more] = picked;
  if (!r) return null;
  if (more.length > 0)
    return (
      <>
        <h2>{picked.length} references</h2>
        <p className="dz-quiet">Select one of them to see what was drawn from it.</p>
      </>
    );
  const uses = drawnFrom(state.design, r.id);
  return (
    <>
      <h2>{r.name}</h2>
      <Section title="Reference">
        <p className="dz-quiet">{saysOf(r)}</p>
        {editor.incoming.pictures([r.id]) && (
          <Button
            size="sm"
            className="dz-reference-put"
            disabled={!editor.editable || state.design.artboards.length === 0}
            onClick={() => void editor.incoming.putReferences([r.id])}
          >
            Put on an artboard
          </Button>
        )}
        <div className="dz-reference-does">
          <Button
            variant="secondary"
            size="sm"
            onClick={() => download(fileUrl(editor.path, r.file), r.name)}
          >
            <ArrowDownToLine size={14} aria-hidden="true" />
            Download
          </Button>
          <IconButton
            size="sm"
            label="Delete the reference"
            shortcut="Delete"
            disabled={!editor.editable}
            onClick={editor.remove}
          >
            <Trash2 size={14} aria-hidden="true" />
          </IconButton>
        </div>
      </Section>
      <Section title="Used in">
        {uses.length === 0 ? (
          <p className="dz-quiet">
            No artboard is drawn from this yet. Ask the AI to use it, and it says here what it took.
          </p>
        ) : (
          <ul className="dz-takens">
            {uses.map(({ artboard, cite }, i) => (
              <Taken
                key={i}
                name={artboard.name}
                at={cite.at}
                used={cite.used}
                onGo={() => {
                  editor.select({ artboards: [artboard.id], keys: [] });
                  editor.reveal();
                }}
              />
            ))}
          </ul>
        )}
      </Section>
    </>
  );
}

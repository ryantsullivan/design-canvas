// The dialog that makes files of the board, or something else of it in the project.
import { useState } from 'react';
import { shownTheme } from '@canvas/design';
import { Elsewhere, useLacks } from '../elsewhere';
import { Check, ExportForm, ExportShell, Option, Sharpness, useExport } from '../Export';
import { httpStudio } from '../studio';
import type { BoardEditor, State } from './editor';
import { inOrder, joinedBy, movedWith } from './items';

type Format = 'png' | 'svg' | 'pdf' | 'doc' | 'deck' | 'design';

const kinds = (wireframes: string, lacks: (format: string) => string | undefined) =>
  (
    [
      { format: 'png', name: 'PNG', says: 'A picture' },
      { format: 'svg', name: 'SVG', says: 'A drawing, sharp at any size' },
      { format: 'pdf', name: 'PDF', says: 'One sharp page, with text to search' },
      { format: 'doc', name: 'Doc', says: 'A document with a heading for each section' },
      { format: 'deck', name: 'Deck', says: 'Slides for each section' },
      { format: 'design', name: 'Wireframes', says: wireframes },
    ] satisfies { format: Format; name: string; says: string }[]
  ).map((kind) => ({ ...kind, cannot: lacks(kind.format) }));
const isPicture = (format: Format) => ['png', 'svg', 'pdf'].includes(format);

/** The page with a design on it, as this page is reached. */
function linkTo(design: string): string {
  const link = new URL(location.href);
  link.searchParams.set('doc', `design:${design}`);
  return link.href;
}

export function BoardExport({
  editor,
  state,
  open,
  onOpenChange,
}: {
  editor: BoardEditor;
  state: State;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  return (
    <ExportShell title="Export the board" open={open} onOpenChange={onOpenChange}>
      <Form editor={editor} state={state} />
    </ExportShell>
  );
}

function Form({ editor, state }: { editor: BoardEditor; state: State }) {
  const [studio] = useState(() => httpStudio(editor.path));
  const sections = inOrder(state.items).filter((item) => item.type === 'section');
  const picked = state.selection.length === 1 ? state.selection[0]! : '';
  const [format, setFormat] = useState<Format>('png');
  const [section, setSection] = useState(sections.some((s) => s.id === picked) ? picked : '');
  const [scale, setScale] = useState(2);
  const [dark, setDark] = useState(() => shownTheme() === 'dark');
  // One that was removed meanwhile cannot be asked for.
  const there = sections.some((s) => s.id === section) ? section : '';
  // A suggestion that adds an item is in the section that the item would be in.
  const all = new Map(state.items);
  for (const { item, before, after } of state.suggestions)
    if (!before && after) all.set(item, after);
  const shown = there ? movedWith(all, [there]) : null;
  const arrows = [...all.values()].filter((item) => joinedBy(all, item, shown));
  const wireframes = arrows.some((arrow) => arrow.heads !== 'none')
    ? 'A linked screen for each step or section'
    : `A screen for each ${arrows.length > 0 ? 'step' : 'section'}`;
  const waiting = state.suggestions.filter((s) => !shown || shown.has(s.item)).length;
  const lacks = useLacks();
  const making = useExport(
    studio,
    () => editor.saved(),
    () => ({
      format,
      ...(there ? { section: there } : {}),
      ...(isPicture(format) ? { theme: dark ? 'dark' : 'light' } : {}),
      ...(format === 'png' ? { scale } : {}),
    }),
  );
  const chose = <T,>(set: (to: T) => void) => {
    return (to: T) => {
      set(to);
      making.forget();
    };
  };
  return (
    <ExportForm
      studio={studio}
      making={making}
      stopped={state.connection === 'offline'}
      kinds={kinds(wireframes, lacks)}
      suggestions={waiting}
      format={format}
      onFormat={chose(setFormat)}
      says={({ doc, deck, design }) =>
        design ? (
          <>
            The wireframes are in {design}. <a href={linkTo(design)}>Open them</a>
          </>
        ) : (
          <Elsewhere kind={doc ? 'doc' : 'deck'} path={(doc ?? deck)!} />
        )
      }
    >
      {sections.length > 0 && (
        <Option
          label="Part"
          value={there}
          options={[
            { value: '', label: 'The whole board' },
            ...sections.map(({ id, text }) => ({
              value: id,
              label: text?.trim() || 'Untitled section',
            })),
          ]}
          onChange={chose(setSection)}
        />
      )}
      {isPicture(format) && <Check label="In dark" on={dark} set={chose(setDark)} />}
      {format === 'png' && (
        <Sharpness scale={scale} set={chose(setScale)} as="As large as on the board" />
      )}
    </ExportForm>
  );
}

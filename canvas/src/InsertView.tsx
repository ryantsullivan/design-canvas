// The Insert button and what it opens: every component of the kit as a picture, and pictures from the
// person's computer. A press puts one on the artboard, and dragging puts it where it is let go.
import {
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  type KeyboardEvent,
} from 'react';
import { Popover } from 'radix-ui';
import { ClearButton } from './ClearButton';
import { useKeysBack } from './handBack';
import { IconButton } from '@canvas/design';
import type { Editor, State } from './editor';
import { chooseFiles } from './files';
import { ChevronDown, ArrowLeft, Image, Plus, Search } from './icons';
import { ArtboardFrame } from './ArtboardFrame';
import { callsFor, grouped, piecesOf, type Piece } from './insertable';
import { IconGrid, IconTiles } from './IconGrid';
import { findIcons, iconsOf, type KitIcon } from './kitIcons';
import { nextTile } from './tiles';

/** How many icons stand among the components that a search finds. */
const SOME = 16;

/** What a drag from here carries. The name of the component is with `incoming`, since a page cannot read it on the way. */
export const PIECE = 'application/x-design-piece';

/** The frame that takes the pictures of the components. It is there only while it does, and nobody sees it. */
export function PiecesFrame({ editor }: { editor: Editor }) {
  const { pictures } = editor;
  const { drawing } = useSyncExternalStore(pictures.subscribe, pictures.getState);
  if (!drawing) return null;
  return (
    <div className="dz-pieces-frame" inert aria-hidden="true">
      <ArtboardFrame
        key={drawing.turn}
        host={pictures}
        id="pieces"
        name="Pictures of components"
        width={drawing.width}
        height={drawing.height}
      />
    </div>
  );
}

export function Insert({
  editor,
  state,
  open,
  onOpenChange,
}: {
  editor: Editor;
  state: State;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  // Runs once the panel has closed, so that what it does can move the keyboard.
  const chosen = useRef<(() => void) | null>(null);
  const isOpen = useRef(open);
  isOpen.current = open;
  const [away, setAway] = useState(false);
  // It opens with a key too, from the canvas or a list, and then the keyboard goes back there.
  const { leave, back, done } = useKeysBack();
  useLayoutEffect(() => {
    if (open) leave();
    // Only as it opens.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);
  const choose = (run: () => void) => {
    chosen.current = run;
    onOpenChange(false);
  };
  return (
    <Popover.Root
      open={open}
      onOpenChange={(open) => {
        // While something is dragged out of it, it only steps aside: taking it away would end the drag.
        if (!away) onOpenChange(open);
      }}
    >
      <Popover.Trigger asChild>
        <IconButton
          label="Insert"
          shortcut="I"
          className="dz-worded"
          disabled={!editor.editable || !!state.playing}
        >
          <Plus size={16} aria-hidden="true" />
          <span className="dz-word">Insert</span>
          <ChevronDown size={12} aria-hidden="true" className="dz-word" />
        </IconButton>
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Content
          className="dc-menu dz-insert"
          data-away={away || undefined}
          align="end"
          sideOffset={6}
          collisionPadding={8}
          aria-label="Insert"
          onCloseAutoFocus={(e) => {
            // This comes a moment after it closed. Open again by then, it has the keyboard already.
            done();
            if (isOpen.current && !chosen.current) {
              e.preventDefault();
              setAway(false);
              return;
            }
            const run = chosen.current;
            chosen.current = null;
            if (!run && !away) return back(e);
            e.preventDefault();
            setAway(false);
            editor.focusCanvas();
            run?.();
          }}
        >
          <Choices
            editor={editor}
            state={state}
            choose={choose}
            onDrag={(on) => {
              if (on) setAway(true);
              else onOpenChange(false);
            }}
          />
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  );
}

function Choices({
  editor,
  state,
  choose,
  onDrag,
}: {
  editor: Editor;
  state: State;
  choose: (run: () => void) => void;
  onDrag: (on: boolean) => void;
}) {
  const { kit, dark } = state;
  const { incoming } = editor;
  const [words, setWords] = useState('');
  const all = useMemo(() => piecesOf(kit), [kit]);
  const groups = useMemo(() => grouped(all, words), [all, words]);
  const { pictures } = editor;
  const { placed } = useSyncExternalStore(pictures.subscribe, pictures.getState);
  useEffect(() => {
    if (kit) pictures.want(kit, dark);
  }, [pictures, kit, dark]);
  // The piece that is nothing but an icon. Which one is asked in here.
  const icons = useMemo(() => iconsOf(kit), [kit]);
  const drawn = useMemo(
    () => (icons.length > 0 ? all.find((p) => p.icon) : undefined),
    [all, icons],
  );
  const [choosing, setChoosing] = useState(false);
  const found = useMemo(
    () => (drawn && words.trim() ? findIcons(icons, words) : []),
    [drawn, icons, words],
  );
  const named = !!groups[0] && callsFor(groups[0].pieces[0]!, words) < 2;
  const file = !words.trim() || /^(pic|ima|pho|file|logo)/i.test(words.trim());
  const chooseFile = () => {
    // The browser opens its own window only for a press it has just seen.
    chooseFiles((files) => void incoming.paste(files));
    choose(() => {});
  };
  const list = useRef<HTMLDivElement>(null);
  const put = (piece: Piece) => {
    if (piece === drawn) return setChoosing(true);
    choose(() => void incoming.putPiece(piece));
  };
  const putIcon = (icon: KitIcon) =>
    choose(() => void incoming.putPiece(drawn!, undefined, { [drawn!.icon!]: icon.name }));

  /** The arrow keys go from one to the next as they are seen, over the edges of the groups too. */
  const arrows = (e: KeyboardEvent) => {
    const tiles = [...list.current!.querySelectorAll<HTMLElement>('button')];
    const next = nextTile(tiles, e.key);
    if (!next) return;
    e.preventDefault();
    if (next === 'field') (e.currentTarget.querySelector('input') as HTMLElement).focus();
    else next.focus();
  };

  if (choosing)
    return (
      <div>
        <button type="button" className="dz-insert-back" onClick={() => setChoosing(false)}>
          <ArrowLeft size={14} aria-hidden="true" />
          All components
        </button>
        <IconGrid icons={icons} words={found.length > 0 ? words : ''} onChoose={putIcon} />
      </div>
    );

  const iconsFound = found.length > 0 && (
    <section key="found icons" aria-label="Icons that match">
      <h3>Icons</h3>
      <IconTiles icons={found.slice(0, SOME)} onChoose={putIcon} />
      {found.length > SOME && (
        <button type="button" className="dz-icon-none" onClick={() => setChoosing(true)}>
          {`Show all ${found.length} icons`}
        </button>
      )}
    </section>
  );

  return (
    <div onKeyDown={arrows}>
      <div className="dc-command-search">
        <Search size={16} aria-hidden="true" />
        <input
          className="dc-command-input"
          type="search"
          autoFocus
          aria-label="Search components"
          placeholder={drawn ? 'Search components and icons' : 'Search components'}
          value={words}
          onChange={(e) => setWords(e.currentTarget.value)}
          onKeyDown={(e) => {
            const first = groups[0]?.pieces[0];
            if (e.key !== 'Enter' || e.nativeEvent.isComposing || !words.trim()) return;
            e.preventDefault();
            if (file) chooseFile();
            else if (found[0] && !named) putIcon(found[0]);
            else if (first) put(first);
          }}
        />
        <ClearButton words={words} onClear={() => setWords('')} />
      </div>
      <div ref={list} className="dz-insert-list">
        {file && (
          <button type="button" className="dz-insert-file" onClick={chooseFile}>
            <Image size={16} aria-hidden="true" />
            <span>
              Picture or file
              <small>A picture goes on the artboard, any other file beside it.</small>
            </span>
          </button>
        )}
        {!named && iconsFound}
        {groups.map((group) => (
          <section key={group.name} aria-label={group.name}>
            <h3>{group.name}</h3>
            <div className="dz-insert-grid">
              {group.pieces.map((piece) => (
                <button
                  key={piece.name}
                  type="button"
                  className="dz-piece"
                  data-hint={piece.description}
                  draggable
                  onClick={() => put(piece)}
                  onDragStart={(e) => {
                    e.dataTransfer.setData(PIECE, piece.name);
                    e.dataTransfer.effectAllowed = 'copy';
                    incoming.carries = piece;
                    // Not before the browser has taken its picture of what is dragged.
                    setTimeout(() => onDrag(true));
                  }}
                  onDragEnd={() => {
                    incoming.carries = null;
                    onDrag(false);
                  }}
                >
                  <span
                    className="dz-piece-picture"
                    data-dark={dark || undefined}
                    style={placed[piece.name]}
                  />
                  <span>{piece.label}</span>
                </button>
              ))}
            </div>
          </section>
        ))}
        {named && iconsFound}
        {groups.length === 0 && !iconsFound && (!file || all.length === 0) && (
          <p className="dz-quiet" role="status">
            {all.length === 0
              ? 'This kit has no components to insert.'
              : drawn
                ? 'No component or icon goes by that name.'
                : 'No component goes by that name.'}
          </p>
        )}
      </div>
    </div>
  );
}

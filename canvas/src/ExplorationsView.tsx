// The strip of directions a design was saved in, and one of them side by side with the design.
import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  useSyncExternalStore,
  type FormEvent,
} from 'react';
import { Button, IconButton, Menu, MenuItem, MenuSeparator } from '@canvas/design';
import type { Editor, State } from './editor';
import type { Explorations, ExplorationsState } from './explorations';
import { MoreHorizontal, Undo2, X } from './icons';
import {
  SideBySide,
  Still,
  useKeptSide,
  useNow,
  useSource,
  type Loaded,
  type Source,
} from './SideBySide';
import type { Direction, Exploration } from './studio';
import { ago } from './threads';

export const useExplorations = (explorations: Explorations): ExplorationsState =>
  useSyncExternalStore(explorations.subscribe, explorations.getState);

type Props = { editor: Editor; state: State };

/** The most of a saved direction's first artboard that its card shows, in pixels. */
const THUMB = { w: 104, h: 68 };

/** A saved direction as something to show. */
const sourceOf = (editor: Editor, saved: Exploration): Source => ({
  key: `${saved.id} ${saved.saved_at}`,
  read: () => editor.studio.exploration(saved.id),
  studio: editor.explorations.studioOf(saved),
});
const first = { key: 'first', pick: (d: Direction) => d.artboards[0]?.board.id };

function Thumb({ editor, saved, dark }: { editor: Editor; saved: Exploration; dark: boolean }) {
  const { loaded } = useSource(sourceOf(editor, saved), dark, first);
  const board = loaded && loaded !== 'failed' && loaded.direction.artboards[0]?.board;
  if (!board) return null;
  const scale = Math.max(THUMB.w / board.width, THUMB.h / board.height);
  return (
    <Still
      showcase={(loaded as Loaded).showcase}
      board={board}
      name={`${saved.name}, saved`}
      scale={scale}
    />
  );
}

const counted = (n: number) => `${n} ${n === 1 ? 'artboard' : 'artboards'}`;

/** Give a field the keyboard, with all of it marked. */
const take = (field: HTMLInputElement) => {
  field.focus();
  field.select();
};

/** The field a saved direction gets another name in. Enter and leaving it keep the name, and Escape does not. */
function Name({ name, onDone }: { name: string; onDone: (name: string | null) => void }) {
  const field = useRef<HTMLInputElement>(null);
  const done = useRef(false);
  const since = useRef(0);
  useEffect(() => {
    since.current = performance.now();
    take(field.current!);
  }, []);
  const end = (kept: boolean) => {
    if (done.current) return;
    done.current = true;
    const to = field.current!.value.trim();
    onDone(kept && to && to !== name ? to : null);
  };
  return (
    <input
      ref={field}
      className="dz-field"
      aria-label={`Name of ${name}`}
      defaultValue={name}
      maxLength={80}
      autoComplete="off"
      dir="auto"
      onBlur={(e) => {
        // The menu it was opened from gives the keyboard to its button once it is gone.
        const button = e.relatedTarget?.matches('.dz-explore-card [aria-haspopup]');
        if (button && performance.now() - since.current < 1000) return take(e.currentTarget);
        end(true);
      }}
      onKeyDown={(e) => {
        // The one that ends a word of an input method is no answer yet.
        if (e.nativeEvent.isComposing || (e.key !== 'Enter' && e.key !== 'Escape')) return;
        e.preventDefault();
        e.stopPropagation();
        const card = e.currentTarget.closest('li');
        end(e.key === 'Enter');
        requestAnimationFrame(() => card?.querySelector<HTMLElement>('[aria-haspopup]')?.focus());
      }}
    />
  );
}

/** The saved directions in a row, with a place to save the design as it is now. */
export function ExplorationsStrip({ editor, state }: Props) {
  const { explorations } = editor;
  const { saved, busy } = useExplorations(explorations);
  const [name, setName] = useState('');
  const [wrong, setWrong] = useState<string | null>(null);
  const [naming, setNaming] = useState<string | null>(null);
  const { claude, design, dark } = state;
  // Claude saves directions too, so the list is read again whenever it has done something.
  const at = claude?.status;
  useEffect(() => {
    const soon = setTimeout(() => void explorations.refresh(), 300);
    return () => clearTimeout(soon);
  }, [explorations, at]);

  // What is said at the top of the page stands below it, however high it is.
  const strip = useRef<HTMLElement>(null);
  useLayoutEffect(() => {
    const { style } = document.documentElement;
    const seen = new ResizeObserver(([it]) =>
      style.setProperty('--dz-strip', `${it!.borderBoxSize[0]!.blockSize}px`),
    );
    seen.observe(strip.current!);
    return () => {
      seen.disconnect();
      style.removeProperty('--dz-strip');
    };
  }, []);

  const save = async (e: FormEvent) => {
    e.preventDefault();
    if (!name.trim()) return setWrong('Give it a name first.');
    const why = await explorations.save(name.trim());
    setWrong(why);
    if (!why) setName('');
  };
  const now = Date.now();
  return (
    <section
      ref={strip}
      data-region
      className="dz-explorations"
      aria-label="Saved directions"
      tabIndex={-1}
      onKeyDown={(e) => {
        // A menu of a card is told to React as part of this, and has an Escape of its own.
        if (e.key !== 'Escape' || !e.currentTarget.contains(e.target as Node)) return;
        if (e.nativeEvent.isComposing || e.defaultPrevented) return;
        e.preventDefault();
        e.stopPropagation();
        if (e.target instanceof HTMLInputElement) {
          setName('');
          setWrong(null);
          // The next one closes the strip.
          return e.currentTarget.focus();
        }
        explorations.toggle();
        editor.focusCanvas();
      }}
    >
      <form className="dz-explore-save" onSubmit={(e) => void save(e)}>
        <label htmlFor="dz-explore-name">Keep this direction</label>
        <div>
          <input
            id="dz-explore-name"
            className="dz-field"
            value={name}
            placeholder="Name it"
            maxLength={80}
            autoComplete="off"
            aria-describedby={wrong ? 'dz-explore-wrong' : undefined}
            aria-invalid={wrong ? true : undefined}
            onChange={(e) => (setName(e.target.value), setWrong(null))}
          />
          <Button
            type="submit"
            size="sm"
            disabled={busy || !editor.editable || design.artboards.length === 0}
          >
            Save
          </Button>
        </div>
        {wrong && (
          <p id="dz-explore-wrong" role="alert">
            {wrong}
          </p>
        )}
      </form>
      {saved?.length === 0 && (
        <p className="dz-explore-none">
          Nothing is saved yet. Save the design as it is, then try something different and come back
          whenever you like.
        </p>
      )}
      <ul className="dz-explore-list" aria-label="Saved directions">
        {saved?.map((one) => (
          <li key={one.id} className="dz-explore-card" aria-label={one.name}>
            <button
              type="button"
              className="dz-explore-thumb"
              style={{ width: THUMB.w, height: THUMB.h }}
              aria-label={`Compare ${one.name} with the design`}
              disabled={!!one.problem}
              onClick={() => explorations.compare(one.id)}
            >
              {!one.problem && <Thumb editor={editor} saved={one} dark={dark} />}
            </button>
            <div className="dz-explore-about">
              {naming === one.id ? (
                <Name
                  name={one.name}
                  onDone={(name) => {
                    setNaming(null);
                    if (name) void explorations.rename(one, name);
                  }}
                />
              ) : (
                <b data-hint={one.name} dir="auto">
                  {one.name}
                </b>
              )}
              <span>
                {one.problem ??
                  [counted(one.artboards), ago(one.saved_at, now)].filter(Boolean).join(', ')}
              </span>
              <div>
                <Button
                  size="sm"
                  variant="secondary"
                  disabled={!!one.problem}
                  onClick={() => explorations.compare(one.id)}
                >
                  Compare
                </Button>
                <Menu
                  label={`More for ${one.name}`}
                  trigger={
                    <IconButton size="sm" label={`More for ${one.name}`}>
                      <MoreHorizontal size={14} aria-hidden="true" />
                    </IconButton>
                  }
                >
                  <MenuItem
                    disabled={!!one.problem}
                    onSelect={() => window.open(explorations.addressOf(one.path), '_blank')}
                  >
                    Open by itself
                  </MenuItem>
                  <MenuItem
                    disabled={!!one.problem || busy || !editor.editable}
                    onSelect={() => void explorations.bringBack(one.id, null)}
                  >
                    Return to it
                  </MenuItem>
                  <MenuSeparator />
                  <MenuItem
                    disabled={!!one.problem || busy || !editor.editable}
                    onSelect={() => setNaming(one.id)}
                  >
                    Rename
                  </MenuItem>
                  <MenuItem
                    disabled={busy || !editor.editable}
                    onSelect={() => {
                      editor.focusCanvas();
                      void explorations.delete(one);
                    }}
                  >
                    Delete
                  </MenuItem>
                </Menu>
              </div>
            </div>
          </li>
        ))}
      </ul>
      <IconButton size="sm" label="Close saved directions" onClick={explorations.toggle}>
        <X size={14} aria-hidden="true" />
      </IconButton>
    </section>
  );
}

/** A saved direction and the design as it is, artboard by artboard. */
export function Compare({ editor, state, saved }: Props & { saved: Exploration }) {
  const { explorations } = editor;
  const { busy } = useExplorations(explorations);
  const now = useNow({ editor, state });
  const source = sourceOf(editor, saved);
  const then = useKeptSide(source, state.dark, saved.name, <h2>{saved.name}</h2>);
  const blocked = busy || !editor.editable;
  return (
    <SideBySide
      sides={[now, then]}
      label={`The design now and ${saved.name}`}
      note={state.note}
      onClose={() => explorations.compare(null)}
      tools={
        <>
          <IconButton
            label="Undo"
            disabled={!editor.editable || !state.canUndo}
            onClick={(e) => {
              const dialog = e.currentTarget.closest('dialog');
              editor.undo('undo');
              // With nothing left to undo the button is off, and the keyboard stays here.
              if (!editor.getState().canUndo)
                dialog?.querySelector<HTMLElement>('.dz-compare-rows')?.focus();
            }}
          >
            <Undo2 size={16} aria-hidden="true" />
          </IconButton>
          <Button
            size="sm"
            disabled={blocked || !then.direction}
            onClick={() => void explorations.bringBack(saved.id, null)}
          >
            Return to all of it
          </Button>
        </>
      }
      act={(side, board) => {
        if (side === 0) return null;
        const back = then.direction && explorations.coming(then.direction, board.id);
        return (
          <Button
            size="sm"
            variant="secondary"
            disabled={blocked || !back?.changes}
            data-hint={
              back?.changes === false
                ? (back.stays ?? 'There is nothing of it to bring back')
                : undefined
            }
            aria-label={`Bring back ${board.name}`}
            onClick={(e) => {
              // The button goes once it is done, and the keyboard stays here.
              e.currentTarget.closest<HTMLElement>('[role="group"]')?.focus();
              void explorations.bringBack(saved.id, [board.id]);
            }}
          >
            Bring back
          </Button>
        );
      }}
    />
  );
}

// One design or board on the page of all of them: its picture, its title, and what can be done with it.
import { useEffect, useRef, useState, useSyncExternalStore, type MouseEvent } from 'react';
import { Button, IconButton } from '@canvas/design';
import { byKeys } from './ContextMenu';
import { Field } from './FileTitle';
import { addressOf, coverOf, lastOf, sizeOf, titleOf, type hitOf, type Listed } from './home';
import { Frame, MoreHorizontal, Sparkles, StickyNote, TriangleAlert } from './icons';
import { ago } from './threads';
import { turns } from './turns';

/** How long until a picture that did not come is asked for again, which doubles each time. */
const RETRY = 15_000;
const DARK = '(prefers-color-scheme: dark)';

const useDark = () =>
  useSyncExternalStore(
    (heard) => {
      const scheme = matchMedia(DARK);
      scheme.addEventListener('change', heard);
      return () => scheme.removeEventListener('change', heard);
    },
    () => matchMedia(DARK).matches,
  );

/** A browser asks for six things at once. Pictures leave room for the list and for a new design. */
const take = turns(3);

/** The picture at `src`, asked for once it is near and has its turn, and again if it does not come. */
function Picture({
  src,
  onDrawn,
  onGone,
}: {
  src: string;
  onDrawn: () => void;
  onGone: () => void;
}) {
  const [turn, setTurn] = useState(0);
  const place = useRef<HTMLSpanElement>(null);
  const end = useRef(() => {});
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => {
    const watch = new IntersectionObserver(
      (seen) => {
        if (!seen.some((one) => one.isIntersecting)) return;
        watch.disconnect();
        end.current = take(() => setTurn(1));
      },
      { rootMargin: '300px' },
    );
    watch.observe(place.current!);
    return () => {
      watch.disconnect();
      clearTimeout(timer.current);
      end.current();
    };
  }, []);
  return (
    <span ref={place}>
      {turn > 0 && (
        <img
          key={turn}
          src={src}
          alt=""
          onLoad={() => {
            end.current();
            onDrawn();
          }}
          onError={() => {
            end.current();
            onGone();
            timer.current = setTimeout(
              () => {
                end.current = take(() => setTurn(turn + 1));
              },
              RETRY * 2 ** (turn - 1),
            );
          }}
        />
      )}
    </span>
  );
}

/** The picture of a design or a board, or its icon while there is none. `round` is another number once
    the studio is back, which is when those that did not come are asked for again. */
function Cover({ file, round }: { file: Listed; round: number }) {
  const src = coverOf(file, useDark());
  const [drawn, setDrawn] = useState<string | null>(null);
  /** The one from before, at its address, until the one of now is drawn. */
  const [last, setLast] = useState<string | null>(null);
  const shown = src && drawn;
  const before = src && !shown ? lastOf(src) : null;
  const Icon = file.problem ? TriangleAlert : file.kind === 'design' ? Frame : StickyNote;
  return (
    <span
      className="dz-card-cover"
      data-kind={file.kind}
      data-drawn={!!shown || (!!before && last === before) || undefined}
    >
      <Icon size={24} aria-hidden="true" />
      {before && (
        <img
          src={before}
          alt=""
          loading="lazy"
          data-waiting={last !== before || undefined}
          onLoad={() => setLast(before)}
          onError={() => setLast(null)}
        />
      )}
      {/* The last picture stays until the next one is there. */}
      {shown && <img src={shown} alt="" />}
      {src && src !== drawn && (
        <Picture
          key={`${src} ${round}`}
          src={src}
          onDrawn={() => setDrawn(src)}
          onGone={() => setDrawn(null)}
        />
      )}
    </span>
  );
}

/** What can be done with a file, with its key while the card has the keyboard. The page runs them. */
export const KEYS = { rename: 'F2', duplicate: 'Mod-D', delete: 'Delete' } as const;
export type Act = keyof typeof KEYS;

export function Card({
  file,
  hit,
  now,
  round,
  open,
  renaming,
  onMenu,
  onRepair,
  onRenamed,
}: {
  file: Listed;
  /** What in it the search found, where its title does not say so. */
  hit: ReturnType<typeof hitOf>;
  now: number;
  round: number;
  /** Whether its menu is open. */
  open: boolean;
  /** The title to begin renaming with, or null while it is not renamed. */
  renaming: string | null;
  onMenu: (at: { x: number; y: number }) => void;
  onRepair: () => void;
  /** Gets the new title, or null for none, and whether the keyboard goes back to the card. */
  onRenamed: (title: string | null, back: boolean) => void;
}) {
  const { kind, path, problem } = file;
  const name = problem ? path : titleOf(file);
  const Icon = kind === 'design' ? Frame : StickyNote;
  const menu = (e: MouseEvent<HTMLElement>) => {
    // Words that are typed have the browser's own menu.
    if (renaming !== null) return;
    e.preventDefault();
    const r = e.currentTarget.getBoundingClientRect();
    onMenu(byKeys(e) ? { x: r.left + 16, y: r.top + 16 } : { x: e.clientX, y: e.clientY });
  };
  const inside = (
    <>
      <Cover file={file} round={round} />
      {renaming !== null ? (
        <Field
          title={titleOf(file)}
          typed={renaming}
          onDone={(next, back) => {
            onRenamed(next, back);
            return true;
          }}
        />
      ) : (
        <strong dir="auto">{name}</strong>
      )}
      {problem ? (
        <span>
          This {kind} cannot be opened. {problem}
          {file.asked && ' Waiting for AI.'}
        </span>
      ) : (
        <>
          <span className="dz-card-about">
            <Icon size={14} aria-hidden="true" />
            <span className="dc-sr-only">{kind === 'design' ? 'Design' : 'Board'}, </span>
            {sizeOf(file)}, changed {ago(new Date(file.changed).toISOString(), now)}
          </span>
          <span className="dz-card-path">{path}</span>
          {hit !== null && (
            <span className="dz-card-path">
              {hit.artboard ? 'Has the artboard' : 'Says'} “<bdi>{hit.text}</bdi>”
            </span>
          )}
        </>
      )}
    </>
  );
  return (
    <div className="dz-card-place" data-open={open || undefined}>
      {problem ? (
        <div
          className="dz-card"
          data-problem
          role="group"
          aria-label={name}
          tabIndex={0}
          data-file={path}
          onContextMenu={menu}
        >
          {inside}
        </div>
      ) : (
        <a
          className="dz-card"
          // While it is renamed, a press in the field must not lead away.
          href={renaming === null ? addressOf(file) : undefined}
          data-file={path}
          onContextMenu={menu}
        >
          {inside}
        </a>
      )}
      {file.repair && !file.asked && (
        <Button size="sm" className="dz-card-repair" onClick={onRepair}>
          <Sparkles size={14} aria-hidden="true" className="dz-ask" />
          Ask AI to repair it<span className="dc-sr-only">, {name}</span>
        </Button>
      )}
      <IconButton
        size="sm"
        className="dz-card-more"
        label={`More for ${name}`}
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={(e) => {
          const r = e.currentTarget.getBoundingClientRect();
          onMenu({ x: r.left, y: r.bottom + 4 });
        }}
        onContextMenu={menu}
      >
        <MoreHorizontal size={16} aria-hidden="true" />
      </IconButton>
    </div>
  );
}

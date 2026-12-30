// Two states of the design side by side, artboard by artboard: as it is now, as it was saved, or as it
// was in a version. The strip of explorations and the history both show what they have with this.
import { useEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import { Button, IconButton } from '@canvas/design';
import { ArtboardFrame } from './ArtboardFrame';
import { wholeOf, type Artboard } from './design';
import type { Editor, State } from './editor';
import { differing, looksOf, type Looks } from './along';
import { X } from './icons';
import { Showcase } from './showcase';
import type { Direction, Studio } from './studio';
import { propsOf } from './tweaks';

type Props = { editor: Editor; state: State };

/** A state of the design that is kept somewhere. */
export interface Source {
  /** Another one whenever what is in it is another. */
  key: string;
  read(): Promise<Direction>;
  studio: Pick<Studio, 'kit' | 'compile' | 'asset'>;
}

export interface Loaded {
  direction: Direction;
  showcase: Showcase;
}

/** What is in a source with its kit, and each artboard that `only` picks, or all, ready to show. */
export function useSource(
  source: Source | null,
  dark: boolean,
  only?: { key: string; pick: (direction: Direction) => string | undefined },
) {
  const [loaded, setLoaded] = useState<{ key: string; now: Loaded | 'failed' } | null>(null);
  const [again, setAgain] = useState(0);
  const key = source && `${source.key} ${only?.key ?? ''}`;
  const wanted = useRef({ source, only });
  useEffect(() => {
    wanted.current = { source, only };
  });
  useEffect(() => {
    const { source, only } = wanted.current;
    if (!source || !key) return;
    let gone = false;
    const load = async () => {
      const { studio } = source;
      const [kit, direction] = await Promise.all([studio.kit(), source.read()]);
      if (gone) return;
      const showcase = new Showcase({ kit, name: kit.id, file: studio.asset });
      setLoaded({ key, now: { direction, showcase } });
      const one = only?.pick(direction);
      const list = only
        ? direction.artboards.filter((w) => w.board.id === one)
        : direction.artboards;
      await Promise.all(
        list.map(async ({ board, source }) => {
          const { code, libraries, tweaks } = await studio.compile(board.id, source);
          showcase.show(board.id, {
            code,
            libraries,
            props: propsOf(tweaks, direction.tweaks[board.id] ?? {}),
            wireframe: board.fidelity === 'wireframe',
          });
        }),
      );
    };
    load().catch(() => !gone && key && setLoaded({ key, now: 'failed' }));
    return () => {
      gone = true;
    };
  }, [key, again]);
  // What was loaded for another source is not shown for this one.
  const mine = loaded?.key === key ? loaded.now : null;
  useEffect(() => {
    if (mine && mine !== 'failed') mine.showcase.setDark(dark);
  }, [mine, dark]);
  return { loaded: mine, retry: () => (setLoaded(null), setAgain((n) => n + 1)) };
}

/** An artboard at a scale, only to look at. */
export function Still({
  showcase,
  board,
  name,
  scale,
}: {
  showcase: Showcase;
  board: Artboard;
  name: string;
  scale: number;
}) {
  const { id, width, height } = board;
  const size: CSSProperties = { width: width * scale, height: height * scale };
  return (
    <div className="dz-still" style={size} inert>
      <div style={{ transform: `scale(${scale})` }}>
        <ArtboardFrame host={showcase} id={id} name={name} width={width} height={height} />
      </div>
    </div>
  );
}

/** One of the two that are compared. */
export interface Side {
  /** What it is called in a sentence. */
  name: string;
  /** Where an artboard is in it, as in `now` or `in Calm list`. */
  where: string;
  /** For an artboard that is not in it. */
  none: string;
  /** What stands above it. */
  title: ReactNode;
  /** The artboards in it, or null while that is not known. */
  boards: Map<string, Artboard> | null;
  /** What makes an artboard look as it does, to tell which differ. */
  looks(id: string): Looks | null;
  showcase: Showcase | null;
  retry?: () => void;
}

/** The design as it is now, for frames beside the canvas. */
export function useNow({ editor, state }: Props, title: ReactNode = <h2>Now</h2>): Side {
  const { kit, drawn, design, dark } = state;
  const showcase = useMemo(
    () => kit && new Showcase({ kit, name: kit.id, file: editor.studio.asset }),
    [kit, editor],
  );
  useEffect(() => {
    if (!showcase) return;
    showcase.setDark(dark);
    for (const a of design.artboards) {
      const d = drawn[a.id];
      if (!d?.code) continue;
      showcase.show(a.id, {
        code: d.code,
        libraries: d.libraries,
        props: propsOf(d.tweaks, design.tweaks.get(a.id) ?? {}),
        wireframe: a.fidelity === 'wireframe',
      });
    }
  }, [showcase, drawn, design, dark]);
  return {
    name: 'The design now',
    where: 'now',
    none: 'Not on the canvas now',
    title,
    boards: new Map(design.artboards.map((a) => [a.id, a])),
    looks: (id) => {
      const whole = wholeOf(editor.doc, id);
      return whole && looksOf(whole, design.kit, design.tweaks.get(id), design.flows);
    },
    showcase,
  };
}

/** Something that is kept, under the name the person knows it by. */
export function useKeptSide(
  source: Source | null,
  dark: boolean,
  name: string,
  title: ReactNode,
): Side & { direction: Direction | null; failed: boolean } {
  const { loaded, retry } = useSource(source, dark);
  const known = loaded && loaded !== 'failed' ? loaded : null;
  const direction = known?.direction ?? null;
  const wholes = new Map(direction?.artboards.map((w) => [w.board.id, w]));
  return {
    name,
    where: `in ${name}`,
    none: `Not in ${name}`,
    title,
    boards: direction && new Map([...wholes].map(([id, w]) => [id, w.board])),
    looks: (id) => {
      const whole = wholes.get(id);
      return whole && direction
        ? looksOf(whole, direction.kit, direction.tweaks[id], direction.flows)
        : null;
    },
    showcase: known?.showcase ?? null,
    direction,
    failed: loaded === 'failed',
    ...(loaded === 'failed' ? { retry } : {}),
  };
}

export function SideBySide({
  sides,
  label,
  note,
  tools,
  act,
  onClose,
}: {
  sides: [Side, Side];
  label: string;
  note: string | null;
  /** Beside the title on the right. */
  tools?: ReactNode;
  /** What can be done with an artboard that is not the same on both sides. */
  act(side: 0 | 1, board: Artboard): ReactNode;
  onClose: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [room, setRoom] = useState(0);
  // Those that are the same are left out until they are asked for.
  const [all, setAll] = useState(false);
  const [differed, setDiffered] = useState<{ of: string; ids: readonly string[] }>();
  useEffect(() => {
    const el = dialog.current!;
    if (!el.open) el.showModal();
    const watch = new ResizeObserver(() => setRoom(el.clientWidth));
    watch.observe(el);
    // A list that is open in it has Escape first. It can be gone by the time the dialog hears of the key.
    let list = false;
    const look = () => void (list = !!el.querySelector('[role="menu"]'));
    // A tooltip that shows takes Escape for itself, and the dialog would stay.
    const leave = (e: KeyboardEvent) => e.key === 'Escape' && !list && el.close();
    window.addEventListener('keydown', look, true);
    window.addEventListener('keydown', leave);
    return () => {
      watch.disconnect();
      window.removeEventListener('keydown', look, true);
      window.removeEventListener('keydown', leave);
    };
  }, []);

  const [a, b] = sides;
  const ready = a.boards && b.boards;
  const ids = ready ? [...new Set([...b.boards!.keys(), ...a.boards!.keys()])] : [];
  const boards = sides.flatMap((side) => [...(side.boards?.values() ?? [])]);
  // One scale for all, so what is bigger looks bigger.
  const scale = Math.min(1, (room / 2 - 40) / Math.max(1, ...boards.map((b) => b.width)));
  /** What is not the same in both, for an artboard that both have. */
  const differs = new Map(
    ids.flatMap((id) => {
      const [then, now] = [a.looks(id), b.looks(id)];
      return then && now ? [[id, differing(then, now)] as const] : [];
    }),
  );
  const same = new Set(ids.filter((id) => differs.get(id) === null));
  // One that was brought back stays where it is, so the person sees that it is.
  const pair = sides.map((side) => side.where).join();
  const known = differed?.of === pair ? differed.ids : [];
  const more = ids.filter((id) => !same.has(id) && !known.includes(id));
  if (more.length > 0) setDiffered({ of: pair, ids: [...known, ...more] });
  const first = ids.filter((id) => known.includes(id));
  const shown = all ? [...first, ...ids.filter((id) => !known.includes(id))] : first;
  const waiting = sides.find((side) => !side.boards && !side.retry);
  return (
    <dialog
      ref={dialog}
      role="dialog"
      className="dz-compare"
      data-commands="undo redo"
      aria-label={label}
      onClose={onClose}
    >
      <h1 className="dc-sr-only">{label}</h1>
      <header>
        {a.title}
        <div>
          {b.title}
          {tools}
          <IconButton label="Close" onClick={() => dialog.current!.close()}>
            <X size={16} aria-hidden="true" />
          </IconButton>
        </div>
      </header>
      <div className="dz-compare-said" role="status">
        {note}
      </div>
      <div className="dz-compare-rows" role="group" aria-label="Artboards" tabIndex={0}>
        {waiting && <p className="dz-explore-none">Getting {waiting.name}.</p>}
        {sides.map(
          (side, i) =>
            side.retry && (
              <p key={i} className="dz-explore-none">
                {side.name} could not be read.{' '}
                <Button size="sm" variant="secondary" onClick={side.retry}>
                  Try again
                </Button>
              </p>
            ),
        )}
        {ready && same.size > 0 && (
          <p className="dz-explore-none">
            {same.size === ids.length
              ? 'Every artboard is the same in both.'
              : `${same.size} ${same.size === 1 ? 'artboard is' : 'artboards are'} the same in both.`}{' '}
            <Button size="sm" variant="secondary" aria-pressed={all} onClick={() => setAll(!all)}>
              {all ? 'Show only what differs' : 'Show all artboards'}
            </Button>
          </p>
        )}
        {room > 0 &&
          shown.map((id) => {
            const two = sides.map((side) => side.boards!.get(id));
            return (
              <section key={id} aria-label={(two[0] ?? two[1]!).name}>
                {sides.map((side, i) => {
                  const board = two[i];
                  return (
                    <div key={i}>
                      <h3>
                        <span>{board?.name ?? ' '}</span>
                        {i === 1 && same.has(id) && (
                          <span className="dz-compare-same">The same</span>
                        )}
                        {board && !same.has(id) && act(i as 0 | 1, board)}
                      </h3>
                      {i === 1 && differs.get(id) && (
                        <p className="dz-compare-differs">Differs in {differs.get(id)}.</p>
                      )}
                      {board && side.showcase ? (
                        <Still
                          showcase={side.showcase}
                          board={board}
                          name={`${board.name}, ${side.where}`}
                          scale={scale}
                        />
                      ) : (
                        <p className="dz-compare-none">{side.none}</p>
                      )}
                    </div>
                  );
                })}
              </section>
            );
          })}
      </div>
    </dialog>
  );
}

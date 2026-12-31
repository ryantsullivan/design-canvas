// The design as it is played: its screens, the way they give way to each other, and the bar to steer by.
import { useEffect, useLayoutEffect, useRef, type CSSProperties, type ReactNode } from 'react';
import { Toolbar, ToolbarButton, ToolbarSeparator } from '@canvas/design';
import { ArtboardFrame } from './ArtboardFrame';
import { BrokenScreen } from './Broken';
import { Cover, useWindowSize } from './Cover';
import { deviceOf, type Device } from './flows';
import type { Box } from './geometry';
import { ArrowLeft, Maximize, MousePointerClick, RotateCcw, X } from './icons';
import { MOVE, type Moving, type PlayedOn, type Playing } from './player';
import { steps } from './heldKeys';
import { idOf } from './protocol';
import { PlayedStates } from './StatesView';
import { rove } from './roving';

interface Props {
  editor: PlayedOn;
  state: ReturnType<PlayedOn['getState']>;
}

const EASE = 'cubic-bezier(0.2, 0, 0, 1)';

/** What the screen that comes and the one that goes do. The way back is the same, in reverse. */
export function motionOf({ by, back }: Pick<Moving, 'by' | 'back'>): {
  comes?: Keyframe[];
  goes?: Keyframe[];
  /** Whether the screen that goes lies over the one that comes. */
  under?: boolean;
} {
  const across = (from: number, to: number): Keyframe[] => [
    { transform: `translateX(${from}%)` },
    { transform: `translateX(${to}%)` },
  ];
  if (by === 'fade') return { comes: [{ opacity: 0 }, { opacity: 1 }] };
  if (by === 'push')
    return back
      ? { comes: across(-100, 0), goes: across(0, 100) }
      : { comes: across(100, 0), goes: across(0, -100) };
  if (by === 'slide')
    return back ? { goes: across(0, 100), under: true } : { comes: across(100, 0) };
  return {};
}

/** The screens that run, of which one shows, or two while one gives way to the other. */
export function Screens({ editor, state, playing }: Props & { playing: Playing }) {
  const { player } = editor;
  const { moving, at, turn } = playing;
  const ref = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    if (!moving) return;
    const screen = (id: string) => ref.current!.querySelector(`[data-screen="${id}"]`);
    const motion = motionOf(moving);
    const how = { duration: MOVE, easing: EASE, fill: 'both' as const };
    const running = [
      motion.comes && screen(at)?.animate(motion.comes, how),
      motion.goes && screen(moving.from)?.animate(motion.goes, how),
    ];
    return () => running.forEach((a) => a?.cancel());
    // Once for each move.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [moving?.turn]);
  // The screen that shows has the keyboard, unless the person steers by the bar with it. Once they have
  // gone elsewhere on the page, a screen that comes by itself leaves it there. Before a screen is there it
  // would hear nothing, not even the Escape that leaves, so until then the page keeps the keyboard.
  const began = useRef<number | null>(null);
  /** What had the keyboard when the play began, while its first screen is not there yet. */
  const before = useRef<Element | null>(null);
  const hears = playing.hears.includes(at);
  useLayoutEffect(() => {
    const now = document.activeElement;
    if (!hears) {
      if (began.current !== turn) before.current = now;
      return;
    }
    const elsewhere = !!now && !now.matches('body, .dz-cover') && !ref.current!.contains(now);
    const left = began.current === turn || (before.current && before.current !== now);
    before.current = null;
    if (now?.closest('.dz-playbar') || (left && elsewhere)) {
      began.current = turn;
      return;
    }
    began.current = turn;
    ref.current!.querySelector<HTMLElement>(`[data-screen="${at}"] iframe`)?.focus();
  }, [at, turn, hears, state.kitTurn]);
  // A screen hears an Escape for itself. When it gives way in the middle of the press, the page is all
  // that hears the key come up.
  useEffect(() => {
    let whole = false;
    const key = (e: KeyboardEvent) => {
      // A click beside the screen gives the keyboard to what is around it.
      const free = e.target instanceof Element && e.target.matches('body, .dz-cover');
      const by = e.type === 'keydown' && free ? steps(e) : null;
      if (by) player.step(by);
      if (e.key !== 'Escape') return;
      if (e.type === 'keyup' && !whole) player.stop();
      whole = e.type === 'keydown';
    };
    addEventListener('keydown', key, true);
    addEventListener('keyup', key, true);
    return () => {
      removeEventListener('keydown', key, true);
      removeEventListener('keyup', key, true);
    };
  }, [player]);
  return (
    <div
      ref={ref}
      className="dz-screens"
      data-under={(moving && motionOf(moving).under) || undefined}
    >
      {playing.screens.map((id) => {
        const artboard = player.artboard(id);
        if (!artboard) return null;
        const shows = id === at ? 'now' : id === moving?.from ? 'going' : undefined;
        const [error] = editor.errorsOf(id);
        const problem = playing.broken[id] ?? (state.drawn[id]?.code ? undefined : error?.message);
        return (
          <div
            key={`${id} ${turn} ${state.kitTurn}`}
            className="dz-screen"
            data-screen={id}
            data-shows={shows}
            inert={id !== at}
            style={{
              width: artboard.width,
              height: artboard.height,
              // Each keeps its place, whichever shows.
              ...(playing.place === 'here' && {
                left:
                  player.placeOf(artboard).x - player.placeOf(player.artboard(at) ?? artboard).x,
                top: player.placeOf(artboard).y - player.placeOf(player.artboard(at) ?? artboard).y,
              }),
            }}
          >
            <ArtboardFrame
              host={player}
              id={id}
              name={`${artboard.name}, playing`}
              width={artboard.width}
              height={artboard.height}
            />
            {problem && <BrokenScreen problem={problem} />}
          </div>
        );
      })}
    </div>
  );
}

/** Where the links of the screen that shows start: always, or for a moment after a click beside them. */
function Hints({ editor, playing, scale }: { editor: PlayedOn; playing: Playing; scale: number }) {
  const { player } = editor;
  const artboard = player.artboard(playing.at);
  if (!artboard || playing.moving || (!playing.hints && playing.missed === 0)) return null;
  const whole: Box = { x: 0, y: 0, w: artboard.width, h: artboard.height };
  const boxes = player.links
    .filter((f) => f.trigger !== 'delay')
    .flatMap(({ id, from }) => {
      if (!from.element) return [{ id, box: whole }];
      const nodes = playing.nodes.filter((n) => idOf(n.key) === from.element);
      return nodes.map((n) => ({ id: `${id} ${n.key}`, box: n.seen ?? n.box }));
    })
    .filter(({ box }) => box.w > 0 && box.h > 0);
  return (
    <div
      key={playing.hints ? 'stay' : `${playing.at} ${playing.missed}`}
      className="dz-hints"
      data-stay={playing.hints || undefined}
      aria-hidden="true"
      style={{ '--dz-line': `${2 / scale}px` } as CSSProperties}
    >
      {boxes.map(({ id, box }) => (
        <span key={id} style={{ left: box.x, top: box.y, width: box.w, height: box.h }} />
      ))}
    </div>
  );
}

/** The design as it is played in the place of the artboard it began on. */
export function PlayHere({ editor, state }: Props) {
  const { playing, view } = state;
  const at = playing && editor.player.artboard(playing.at);
  if (!playing || playing.place !== 'here' || !at) return null;
  const { x, y } = editor.player.placeOf(at);
  return (
    <div
      className="dz-playing"
      style={{ left: x, top: y, width: at.width, height: at.height }}
      // What reaches here is not the canvas's.
      onPointerDown={(e) => e.stopPropagation()}
    >
      <Screens editor={editor} state={state} playing={playing} />
      <Hints editor={editor} playing={playing} scale={view.zoom} />
    </div>
  );
}

/** What steers a design that is played. */
export function PlayBar({ editor, state, children }: Props & { children?: ReactNode }) {
  const { player } = editor;
  const { playing } = state;
  if (!playing) return null;
  const waiting = state.design.suggestions.length;
  return (
    <Toolbar
      className="dz-playbar"
      role="toolbar"
      aria-label="Playing"
      onKeyDown={(e) => rove(e)}
      onPointerDown={(e) => e.stopPropagation()}
    >
      <ToolbarButton label="Back" onClick={player.back}>
        <ArrowLeft size={16} aria-hidden="true" />
      </ToolbarButton>
      <ToolbarButton label="Start again" onClick={player.restart}>
        <RotateCcw size={16} aria-hidden="true" />
      </ToolbarButton>
      <span className="dz-playbar-name">{player.artboard(playing.at)?.name}</span>
      {playing.place === 'full' && waiting > 0 && (
        <span className="dz-playbar-waiting">
          {waiting === 1 ? '1 suggestion not shown' : `${waiting} suggestions not shown`}
        </span>
      )}
      <PlayedStates editor={editor} state={state} />
      <ToolbarButton label="Mark the links" pressed={playing.hints} onClick={player.toggleHints}>
        <MousePointerClick size={16} aria-hidden="true" />
      </ToolbarButton>
      {children}
      {playing.place === 'here' && (
        <ToolbarButton
          label="Present full screen"
          shortcut="Mod-Shift-Enter"
          onClick={player.present}
        >
          <Maximize size={16} aria-hidden="true" />
        </ToolbarButton>
      )}
      {!editor.stays && (
        <>
          <ToolbarSeparator />
          <ToolbarButton label="Stop playing" shortcut="Escape" onClick={player.stop}>
            <X size={16} aria-hidden="true" />
          </ToolbarButton>
        </>
      )}
    </Toolbar>
  );
}

/** How thick the edge of a device is around its screen, in the artboard's pixels. */
const EDGE: Record<Device, number> = { phone: 12, tablet: 18, desktop: 10, none: 0 };
/** Room kept free around a device in the window, and above it for the bar. */
const [ROOM, HEAD] = [24, 56];

/** The widest window that is taken for a phone's. */
export const NARROW = 500;

/** The screen that shows, at its own size in a device, as large as the window has room for. */
export function Device({ editor, state }: Props) {
  const { playing } = state;
  const { player } = editor;
  const size = useWindowSize();
  const at = playing && player.artboard(playing.at);
  if (!playing || !at) return null;
  // On a window as narrow as the screen itself, such as a phone, the edge would only take room away.
  const narrow = size.w < at.width + 2 * ROOM && size.w <= NARROW;
  const device = narrow ? 'none' : deviceOf(at, state.design.artboards);
  const edge = 2 * EDGE[device];
  const room = narrow ? 0 : ROOM;
  const scale = Math.max(
    0.05,
    Math.min(
      1,
      (size.w - 2 * room) / (at.width + edge),
      (size.h - HEAD - room) / (at.height + edge),
    ),
  );
  return (
    <div className="dz-present-room">
      <div style={{ width: (at.width + edge) * scale, height: (at.height + edge) * scale }}>
        <div
          className="dz-device"
          data-device={device}
          style={{
            width: at.width + edge,
            height: at.height + edge,
            padding: edge / 2,
            transform: `scale(${scale})`,
          }}
        >
          <div className="dz-device-screen">
            <Screens editor={editor} state={state} playing={playing} />
            <Hints editor={editor} playing={playing} scale={scale} />
          </div>
        </div>
      </div>
    </div>
  );
}

/** The design played over the whole window. */
export function Present({ editor, state }: Props) {
  const { playing } = state;
  const { player } = editor;
  useEffect(() => {
    // The browser takes the Escape that leaves the full screen for itself.
    let was = !!document.fullscreenElement;
    const left = () => {
      if (was && !document.fullscreenElement) player.stop();
      was = !!document.fullscreenElement;
    };
    document.addEventListener('fullscreenchange', left);
    return () => document.removeEventListener('fullscreenchange', left);
  }, [player]);
  if (!playing || !player.artboard(playing.at)) return null;
  return (
    <Cover
      label={`${state.design.title || 'The design'}, presented`}
      spoken={state.spoken}
      onLeave={player.stop}
    >
      <PlayBar editor={editor} state={state} />
      <Device editor={editor} state={state} />
    </Cover>
  );
}

// The links between artboards: the Flow view that draws them over the canvas, and the fields that
// change one, which the properties panel shows.
import { Button } from '@canvas/design';
import { useRef, type ReactNode } from 'react';
import { connect, headOf, LABEL, pathOf, spots, type Connector } from './connectors';
import type { Artboard } from './design';
import type { Editor, State } from './editor';
import { NumberField, Section, SelectField } from './Fields';
import {
  freeTriggers,
  howToLink,
  saysHow,
  TRANSITIONS,
  TRIGGERS,
  WAIT,
  type Flow,
  type Trigger,
} from './flows';
import type { Box, Point } from './geometry';
import { MousePointer2, MousePointerClick, Play, Timer, Trash2 } from './icons';
import { idOf } from './protocol';
import { toScreen } from './view';

interface Props {
  editor: Editor;
  state: State;
}

const ICONS = { click: MousePointerClick, hover: MousePointer2, delay: Timer };

/** The room that the name of an artboard takes above it. */
/** Room for the handle at the end of a link. */
const HANDLE = 10;
const NAME = 28;

/** About how wide a label with these words is. */
const wide = (words: string) => 6.4 * words.length + 36;

/** What a link starts from, in words: an element, or the whole artboard. */
export function sourceOf(editor: Editor, flow: Flow): string {
  const { artboard, element } = flow.from;
  const name = editor.artboard(artboard)?.name ?? artboard;
  if (!element) return name;
  const e = editor.element(artboard, element);
  const { name: kind, words } = editor.called(artboard, element) ?? { name: '', words: '' };
  const what = !e ? 'An element that is gone' : words ? `“${words}”` : kind;
  return `${what} on ${name}`;
}

/** Where a link starts, on the canvas. */
function startOf(editor: Editor, state: State, flow: Flow, board: Box): { box: Box; on: boolean } {
  const { artboard, element } = flow.from;
  const node = element && state.layouts[artboard]?.nodes.find((n) => idOf(n.key) === element);
  if (!node) return { box: board, on: false };
  const { x, y, w, h } = node.seen ?? node.box;
  return { box: { x: board.x + x, y: board.y + y, w, h }, on: w > 0 && h > 0 };
}

/** Every link as a line between its two ends, with a label that picks it. */
export function Connectors({
  editor,
  state,
  boxOf,
  presses,
  pins,
  onPick,
  onReach,
  onEnd,
}: Props & {
  /** Where an artboard shows now. */
  boxOf: (a: Artboard) => Box;
  /** Whether a press is for what is under the pointer, and not for the canvas, to pan it. */
  presses: (e: React.PointerEvent) => boolean;
  /** Where the pins of comments and the marks of suggestions are on the screen. */
  pins: Box[];
  onPick: (id: string) => void;
  /** A label at this point of the window has the keyboard. */
  onReach: (at: Point) => void;
  /** The end of the picked link is pressed, to take it to another artboard. */
  onEnd: (e: React.PointerEvent, flow: Flow, from: Artboard) => void;
}) {
  const { design, view, link } = state;
  /** Whether the press that a click ends was for a label. */
  const pressed = useRef(false);
  const lanes = new Map<string, number>();
  const lines = design.flows.flatMap((flow) => {
    const [from, to] = [editor.artboard(flow.from.artboard), editor.artboard(flow.to)];
    if (!from || !to || from === to) return [];
    const key = JSON.stringify([flow.from, flow.to]);
    const lane = lanes.get(key) ?? 0;
    lanes.set(key, lane + 1);
    const start = startOf(editor, state, flow, boxOf(from));
    const box = toScreen(view, start.box);
    return [{ flow, from, to, start, box, line: connect(box, toScreen(view, boxOf(to)), lane) }];
  });
  const places = spots(
    lines.map(({ flow, line }) => ({ line, width: wide(saysHow(flow)) })),
    design.artboards.flatMap((a) => {
      const box = toScreen(view, boxOf(a));
      return [
        box,
        { ...box, y: box.y - NAME, w: Math.min(box.w, 8 * a.name.length + 48), h: NAME },
      ];
    }),
    pins,
  );
  const labels = lines.map((each, i) => {
    const at = places[i]!;
    const { end } = each.line;
    // The handle of the picked one is at its end, which on a short line would lie on the words.
    const across = wide(saysHow(each.flow)) / 2 + HANDLE;
    const hides =
      editor.editable &&
      each.flow.id === link &&
      Math.abs(end.x - at.x) < across &&
      Math.abs(end.y - at.y) < LABEL / 2 + HANDLE;
    return {
      ...each,
      at: hides ? { ...at, y: end.y + LABEL / 2 + HANDLE } : at,
      Icon: ICONS[each.flow.trigger],
    };
  });
  // The picked one lies over the others.
  lines.sort((a, b) => Number(a.flow.id === link) - Number(b.flow.id === link));
  return (
    <div
      className="dz-links"
      role="group"
      aria-label="Links"
      // The words under a label are not what a double click on it is for.
      onDoubleClick={(e) => e.stopPropagation()}
    >
      <svg aria-hidden="true">
        {lines.map(({ flow, start, box, line }) => (
          <g
            key={flow.id}
            className="dz-connector"
            data-on={flow.id === link || undefined}
            data-waits={flow.trigger === 'delay' || undefined}
          >
            {start.on && <rect x={box.x} y={box.y} width={box.w} height={box.h} rx={4} />}
            <path
              className="dz-connector-hit"
              data-link={flow.id}
              d={pathOf(line)}
              onPointerDown={(e) => {
                if (!presses(e)) return;
                e.stopPropagation();
                onPick(flow.id);
              }}
            />
            <Line line={line} />
          </g>
        ))}
      </svg>
      {labels.map(({ flow, to, at, Icon }) => (
        <button
          key={flow.id}
          type="button"
          className="dz-link-label"
          data-link={flow.id}
          data-on={flow.id === link || undefined}
          data-small={at.small || undefined}
          aria-pressed={flow.id === link}
          aria-label={`Link from ${sourceOf(editor, flow)} to ${to.name}: ${saysHow(flow)}`}
          style={{ left: at.x, top: at.y }}
          onPointerDown={(e) => {
            pressed.current = presses(e);
            if (pressed.current) e.stopPropagation();
          }}
          onClick={(e) => {
            // A press that placed a comment here, or drew something, was not for the link.
            if (pressed.current || e.detail === 0) onPick(flow.id);
            pressed.current = false;
          }}
          onFocus={(e) => {
            // Reached with the keyboard: bring it into view.
            if (e.currentTarget.matches(':focus-visible')) onReach(at);
          }}
        >
          <Icon size={12} aria-hidden="true" />
          <span>{saysHow(flow)}</span>
        </button>
      ))}
      {editor.editable &&
        lines
          .filter(({ flow }) => flow.id === link)
          .map(({ flow, from, line }) => (
            <span
              key={flow.id}
              className="dz-link-end"
              style={{ left: line.end.x, top: line.end.y }}
              onPointerDown={(e) => {
                if (!presses(e)) return;
                e.stopPropagation();
                onEnd(e, flow, from);
              }}
            />
          ))}
    </div>
  );
}

/** What the Links view says while there is nothing to draw. */
export function NoLinks({ editor }: { editor: Editor }) {
  return (
    <p className="dz-aiming dz-no-links" aria-hidden="true">
      {howToLink(editor)}
    </p>
  );
}

/** A line with its dot and its arrow. */
export function Line({ line }: { line: Connector }) {
  return (
    <>
      <path d={pathOf(line)} />
      <path className="dz-connector-head" d={headOf(line)} />
      <circle cx={line.start.x} cy={line.start.y} r={3.5} />
    </>
  );
}

/** Where a link is drawn from: on the right side of what is picked. */
export function Port({
  at,
  presses,
  onPress,
}: {
  at: Point;
  presses: (e: React.PointerEvent) => boolean;
  onPress: (e: React.PointerEvent) => void;
}) {
  return (
    <span
      className="dz-port"
      data-hint="Drag to the artboard it opens"
      style={{ left: at.x, top: at.y }}
      onDoubleClick={(e) => e.stopPropagation()}
      onPointerDown={(e) => {
        if (!presses(e)) return;
        e.stopPropagation();
        onPress(e);
      }}
    />
  );
}

/** What a link does, to change. */
function LinkFields({ editor, state, flow }: Props & { flow: Flow }) {
  const free = freeTriggers(state.design.flows, flow.from, flow.id);
  return (
    <>
      <SelectField
        label="Opens"
        required
        value={{ value: flow.to }}
        options={state.design.artboards
          .filter((a) => a.id !== flow.from.artboard)
          .map((a) => ({ value: a.id, label: a.name }))}
        onChange={(to) => to && editor.changeLink(flow.id, { to })}
      />
      <SelectField
        label="On"
        required
        value={{ value: flow.trigger }}
        options={TRIGGERS.filter((t) => t.value === flow.trigger || free.includes(t.value))}
        onChange={(on) => {
          const trigger = on as Trigger;
          editor.changeLink(flow.id, {
            trigger,
            delay: trigger === 'delay' ? (flow.delay ?? WAIT) : undefined,
          });
        }}
      />
      {flow.trigger === 'delay' && (
        <div className="dz-property">
          <span className="dz-property-label">After</span>
          <NumberField
            name="Delay in milliseconds"
            unit="ms"
            step={100}
            least={0}
            value={flow.delay ?? WAIT}
            fit={(n) => Math.min(60_000, Math.max(0, Math.round(n)))}
            onChange={(delay) => delay !== null && editor.changeLink(flow.id, { delay }, true)}
          />
        </div>
      )}
      <SelectField
        label="Moves"
        required
        value={{ value: flow.transition }}
        options={TRANSITIONS}
        onChange={(to) => editor.changeLink(flow.id, { transition: to as Flow['transition'] })}
      />
    </>
  );
}

const Remove = ({ editor, flow }: { editor: Editor; flow: Flow }): ReactNode => (
  <button
    type="button"
    className="dz-link"
    aria-label={`Remove the link to ${editor.artboard(flow.to)?.name ?? flow.to}`}
    onClick={() => editor.removeLink(flow.id)}
  >
    Remove
  </button>
);

/** The panel for the link that is picked. */
export function LinkProperties({ editor, state, flow }: Props & { flow: Flow }) {
  return (
    <>
      <h2>Link</h2>
      <p className="dz-quiet">From {sourceOf(editor, flow)}.</p>
      <Section title="What it does">
        <LinkFields editor={editor} state={state} flow={flow} />
      </Section>
      <div className="dz-link-buttons">
        <Button size="sm" onClick={() => editor.player.play(flow.from.artboard)}>
          <Play size={14} aria-hidden="true" />
          Play from there
        </Button>
        <Button size="sm" variant="ghost" onClick={() => editor.removeLink(flow.id)}>
          <Trash2 size={14} aria-hidden="true" />
          Remove
        </Button>
      </div>
    </>
  );
}

/** The links of an artboard, or of an element on it, and a way to add one with no drag. */
export function LinksSection({
  editor,
  state,
  artboard,
  element,
}: Props & {
  artboard: string;
  /** The key of the element that is picked. */
  element?: string;
}) {
  const others = state.design.artboards.filter((a) => a.id !== artboard);
  const id = element && idOf(element);
  const links = state.design.flows.filter(
    (f) => f.from.artboard === artboard && f.from.element === id,
  );
  const free = freeTriggers(state.design.flows, { artboard, ...(id ? { element: id } : {}) });
  /** Make a link, and go on with the fields that it gets, which take the place of what was used. */
  const make = async (to: string) => {
    const used = document.activeElement;
    const made = await editor.linkTo(
      artboard,
      element ?? null,
      to,
      editor.revOf(artboard),
      free[0],
    );
    // Once they are there. Someone who has gone on to something else is left alone.
    setTimeout(() => {
      const now = document.activeElement;
      if (!made || (now !== used && now !== document.body && !now?.closest('.dz-properties')))
        return;
      const fields = document.querySelector(`.dz-properties [data-link="${made}"]`);
      fields?.querySelector<HTMLElement>('button, select, input')?.focus();
    }, 50);
  };
  if (others.length === 0 && links.length === 0) return null;
  return (
    <Section title="Links">
      {links.map((flow) => (
        <div
          key={flow.id}
          data-link={flow.id}
          className="dz-link-fields"
          role="group"
          aria-label={`Link to ${editor.artboard(flow.to)?.name ?? 'an artboard that is gone'}`}
        >
          <LinkFields editor={editor} state={state} flow={flow} />
          <Remove editor={editor} flow={flow} />
        </div>
      ))}
      {free.length > 0 && others.length > 0 && (
        <SelectField
          label={links.length > 0 ? 'Also opens' : 'Opens'}
          value={null}
          unset="Choose one"
          required
          options={others.map((a) => ({ value: a.id, label: a.name }))}
          onChange={(to) => to && void make(to)}
        />
      )}
    </Section>
  );
}

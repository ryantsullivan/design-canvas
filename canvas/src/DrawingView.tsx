// What the tools in the dock show on the canvas: the things being drawn, and the sticky notes.
import { sendsWords } from './commands';
import { TextArea, Toolbar, ToolbarButton, ToolbarSeparator } from '@canvas/design';
import {
  useCallback,
  useContext,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  useSyncExternalStore,
  type KeyboardEvent,
  type PointerEvent,
} from 'react';
import { beside } from './beside';
import { useTalk } from './Comments';
import type { Note } from './design';
import { sketched, type Drawing, type DrawingState, type Sketch } from './drawing';
import { pathOf } from './drawn';
import type { Editor, State } from './editor';
import { meets, type Box, type Point } from './geometry';
import { useHandBack } from './handBack';
import { Copy, PencilLine, Sparkles, Trash2 } from './icons';
import { namesOf } from './labels';
import { rove } from './roving';
import { besidePanel, Lying } from './Side';
import { lyingIn } from './Suggestions';
import { DOCK, toScreen, type View } from './view';

export const useDrawing = (drawing: Drawing): DrawingState =>
  useSyncExternalStore(drawing.subscribe, drawing.getState);

/** Everything that is drawn and not in the design yet, over the canvas. */
export function Sketches({ drawing, view }: { drawing: Drawing; view: View }) {
  const { now, waiting } = useDrawing(drawing);
  return [...waiting, ...(now ? [now] : [])].map((s, i) => (
    <Sketched key={i} sketch={s} view={view} />
  ));
}

function Sketched({ sketch, view }: { sketch: Sketch; view: View }) {
  const { tool, points, sized } = sketch;
  if (!sized) return null;
  if (tool === 'pen' || tool === 'line') {
    const at = points.map((p) => ({ x: p.x * view.zoom + view.x, y: p.y * view.zoom + view.y }));
    return (
      <svg className="dz-sketch-line">
        <path d={pathOf(at)} strokeWidth={(tool === 'pen' ? 3 : 2) * view.zoom} />
      </svg>
    );
  }
  const box = sketched(sketch);
  const b = toScreen(view, box);
  return (
    <>
      <div
        className="dz-sketch"
        data-tool={tool}
        style={{ left: b.x, top: b.y, width: b.w, height: b.h }}
      />
      <span className="dz-said" style={{ left: b.x + b.w / 2, top: b.y + b.h + 10 }}>
        {tool === 'text' ? Math.round(box.w) : `${Math.round(box.w)} × ${Math.round(box.h)}`}
      </span>
    </>
  );
}

const NUDGE: Record<string, Point> = {
  ArrowLeft: { x: -1, y: 0 },
  ArrowRight: { x: 1, y: 0 },
  ArrowUp: { x: 0, y: -1 },
  ArrowDown: { x: 0, y: 1 },
};

/** A sticky note: dragged to move, by its corner to resize, and typed in after a double click or Enter. */
export function StickyNote({
  editor,
  note,
  still,
}: {
  editor: Editor;
  note: Note;
  still: boolean;
}) {
  const { drawing } = editor;
  const { writing, noted } = useDrawing(drawing);
  const open = writing === note.id;
  const own = useRef<HTMLDivElement>(null);
  /** Whether the keyboard comes back to the note once its words are done. */
  const back = useRef(false);
  useLayoutEffect(() => {
    if (!open && back.current) own.current!.focus({ preventScroll: true });
    back.current = false;
  }, [open]);
  const picked = noted === note.id;
  useLayoutEffect(() => {
    const at = document.activeElement;
    if (picked && !own.current!.contains(at) && !at?.closest(BAR))
      own.current!.focus({ preventScroll: true });
  }, [picked]);
  const [drag, setDrag] = useState<{ from: Point; by: Point; size: boolean } | null>(null);
  const live = useRef(drag);
  const pull = (next: typeof drag) => {
    live.current = next;
    setDrag(next);
  };
  const box: Box = { x: note.x, y: note.y, w: note.width, h: note.height };
  const shown = (d = drag): Box =>
    !d
      ? box
      : d.size
        ? { ...box, w: Math.max(80, box.w + d.by.x), h: Math.max(48, box.h + d.by.y) }
        : { ...box, x: box.x + d.by.x, y: box.y + d.by.y };

  // One that somebody else takes away is not to take the keyboard when it comes back.
  useEffect(
    () => () => {
      if (drawing.getState().noted === note.id) drawing.pickNote(null);
    },
    [drawing, note.id],
  );
  const stop = () => {
    if (!live.current) return;
    pull(null);
    if (document.activeElement === own.current) drawing.pickNote(note.id);
  };

  const press = (e: PointerEvent, size: boolean) => {
    // Panning, and what a tool does, are the canvas's.
    if (e.button !== 0 || still || open) return;
    e.stopPropagation();
    e.preventDefault();
    // A field in a panel saves for what it is about, before that is let go.
    const field = document.activeElement;
    if (field instanceof HTMLElement && field !== own.current) field.blur();
    editor.select({ artboards: [], keys: [] });
    own.current!.focus({ preventScroll: true });
    if (!editor.editable) return;
    own.current!.setPointerCapture(e.pointerId);
    pull({ from: { x: e.clientX, y: e.clientY }, by: { x: 0, y: 0 }, size });
  };
  const move = (e: PointerEvent) => {
    const now = live.current;
    if (!now) return;
    e.stopPropagation();
    const { zoom } = editor.getState().view;
    const by = { x: (e.clientX - now.from.x) / zoom, y: (e.clientY - now.from.y) / zoom };
    if (e.shiftKey && !now.size) by[Math.abs(by.x) > Math.abs(by.y) ? 'y' : 'x'] = 0;
    // A press that slips a little is still only a press.
    if (now.by.x === 0 && now.by.y === 0 && Math.hypot(by.x, by.y) * zoom < 3) return;
    // Its toolbar is out of the way until it is let go.
    drawing.pickNote(null);
    pull({ ...now, by });
  };
  const up = () => {
    const now = live.current;
    pull(null);
    if (now) drawing.pickNote(note.id);
    if (now && (now.by.x !== 0 || now.by.y !== 0)) drawing.moveNote(note, shown(now));
  };

  const keys = (e: KeyboardEvent) => {
    if (e.target !== own.current || open) return;
    const step = NUDGE[e.key];
    const mod = e.metaKey || e.ctrlKey;
    if (e.key === 'Tab') {
      // Its toolbar comes next, wherever that is on the page.
      const to = !e.shiftKey && document.querySelector<HTMLElement>(`${BAR} button`);
      if (!to) return;
      to.focus();
    } else if (e.key === 'Enter' && !mod && !e.altKey) drawing.write(note.id);
    else if ((e.key === 'Delete' || e.key === 'Backspace') && !mod) drawing.deleteNote(note);
    else if (e.key.toLowerCase() === 'd' && mod && !e.shiftKey) drawing.duplicateNote(note);
    else if (e.key === 'Escape') {
      if (live.current) stop();
      else editor.focusCanvas();
    } else if (step && !mod && !e.altKey) {
      const by = editor.step * (e.shiftKey ? 10 : 1);
      const to = { ...box, x: box.x + step.x * by, y: box.y + step.y * by };
      drawing.moveNote(note, to, `nudge ${note.id}`);
    } else return;
    e.preventDefault();
    e.stopPropagation();
  };

  const at = shown();
  const words = note.text.trim();
  return (
    <div
      ref={own}
      className="dz-note"
      data-note={note.id}
      {...(open
        ? {}
        : {
            role: 'button',
            tabIndex: 0,
            'aria-label': words ? `Sticky note: ${words}` : 'Sticky note without words',
          })}
      style={{ left: at.x, top: at.y, width: at.w, height: at.h }}
      onPointerDown={(e) => press(e, false)}
      onPointerMove={move}
      onPointerUp={up}
      onPointerCancel={stop}
      onDoubleClick={(e) => {
        if (still) return;
        e.stopPropagation();
        drawing.write(note.id);
      }}
      onFocus={(e) => {
        const { selection, references } = editor.getState();
        if (e.target === own.current && selection.artboards.length + references.length > 0)
          editor.select({ artboards: [], keys: [] });
        if (e.target === own.current) drawing.pickNote(note.id);
      }}
      onBlur={(e) => {
        const to = e.relatedTarget;
        if (e.target === own.current && !(to instanceof Element && to.closest(BAR)))
          drawing.pickNote(null);
      }}
      onKeyDown={keys}
    >
      {open ? <Words editor={editor} note={note} done={() => (back.current = true)} /> : note.text}
      {!open && (
        <span className="dz-note-corner" aria-hidden="true" onPointerDown={(e) => press(e, true)} />
      )}
    </div>
  );
}

const BAR = '.dz-note-bar';

/** What can be done with the note that is picked, beside it. */
export function NoteBar({ editor, state }: { editor: Editor; state: State }) {
  const { drawing } = editor;
  const { noted, writing } = useDrawing(drawing);
  const talk = useTalk(editor.talk);
  const [size, setSize] = useState({ w: 0, h: 0 });
  const lying = useContext(Lying);
  const measure = useCallback((el: HTMLDivElement | null) => {
    if (el) setSize({ w: el.offsetWidth, h: el.offsetHeight });
  }, []);
  const back = useHandBack(() =>
    document.querySelector<HTMLElement>(`[data-note="${noted}"]`)?.focus({ preventScroll: true }),
  );
  const note = state.design.notes.find((n) => n.id === noted);
  const { view, window: room } = state;
  if (!note || writing || talk.open || talk.draft || !editor.editable || room.w === 0) return null;
  const box = toScreen(view, { x: note.x, y: note.y, w: note.width, h: note.height });
  if (!meets(box, { x: 0, y: 0, ...room })) return null;
  const free = besidePanel(room.w, lying);
  const { x: left, y: top } = beside(
    box,
    size,
    { x: free.x + 8, y: 8, w: free.w - 16, h: room.h - DOCK - 16 },
    {
      lift: 10,
      inTheWay: [
        ...lyingIn(editor, state, lying),
        ...namesOf(editor, state),
        ...state.design.notes
          .filter((n) => n !== note)
          .map((n) => toScreen(view, { x: n.x, y: n.y, w: n.width, h: n.height })),
      ],
    },
  );
  return (
    <div
      ref={measure}
      className="dz-floating dz-note-bar"
      style={{ left, top }}
      {...back}
      onPointerDown={(e) => {
        e.stopPropagation();
        back.onPointerDown(e);
      }}
      onDoubleClick={(e) => e.stopPropagation()}
      onKeyDown={(e) => {
        if (e.key !== 'Tab') return;
        const all = [...document.querySelectorAll<HTMLElement>('[data-note]')];
        const at = all.findIndex((el) => el.dataset.note === note.id);
        // Back to the note, or on to the one after it.
        const to = all[e.shiftKey ? at : at + 1];
        if (!to) return;
        e.preventDefault();
        to.focus({ preventScroll: true });
      }}
      onBlur={(e) => {
        const to = e.relatedTarget;
        const stays = to instanceof Element && !!to.closest(`${BAR}, [data-note="${note.id}"]`);
        if (!stays) drawing.pickNote(null);
      }}
    >
      <Toolbar role="toolbar" aria-label="Sticky note" onKeyDown={rove}>
        <ToolbarButton label="Write" shortcut="Enter" onClick={() => drawing.write(note.id)}>
          <PencilLine size={16} aria-hidden="true" />
        </ToolbarButton>
        <ToolbarButton
          label="Duplicate"
          shortcut="Mod-D"
          onClick={() => drawing.duplicateNote(note)}
        >
          <Copy size={16} aria-hidden="true" />
        </ToolbarButton>
        <ToolbarButton label="Delete" shortcut="Delete" onClick={() => drawing.deleteNote(note)}>
          <Trash2 size={16} aria-hidden="true" />
        </ToolbarButton>
        <ToolbarSeparator />
        <ToolbarButton
          label="Ask AI"
          wide
          tone="claude"
          onClick={() => editor.askAbout({ x: note.x + note.width, y: note.y }, note.text)}
        >
          <Sparkles size={16} aria-hidden="true" />
          Ask AI
        </ToolbarButton>
      </Toolbar>
    </div>
  );
}

function Words({ editor, note, done }: { editor: Editor; note: Note; done: () => void }) {
  const { drawing } = editor;
  const field = useRef<HTMLTextAreaElement>(null);
  useLayoutEffect(() => {
    const el = field.current!;
    el.focus({ preventScroll: true });
    el.setSelectionRange(el.value.length, el.value.length);
  }, []);
  useEffect(() => () => void drawing.stopWriting(), [drawing]);
  return (
    <TextArea
      ref={field}
      data-scrolls
      aria-label="Words of the sticky note"
      placeholder="Write a note"
      readOnly={!editor.editable}
      value={note.text}
      onChange={(e) => drawing.type(note, e.target.value)}
      onPointerDown={(e) => e.stopPropagation()}
      onDoubleClick={(e) => e.stopPropagation()}
      // When the window is left, the words stay open for when the person is back.
      onBlur={() => document.activeElement !== field.current && drawing.stopWriting()}
      onKeyDown={(e) => {
        if (e.nativeEvent.isComposing) return;
        if (e.key !== 'Escape' && !sendsWords(e)) return;
        e.preventDefault();
        e.stopPropagation();
        // The note has the keyboard next. One that went away leaves it to the canvas.
        done();
        if (!drawing.stopWriting()) editor.focusCanvas();
      }}
    />
  );
}

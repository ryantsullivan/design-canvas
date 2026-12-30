import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { Editor, State } from './editor';
import { FindBar } from './Find';
import { hitsOf, placeOf, sameHit, standingOf, type Hit } from './finding';
import { meets, sameBox } from './geometry';
import { toScreen } from './view';

/** Finds words in a design: on the artboards, in their names and on sticky notes. */
export function FindInDesign({
  editor,
  state,
  again,
  onClose,
}: {
  editor: Editor;
  state: State;
  /** Goes up when the person asks for it while it is open. */
  again: number;
  onClose: () => void;
}) {
  const { design, view, window } = state;
  const { notes } = design;
  const [typed, setTyped] = useState('');
  const words = typed.trim();
  /** The hit that was gone to last, and which one it was. */
  const [shown, setShown] = useState<{ hit: Hit; at: number } | null>(null);
  /** Whether the first hit for these words is still to be gone to. */
  const going = useRef(false);

  const { seek } = editor;
  useEffect(() => seek(words), [seek, words]);
  useEffect(() => () => seek(''), [seek]);

  const grounds = editor.grounds();
  const standing = words ? grounds.map((g) => standingOf(g, words)) : [];
  const asked = standing.includes('asked');
  const undrawn = standing.includes('undrawn');
  // Until every artboard has answered, which takes a moment, what was found before stays.
  const [before, setBefore] = useState<Hit[]>([]);
  const now = asked ? before : hitsOf(grounds, notes, words);
  const same = now.length === before.length && now.every((h, i) => sameHit(h, before[i]!));
  if (!same) setBefore(now);
  const hits = same ? before : now;

  const at = shown ? hits.findIndex((h) => sameHit(h, shown.hit)) : -1;
  const go = (to: number) => {
    const hit = hits[to]!;
    setShown({ hit, at: to });
    editor.show(hit);
  };

  useEffect(() => {
    if (!going.current || asked || state.sought !== words) return;
    if (hits.length === 0) {
      // What is written later is no answer any more, and must not take the person there.
      if (!undrawn) going.current = false;
      return;
    }
    going.current = false;
    if (at >= 0) return go(at);
    const inView = hits.findIndex((hit) => {
      const box = placeOf(grounds, notes, hit);
      return !!box && meets(toScreen(view, box), { x: 0, y: 0, ...window });
    });
    go(Math.max(0, inView));
  });

  const place = at >= 0 && placeOf(grounds, notes, hits[at]!);
  const named = at >= 0 && 'key' in hits[at]! && hits[at].key === null;
  const mark = place && !named && toScreen(view, place);
  const found = mark ? place : null;
  useLayoutEffect(() => {
    const was = editor.getState().finding;
    if (!was || !sameBox(was.found, found)) editor.set({ finding: { found } });
  });
  useEffect(() => () => editor.set({ finding: null }), [editor]);
  return (
    <>
      {mark && (
        <div className="dz-found" aria-hidden="true">
          <div style={{ left: mark.x, top: mark.y, width: mark.w, height: mark.h }} />
        </div>
      )}
      <FindBar
        words={typed}
        onWords={(next) => {
          going.current = next.trim() !== '';
          if (!going.current) setShown(null);
          setTyped(next);
        }}
        at={at}
        count={hits.length}
        note={undrawn && hits.length === 0 ? 'Looking' : undefined}
        onStep={(by) => {
          if (hits.length === 0) return;
          // The one that was shown can be gone since. The next is then in its place.
          const from = at >= 0 ? at : shown ? shown.at - (by === 1 ? 1 : 0) : by === 1 ? -1 : 0;
          go((((from + by) % hits.length) + hits.length) % hits.length);
        }}
        onClose={() => {
          const note = shown && at >= 0 && 'note' in shown.hit ? shown.hit.note : null;
          const on =
            note && document.querySelector<HTMLElement>(`[data-note="${CSS.escape(note)}"]`);
          if (on) on.focus({ preventScroll: true });
          else editor.focusCanvas();
          onClose();
        }}
        again={again}
      />
    </>
  );
}

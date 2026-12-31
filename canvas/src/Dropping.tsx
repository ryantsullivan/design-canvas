// Dragging files over the canvas: what letting go here would do, in words and as a place.
import { useEffect, useState, type ReactNode } from 'react';
import type { Editor, State } from './editor';
import { carried, carriesFiles, filesOf } from './files';
import type { Point } from './geometry';
import { PIECE } from './InsertView';
import type { Aim } from './incoming';
import { toCanvas, toScreen } from './view';

const typing = (at: EventTarget | null) =>
  at instanceof Element && !!at.closest('input, textarea, select, [contenteditable="true"]');

/** Where something that is dragged would go on an artboard, and what letting go does, in words. */
export function Landing({ state, aim, children }: { state: State; aim: Aim; children: ReactNode }) {
  return (
    <div className="dz-dropping">
      {[aim.box, aim.line].map((box, i) => {
        const b = box && toScreen(state.view, box);
        const style = b && { left: b.x, top: b.y, width: b.w, height: b.h };
        return style && <div key={i} className={i ? 'dz-drop' : 'dz-picked'} style={style} />;
      })}
      <p role="status">{children}</p>
    </div>
  );
}

/** The part of the page that takes files, around the canvas. */
export function Dropping({
  editor,
  state,
  children,
}: {
  editor: Editor;
  state: State;
  children: ReactNode;
}) {
  const [aim, setAim] = useState<(Aim & { others: boolean }) | null>(null);
  const { incoming } = editor;

  useEffect(() => {
    // A file that misses the canvas would open in place of it.
    const miss = (e: DragEvent) => {
      if (!carriesFiles(e.dataTransfer) || e.defaultPrevented) return;
      e.preventDefault();
      e.dataTransfer!.dropEffect = 'none';
    };
    const paste = (e: ClipboardEvent) => {
      if (e.defaultPrevented || typing(e.target)) return;
      const files = filesOf(e.clipboardData, true);
      if (files.length === 0) return;
      e.preventDefault();
      void incoming.paste(files);
    };
    addEventListener('dragover', miss);
    addEventListener('drop', miss);
    addEventListener('paste', paste);
    return () => {
      removeEventListener('dragover', miss);
      removeEventListener('drop', miss);
      removeEventListener('paste', paste);
    };
  }, [incoming]);

  const place = (e: React.DragEvent): Point => {
    const r = e.currentTarget.getBoundingClientRect();
    return toCanvas(editor.getState().view, { x: e.clientX - r.left, y: e.clientY - r.top });
  };
  /** The component that is dragged here from the Insert panel. */
  const piece = (e: React.DragEvent) =>
    e.dataTransfer.types.includes(PIECE) ? incoming.carries : null;
  return (
    <div
      className="dz-middle"
      onDragOver={(e) => {
        if (piece(e)) {
          const at = incoming.aim(place(e), true, false);
          e.preventDefault();
          e.dataTransfer.dropEffect = at.artboard ? 'copy' : 'none';
          const next = { ...at, others: false };
          if (JSON.stringify(next) !== JSON.stringify(aim)) setAim(next);
          return;
        }
        if (!carriesFiles(e.dataTransfer)) return;
        e.preventDefault();
        e.dataTransfer.dropEffect = editor.editable ? 'copy' : 'none';
        if (editor.getState().playing) editor.player.stop();
        const { pictures, others } = carried(e.dataTransfer);
        const next = editor.editable
          ? { ...incoming.aim(place(e), pictures, e.altKey), others }
          : null;
        if (JSON.stringify(next) !== JSON.stringify(aim)) setAim(next);
      }}
      onDragLeave={(e) => {
        const to = e.relatedTarget;
        if (!(to instanceof Node && e.currentTarget.contains(to))) setAim(null);
      }}
      onDrop={(e) => {
        const dragged = piece(e);
        if (dragged) {
          e.preventDefault();
          setAim(null);
          void incoming.putPiece(dragged, place(e));
          return;
        }
        if (!carriesFiles(e.dataTransfer)) return;
        e.preventDefault();
        setAim(null);
        void incoming.drop(filesOf(e.dataTransfer), place(e), e.altKey);
      }}
    >
      {children}
      {aim && (
        <Landing state={state} aim={aim}>
          {incoming.carries
            ? aim.artboard
              ? `Drop to add to ${aim.artboard.name}.`
              : 'Drop it on an artboard.'
            : aim.artboard
              ? aim.others
                ? `Drop to add the pictures to ${aim.artboard.name} and keep the rest as references.`
                : `Drop to add to ${aim.artboard.name}. Hold Alt to keep it as a reference.`
              : 'Drop to keep as a reference for the AI to draw from.'}
        </Landing>
      )}
    </div>
  );
}

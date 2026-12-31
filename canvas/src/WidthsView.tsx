// One screen at several widths, over the whole window.
import { useEffect, useRef, useState, type RefObject } from 'react';
import { Toolbar, ToolbarButton, ToolbarSeparator } from '@canvas/design';
import { ArtboardFrame } from './ArtboardFrame';
import { BrokenScreen } from './Broken';
import { Cover, useWindowSize } from './Cover';
import type { Editor, State } from './editor';
import { ScanSearch, X } from './icons';
import { rove } from './roving';
import { SamplePick } from './StatesView';
import { frameAt, widthsFor } from './widths';

/** Room around and between the widths, and above them for the bar and their names. */
const [ROOM, HEAD] = [24, 104];

/**
 * Chromium can go on sending presses to where a frame was before it moved, until it moves again. So once
 * `what` has changed, everything in `ref` shifts by a pixel for one moment.
 */
function useSettled(ref: RefObject<HTMLElement | null>, what: string) {
  useEffect(() => {
    const shift = (by: string) => ref.current && (ref.current.style.translate = by);
    const there = setTimeout(() => shift('0 1px'), 100);
    const back = setTimeout(() => shift(''), 150);
    return () => {
      clearTimeout(there);
      clearTimeout(back);
      shift('');
    };
  }, [ref, what]);
}

export function WidthsView({ editor, state }: { editor: Editor; state: State }) {
  const { widths } = editor;
  const [whole, setWhole] = useState(false);
  const size = useWindowSize();
  const row = useRef<HTMLDivElement>(null);
  useSettled(row, `${whole} ${size.w} ${size.h}`);
  const { artboard } = widths;
  if (!artboard || !state.widths) return null;
  const { id, name, width, height } = artboard;
  const all = widthsFor(state.kit, width);
  const across = all.reduce((sum, w) => sum + w.width, 0);
  const scale = whole
    ? 1
    : Math.max(
        0.05,
        Math.min(1, (size.w - ROOM * (all.length + 1)) / across, (size.h - HEAD - ROOM) / height),
      );
  const [error] = editor.errorsOf(id);
  return (
    <Cover
      label={`${name} at several widths`}
      spoken={state.spoken}
      onLeave={widths.close}
      commands
    >
      <Toolbar className="dz-playbar" role="toolbar" aria-label="Widths" onKeyDown={(e) => rove(e)}>
        <span className="dz-playbar-name">{name}</span>
        <SamplePick editor={editor} state={state} artboard={id} />
        <ToolbarButton label="Actual size" pressed={whole} onClick={() => setWhole(!whole)}>
          <ScanSearch size={16} aria-hidden="true" />
        </ToolbarButton>
        <ToolbarSeparator />
        <ToolbarButton label="Close" shortcut="Escape" onClick={widths.close}>
          <X size={16} aria-hidden="true" />
        </ToolbarButton>
      </Toolbar>
      <div ref={row} className="dz-widths" role="group" aria-label="Widths, from narrow to wide">
        {all.map((w) => {
          const problem =
            state.widths!.broken[frameAt(w.width)] ??
            (state.drawn[id]?.code ? undefined : error?.message);
          return (
            <section key={w.width} style={{ width: w.width * scale }}>
              <h2>
                {/* With no room for both, the number says more. */}
                <b data-hidden={w.width * scale < w.name.length * 8 + 40 || undefined}>
                  {w.name}
                </b>{' '}
                <span>{w.width}</span>
              </h2>
              <div className="dz-width" style={{ height: height * scale }}>
                <div
                  key={state.kitTurn}
                  style={{ width: w.width, height, transform: `scale(${scale})` }}
                >
                  <ArtboardFrame
                    host={widths}
                    id={frameAt(w.width)}
                    name={`${name}, ${w.width} wide`}
                    width={w.width}
                    height={height}
                    reachable
                  />
                  {problem && <BrokenScreen problem={problem} />}
                </div>
              </div>
            </section>
          );
        })}
      </div>
    </Cover>
  );
}

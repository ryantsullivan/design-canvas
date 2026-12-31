import { TextArea, Toolbar, ToolbarButton } from '@canvas/design';
import { Bold } from '../icons';
import { useEffect, useLayoutEffect, useRef, useState, type ClipboardEvent } from 'react';
import { toScreen } from '../view';
import { stepsBack, undoneNow } from '../wordSteps';
import { inkOf } from './colors';
import { nameOf, type BoardEditor, type State } from './editor';
import { besideTitle, boxOf, holdsWords, isBold, titleLine, type Item } from './items';
import { pressed, sendsWords, UNDO } from '../commands';
import { boldIn, piecesOf } from './bolds';
import { htmlOf, pastedOf } from './pasted';
import { hasNext } from './next';
import { spotOn } from './lines';
import { room } from './shapes';
import { boldWidth, isRtl, lineOf } from './letters';
import { linesOf, sizeOf, widthAt } from './words';

/** The words of an item as a field, just where the board shows them. */
export function WordsField({
  editor,
  state,
  item,
}: {
  editor: BoardEditor;
  state: State;
  item: Item;
}) {
  const field = useRef<HTMLTextAreaElement>(null);
  const typed = useRef(false);
  // The words of an arrow stay where they were opened, however long they get. Then they go where there is room.
  const [opened] = useState(() => {
    const path = item.type === 'arrow' && editor.lines.of(item).path;
    return path ? spotOn(path) : { x: 0, y: 0 };
  });
  /** How many steps of the typing are taken back just now. */
  const undone = useRef(0);
  useLayoutEffect(() => {
    field.current!.focus({ preventScroll: true });
    // Words that a key began go after those that are there. Otherwise all of them are picked.
    const { length } = field.current!.value;
    if (editor.goesOn) field.current!.setSelectionRange(length, length);
    else field.current!.select();
  }, [editor]);
  // A press anywhere else, or on another window, is the end of it.
  useEffect(() => () => editor.stopWriting(item.id), [editor, item.id]);

  /** Some of the words, not all of them, that are marked. */
  const [marked, setMarked] = useState<[from: number, to: number] | null>(null);
  const someOf = (el: HTMLTextAreaElement): [number, number] | null => {
    const { value, selectionStart, selectionEnd } = el;
    const all = value.slice(selectionStart, selectionEnd);
    const words = all.trim();
    // The spaces beside a word are not part of it.
    const from = selectionStart + all.length - all.trimStart().length;
    return holdsWords(item) && words && words !== value.trim() ? [from, from + words.length] : null;
  };

  const { view } = state;
  const box = boxOf(item);
  const inside = room(item, box);
  let at = inside;
  let size = sizeOf(item, box);
  let line = lineOf(size);
  if (item.type === 'section') {
    const title = titleLine(box, view.zoom);
    const off = besideTitle(view.zoom);
    size = title.size;
    line = 1.2 * size;
    // All of it can be seen while it is written, also where the title is cut.
    const w = Math.max(80, box.w - off, (boldWidth(item.text ?? '') + 1) * size);
    const x = isRtl(item.text) ? box.x + box.w - 40 - w : box.x + 40;
    at = { x, y: title.y + title.h / 14, w, h: line };
  } else if (item.type === 'arrow') {
    at = { x: opened.x - 100, y: opened.y - 12, w: 200, h: 24 };
    size = 14;
  } else if (item.type === 'shape') {
    // In the middle, as it is drawn, and down from there as it grows.
    const tall = Math.min(inside.h, linesOf(item, widthAt(inside.w, size)).length * line);
    at = { ...inside, y: inside.y + (inside.h - tall) / 2, h: tall };
  }
  const shown = toScreen(view, at);
  const oneLine = item.type === 'section' || item.type === 'arrow';
  const over = toScreen(view, box);
  const style = {
    left: shown.x,
    top: shown.y,
    width: shown.w,
    height: shown.h + 2,
    fontSize: size * view.zoom,
    lineHeight: `${line * view.zoom}px`,
    ...inkOf(item, state.items.values()),
    ...(isBold(item) ? { fontWeight: 600 } : {}),
  };
  const bold = boldIn(item);
  /** Copied, the bold words are still bold where they are pasted. */
  const copy = (e: ClipboardEvent<HTMLTextAreaElement>) => {
    const { value, selectionStart: from, selectionEnd: to } = e.currentTarget;
    const all = isBold(item) ? [[0, value.length] as [number, number]] : bold;
    if (from === to || !all.some(([a, b]) => a < to && b > from)) return;
    e.preventDefault();
    e.clipboardData.setData('text/plain', value.slice(from, to));
    e.clipboardData.setData('text/html', htmlOf(value, all, from, to));
    if (e.type === 'cut') document.execCommand('delete');
  };
  const paste = (e: ClipboardEvent<HTMLTextAreaElement>) => {
    if (!holdsWords(item)) return;
    const { clipboardData: data, currentTarget: el } = e;
    const text = data.getData('text/plain').replace(/\r\n?/g, '\n');
    const said = pastedOf(data.getData('text/html'), text);
    if (said.text === text && said.bolds.length === 0) return;
    e.preventDefault();
    const at = el.selectionStart;
    // The address of a link is on a line of its own, and not run into what comes after it.
    const ends = said.text !== text && /^[^\n]/.test(el.value.slice(el.selectionEnd)) ? '\n' : '';
    // As if it was typed, so that the browser can take it back.
    document.execCommand('insertText', false, said.text + ends);
    editor.boldPasted(
      item.id,
      said.bolds.map(([a, b]) => [at + a, at + b]),
    );
  };
  return (
    <>
      <TextArea
        ref={field}
        className="dz-words"
        data-kind={item.type}
        dir={isRtl(item.text) ? 'rtl' : 'ltr'}
        aria-label={
          item.type === 'section'
            ? 'Title of the section'
            : item.type === 'arrow'
              ? 'Label of the arrow'
              : `Words of the ${nameOf(item).toLowerCase()}`
        }
        style={style}
        value={item.text ?? ''}
        placeholder={item.type === 'text' ? 'Write something' : ''}
        onChange={(e) => {
          typed.current = true;
          undone.current = undoneNow(undone.current, e.nativeEvent);
          editor.type(item.id, oneLine ? e.target.value.replace(/\n/g, ' ') : e.target.value);
        }}
        onCopy={copy}
        onCut={copy}
        onPaste={paste}
        onPointerDown={(e) => e.stopPropagation()}
        onDoubleClick={(e) => e.stopPropagation()}
        onBlur={() => editor.stopWriting(item.id)}
        onSelect={(e) => {
          const now = someOf(e.currentTarget);
          if (String(now) !== String(marked)) setMarked(now);
        }}
        onKeyDown={(e) => {
          if (e.nativeEvent.isComposing) return;
          const some = pressed(e.nativeEvent, 'Mod-B') && someOf(e.currentTarget);
          if (some) {
            e.preventDefault();
            e.stopPropagation();
            editor.boldMarked(...some);
            return;
          }
          if (pressed(e.nativeEvent, UNDO)) {
            e.preventDefault();
            e.stopPropagation();
            const el = e.currentTarget;
            const step = (way: 'undo' | 'redo') => {
              const was = el.value;
              document.execCommand(way);
              return el.value !== was;
            };
            // The browser's undo is for the whole page, so it is asked only for what was typed in this field.
            if ((typed.current && step('undo')) || e.repeat) return;
            // With nothing left to take back in the words, it goes on with what was done before them. What was
            // typed comes back first, as a step of the board that is taken back too, for redo to bring it again.
            const again = typed.current ? stepsBack(undone.current, () => step('redo')) : 0;
            editor.undoWords(item.id, again > 0);
            editor.focusCanvas();
            return;
          }
          if (sendsWords(e) && hasNext(item)) {
            e.preventDefault();
            e.stopPropagation();
            // Held down, it would fill the board.
            if (!e.repeat) editor.next();
            return;
          }
          const done =
            e.key === 'Escape' || sendsWords(e) || (e.key === 'Enter' && oneLine && !e.altKey);
          if (!done && e.key !== 'Tab') return;
          e.preventDefault();
          e.stopPropagation();
          editor.stopWriting();
          editor.focusCanvas();
        }}
      />
      {bold.length > 0 && (
        // A field shows all of its words alike. The bold ones are drawn over it, thicker and as wide as they
        // are there, so that the caret and the lines stay where they are.
        <div
          className="dz-words dz-words-bold"
          data-kind={item.type}
          dir={isRtl(item.text) ? 'rtl' : 'ltr'}
          style={style}
          aria-hidden="true"
        >
          {piecesOf(item.text ?? '', 0, bold).map(({ words, bold }, i) =>
            bold ? <b key={i}>{words}</b> : <span key={i}>{words}</span>,
          )}
        </div>
      )}
      {marked && (
        <div
          className="dz-floating"
          style={{ left: over.x + over.w / 2 - 20, top: Math.max(8, over.y - 48) }}
          // The words keep the keyboard, and stay marked.
          onMouseDown={(e) => e.preventDefault()}
          onPointerDown={(e) => e.stopPropagation()}
          onDoubleClick={(e) => e.stopPropagation()}
        >
          <Toolbar role="toolbar" aria-label="Marked words">
            <ToolbarButton
              label="Bold"
              shortcut="Mod-B"
              pressed={
                isBold(item) || boldIn(item).some(([a, b]) => a <= marked[0] && b >= marked[1])
              }
              onClick={() => editor.boldMarked(...marked)}
            >
              <Bold size={16} aria-hidden="true" />
            </ToolbarButton>
          </Toolbar>
        </div>
      )}
    </>
  );
}

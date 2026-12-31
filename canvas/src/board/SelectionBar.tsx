import { useCallback, useContext, useState } from 'react';
import {
  Menu,
  MenuItem,
  MenuRadioGroup,
  MenuRadioItem,
  MenuSeparator,
  Toolbar,
  ToolbarButton,
  ToolbarSeparator,
} from '@canvas/design';
import { AskClaude, SIDES } from '../FloatingBar';
import {
  AlignHorizontalDistributeCenter,
  AlignStartVertical,
  AlignVerticalDistributeCenter,
  Bold,
  BringToFront,
  Copy,
  Group,
  LockOpen,
  MessageSquare,
  Plus,
  SendToBack,
  Shapes,
  Spline,
  Trash2,
  Type,
} from '../icons';
import { useHandBack } from '../handBack';
import { rove } from '../roving';
import { besidePanel, Lying } from '../Side';
import { onScreen, useTellsPlace } from '../barPlace';
import { around, contains, meets, type Box } from '../geometry';
import { useDark } from '../TopBar';
import { pinsOf, useTalk } from '../Comments';
import { reviewBarIn } from '../Suggestions';
import { toScreen } from '../view';
import { titlesOf } from './titles';
import { cardsOn, MARK, marksOf } from './BoardSuggestions';
import { barAt } from './bar';
import { hasFill, shownOn, usual } from './colors';
import { canWrite, type BoardEditor, type State } from './editor';
import { boxOf, holdsWords, titleBox, type Color, type Item } from './items';
import { NAMED_SIZES, SIZE } from './letters';
import { middle } from './shapes';
import { ShapeTiles } from './Tiles';
import { givenSize } from './words';

export const COLORS: Color[] = [
  'yellow',
  'orange',
  'red',
  'pink',
  'purple',
  'blue',
  'teal',
  'green',
  'grey',
  'white',
];

export const hasColor = (i: Item) => !['image', 'video', 'sticker'].includes(i.type);

export const isShape = (i: Item) => i.type === 'shape';
export const isArrow = (i: Item) => i.type === 'arrow';
/** What the action that opens an item's words is called. */
export const writes = (i: Item): string =>
  i.type === 'section' ? 'Edit the title' : 'Edit the words';

/** What all of them have in common, or nothing. */
const shared = (of: Item[], key: 'shape' | 'route' | 'heads', none: string): string => {
  const all = new Set(of.map((i) => i[key] ?? none));
  return all.size === 1 ? [...all][0]! : '';
};
const colorOf = (items: Item[]): string => {
  const colors = new Set(items.map((i) => i.color ?? usual(i.type)));
  return colors.size === 1 ? [...colors][0]! : '';
};

// The choices for what is selected, for any menu.

export function Colors({ editor }: { editor: BoardEditor }) {
  const items = editor.picked.filter(hasColor);
  const shown = shownOn(items, editor.getState().order, useDark());
  // For lines, the one that most of them have comes first.
  const all: Color[] = items.some(hasFill) ? COLORS : ['white', ...COLORS.slice(0, -1)];
  return (
    <MenuRadioGroup
      value={colorOf(items)}
      onValueChange={(c) => editor.style({ color: c as Color }, hasColor)}
    >
      {all.map((c) => {
        const { name, look, says } = shown(c);
        return (
          <MenuRadioItem key={c} value={c}>
            <span className="dz-color">
              <span className="dz-dot" style={{ background: look }} aria-hidden="true" />
              {name}
              {says && <span className="dz-says">{says}</span>}
            </span>
          </MenuRadioItem>
        );
      })}
    </MenuRadioGroup>
  );
}

export function ShapeKinds({ editor }: { editor: BoardEditor }) {
  return (
    <ShapeTiles
      value={shared(editor.picked.filter(isShape), 'shape', 'rectangle')}
      onShape={(shape) => editor.style({ shape }, isShape)}
    />
  );
}

export function Lines({ editor }: { editor: BoardEditor }) {
  const arrows = editor.picked.filter(isArrow);
  return (
    <>
      <MenuRadioGroup
        value={shared(arrows, 'route', 'elbow')}
        onValueChange={(r) => editor.style({ route: r as Item['route'] }, isArrow)}
      >
        <MenuRadioItem value="elbow">With corners</MenuRadioItem>
        <MenuRadioItem value="straight">Straight</MenuRadioItem>
        <MenuRadioItem value="curved">Curved</MenuRadioItem>
      </MenuRadioGroup>
      <MenuSeparator />
      <MenuRadioGroup
        value={shared(arrows, 'heads', 'end')}
        onValueChange={(h) => editor.style({ heads: h as Item['heads'] }, isArrow)}
      >
        <MenuRadioItem value="end">Head at the end</MenuRadioItem>
        <MenuRadioItem value="both">Heads at both ends</MenuRadioItem>
        <MenuRadioItem value="none">No heads</MenuRadioItem>
      </MenuRadioGroup>
      <MenuSeparator />
      <MenuItem
        onSelect={() =>
          editor.style({ dashed: arrows.every((i) => i.dashed) ? undefined : true }, isArrow)
        }
      >
        {arrows.every((i) => i.dashed) ? 'Make it solid' : 'Make it dashed'}
      </MenuItem>
    </>
  );
}

/** The size of the words of all of them: 0 for one that is worked out, or nothing when they differ. */
const sizeOfAll = (items: Item[]): string => {
  const sizes = new Set(items.map((i) => givenSize(i) ?? (i.type === 'note' ? 0 : SIZE)));
  return sizes.size === 1 ? String([...sizes][0]) : '';
};

export function Sizes({ editor }: { editor: BoardEditor }) {
  const words = editor.picked.filter(holdsWords);
  const now = sizeOfAll(words);
  const other = now && now !== '0' && !NAMED_SIZES.some(({ size }) => String(size) === now);
  return (
    <MenuRadioGroup value={now} onValueChange={(size) => editor.setSize(Number(size) || undefined)}>
      {words.some((i) => i.type === 'note') && (
        <MenuRadioItem value="0">
          <span className="dz-size">
            Automatic <span>Fills the note</span>
          </span>
        </MenuRadioItem>
      )}
      {NAMED_SIZES.map(({ name, size }) => (
        <MenuRadioItem key={size} value={String(size)}>
          <span className="dz-size">
            {name} <span>{size}</span>
          </span>
        </MenuRadioItem>
      ))}
      {other && (
        <MenuRadioItem value={now}>
          <span className="dz-size">
            As it is <span>{now}</span>
          </span>
        </MenuRadioItem>
      )}
    </MenuRadioGroup>
  );
}

/** What can be done with what is selected, just above it. */
export function SelectionBar({
  editor,
  state,
  onPlace,
}: {
  editor: BoardEditor;
  state: State;
  /** Where it is, or null when it does not show. */
  onPlace: (box: Box | null) => void;
}) {
  const { view, window: room, selection } = state;
  const back = useHandBack(() => editor.focusCanvas());
  const [size, setSize] = useState({ w: 0, h: 0 });
  const dark = useDark();
  const talk = useTalk(editor.talk);
  const lying = useContext(Lying);
  const lies = useTellsPlace(onPlace);
  const bar = useCallback(
    (el: HTMLDivElement | null) => {
      lies.current = el;
      if (!el) return;
      const measure = () => setSize({ w: el.offsetWidth, h: el.offsetHeight });
      measure();
      const watch = new ResizeObserver(measure);
      watch.observe(el);
      return () => watch.disconnect();
    },
    [lies],
  );
  // The words of an arrow may stand beside it.
  const written = editor.picked.flatMap((i) => (i.type === 'arrow' && i.text ? [i.id] : []));
  const texts = written.slice(0, 20).flatMap((id) => editor.middleOf(id, 0) ?? []);
  const picked = selection.length > 0 ? editor.selectedBox() : null;
  const box = picked && around([picked, ...texts]);
  // An open comment is what the person is at, and it lies there.
  if (!box || !editor.editable || talk.open || talk.draft) return null;
  const at = toScreen(view, box);
  if (at.x > room.w || at.y > room.h || at.x + at.w < 0 || at.y + at.h < 0) return null;
  const chosen = new Set(selection);
  const others: Box[] = [];
  const own: Box[] = [];
  for (const i of state.order) {
    if (i.type === 'arrow' || i.type === 'stroke') continue;
    // Of a section only its title is to be kept in view.
    const box = i.type === 'section' ? titleBox(i, boxOf(i), view.zoom) : boxOf(i);
    const b = box && toScreen(view, box);
    if (!b || !meets(b, { x: 0, y: 0, ...room })) continue;
    if (chosen.has(i.id)) own.push(b);
    // One that what is selected lies on is no neighbor.
    else if (!contains(b, middle(at)) || b.w * b.h < at.w * at.h) others.push(b);
  }
  if (state.suggestions.length > 0) {
    for (const { spot } of marksOf(editor, state))
      others.push({ x: spot.x - MARK / 2, y: spot.y - MARK / 2, w: MARK, h: MARK });
    others.push(reviewBarIn(room, lying));
  }
  others.push(...cardsOn(editor, state, lying));
  others.push(...pinsOf(talk, editor.find, view, titlesOf(state)));
  // The comments lie on the right.
  const clear = { ...room, w: besidePanel(room.w, lying).w };
  const { left, top } = barAt(size, at, others, clear, own.length > 0 ? own : [at]);

  const items = editor.free;
  const locked = editor.isLocked;
  const only = items.length === 1 ? items[0]! : null;
  const colored = items.filter(hasColor);
  const color = colorOf(colored) as Color | '';
  const shown = color ? shownOn(colored, state.order, dark)(color) : null;
  const words = items.filter(holdsWords);
  const sized = sizeOfAll(words);
  const said = sized === '' ? 'Mixed' : sized === '0' ? 'Auto' : sized;
  return (
    <div
      ref={bar}
      className="dz-floating"
      style={{ left, top, maxWidth: clear.w - 16 }}
      {...back}
      onPointerDown={(e) => {
        e.stopPropagation();
        back.onPointerDown(e);
      }}
      onDoubleClick={(e) => e.stopPropagation()}
    >
      <Toolbar role="toolbar" aria-label="Selection" onKeyDown={rove}>
        {locked && (
          <ToolbarButton label="Unlock" shortcut="Mod-Shift-L" onClick={editor.toggleLock}>
            <LockOpen size={16} aria-hidden="true" />
          </ToolbarButton>
        )}
        {only && canWrite(only) && (
          <ToolbarButton
            label={writes(only)}
            shortcut="Enter"
            onClick={() => editor.startWriting(only.id)}
          >
            <Type size={16} aria-hidden="true" />
          </ToolbarButton>
        )}
        {colored.length > 0 && (
          <Menu
            align="center"
            label="Color"
            keepOff={() => onScreen(lies.current, at)}
            trigger={
              <button
                type="button"
                className="dc-bubble-button"
                aria-label={shown ? `Color, ${(shown.says ?? shown.name).toLowerCase()}` : 'Color'}
              >
                <span
                  className="dz-dot"
                  style={shown ? { background: shown.look } : undefined}
                  aria-hidden="true"
                />
              </button>
            }
          >
            <Colors editor={editor} />
          </Menu>
        )}
        {words.length > 0 && (
          <>
            <Menu
              align="center"
              label="Text size"
              trigger={
                <button
                  type="button"
                  className="dc-bubble-button dc-bubble-button-wide"
                  aria-label={`Text size, ${said}`}
                >
                  {said}
                </button>
              }
            >
              <Sizes editor={editor} />
            </Menu>
            <ToolbarButton
              label="Bold"
              shortcut="Mod-B"
              pressed={editor.isBold}
              onClick={editor.toggleBold}
            >
              <Bold size={16} aria-hidden="true" />
            </ToolbarButton>
          </>
        )}
        {items.some(isShape) && (
          <Menu
            align="center"
            label="Shape"
            trigger={
              <button type="button" className="dc-bubble-button" aria-label="Shape">
                <Shapes size={16} aria-hidden="true" />
              </button>
            }
          >
            <ShapeKinds editor={editor} />
          </Menu>
        )}
        {items.some(isArrow) && (
          <Menu
            align="center"
            label="Line"
            trigger={
              <button type="button" className="dc-bubble-button" aria-label="Line">
                <Spline size={16} aria-hidden="true" />
              </button>
            }
          >
            <Lines editor={editor} />
          </Menu>
        )}
        {editor.canAlign() && (
          <Menu
            align="center"
            label="Align"
            trigger={
              <button type="button" className="dc-bubble-button" aria-label="Align">
                <AlignStartVertical size={16} aria-hidden="true" />
              </button>
            }
          >
            {SIDES.map(({ side, label, keys, Icon }) => (
              <MenuItem
                key={side}
                shortcut={keys}
                icon={<Icon size={16} aria-hidden="true" />}
                onSelect={() => editor.align(side)}
              >
                {label}
              </MenuItem>
            ))}
            {editor.canDistribute && (
              <>
                <MenuItem
                  shortcut="Alt-Shift-H"
                  icon={<AlignHorizontalDistributeCenter size={16} aria-hidden="true" />}
                  onSelect={() => editor.distribute('x')}
                >
                  Even gaps across
                </MenuItem>
                <MenuItem
                  shortcut="Alt-Shift-V"
                  icon={<AlignVerticalDistributeCenter size={16} aria-hidden="true" />}
                  onSelect={() => editor.distribute('y')}
                >
                  Even gaps down
                </MenuItem>
              </>
            )}
          </Menu>
        )}
        {editor.canGroup && (
          <ToolbarButton label="Group" shortcut="Mod-G" onClick={editor.group}>
            <Group size={16} aria-hidden="true" />
          </ToolbarButton>
        )}
        {editor.canGoOn && (
          <ToolbarButton
            label={only?.type === 'shape' ? 'Add the next shape' : 'Add the next note'}
            shortcut="Mod-Enter"
            onClick={editor.next}
          >
            <Plus size={16} aria-hidden="true" />
          </ToolbarButton>
        )}
        {items.some((i) => i.type !== 'arrow' && i.type !== 'section') && (
          <Menu
            align="center"
            label="Order"
            trigger={
              <button type="button" className="dc-bubble-button" aria-label="Order">
                <BringToFront size={16} aria-hidden="true" />
              </button>
            }
          >
            <MenuItem
              shortcut="Alt-Shift-F"
              icon={<BringToFront size={16} aria-hidden="true" />}
              onSelect={() => editor.stack('front')}
            >
              Bring to the front
            </MenuItem>
            <MenuItem
              shortcut="Alt-Shift-B"
              icon={<SendToBack size={16} aria-hidden="true" />}
              onSelect={() => editor.stack('back')}
            >
              Send to the back
            </MenuItem>
          </Menu>
        )}
        <ToolbarButton label="Duplicate" shortcut="Mod-D" onClick={editor.duplicate}>
          <Copy size={16} aria-hidden="true" />
        </ToolbarButton>
        {!locked && (
          <ToolbarButton label="Delete" shortcut="Delete" onClick={editor.remove}>
            <Trash2 size={16} aria-hidden="true" />
          </ToolbarButton>
        )}
        <ToolbarSeparator />
        <ToolbarButton label="Comment" shortcut="Alt-M" onClick={editor.commentOnSelection}>
          <MessageSquare size={16} aria-hidden="true" />
        </ToolbarButton>
        <AskClaude onClick={editor.askAboutSelection} />
      </Toolbar>
      <span className="dc-sr-only">{selection.length} selected</span>
    </div>
  );
}

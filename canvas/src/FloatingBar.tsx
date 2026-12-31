import { useCallback, useContext, useState } from 'react';
import {
  Menu,
  MenuItem,
  MenuSeparator,
  Toolbar,
  ToolbarButton,
  ToolbarSeparator,
} from '@canvas/design';
import { onScreen, useTellsPlace } from './barPlace';
import { beside } from './beside';
import { KeepOff } from './BesideView';
import type { Artboard } from './design';
import type { Editor, State } from './editor';
import { meets, type Point, type Side } from './geometry';
import {
  AlignCenterHorizontal,
  AlignCenterVertical,
  AlignEndHorizontal,
  AlignEndVertical,
  AlignHorizontalDistributeCenter,
  AlignStartHorizontal,
  AlignStartVertical,
  AlignVerticalDistributeCenter,
  ArrowDown,
  ArrowLeft,
  ArrowRight,
  ArrowUp,
  Copy,
  CornerLeftUp,
  Group,
  MessageSquare,
  MoreHorizontal,
  MonitorSmartphone,
  Play,
  Replace,
  Sparkles,
  Trash2,
  Ungroup,
} from './icons';
import { flipOf } from './insert';
import { ColourField, lookOf, LengthField } from './PickedLook';
import type { Box } from './protocol';
import { useHandBack } from './handBack';
import { rove } from './roving';
import { pinsOf, useTalk } from './Comments';
import { findBarIn } from './Find';
import { besidePanel, Lying } from './Side';
import { cardsOf, changedOn, shownOn } from './Suggestions';
import { namesOf } from './labels';
import { DOCK, toScreen } from './view';
import { EDITS } from './edits';
import { standOff } from './handles';

export const SIDES: { side: Side; label: string; keys: string; Icon: typeof Copy }[] = [
  { side: 'left', label: 'Align left', keys: 'Alt-A', Icon: AlignStartVertical },
  { side: 'center', label: 'Align centers across', keys: 'Alt-H', Icon: AlignCenterVertical },
  { side: 'right', label: 'Align right', keys: 'Alt-D', Icon: AlignEndVertical },
  { side: 'top', label: 'Align top', keys: 'Alt-W', Icon: AlignStartHorizontal },
  { side: 'middle', label: 'Align centers down', keys: 'Alt-V', Icon: AlignCenterHorizontal },
  { side: 'bottom', label: 'Align bottom', keys: 'Alt-S', Icon: AlignEndHorizontal },
];

/** How the one picked element lies in the flow of what holds it, when it can change places there. */
export function orderOf(editor: Editor): Order | null {
  const picked = editor.picked();
  const [only, ...more] = picked?.elements ?? [];
  const node = picked?.nodes[0];
  if (!only?.direct || more.length > 0 || !node?.parent || node.free) return null;
  const around = editor.node(picked!.artboard, node.parent);
  const lays = around?.lays ?? 'column';
  const ways = lays === 'row' ? WAYS.row : WAYS.column;
  const [back, on] = flipOf(around) === (lays === 'row' ? 'x' : 'y') ? [ways[1], ways[0]] : ways;
  return { back, on };
}

/** The arrow key that takes something a place back in its order, and the one that takes it on. */
interface Order {
  back: Way;
  on: Way;
}
interface Way {
  Icon: typeof Copy;
  key: string;
  sign: string;
  by: Point;
}
const WAYS: Record<'row' | 'column', [Way, Way]> = {
  row: [
    { Icon: ArrowLeft, key: 'Alt-ArrowLeft', sign: 'Alt-←', by: { x: -1, y: 0 } },
    { Icon: ArrowRight, key: 'Alt-ArrowRight', sign: 'Alt-→', by: { x: 1, y: 0 } },
  ],
  column: [
    { Icon: ArrowUp, key: 'Alt-ArrowUp', sign: 'Alt-↑', by: { x: 0, y: -1 } },
    { Icon: ArrowDown, key: 'Alt-ArrowDown', sign: 'Alt-↓', by: { x: 0, y: 1 } },
  ],
};

/** The last thing on every toolbar, and the one in Claude's color. */
export function AskClaude({ onClick }: { onClick: () => void }) {
  return (
    <ToolbarButton label="Ask AI" shortcut="Alt-Shift-A" wide tone="claude" onClick={onClick}>
      <Sparkles size={16} aria-hidden="true" />
      Ask AI
    </ToolbarButton>
  );
}

/** What the artboards have around the selection that the toolbar should leave in view, on the screen. */
function inTheWay(editor: Editor, state: State, artboard: Artboard): Box[] {
  const { design, layouts, selection, view } = state;
  const parents = new Map((layouts[artboard.id]?.nodes ?? []).map((n) => [n.key, n.parent]));
  // What holds the selection lies all around it.
  const around = new Set<string>();
  for (let key = selection.keys[0] ?? null; key; key = parents.get(key) ?? null) around.add(key);
  // It can reach over what is beside its own artboard.
  const seen = design.artboards.flatMap((a) => {
    const box = editor.shownBox(a);
    if (!meets(toScreen(view, box), { x: 0, y: 0, ...state.window })) return [];
    return shownOn(editor, state, a.id, box, a === artboard ? around : undefined);
  });
  // The artboards next to it have names too. Its own is followed by its signs and Play, in the same row.
  const names = namesOf(editor, state);
  const own = design.artboards.indexOf(artboard);
  if (selection.keys.length === 0 && names[own])
    names[own].w = artboard.name.length * 8 + 12 + SIGNS;
  return [...names, ...seen];
}
/** What the signs beside the name of an artboard and its Play button take together. */
const SIGNS = 130;

/** The actions for what is selected, just above it. */
export function FloatingBar({
  editor,
  state,
  onPlace,
}: {
  editor: Editor;
  state: State;
  /** Where it is, or null when it does not show. */
  onPlace: (box: Box | null) => void;
}) {
  const { selection, view, window: room } = state;
  const back = useHandBack(() => editor.focusCanvas());
  const talk = useTalk(editor.talk);
  const lying = useContext(Lying);
  const [size, setSize] = useState({ w: 0, h: 0 });
  const shown = useTellsPlace(onPlace);
  const bar = useCallback(
    (el: HTMLDivElement | null) => {
      shown.current = el;
      if (!el) return;
      const measure = () => setSize({ w: el.offsetWidth, h: el.offsetHeight });
      measure();
      const watch = new ResizeObserver(measure);
      watch.observe(el);
      return () => watch.disconnect();
    },
    [shown],
  );
  const box = editor.selectedBox();
  const { open, draft } = talk;
  // Nothing in it works while the canvas is away. An open comment is what the person is at, and it lies there.
  if (open || draft || !box || room.w === 0 || state.connection === 'offline') return null;
  const at = toScreen(view, box);
  // Out of view with what it is about.
  if (at.x > room.w || at.y > room.h || at.x + at.w < 0 || at.y + at.h < 0) return null;

  const artboard = editor.current;
  const picked = editor.picked();
  const only = picked?.elements.length === 1 ? picked.elements[0]! : null;
  const node = only && picked!.nodes[0];
  const edits = node && editor.editsOf(picked!.artboard, node.key);
  const EditIcon = edits && EDITS[edits].Icon;
  const { cards, rest } = cardsOf(editor, state, lying);
  const { finding } = state;
  const found = finding?.found ? [toScreen(view, finding.found)] : [];
  const keepOff = finding ? [...cards, findBarIn(room, lying), ...found] : cards;
  const own =
    artboard && !picked && namesOf(editor, state)[state.design.artboards.indexOf(artboard)];
  const free = besidePanel(room.w, lying);
  const { x: left, y: top } = beside(
    at,
    size,
    { x: free.x + 8, y: 8, w: free.w - 16, h: room.h - DOCK - 16 },
    {
      // Off the handles, which stand away from something small. Several artboards have a name each, which this
      // goes over.
      lift: picked ? Math.max(10, standOff(at.h) + 14) : artboard ? 8 : 34,
      // Over the name of an artboard, and not at its foot.
      ...(artboard && !picked && { further: 40 }),
      keepOff,
      // For something picked in what a suggestion changes, the bar is wanted there.
      ...(artboard && !picked && { wanted: changedOn(editor, state, artboard) }),
      ...(own && { name: own }),
      inTheWay: [
        ...rest,
        ...pinsOf(talk, editor.find, view, namesOf(editor, state)),
        ...(artboard ? inTheWay(editor, state, artboard) : []),
      ],
    },
  );

  // With no room beside a card it stays away. All that it does is in the menus and on the keyboard too. It is still
  // there to be measured, since the next one can be narrower.
  const here = { x: left, y: top, w: Math.min(size.w, free.w - 16), h: size.h };
  const away = keepOff.some((b) => meets(b, here));

  const about = () => onScreen(shown.current, at);

  const look = lookOf(editor, state);
  const sides = SIDES.filter(({ side }) => editor.canAlign(side));
  const order = orderOf(editor);
  return (
    <div
      ref={bar}
      className="dz-floating"
      style={{ left, top, maxWidth: free.w - 16, visibility: away ? 'hidden' : undefined }}
      {...back}
      onPointerDown={(e) => {
        e.stopPropagation();
        back.onPointerDown(e);
      }}
      onDoubleClick={(e) => e.stopPropagation()}
    >
      <Toolbar role="toolbar" aria-label="Selection" onKeyDown={rove}>
        {picked ? (
          <>
            {EditIcon && (
              <ToolbarButton
                label={EDITS[edits].label}
                shortcut="Enter"
                onClick={() => editor.retype(picked.artboard, node!.key)}
              >
                <EditIcon size={16} aria-hidden="true" />
              </ToolbarButton>
            )}
            {editor.incoming.picture() && (
              <ToolbarButton label="Replace picture" onClick={editor.incoming.choosePicture}>
                <Replace size={16} aria-hidden="true" />
              </ToolbarButton>
            )}
            <KeepOff.Provider value={about}>
              {look?.holdsWords && (
                <LengthField
                  editor={editor}
                  state={state}
                  look={look}
                  bar
                  of="fontSize"
                  label="Text size"
                />
              )}
              {look?.hasColour && (
                <ColourField editor={editor} state={state} look={look} of="text" bar />
              )}
              {look?.hasFill && (
                <ColourField editor={editor} state={state} look={look} of="fill" bar />
              )}
            </KeepOff.Provider>
          </>
        ) : (
          artboard && (
            <>
              <ToolbarButton
                label="Play from here"
                shortcut="Alt-Enter"
                wide
                onClick={() => editor.player.play(artboard.id)}
              >
                <Play size={16} aria-hidden="true" />
                Play
              </ToolbarButton>
              <ToolbarButton
                label="See at several widths"
                shortcut="W"
                onClick={() => editor.widths.open(artboard.id)}
              >
                <MonitorSmartphone size={16} aria-hidden="true" />
              </ToolbarButton>
            </>
          )
        )}
        {sides.length > 0 && (
          <Menu
            align="center"
            label="Align"
            trigger={
              <button type="button" className="dc-bubble-button" aria-label="Align">
                <AlignStartVertical size={16} aria-hidden="true" />
              </button>
            }
          >
            {sides.map(({ side, label, keys, Icon }) => (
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
        {picked && picked.elements.length > 1 && editor.canGroup && (
          <ToolbarButton label="Group" shortcut="Mod-G" onClick={editor.group}>
            <Group size={16} aria-hidden="true" />
          </ToolbarButton>
        )}
        {editor.canUngroup && (
          <ToolbarButton label="Ungroup" shortcut="Mod-Shift-G" onClick={editor.ungroup}>
            <Ungroup size={16} aria-hidden="true" />
          </ToolbarButton>
        )}
        <ToolbarButton label="Duplicate" shortcut="Mod-D" onClick={editor.duplicate}>
          <Copy size={16} aria-hidden="true" />
        </ToolbarButton>
        <ToolbarButton label="Delete" shortcut="Delete" onClick={editor.remove}>
          <Trash2 size={16} aria-hidden="true" />
        </ToolbarButton>
        {node?.parent && (
          <Menu
            align="end"
            label="More"
            trigger={
              <button type="button" className="dc-bubble-button" aria-label="More">
                <MoreHorizontal size={16} aria-hidden="true" />
              </button>
            }
          >
            {order && (
              <>
                <MenuItem
                  shortcut={order.back.sign}
                  icon={<order.back.Icon size={16} aria-hidden="true" />}
                  onSelect={() => editor.arrow(order.back.by, false)}
                >
                  Move back one place
                </MenuItem>
                <MenuItem
                  shortcut={order.on.sign}
                  icon={<order.on.Icon size={16} aria-hidden="true" />}
                  onSelect={() => editor.arrow(order.on.by, false)}
                >
                  Move on one place
                </MenuItem>
                <MenuSeparator />
              </>
            )}
            <MenuItem
              shortcut="Shift-Enter"
              icon={<CornerLeftUp size={16} aria-hidden="true" />}
              onSelect={() =>
                editor.select({ artboards: [picked!.artboard], keys: [node.parent!] })
              }
            >
              Select what holds it
            </MenuItem>
          </Menu>
        )}
        {selection.artboards.length > 0 && (
          <>
            <ToolbarSeparator />
            <ToolbarButton label="Comment" shortcut="Alt-M" onClick={editor.commentOnSelection}>
              <MessageSquare size={16} aria-hidden="true" />
            </ToolbarButton>
            <AskClaude onClick={editor.askAboutSelection} />
          </>
        )}
      </Toolbar>
      <span className="dc-sr-only">
        {selection.keys.length || selection.artboards.length} selected
      </span>
    </div>
  );
}

// What a right click offers on a design: for elements and artboards, references, links, notes and
// suggestions, and for the canvas itself.
import { Fragment } from 'react';
import { MenuItem, MenuLabel, MenuRadioGroup, MenuRadioItem, MenuSeparator } from '@canvas/design';
import type { Command } from './commands';
import { Ask, Choice, ContextMenu, Do, ForPage, More } from './ContextMenu';
import type { Editor, State } from './editor';
import { chooseFiles, download } from './files';
import { flowOf, SIDES } from './FloatingBar';
import { linkOf } from './flows';
import { contains, type Point } from './geometry';
import {
  AlignHorizontalDistributeCenter,
  AlignStartVertical,
  AlignVerticalDistributeCenter,
  ArrowDown,
  ArrowDownToLine,
  ArrowLeft,
  ArrowRight,
  ArrowUp,
  Check,
  ClipboardPaste,
  CornerLeftUp,
  BringToFront,
  Copy,
  CopyPlus,
  Eye,
  Frame,
  Image,
  Link,
  MessageSquare,
  MoreHorizontal,
  PaintBucket,
  PencilLine,
  Play,
  Replace,
  Scissors,
  StickyNote,
  Table,
  Trash2,
} from './icons';
import { idOf } from './protocol';
import { fileUrl } from './studio';
import { EDITS } from './edits';

export type DesignMenuOn = 'canvas' | 'selection' | 'link' | 'note' | 'suggestion' | 'page';

type Props = { editor: Editor; state: State };

export function DesignMenu({ editor, state, commands }: Props & { commands: Command[] }) {
  const { menu, selection, references } = state;
  const what = !menu
    ? null
    : menu.on !== 'selection'
      ? menu.on
      : references.length > 0
        ? 'references'
        : selection.keys.length > 0
          ? 'elements'
          : selection.artboards.length > 0
            ? 'artboards'
            : 'canvas';
  return (
    <ContextMenu
      at={menu}
      label={what ? NAMES[what] : ''}
      commands={commands}
      onClose={() => editor.set({ menu: null })}
      focusCanvas={editor.focusCanvas}
    >
      {what === 'elements' && <ForElements editor={editor} state={state} />}
      {what === 'artboards' && <ForArtboards editor={editor} state={state} />}
      {what === 'references' && <ForReferences editor={editor} state={state} />}
      {what === 'link' && <ForLink editor={editor} state={state} />}
      {what === 'note' && <ForNote editor={editor} state={state} id={menu!.id!} />}
      {what === 'suggestion' && (
        <>
          <Settle />
          <MenuSeparator />
          <Ask disabled={!editor.editable} run={() => editor.commentAt(menu!.to, menu!.id, true)} />
        </>
      )}
      {what === 'page' && (
        <ForPage
          disabled={!editor.editable}
          ask={() =>
            state.selection.artboards.length > 0
              ? editor.askAboutSelection()
              : editor.commentAt(menu!.to, undefined, true)
          }
        >
          <Do id="tool.artboard" />
          <Do id="files" Icon={Image} />
        </ForPage>
      )}
      {what === 'canvas' && <ForCanvas editor={editor} at={menu!.to} />}
    </ContextMenu>
  );
}

const TABLE = ['above', 'below', 'left', 'right', 'row', 'column'];

const NAMES = {
  elements: 'Element',
  artboards: 'Artboard',
  references: 'Reference',
  link: 'Link',
  note: 'Sticky note',
  suggestion: 'Suggestion',
  canvas: 'Canvas',
  page: 'This page',
};

/** What can be done with a suggestion. */
const Settle = () => (
  <>
    <Do id="suggestion.accept" some />
    <Do id="suggestion.reject" some />
    <Do id="suggestion.side" some />
  </>
);

/** What the clipboard takes and gives. A paste goes to the place of the click when that is on what is
 * picked, and not on its name or in the layers. */
function Clipboard({ editor, state }: Props) {
  const { to, aside } = state.menu!;
  const picked = state.design.artboards.filter((a) => state.selection.artboards.includes(a.id));
  const on = !aside && picked.some((a) => contains(editor.shownBox(a), to));
  return (
    <>
      <Do id="cut" />
      <Do id="copy" />
      {on ? <PasteHere editor={editor} at={to} /> : <Do id="paste" />}
      <Do id="duplicate" />
    </>
  );
}
const PasteHere = ({ editor, at }: { editor: Editor; at: Point }) => (
  <Choice
    Icon={ClipboardPaste}
    disabled={!editor.editable}
    run={() => void editor.carrying.pasteFromMenu(at)}
  >
    Paste here
  </Choice>
);

function ForElements({ editor, state }: Props) {
  const picked = editor.picked();
  const only = picked?.elements.length === 1 ? picked.elements[0]! : null;
  const node = only && picked!.nodes[0];
  const edits = node && editor.editsOf(picked!.artboard, node.key);
  return (
    <>
      <Clipboard editor={editor} state={state} />
      <MenuSeparator />
      <Do id="picture.replace" Icon={Replace} some />
      {edits && (
        <Choice
          Icon={EDITS[edits].Icon}
          keys="Enter"
          disabled={!editor.editable}
          run={() => editor.retype(picked!.artboard, node!.key)}
        >
          {EDITS[edits].label}
        </Choice>
      )}
      {!only && <Do id="group" some />}
      <More name="Table" Icon={Table} needs={TABLE.map((id) => `table.${id}`)}>
        {TABLE.map((id) => (
          <Fragment key={id}>
            {(id === 'left' || id === 'row') && <MenuSeparator />}
            <Do id={`table.${id}`} some />
          </Fragment>
        ))}
      </More>
      <Do id="ungroup" some />
      <Order editor={editor} />
      <Align />
      {node && (
        <Opens editor={editor} state={state} artboard={picked!.artboard} element={node.key} />
      )}
      <More name="More" Icon={MoreHorizontal}>
        <Do id="insert" />
        {only && <Do id="rename" />}
        {only && <Do id="group" some />}
        {node?.parent && (
          <Choice
            Icon={CornerLeftUp}
            keys="Shift-Enter"
            run={() => editor.select({ artboards: [picked!.artboard], keys: [node.parent!] })}
          >
            Select what holds it
          </Choice>
        )}
        <Do id="zoom.selection" />
      </More>
      <MenuSeparator />
      <Do id="comment.selection" />
      <Do id="ask.selection" />
      <MenuSeparator />
      <Do id="delete" />
    </>
  );
}

function ForArtboards({ editor, state }: Props) {
  const [only, ...more] = state.selection.artboards;
  // The command goes to another artboard when these have nothing to read. Here it is about these alone.
  const foundOnIt = state.design.artboards.some(
    (a) => state.selection.artboards.includes(a.id) && editor.foundOn(a)?.list.length,
  );
  return (
    <>
      <Clipboard editor={editor} state={state} />
      <MenuSeparator />
      <Do id="rename" some />
      <Do id="background" Icon={PaintBucket} some />
      <More
        name="Suggestion"
        Icon={Check}
        needs={['suggestion.accept', 'suggestion.reject', 'suggestion.side']}
      >
        <Settle />
      </More>
      <Align />
      {only && more.length === 0 && <Opens editor={editor} state={state} artboard={only} />}
      <More name="More" Icon={MoreHorizontal}>
        <Do id="insert" />
        <Do id="variants.use" some />
        <Do id="fit.height" some />
        <Do id="export" />
        <MenuSeparator />
        <Do id="zoom.selection" />
        <Do id="wireframe" />
        <Do id="variants.compare" some />
        {foundOnIt && <Do id="findings" some />}
      </More>
      <MenuSeparator />
      <Do id="comment.selection" some />
      <Do id="ask.selection" some />
      <MenuSeparator />
      <Do id="delete" />
    </>
  );
}

/** What lies over what, and what comes before what. Only there for what can overlap or change places. */
function Order({ editor }: { editor: Editor }) {
  const lays = flowOf(editor)?.lays;
  const row = lays === 'row';
  return (
    <More name="Order" Icon={BringToFront} {...(lays ? {} : { needs: ['front', 'back'] })}>
      <Do id="front" some />
      <Do id="forward" some />
      <Do id="backward" some />
      <Do id="back" some />
      {lays && (
        <>
          <Choice
            Icon={row ? ArrowLeft : ArrowUp}
            keys={row ? 'Alt-ArrowLeft' : 'Alt-ArrowUp'}
            disabled={!editor.editable}
            run={() => editor.arrow({ x: 0, y: -1 }, false)}
          >
            Move back one place
          </Choice>
          <Choice
            Icon={row ? ArrowRight : ArrowDown}
            keys={row ? 'Alt-ArrowRight' : 'Alt-ArrowDown'}
            disabled={!editor.editable}
            run={() => editor.arrow({ x: 0, y: 1 }, false)}
          >
            Move on one place
          </Choice>
        </>
      )}
    </More>
  );
}

/** Lining up several things. Only there when they can be. */
export function Align() {
  return (
    <More name="Align" Icon={AlignStartVertical} needs={SIDES.map(({ side }) => `align.${side}`)}>
      {SIDES.map(({ side, Icon }) => (
        <Do key={side} id={`align.${side}`} Icon={Icon} some />
      ))}
      <Do id="distribute.x" Icon={AlignHorizontalDistributeCenter} some />
      <Do id="distribute.y" Icon={AlignVerticalDistributeCenter} some />
    </More>
  );
}

/** Which artboard a click on it opens in the prototype. For an artboard, playing it too. */
function Opens({
  editor,
  state,
  artboard,
  element,
}: Props & { artboard: string; element?: string }) {
  const { artboards, flows } = state.design;
  const others = artboards.filter((a) => a.id !== artboard);
  if (others.length === 0 || (!element && !editor.editable))
    return element ? null : <Do id="play" some />;
  const id = element && idOf(element);
  const link = linkOf(flows, { artboard, ...(id ? { element: id } : {}) }, 'click');
  const rev = editor.revOf(artboard);
  return (
    <More
      name={element ? 'Open on click' : 'Prototype'}
      Icon={element ? Link : Play}
      disabled={!editor.editable}
    >
      {!element && (
        <>
          <Do id="play" some />
          <MenuSeparator />
          <MenuLabel>Open on click</MenuLabel>
        </>
      )}
      <MenuRadioGroup
        value={link?.to ?? ''}
        onValueChange={(to) => void editor.linkTo(artboard, element ?? null, to, rev)}
      >
        {others.map((a) => (
          <MenuRadioItem key={a.id} value={a.id}>
            {a.name}
          </MenuRadioItem>
        ))}
      </MenuRadioGroup>
      {link && (
        <>
          <MenuSeparator />
          <MenuItem icon={<span />} onSelect={() => editor.removeLink(link.id)}>
            Remove the link
          </MenuItem>
        </>
      )}
    </More>
  );
}

function ForReferences({ editor, state }: Props) {
  const picked = state.design.references.filter((r) => state.references.includes(r.id));
  const [only, ...more] = picked;
  return (
    <>
      {editor.incoming.pictures(state.references) && (
        <Choice
          Icon={Image}
          disabled={!editor.editable || state.design.artboards.length === 0}
          run={() => void editor.incoming.putReferences(state.references)}
        >
          Put on an artboard
        </Choice>
      )}
      {only && more.length === 0 && (
        <Choice
          Icon={ArrowDownToLine}
          run={() => download(fileUrl(editor.path, only.file), only.name)}
        >
          Download
        </Choice>
      )}
      <Do id="zoom.selection" />
      <MenuSeparator />
      {only && more.length === 0 && (
        <Ask
          disabled={!editor.editable}
          run={() => editor.askAbout({ x: only.x + only.width, y: only.y }, only.name)}
        />
      )}
      <MenuSeparator />
      <Do id="delete" />
    </>
  );
}

function ForLink({ editor, state }: Props) {
  const flow = state.design.flows.find((f) => f.id === state.link);
  if (!flow) return null;
  return (
    <>
      <Choice Icon={Play} run={() => editor.player.play(flow.from.artboard)}>
        Play from there
      </Choice>
      <MenuSeparator />
      <Ask disabled={!editor.editable} run={() => editor.askAboutLink(flow)} />
      <MenuSeparator />
      <Do id="delete" />
    </>
  );
}

function ForNote({ editor, state, id }: Props & { id: string }) {
  const { drawing, editable } = editor;
  const note = state.design.notes.find((n) => n.id === id);
  if (!note) return null;
  const { carrying } = editor;
  return (
    <>
      <Choice
        Icon={Scissors}
        keys="Mod-X"
        disabled={!editable}
        run={() => carrying.note(note, true)}
      >
        Cut
      </Choice>
      <Choice Icon={Copy} keys="Mod-C" run={() => carrying.note(note, false)}>
        Copy
      </Choice>
      <Choice
        Icon={CopyPlus}
        keys="Mod-D"
        disabled={!editable}
        run={() => drawing.duplicateNote(note)}
      >
        Duplicate
      </Choice>
      <Choice Icon={PencilLine} keys="Enter" disabled={!editable} run={() => drawing.write(id)}>
        Write
      </Choice>
      <MenuSeparator />
      <Ask
        disabled={!editable}
        run={() => editor.askAbout({ x: note.x + note.width, y: note.y }, note.text)}
      />
      <MenuSeparator />
      <Choice Icon={Trash2} keys="Delete" disabled={!editable} run={() => drawing.deleteNote(note)}>
        Delete
      </Choice>
    </>
  );
}

function ForCanvas({ editor, at }: { editor: Editor; at: Point }) {
  const disabled = !editor.editable;
  const { drawing, incoming } = editor;
  return (
    <>
      <PasteHere editor={editor} at={at} />
      <Choice
        Icon={Image}
        disabled={disabled}
        run={() => chooseFiles((files) => void incoming.drop(files, at, false))}
      >
        Add files here
      </Choice>
      <Choice Icon={StickyNote} disabled={disabled} run={() => drawing.putAt('note', at)}>
        Sticky note here
      </Choice>
      <Choice Icon={Frame} disabled={disabled} run={() => drawing.putAt('artboard', at)}>
        Artboard here
      </Choice>
      <MenuSeparator />
      <Do id="all" />
      <More name="View" Icon={Eye}>
        <Do id="zoom.fit" />
        <Do id="zoom.full" />
        <MenuSeparator />
        <Do id="flows" />
        <Do id="guides" />
        <Do id="dark" />
      </More>
      <Do id="export" />
      <MenuSeparator />
      <Choice Icon={MessageSquare} disabled={disabled} run={() => editor.commentAt(at)}>
        Comment here
      </Choice>
      <Ask disabled={disabled} run={() => editor.commentAt(at, undefined, true)} />
      <MenuSeparator />
      <Do id="menu" />
    </>
  );
}

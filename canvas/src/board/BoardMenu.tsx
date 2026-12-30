// What a right click offers on a board: for the items under it, for what Claude suggests, and for the
// board itself.
import { MenuLabel, MenuSeparator } from '@canvas/design';
import type { Command } from '../commands';
import { Ask, Choice, ContextMenu, Do, ForPage, More } from '../ContextMenu';
import { Align } from '../DesignMenu';
import { chooseFiles } from '../files';
import type { Point } from '../geometry';
import {
  ALargeSmall,
  Bold,
  BringToFront,
  Check,
  ClipboardPaste,
  Eye,
  Image,
  LayoutTemplate,
  Link,
  Lock,
  LockOpen,
  MessageSquare,
  MoreHorizontal,
  ArrowUpRight,
  Play,
  Plus,
  Shapes,
  Navigation,
  Spline,
  StickyNote,
  SwatchBook,
  Type,
} from '../icons';
import { canWrite, type BoardEditor, type State } from './editor';
import { holdsWords } from './items';
import { Colors, hasColor, isArrow, isShape, Lines, ShapeKinds, Sizes } from './SelectionBar';
import { TEMPLATES } from './StartBoard';

export type BoardMenuOn = 'board' | 'selection' | 'suggestion' | 'page';

const NAMES: Record<BoardMenuOn, string> = {
  board: 'Board',
  selection: 'Selection',
  suggestion: 'Suggestion',
  page: 'This page',
};

export function BoardMenu({
  editor,
  state,
  commands,
}: {
  editor: BoardEditor;
  state: State;
  commands: Command[];
}) {
  const { menu, selection } = state;
  const on = menu?.on === 'selection' && selection.length === 0 ? 'board' : menu?.on;
  return (
    <ContextMenu
      at={menu}
      label={on ? NAMES[on] : ''}
      commands={commands}
      onClose={() => editor.set({ menu: null })}
      focusCanvas={editor.focusCanvas}
    >
      {on === 'selection' && <ForItems editor={editor} at={menu!.to} />}
      {on === 'suggestion' && (
        <>
          <Do id="suggestion.accept" />
          <Do id="suggestion.reject" />
          <Do id="suggestion.side" some />
          <MenuSeparator />
          <Ask disabled={!editor.editable} run={editor.askAboutSuggestion} />
        </>
      )}
      {on === 'page' && (
        <ForPage
          disabled={!editor.editable}
          ask={() =>
            selection.length > 0 ? editor.askAboutSelection() : editor.commentAt(menu!.to, true)
          }
        >
          <Choice
            Icon={StickyNote}
            disabled={!editor.editable}
            run={() => editor.putAt('note', menu!.to)}
          >
            Sticky note
          </Choice>
          <Do id="files" Icon={Image} />
        </ForPage>
      )}
      {on === 'board' && <ForBoard editor={editor} at={menu!.to} />}
    </ContextMenu>
  );
}

const Paste = ({ editor, at }: { editor: BoardEditor; at: Point }) => (
  <Choice
    Icon={ClipboardPaste}
    disabled={!editor.editable}
    run={() => void editor.pasteFromMenu(at)}
  >
    Paste here
  </Choice>
);

function ForItems({ editor, at }: { editor: BoardEditor; at: Point }) {
  const { picked: items, editable } = editor;
  const only = items.length === 1 ? items[0]! : null;
  const link = only && editor.linkOf(only.id);
  if (editor.isLocked)
    return (
      <>
        <Do id="copy" />
        <Do id="duplicate" />
        <MenuSeparator />
        <Do id="lock" Icon={LockOpen} />
        <Do id="zoom.selection" />
        <MenuSeparator />
        <Do id="comment.selection" />
        <Do id="ask.selection" />
      </>
    );
  const asked = items.some((i) => i.id === editor.reviewed?.item);
  // It makes way for the suggestion about what is picked.
  const order = items.some((i) => i.type !== 'arrow' && i.type !== 'section') && (
    <More name="Order" Icon={BringToFront} disabled={!editable}>
      <Do id="front" />
      <Do id="back" />
    </More>
  );
  return (
    <>
      <Do id="cut" />
      <Do id="copy" />
      <Paste editor={editor} at={at} />
      <Do id="duplicate" />
      <MenuSeparator />
      {only && canWrite(only) && <Do id="words" Icon={Type} />}
      {only?.type === 'video' && (
        <Choice Icon={Play} run={() => editor.play(only.id)}>
          Play
        </Choice>
      )}
      {items.some(hasColor) && (
        <More name="Color" Icon={SwatchBook} disabled={!editable}>
          <Colors editor={editor} />
        </More>
      )}
      {items.some(holdsWords) && (
        <More name="Text" Icon={ALargeSmall} disabled={!editable}>
          <Do id="bold" Icon={Bold} />
          <MenuSeparator />
          <MenuLabel>Size</MenuLabel>
          <Sizes editor={editor} />
        </More>
      )}
      <Align />
      {asked && (
        <More
          name="Suggestion"
          Icon={Check}
          needs={['suggestion.accept', 'suggestion.reject', 'suggestion.side']}
        >
          <Do id="suggestion.accept" some />
          <Do id="suggestion.reject" some />
          <Do id="suggestion.side" some />
        </More>
      )}
      {!asked && order}
      <More name="More" Icon={MoreHorizontal}>
        {asked && order}
        {link && (
          <Choice Icon={Link} keys="Mod-Click" run={() => editor.openLink(only!.id)}>
            Open {link.host}
          </Choice>
        )}
        <Do id="group" some />
        <Do id="ungroup" some />
        <Do id="lock" Icon={Lock} />
        <Do id="next" some Icon={Plus} />
        <Do id="connect" some Icon={ArrowUpRight} />
        {items.some(isShape) && (
          <More name="Shape" Icon={Shapes} disabled={!editable}>
            <ShapeKinds editor={editor} />
          </More>
        )}
        {items.some(isArrow) && (
          <More name="Line" Icon={Spline} disabled={!editable}>
            <Lines editor={editor} />
          </More>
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

function ForBoard({ editor, at }: { editor: BoardEditor; at: Point }) {
  const disabled = !editor.editable;
  return (
    <>
      <Do id="undo" />
      <Do id="redo" />
      <MenuSeparator />
      <Paste editor={editor} at={at} />
      <Choice Icon={StickyNote} disabled={disabled} run={() => editor.putAt('note', at)}>
        Sticky note here
      </Choice>
      <Choice Icon={Type} disabled={disabled} run={() => editor.putAt('text', at)}>
        Text here
      </Choice>
      <Choice
        Icon={Image}
        disabled={disabled}
        run={() => chooseFiles((files) => void editor.addFiles(files, at))}
      >
        Picture or video here
      </Choice>
      <More name="Templates" Icon={LayoutTemplate} disabled={disabled}>
        {TEMPLATES.map(({ name, items }) => (
          <Choice key={name} run={() => editor.start(items, name)}>
            {name}
          </Choice>
        ))}
      </More>
      <MenuSeparator />
      <Do id="all" />
      <More name="View" Icon={Eye}>
        <Do id="zoom.fit" />
        <Do id="zoom.full" />
        <MenuSeparator />
        <Do id="follow" Icon={Navigation} />
      </More>
      <Do id="export" />
      <MenuSeparator />
      <Choice Icon={MessageSquare} disabled={disabled} run={() => editor.commentAt(at)}>
        Comment here
      </Choice>
      <Ask disabled={disabled} run={() => editor.commentAt(at, true)} />
      <MenuSeparator />
      <Do id="menu" />
    </>
  );
}

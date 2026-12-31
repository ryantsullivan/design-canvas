import './board.css';
import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import {
  CanvasShell,
  ClaudeStatus,
  ConnectionNotice,
  ConnectionNoticeSlot,
  Menu,
  MenuItem,
  StatusBarShell,
  StatusGroup,
  TooltipProvider,
  REVIEW_KEYS,
  useAllFiles,
} from '@canvas/design';
import { CommandMenu } from '../CommandMenu';
import { Comments, CommentsPanel, useTalk } from '../Comments';
import { KeysBack } from '../Fields';
import { Lying, Side } from '../Side';
import { askForMenu, browsersMenu } from '../ContextMenu';
import { FileTitle } from '../FileTitle';
import { carriesFiles, filesOf } from '../files';
import { settleAll, useCommandKeys, type Command } from '../commands';
import { FindBar } from '../Find';
import { SIDES } from '../FloatingBar';
import { History, Image as ImageIcon, Maximize, ScanSearch, Search, ZoomIn } from '../icons';
import { NARROW, nextRegion, useOffer, useOver, useUnwritten } from '../shell';
import { TopBar, useDark, useMedia } from '../TopBar';
import { modeCommands } from '../choices';
import { claudesCommands } from '../claudes';
import { Notice } from '../Notice';
import { UnsavedNotice, useUnsaved } from '../Unsaved';
import { homeCommand, toAllFiles } from '../settings';
import { GONE } from '../studio';
import { Shortcuts } from '../Shortcuts';
import { ToolDock } from '../ToolDock';
import { Unopened } from '../Unopened';
import { toCanvas } from '../view';
import { BOARD_DOCK, BOARD_TOOLS } from '../tools';
import { usePageMenu } from '../ContextMenu';
import { reloadWithFile } from '../home';
import { BoardHistory } from './BoardHistory';
import { BoardMenu } from './BoardMenu';
import { BoardSuggestions } from './BoardSuggestions';
import { BoardExport } from './BoardExport';
import { BoardStage } from './BoardStage';
import { BoardEditor, canWrite } from './editor';
import { InsertMenu } from './InsertMenu';
import { holdsWords } from './items';
import { looks } from './looks';
import { writes } from './SelectionBar';
import { titlesOf } from './titles';
import { adds, blocked } from './review';
import type { Mode } from '../design';
import { Away } from '../Away';
import { useFirstDraft } from '../Brief';
import { StartBoard } from './StartBoard';
import { ShapeTiles, StickerTiles } from './Tiles';

const MODES: Record<Mode, string> = {
  auto: 'Suggest when it changes your words',
  suggest: 'Suggest every change',
  direct: 'Change the board directly',
};
const ZOOMS = ['zoom.in', 'zoom.out', 'zoom.fit', 'zoom.full', 'zoom.selection'];

/** What the command menu starts with for the items that are selected. */
const FOR_ITEMS = [
  'ask.selection',
  'comment.selection',
  'words',
  'next',
  'connect',
  'bold',
  'size.larger',
  'size.smaller',
  'duplicate',
  'copy',
  'cut',
  'delete',
];

export function BoardPage({ path }: { path: string }) {
  // Made and closed in one effect, so a remount (StrictMode included) never reuses a closed one.
  const [editor, setEditor] = useState<BoardEditor | null>(null);
  const [turn, setTurn] = useState(0);
  useEffect(() => reloadWithFile(path), [path]);
  useEffect(() => {
    const mine = new BoardEditor(path);
    setEditor(mine);
    return () => mine.close();
  }, [path, turn]);
  return editor && <Found key={path} editor={editor} onAgain={() => setTurn(turn + 1)} />;
}

/** The board, or what is wrong when it cannot be opened. `onAgain` tries once more. */
function Found({ editor, onAgain }: { editor: BoardEditor; onAgain: () => void }) {
  const { gone, synced } = useSyncExternalStore(editor.subscribe, editor.getState);
  if (gone && !synced) return <Unopened kind="board" path={editor.path} onOpen={onAgain} />;
  return <Board editor={editor} />;
}

/** Take in files that are dropped anywhere on the page, where the browser would open them otherwise.
 * Gives whether some are held over it. */
function useDrop(editor: BoardEditor): boolean {
  const [over, setOver] = useState(false);
  useEffect(() => {
    const drag = (e: DragEvent) => {
      if (!carriesFiles(e.dataTransfer)) return;
      e.preventDefault();
      e.dataTransfer!.dropEffect = editor.editable ? 'copy' : 'none';
      setOver(editor.editable);
    };
    const leave = (e: DragEvent) => !e.relatedTarget && setOver(false);
    const drop = (e: DragEvent) => {
      if (!carriesFiles(e.dataTransfer)) return;
      e.preventDefault();
      setOver(false);
      const box = document.getElementById('dz-stage')!.getBoundingClientRect();
      const at = { x: e.clientX - box.left, y: e.clientY - box.top };
      const on = at.x >= 0 && at.y >= 0 && at.x <= box.width && at.y <= box.height;
      const files = filesOf(e.dataTransfer);
      void editor.addFiles(files, on ? toCanvas(editor.getState().view, at) : undefined);
    };
    addEventListener('dragover', drag);
    addEventListener('dragleave', leave);
    addEventListener('drop', drop);
    return () => {
      removeEventListener('dragover', drag);
      removeEventListener('dragleave', leave);
      removeEventListener('drop', drop);
    };
  }, [editor]);
  return over;
}

function Board({ editor }: { editor: BoardEditor }) {
  const state = useSyncExternalStore(editor.subscribe, editor.getState);
  const { title, selection, view, tool, items } = state;
  const chooser = useRef<HTMLInputElement>(null);
  const dropping = useDrop(editor);
  const [menu, setMenu] = useState(false);
  // Opened over words being written, the clipboard would be theirs and not the item's.
  const [overWords, setOverWords] = useState(false);
  const [shortcuts, setShortcuts] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [renaming, setRenaming] = useState(false);
  const [versions, setVersions] = useState(false);
  useEffect(() => {
    if (title) document.title = title;
  }, [title]);

  const { editable, talk } = editor;
  const { aiming, listed, threads } = useTalk(talk);
  // The versions and the comments have one place.
  useEffect(() => {
    if (listed) setVersions(false);
  }, [listed]);
  const aside = versions && !listed ? 'history' : listed ? 'comments' : null;
  const said = threads.filter((t) => t.status === 'open').length;
  const { suggestions } = state;
  const things = items.size + suggestions.length;
  const [offered, toggleOffer] = useOffer(
    `design-canvas.start ${editor.path}`,
    state.synced ? things : null,
  );
  const empty = { kind: 'board' as const, path: editor.path, title: state.title };
  const first = useFirstDraft(
    empty,
    state.synced && things === 0,
    'You can begin by hand meanwhile: double-click to write a note.',
    () => !offered && toggleOffer(),
  );
  const suggested = editor.reviewed;
  const [unsaved, lookAgain] = useUnsaved('board', editor.path, state.items, editable);
  useUnwritten(
    !!unsaved || ((editor.unwritten || state.unsaved) && state.connection === 'offline'),
  );
  const some = selection.length > 0;
  const found = editor.found;
  const words = editor.picked.some(holdsWords);
  const narrow = useMedia(NARROW);
  const dark = useDark();
  const inWords = menu && overWords;
  const only = editor.picked.length === 1 && canWrite(editor.picked[0]!) && editor.picked[0];
  const allFiles = useAllFiles();
  const commands: Command[] = [
    {
      id: 'undo',
      title: 'Undo',
      group: 'Edit',
      keys: 'Mod-Z',
      enabled: editable && (state.canUndo || state.forgot),
      run: () => editor.undo('undo'),
    },
    {
      id: 'redo',
      title: 'Redo',
      group: 'Edit',
      keys: 'Mod-Shift-Z',
      also: ['Mod-Y'],
      enabled: editable && state.canRedo,
      run: () => editor.undo('redo'),
    },
    ...claudesCommands(editor, editor.claudes),
    ...modeCommands(state.mode, editable, MODES, editor.setMode),
    homeCommand(() => toAllFiles(allFiles, (note) => editor.set({ note }))),
    {
      id: 'title',
      title: 'Rename the board',
      group: 'Edit',
      keys: 'Shift-F2',
      keywords: ['title', 'name'],
      enabled: editable,
      run: () => setRenaming(true),
    },
    {
      id: 'words',
      title: only ? writes(only) : 'Edit the words',
      group: 'Edit',
      // The board itself takes this key.
      keys: 'Enter',
      native: true,
      keywords: ['text', 'write', 'retype', 'label', 'rename'],
      enabled: editable && !!only,
      run: () => only && editor.startWriting(only.id),
    },
    {
      id: 'cut',
      title: 'Cut',
      group: 'Edit',
      keys: 'Mod-X',
      native: true,
      keywords: ['clipboard', 'move'],
      enabled: editable && some && !inWords,
      run: () => void editor.carryFromMenu(true),
    },
    {
      id: 'copy',
      title: 'Copy',
      group: 'Edit',
      keys: 'Mod-C',
      native: true,
      keywords: ['clipboard'],
      enabled: some && !inWords,
      run: () => void editor.carryFromMenu(false),
    },
    {
      id: 'paste',
      title: 'Paste',
      group: 'Edit',
      keys: 'Mod-V',
      native: true,
      keywords: ['clipboard', 'insert'],
      enabled: editable && !inWords,
      run: () => void editor.pasteFromMenu(),
    },
    {
      id: 'find',
      title: 'Find',
      group: 'Edit',
      keys: 'Mod-F',
      whileTyping: true,
      keywords: ['search', 'words', 'text', 'look for'],
      enabled: state.synced,
      run: editor.openFind,
    },
    {
      id: 'duplicate',
      title: 'Duplicate',
      group: 'Edit',
      keys: 'Mod-D',
      keywords: ['copy', 'clone'],
      enabled: editable && some,
      run: editor.duplicate,
    },
    {
      id: 'delete',
      title: 'Delete',
      group: 'Edit',
      keys: 'Delete',
      also: ['Backspace'],
      keywords: ['remove', 'trash', 'bin', 'erase', 'throw away'],
      enabled: editable && some,
      run: editor.remove,
    },
    {
      id: 'all',
      title: 'Select everything',
      group: 'Edit',
      keys: 'Mod-A',
      enabled: items.size > 0,
      run: editor.selectAll,
    },
    ...BOARD_TOOLS.map(({ id, label, keys }): Command => ({
      id: `tool.${id}`,
      title: label,
      group: 'Edit',
      keys,
      keywords: [
        'tool',
        'add',
        'insert',
        ...(id === 'arrow' ? ['connect', 'connector', 'link', 'line'] : []),
        ...(id === 'section' ? ['frame', 'area'] : []),
        ...(id === 'sticker' ? ['emoji', 'reaction', 'stamp', 'icon', 'smiley', 'vote'] : []),
      ],
      enabled: editable || id === 'select' || id === 'hand',
      run: () =>
        id === 'arrow' && editor.picked.length === 1 ? editor.takeArrow() : editor.take(id),
    })),
    // The keys that a design has for these.
    ...(
      [
        ['rectangle', 'Rectangle', 'R', () => editor.takeShape('rectangle')],
        ['ellipse', 'Ellipse', 'O', () => editor.takeShape('ellipse')],
        ['line', 'Line', 'L', editor.takeLine],
      ] as const
    ).map(([id, label, keys, run]): Command => ({
      id: `tool.${id}`,
      title: label,
      group: 'Edit',
      keys,
      keywords: ['tool', 'add', 'insert', 'shape', 'circle', 'box'],
      enabled: editable,
      run,
    })),
    {
      id: 'next',
      title: editor.picked[0]?.type === 'shape' ? 'Add the next shape' : 'Add the next note',
      group: 'Edit',
      keys: 'Mod-Enter',
      keywords: ['another', 'new', 'beside', 'sticky'],
      // While a suggestion is looked at, the key accepts it.
      enabled: editable && !suggested && editor.canGoOn,
      run: editor.next,
    },
    {
      id: 'connect',
      title: editor.picked.length === 2 ? 'Connect these two' : 'Connect to another item',
      group: 'Edit',
      keys: 'Alt-L',
      keywords: ['arrow', 'connector', 'link', 'line', 'join'],
      enabled: editable && editor.canConnect,
      run: editor.connectSelected,
    },
    {
      id: 'bold',
      title: editor.isBold === true ? 'Not bold' : 'Bold',
      group: 'Edit',
      keys: 'Mod-B',
      keywords: ['text', 'weight', 'strong', 'heading'],
      // Only while an item is written in is the field one of the board's own.
      whileTyping: !!state.writing,
      enabled: editable && words,
      run: editor.toggleBold,
    },
    {
      id: 'size.larger',
      title: 'Larger text',
      group: 'Edit',
      keys: 'Mod-Shift-.',
      keywords: ['font', 'size', 'bigger', 'increase', 'heading'],
      whileTyping: !!state.writing,
      enabled: editable && words,
      run: () => editor.stepSize(1),
    },
    {
      id: 'size.smaller',
      title: 'Smaller text',
      group: 'Edit',
      keys: 'Mod-Shift-,',
      keywords: ['font', 'size', 'decrease'],
      whileTyping: !!state.writing,
      enabled: editable && words,
      run: () => editor.stepSize(-1),
    },
    {
      id: 'files',
      title: 'Picture or video',
      group: 'Edit',
      keys: 'I',
      keywords: ['image', 'photo', 'file', 'add', 'insert', 'upload'],
      enabled: editable,
      run: () => chooser.current?.click(),
    },
    {
      id: 'group',
      title: 'Group',
      group: 'Arrange',
      keys: 'Mod-G',
      keywords: ['together', 'combine', 'join'],
      enabled: editable && editor.canGroup,
      run: editor.group,
    },
    {
      id: 'ungroup',
      title: 'Ungroup',
      group: 'Arrange',
      keys: 'Mod-Shift-G',
      keywords: ['apart', 'separate', 'split'],
      enabled: editable && editor.canUngroup,
      run: editor.ungroup,
    },
    {
      id: 'lock',
      title: editor.isLocked ? 'Unlock' : 'Lock',
      group: 'Arrange',
      keys: 'Mod-Shift-L',
      keywords: ['lock', 'unlock', 'fix', 'pin', 'background', 'protect'],
      enabled: editable && some,
      run: editor.toggleLock,
    },
    {
      id: 'front',
      title: 'Bring to the front',
      group: 'Arrange',
      keys: 'Alt-Shift-F',
      keywords: ['order', 'layer', 'above', 'top'],
      enabled: editable && some,
      run: () => editor.stack('front'),
    },
    {
      id: 'back',
      title: 'Send to the back',
      group: 'Arrange',
      keys: 'Alt-Shift-B',
      keywords: ['order', 'layer', 'below', 'behind', 'bottom'],
      enabled: editable && some,
      run: () => editor.stack('back'),
    },
    ...SIDES.map(({ side, label, keys }): Command => ({
      id: `align.${side}`,
      title: label,
      group: 'Arrange',
      keys,
      enabled: editable && editor.canAlign(),
      run: () => editor.align(side),
    })),
    {
      id: 'distribute.x',
      title: 'Even gaps across',
      group: 'Arrange',
      keys: 'Alt-Shift-H',
      keywords: ['distribute', 'space', 'spread', 'horizontal'],
      enabled: editable && editor.canDistribute,
      run: () => editor.distribute('x'),
    },
    {
      id: 'distribute.y',
      title: 'Even gaps down',
      group: 'Arrange',
      keys: 'Alt-Shift-V',
      keywords: ['distribute', 'space', 'spread', 'vertical'],
      enabled: editable && editor.canDistribute,
      run: () => editor.distribute('y'),
    },
    ...looks(editor, dark),
    {
      id: 'suggestion.next',
      title: 'Next suggestion',
      group: 'Review',
      keys: REVIEW_KEYS.next,
      anywhere: [REVIEW_KEYS.next],
      also: [']'],
      enabled: suggestions.length > 0,
      run: () => editor.goToNext(1),
    },
    {
      id: 'suggestion.before',
      title: 'Previous suggestion',
      group: 'Review',
      keys: REVIEW_KEYS.previous,
      anywhere: [REVIEW_KEYS.previous],
      also: ['['],
      enabled: suggestions.length > 0,
      run: () => editor.goToNext(-1),
    },
    {
      id: 'suggestion.side',
      title: 'Show the item before or after',
      group: 'Review',
      keys: 'Shift-B',
      keywords: ['compare', 'suggestion'],
      enabled: !!suggested && !adds(suggested),
      run: editor.toggle,
    },
    {
      id: 'suggestion.accept',
      title: 'Accept the suggestion',
      group: 'Review',
      keys: REVIEW_KEYS.accept,
      anywhere: [REVIEW_KEYS.accept],
      also: ['Mod-Enter'],
      once: true,
      enabled: editable && !!suggested && !blocked(suggested, items, suggestions),
      run: () => editor.accept([suggested!]),
    },
    {
      id: 'suggestion.reject',
      title: 'Reject the suggestion',
      group: 'Review',
      keys: REVIEW_KEYS.reject,
      anywhere: [REVIEW_KEYS.reject],
      also: ['Mod-Backspace'],
      enabled: editable && !!suggested,
      run: () => editor.reject([suggested!]),
    },
    ...settleAll({
      count: suggestions.length,
      editable,
      fits: suggestions.some((s) => !blocked(s, items, suggestions)),
      accept: () => editor.accept(suggestions),
      reject: () => editor.reject(suggestions),
    }),
    {
      id: 'comment',
      title: aiming ? 'Stop commenting' : 'Comment',
      group: 'Review',
      keys: 'C',
      keywords: ['note', 'feedback', 'ask AI', 'Claude', 'area'],
      enabled: editable,
      run: () => {
        // Taking another tool stops it.
        editor.take('select');
        if (!aiming) talk.aim(true);
      },
    },
    {
      id: 'comment.selection',
      title: 'Comment on the selection',
      group: 'Review',
      keys: 'Alt-M',
      also: ['Shift-C'],
      keywords: ['note', 'feedback', 'ask AI', 'Claude'],
      enabled: editable && some,
      run: editor.commentOnSelection,
    },
    {
      id: 'ask.selection',
      title: some ? 'Ask AI about the selection' : 'Ask AI',
      group: 'Review',
      keys: 'Alt-Shift-A',
      keywords: ['question', 'change', 'request', 'Claude'],
      enabled: editable,
      run: editor.askAboutSelection,
    },
    {
      id: 'reviewing',
      title: 'Suggestions and comments',
      group: 'Review',
      keys: REVIEW_KEYS.open,
      keywords: ['review', 'open', 'waiting'],
      whileTyping: true,
      enabled: true,
      run: () => {
        // The suggestions are on the canvas, so it goes to the first, and lists the comments. Without
        // any to list, each press goes on to the next suggestion.
        const first = !listed && !(suggested && said > 0) && suggestions.length > 0;
        if (first) editor.goToNext(1);
        if (said > 0 || !first) talk.list();
      },
    },
    {
      id: 'comments',
      title: listed ? 'Hide the list of comments' : 'Show all comments',
      group: 'Review',
      keys: 'Mod-Alt-C',
      keywords: ['threads', 'resolved'],
      whileTyping: true,
      enabled: true,
      run: () => talk.list(),
    },
    {
      id: 'export',
      title: 'Export the board',
      group: 'Share',
      keys: 'Mod-Shift-E',
      keywords: [
        'download',
        'print',
        'save as',
        'picture',
        'png',
        'svg',
        'pdf',
        'doc',
        'deck',
        'wireframes',
        'convert',
        'turn into',
      ],
      enabled: items.size > 0,
      run: () => setExporting(true),
    },
    {
      id: 'follow',
      title: state.following ? 'Stop following AI' : 'Follow AI',
      group: 'View',
      keys: 'Shift-F',
      keywords: ['along', 'view', 'watch', 'Claude'],
      enabled: true,
      run: editor.toggleFollowing,
    },
    {
      id: 'zoom.in',
      title: 'Zoom in',
      group: 'View',
      keys: 'Mod-=',
      whileTyping: true,
      enabled: true,
      run: () => editor.zoomBy(1),
    },
    {
      id: 'zoom.out',
      title: 'Zoom out',
      group: 'View',
      keys: 'Mod-Minus',
      whileTyping: true,
      enabled: true,
      run: () => editor.zoomBy(-1),
    },
    {
      id: 'zoom.fit',
      title: 'Zoom to fit',
      group: 'View',
      keys: 'Mod-0',
      also: ['Shift-1'],
      enabled: true,
      run: editor.fit,
    },
    {
      id: 'zoom.full',
      title: 'Zoom to 100%',
      group: 'View',
      keys: 'Mod-Shift-0',
      also: ['Shift-0'],
      enabled: true,
      run: () => editor.zoomTo(1),
    },
    {
      id: 'zoom.selection',
      title: 'Zoom to the selection',
      group: 'View',
      keys: 'Shift-2',
      enabled: some,
      run: editor.fitSelection,
    },
    {
      id: 'region.next',
      title: 'Next part of the page',
      group: 'Panels',
      keys: 'F6',
      whileTyping: true,
      enabled: true,
      run: () => nextRegion(1),
    },
    {
      id: 'region.before',
      title: 'Part of the page before',
      group: 'Panels',
      keys: 'Shift-F6',
      whileTyping: true,
      enabled: true,
      run: () => nextRegion(-1),
    },
    {
      id: 'history',
      title: aside === 'history' ? 'Hide the version history' : 'Show the version history',
      group: 'Panels',
      keys: 'Shift-H',
      keywords: ['versions', 'git', 'commits', 'restore', 'compare', 'before', 'earlier'],
      enabled: true,
      run: () => {
        setVersions(aside !== 'history');
        if (aside !== 'history') talk.list(false);
      },
    },
    {
      id: 'shortcuts',
      title: 'Keyboard shortcuts',
      group: 'Panels',
      keys: 'Mod-/',
      anywhere: ['Mod-/'],
      also: ['?'],
      keywords: ['help', 'keys', 'hotkeys'],
      enabled: true,
      run: () => setShortcuts(true),
    },
    {
      id: 'context',
      title: 'Menu for what is selected',
      group: 'Panels',
      keys: 'Shift-F10',
      keywords: ['right click', 'context', 'actions'],
      enabled: true,
      leaves: browsersMenu,
      run: () => askForMenu(true),
      onKey: () => askForMenu(),
    },
    {
      id: 'menu',
      title: 'Command menu',
      group: 'Panels',
      keys: 'Mod-K',
      whileTyping: true,
      enabled: true,
      run: () => {
        setOverWords(!!state.writing);
        setMenu(true);
      },
    },
  ];
  // While the canvas is away, a key that would change something says why it does not.
  useCommandKeys(commands, () => editable || editor.guard());
  usePageMenu((at) => {
    const to = toCanvas(view, { x: state.window.w / 2, y: state.window.h / 2 });
    editor.set({ menu: { ...at, to, on: 'page' } });
  });
  useOver(
    narrow && aside ? `[data-over='${aside}'] > [data-region]` : null,
    () => (aside === 'history' ? setVersions(false) : talk.list(false)),
    editor.focusCanvas,
  );
  const byId = (id: string) => commands.find((c) => c.id === id)!;

  // Copy and paste belong to the board while nobody is typing in a field.
  useEffect(() => {
    const mine = (e: ClipboardEvent) =>
      !(e.target instanceof Element && e.target.closest('input, textarea, [role="dialog"]'));
    const copy = (e: ClipboardEvent) => {
      if (!mine(e) || !e.clipboardData) return;
      if (e.type === 'cut' ? editor.cut(e.clipboardData) : editor.carry(e.clipboardData))
        e.preventDefault();
    };
    // On Linux a middle click pastes what was last marked anywhere, but here that button moves the board.
    let middle = -Infinity;
    const release = (e: PointerEvent) => {
      if (e.button === 1) middle = performance.now();
    };
    const paste = (e: ClipboardEvent) => {
      if (performance.now() - middle < 300) return;
      if (mine(e) && e.clipboardData && editor.paste(e.clipboardData)) e.preventDefault();
    };
    document.addEventListener('pointerup', release, true);
    document.addEventListener('copy', copy);
    document.addEventListener('cut', copy);
    document.addEventListener('paste', paste);
    return () => {
      document.removeEventListener('pointerup', release, true);
      document.removeEventListener('copy', copy);
      document.removeEventListener('cut', copy);
      document.removeEventListener('paste', paste);
    };
  }, [editor]);

  const zoom = `${Math.round(view.zoom * 100)}%`;
  return (
    <TooltipProvider>
      <CanvasShell typing={!!state.writing} mainId="dz-stage" skipLabel="Skip to the board">
        <div data-region className="dz-top" role="presentation">
          <TopBar
            path={editor.path}
            title={
              <FileTitle
                allFiles={allFiles}
                onAllFiles={
                  state.connection === 'offline'
                    ? () => toAllFiles(allFiles, (note) => editor.set({ note }))
                    : undefined
                }
                title={title}
                path={editor.path}
                disabled={!editable}
                renaming={renaming}
                onRenaming={setRenaming}
                onRename={editor.setTitle}
              />
            }
            insert={<InsertMenu editor={editor} commands={commands} disabled={!editable} />}
            commands={commands}
            suggestions={suggestions.length}
            said={said}
            listed={listed}
            mode={state.mode}
            says={MODES}
            onMode={editor.setMode}
            editable={editable}
            follows={state.following}
            view={[
              [
                {
                  id: 'history',
                  name: 'Version history',
                  Icon: History,
                  on: aside === 'history',
                },
              ],
              [
                { id: 'find', name: 'Find', Icon: Search },
                { id: 'zoom.fit', name: 'Zoom to fit', Icon: Maximize },
                { id: 'zoom.full', name: 'Zoom to 100%', Icon: ZoomIn },
                { id: 'zoom.selection', name: 'Zoom to the selection', Icon: ScanSearch },
              ],
            ]}
            exports={[{ id: 'export', title: 'As a picture, PDF, doc or slides' }]}
            connection={
              unsaved && editable
                ? 'unsaved'
                : state.unsaved && state.connection === 'connected'
                  ? 'saving'
                  : state.connection
            }
          />
        </div>
        <ConnectionNoticeSlot>
          {state.connection === 'offline' && !unsaved && (
            <ConnectionNotice tone="offline">
              {state.gone ? (
                <>
                  {GONE.board.said} What you see here is not saved anywhere else.{' '}
                  <a href={allFiles}>All files</a>
                </>
              ) : (
                'The canvas has stopped. Your board stays here, and is saved once it is back.'
              )}
            </ConnectionNotice>
          )}
          {unsaved && (
            <UnsavedNotice
              kind="board"
              path={editor.path}
              unsaved={unsaved}
              away={!editor.editable}
              look={lookAgain}
              say={(note) => editor.set({ note })}
            />
          )}
          {state.missed && (
            <button type="button" className="dz-missed" onClick={editor.catchUp}>
              <span className="dc-suggestion-dot" aria-hidden="true" />
              The AI changed something out of view. Go there
            </button>
          )}
        </ConnectionNoticeSlot>
        <main className="dz-body" data-properties={(!narrow && !!aside) || undefined}>
          <Lying value={narrow && aside ? 'right' : null}>
            <div className="dz-middle dz-on-board" data-dropping={dropping || undefined}>
              <BoardStage editor={editor} state={state} />
              {state.finding && (
                <FindBar
                  words={state.finding.words}
                  onWords={editor.findWords}
                  at={
                    selection.length > 1
                      ? -1
                      : found.findIndex((item) => item.id === editor.foundNow)
                  }
                  count={found.length}
                  onStep={editor.findNext}
                  onClose={editor.closeFind}
                  again={state.finding.again}
                />
              )}
              <BoardSuggestions editor={editor} state={state} />
              <Comments
                talk={talk}
                find={editor.find}
                view={view}
                room={state.window}
                disabled={!editable}
                aim="Press an item, or drag around an area."
                names={titlesOf(state)}
              />
              {!state.synced && <p className="dz-empty">Opening the board.</p>}
              {state.synced &&
                things === 0 &&
                !aiming &&
                tool === 'select' &&
                (first.asked ??
                  (offered ? (
                    <StartBoard
                      editor={editor}
                      of={empty}
                      onAsked={first.look}
                      onClose={toggleOffer}
                    />
                  ) : (
                    <p className="dz-empty">
                      Nothing is on this board yet. Double-click to write a note, or ask the AI for
                      a board.{' '}
                      <button type="button" className="dz-link" onClick={toggleOffer}>
                        Show the templates
                      </button>
                    </p>
                  )))}
              <ToolDock
                focusCanvas={() => editor.focusCanvas()}
                tools={BOARD_DOCK}
                tool={aiming ? 'comment' : tool}
                onTool={(id) => {
                  if (id !== 'comment') editor.take(id);
                  else if (editor.guard()) byId('comment').run();
                }}
                disabled={!editable}
                kinds={{
                  shape: {
                    label: 'Kinds of shape',
                    items: <ShapeTiles value={state.shape} onShape={editor.takeShape} />,
                  },
                  sticker: {
                    label: 'Kinds of sticker',
                    items: <StickerTiles value={state.sticker} onSticker={editor.takeSticker} />,
                  },
                }}
                also={{
                  before: 'comment',
                  label: 'Picture or video',
                  keys: 'I',
                  Icon: ImageIcon,
                  run: () => chooser.current?.click(),
                }}
              />
              <input
                ref={chooser}
                type="file"
                hidden
                multiple
                accept="image/*,video/mp4,video/webm"
                onChange={(e) => {
                  void editor.addFiles([...(e.target.files ?? [])]);
                  // The same file can be chosen again.
                  e.target.value = '';
                }}
              />
              {editor.isBlank() && (
                <Away
                  onBack={() => {
                    editor.fit();
                    editor.focusCanvas();
                  }}
                />
              )}
              <Notice
                note={state.note}
                offer={state.offer}
                onClose={() => editor.set({ note: null })}
                focusCanvas={() => editor.focusCanvas()}
              />
            </div>
          </Lying>
          <KeysBack.Provider value={editor.focusCanvas}>
            <Side over={narrow && aside} onClose={undefined}>
              {listed && (
                <CommentsPanel talk={talk} find={editor.find} over={narrow} disabled={!editable} />
              )}
              {aside === 'history' && (
                <BoardHistory
                  editor={editor}
                  state={state}
                  dark={dark}
                  onClose={() => {
                    setVersions(false);
                    editor.focusCanvas();
                  }}
                />
              )}
            </Side>
          </KeysBack.Provider>
        </main>
        <div data-region className="dz-bottom" role="presentation">
          <StatusBarShell>
            <div className="dz-status-start">
              <ClaudeStatus name="AI" status={state.claude?.status} />
              {state.claude?.status && (
                <button
                  type="button"
                  className="dc-status-counts"
                  aria-pressed={state.following}
                  onClick={editor.toggleFollowing}
                >
                  {state.following ? 'Following AI' : 'Follow AI'}
                </button>
              )}
            </div>
            <StatusGroup>
              <span>
                {items.size.toLocaleString()} {items.size === 1 ? 'item' : 'items'}
              </span>
              <Menu
                align="end"
                label="Zoom"
                trigger={
                  <button type="button" className="dc-status-counts" aria-label={`Zoom, ${zoom}`}>
                    {zoom}
                  </button>
                }
              >
                {ZOOMS.map((id) => {
                  const c = byId(id);
                  return (
                    <MenuItem key={id} shortcut={c.keys} disabled={!c.enabled} onSelect={c.run}>
                      {c.title}
                    </MenuItem>
                  );
                })}
              </Menu>
            </StatusGroup>
          </StatusBarShell>
        </div>
        <BoardMenu editor={editor} state={state} commands={commands} />
        <CommandMenu
          commands={commands}
          suits={state.selection.length > 0 ? FOR_ITEMS : undefined}
          open={menu}
          onOpenChange={setMenu}
        />
        <BoardExport editor={editor} state={state} open={exporting} onOpenChange={setExporting} />
        <Shortcuts board commands={commands} open={shortcuts} onOpenChange={setShortcuts} />
        <div className="dc-sr-only" aria-live="polite">
          {state.spoken}
        </div>
      </CanvasShell>
    </TooltipProvider>
  );
}

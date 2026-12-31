import { useCallback, useEffect, useState, useSyncExternalStore } from 'react';
import {
  CanvasShell,
  ClaudeStatus,
  ConnectionNotice,
  ConnectionNoticeSlot,
  Menu,
  MenuItem,
  StatusBarShell,
  StatusGroup,
  Tooltip,
  TooltipProvider,
  REVIEW_KEYS,
  useAllFiles,
} from '@canvas/design';
import { Away } from './Away';
import { CommandMenu } from './CommandMenu';
import { Compare, ExplorationsStrip, useExplorations } from './ExplorationsView';
import { choiceCommands, modeCommands } from './choices';
import { FIND, settleAll, UNDO, useCommandKeys, type Command } from './commands';
import { Comments, CommentsPanel, useTalk } from './Comments';
import type { Mode } from './design';
import { askForMenu, browsersMenu, usePageMenu } from './ContextMenu';
import { Decisions } from './DecisionsView';
import { type Rewording } from './decisions';
import { DesignMenu } from './DesignMenu';
import { Dropping } from './Dropping';
import { Editor } from './editor';
import { idOf } from './protocol';
import { bringBack, ExportDialog } from './Export';
import { chooseFiles } from './files';
import { startOf } from './flows';
import { useClipboardKeys } from './clipboard';
import type { Way } from './order';
import { Recording } from './Recording';
import { KeysBack, OnItsWay, Says } from './Fields';
import { SIDES } from './FloatingBar';
import { namesOf } from './labels';
import { Lying, Side, type Panel } from './Side';
import {
  Grid3x3,
  History as HistoryIcon,
  LayoutTemplate,
  Maximize,
  Search,
  MonitorSmartphone,
  Moon,
  PanelLeft,
  PanelRight,
  Split,
  SwatchBook,
  Workflow,
  ZoomIn,
  Frame,
} from './icons';
import { CompareVersions, HistoryPanel, useHistory } from './HistoryView';
import { FileTitle } from './FileTitle';
import { FindInDesign } from './FindInDesign';
import { reloadWithFile } from './home';
import { Home } from './HomeView';
import { Insert, PiecesFrame } from './InsertView';
import { forgetKept, Kit, kitWasKept } from './KitView';
import { alsoCalled } from './pieceWords';
import { piecesOf } from './insertable';
import { useDrawing } from './DrawingView';
import { Layers } from './Layers';
import { WidthsView } from './WidthsView';
import { PlayBar, Present } from './Play';
import { ToolDock } from './ToolDock';
import { DESIGN_TOOLS } from './tools';
import { Properties, SIZES } from './Properties';
import { Shortcuts } from './Shortcuts';
import { NARROW, NARROWER, nextRegion, useKept, useUnwritten, useOffer, useOver } from './shell';
import { Stage } from './Stage';
import { claudesCommands } from './claudes';
import { Notice } from './Notice';
import { UnsavedNotice, useUnsaved } from './Unsaved';
import { tableCommands } from './rows';
import {
  animationField,
  backgroundField,
  homeCommand,
  toAllFiles,
  openField,
  OWN_LIST,
  settingCommands,
  settingField,
} from './settings';
import { GONE } from './studio';
import { BoardPage } from './board/BoardPage';
import { useFirstDraft } from './Brief';
import { StartDesign, StartFromFiles } from './Start';
import { lyingIn, Suggestions } from './Suggestions';
import { TopBar, useMedia } from './TopBar';
import { NotHere, NOWHERE, Unopened } from './Unopened';
import { toCanvas } from './view';

/** What lies over what. */
const ORDER: { way: Way; title: string; keys: string; keywords: string[] }[] = [
  { way: 'front', title: 'Bring to front', keys: 'Mod-Alt-]', keywords: ['top', 'above', 'over'] },
  { way: 'forward', title: 'Bring forward', keys: 'Mod-]', keywords: ['up', 'above', 'over'] },
  { way: 'backward', title: 'Send backward', keys: 'Mod-[', keywords: ['down', 'below', 'under'] },
  {
    way: 'back',
    title: 'Send to back',
    keys: 'Mod-Alt-[',
    keywords: ['bottom', 'below', 'behind', 'background', 'under'],
  },
];

const MODES: Record<Mode, string> = {
  auto: 'Suggest once an artboard has content or a review begins',
  suggest: 'Suggest every change',
  direct: 'Change the design directly',
};

/** What the command menu starts with for what is selected. */
const FOR_ELEMENTS = [
  'ask.selection',
  'comment.selection',
  'picture.replace',
  'set.size',
  'bold',
  'italic',
  'underline',
  'set.color',
  'set.fill',
  'group',
  'ungroup',
  'duplicate',
  'copy',
  'cut',
  'delete',
];
const FOR_ARTBOARDS = [
  'suggestion.accept',
  'suggestion.reject',
  'ask.selection',
  'comment.selection',
  'play',
  'widths',
  'rename',
  'background',
  'variants.use',
  'duplicate',
  'copy',
  'cut',
  'delete',
];
const FOR_CARDS = ['zoom.selection', 'delete'];

export function App() {
  const key = new URLSearchParams(location.search).get('doc');
  // A path that leads out of the project, or to no folder at all.
  if (key && /:(\/|$)|\\|(^|[:/])\.\.?(\/|$)/.test(key)) return <NotHere {...NOWHERE} />;
  if (key?.startsWith('board:')) return <BoardPage path={key.slice('board:'.length)} />;
  if (!key?.startsWith('design:')) return key ? <NotHere {...NOWHERE} /> : <Files />;
  return <DesignPage path={key.slice('design:'.length)} />;
}

/** All files have one page, which every canvas leads to. Ours is for what was deleted before that, and
 * for an engine that has no such page. */
function Files() {
  const [own, setOwn] = useState(() => new URLSearchParams(location.search).has(OWN_LIST));
  useEffect(() => {
    if (own) return;
    let closed = false;
    const ask = async () => {
      const response = await fetch('/api/home/where', { cache: 'no-store' });
      const { href } = (await response.json()) as { href?: string };
      if (closed) return;
      if (href) location.replace(href);
      else setOwn(true);
    };
    ask().catch(() => !closed && setOwn(true));
    return () => {
      closed = true;
    };
  }, [own]);
  return own ? <Home /> : null;
}

function DesignPage({ path }: { path: string }) {
  // Made and closed in one effect, so a remount (StrictMode included) never reuses a closed one.
  const [editor, setEditor] = useState<Editor | null>(null);
  const [turn, setTurn] = useState(0);
  useEffect(() => reloadWithFile(path), [path]);
  useEffect(() => {
    const mine = new Editor(path);
    setEditor(mine);
    return () => mine.close();
  }, [path, turn]);
  return editor && <Found key={path} editor={editor} onAgain={() => setTurn(turn + 1)} />;
}

/** The design, or what is wrong when it cannot be opened. `onAgain` tries once more. */
function Found({ editor, onAgain }: { editor: Editor; onAgain: () => void }) {
  const { problem, unopened } = useSyncExternalStore(editor.subscribe, editor.getState);
  // The canvas sets how it takes the keyboard once it is there.
  const back = useCallback(() => editor.focusCanvas(), [editor]);
  const say = useCallback((note: string) => editor.set({ note }), [editor]);
  if (unopened) return <Unopened kind="design" path={editor.path} onOpen={onAgain} />;
  if (problem === GONE.design.said) return <NotHere {...GONE.design} />;
  return (
    <KeysBack.Provider value={back}>
      <Says value={say}>
        <OnItsWay.Provider value={editor.onItsWay}>
          <Canvas editor={editor} />
        </OnItsWay.Provider>
      </Says>
    </KeysBack.Provider>
  );
}

const OWN_CLOSE = new Set<Panel>(['review', 'history', 'comments', 'kit']);

function Canvas({ editor }: { editor: Editor }) {
  const state = useSyncExternalStore(editor.subscribe, editor.getState);
  const { design, selection, view, claude } = state;
  const [unsaved, lookAgain] = useUnsaved('design', editor.path, design, editor.editable);
  useUnwritten(!!unsaved || ((state.unwritten || state.unsaved) && state.connection === 'offline'));
  const [layers, toggleLayers] = useKept('design-canvas.layers', true);
  const [properties, toggleProperties] = useKept('design-canvas.properties', true);
  const { artboards, suggestions, references, notes } = design;
  const things = [artboards, suggestions, references, notes].reduce((n, all) => n + all.length, 0);
  const known = state.synced && !state.problem;
  /** Files to draw from can be there before anything is drawn. */
  const drawn = things - references.length;
  const [offered, closeOffer] = useOffer(
    `design-canvas.start ${editor.path}`,
    known ? drawn : null,
  );
  const empty = { kind: 'design' as const, path: editor.path, title: design.title };
  const first = useFirstDraft(
    empty,
    known && drawn === 0,
    'You can begin by hand meanwhile: press A to draw an artboard.',
    () => !offered && closeOffer(),
    things > 0,
  );
  const [menu, setMenu] = useState(false);
  const [shortcuts, setShortcuts] = useState(false);
  const [inserting, setInserting] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [renaming, setRenaming] = useState(false);
  /** Counts how often the bar to find words was asked for since it opened. */
  const [finding, setFinding] = useState(0);
  const allFiles = useAllFiles();
  // What is played or seen at several widths has the canvas to itself.
  const taken = !!state.playing || !!state.widths;
  useEffect(() => {
    if (taken) setFinding(0);
  }, [taken]);
  useEffect(() => {
    if (design.title) document.title = design.title;
  }, [design.title]);

  /** What has the place of the properties for now. */
  const [front, setFront] = useState<'review' | 'history' | 'kit' | null>(() =>
    kitWasKept() ? 'kit' : null,
  );
  useEffect(forgetKept, []);
  const [decision, setDecision] = useState('');
  const [rewording, setRewording] = useState<Rewording>({});
  // In a narrow window a panel lies over the canvas, and only one is open at a time.
  const narrow = useMedia(NARROW);
  const narrower = useMedia(NARROWER);
  const [over, setOver] = useState<Panel | null>(null);
  const lies = (panel: Panel) => (panel === 'layers' ? narrower : narrow);
  const { review, talk } = editor;
  const { aiming, listed, threads } = useTalk(talk);
  /** The panel that has the place on the right in a wide window. */
  const right = listed ? 'comments' : (front ?? (properties ? 'properties' : null));
  const lying = listed && narrow ? 'comments' : over && lies(over) ? over : null;
  const side = lying && (lying === 'layers' ? 'left' : 'right');
  const shows = (panel: Panel) =>
    lies(panel) ? lying === panel : panel === 'layers' ? layers : right === panel;
  const closeOver = () => setOver(null);
  useEffect(closeOver, [narrow, narrower]);

  // They share one place: the comments first, then the kit, the review or the history, then the
  // properties. Closing one of them shows the properties again.
  const toggle = (panel: Panel) => {
    const covered = listed || front;
    if (panel === 'comments') return talk.list();
    if (lies(panel) || panel !== 'layers') talk.list(false);
    if (lies(panel)) setOver(lying === panel ? null : panel);
    else if (panel === 'layers') toggleLayers();
    else if (panel === 'properties') {
      setFront(null);
      if (!covered || !properties) toggleProperties();
    } else setFront(right === panel ? null : panel);
  };
  const { leads } = state;
  useEffect(() => {
    if (!leads) return;
    if (!shows('properties')) toggle('properties');
    openField(settingField(leads.setting), () => {});
    // Once for each time, whatever shows by then.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [leads]);
  /** From a button that goes with the panel, so the canvas has the keyboard after it. */
  const close = (panel: Panel) => {
    toggle(panel);
    editor.focusCanvas();
  };
  const { editable } = editor;
  const cards = state.references.length > 0;
  const some = selection.keys.length > 0 || selection.artboards.length > 0;
  const elements = selection.keys.length > 0;
  const { explorations } = editor;
  const explored = useExplorations(explorations);
  useEffect(() => void explorations.refresh(), [explorations]);
  const { compared } = useHistory(editor.history);
  const beside = explored.saved?.find((s) => s.id === explored.beside);
  const said = threads.filter((t) => t.status === 'open').length;
  const suggested = review.active;
  const { drawing, carrying } = editor;
  const { tool } = useDrawing(drawing);
  const commands = ((): Command[] => {
    const arrow = (way: string, title: string, d: { x: number; y: number }): Command => ({
      id: `move.${way}`,
      title,
      group: 'Arrange',
      keys: `Alt-Arrow${way}`,
      keywords: ['reorder', 'nudge'],
      enabled: editable && (some || cards),
      run: () => editor.arrow(d, false),
    });
    const tools = DESIGN_TOOLS.filter((t) => t.id !== 'comment').map(
      ({ id, label, keys, keywords = [] }): Command => ({
        id: `tool.${id}`,
        title: label,
        group: id === 'select' || id === 'hand' ? 'View' : 'Insert',
        keys,
        keywords: ['tool', 'draw', 'add', ...keywords],
        enabled: editable || id === 'select' || id === 'hand',
        run: () => drawing.pick(id),
      }),
    );
    // By what they are called, so that typing it leads there.
    const places = design.artboards.map(({ id, name }): Command => ({
      id: `go.${id}`,
      title: name,
      about: 'Artboard in this design',
      group: 'View',
      keys: '',
      searched: true,
      enabled: true,
      run: () => {
        editor.select({ artboards: [id], keys: [] });
        editor.fitSelection();
      },
    }));
    return [
      ...places,
      ...tools.filter((t) => t.group === 'Insert'),
      ...SIZES.map(({ name, words, ...size }): Command => ({
        id: `artboard.${name.toLowerCase()}`,
        title: `Add a ${name.toLowerCase()} artboard`,
        group: 'Insert',
        keys: '',
        keywords: ['new', 'frame', 'screen', 'page', 'size', ...words],
        enabled: editable,
        run: () => drawing.addNext({ name, ...size }),
      })),
      {
        id: 'insert',
        title: 'Insert a component or a picture',
        group: 'Insert',
        keys: 'I',
        keywords: ['add', 'components', 'kit', 'library', 'button', 'card', 'form', 'image'],
        enabled: editable,
        run: () => setInserting(true),
      },
      {
        id: 'undo',
        title: 'Undo',
        group: 'Edit',
        keys: UNDO,
        onSettled: true,
        enabled: editable && (state.canUndo || state.forgot),
        run: () => editor.undo('undo'),
      },
      {
        id: 'redo',
        title: 'Redo',
        group: 'Edit',
        keys: 'Mod-Shift-Z',
        onSettled: true,
        also: ['Mod-Y'],
        enabled: editable && state.canRedo,
        run: () => editor.undo('redo'),
      },
      ...claudesCommands(editor, editor.claudes),
      ...settingCommands(editor, state, () => {
        if (!shows('properties')) toggle('properties');
      }),
      ...choiceCommands(editor, state),
      ...modeCommands(design.mode, editable, MODES, editor.setMode),
      homeCommand(() => toAllFiles(allFiles, (note) => editor.set({ note }))),
      {
        id: 'title',
        title: 'Rename the design',
        group: 'Edit',
        keys: 'Shift-F2',
        keywords: ['title', 'name'],
        enabled: editable,
        run: () => setRenaming(true),
      },
      {
        id: 'cut',
        title: 'Cut',
        group: 'Edit',
        keys: 'Mod-X',
        native: true,
        keywords: ['clipboard', 'move'],
        enabled: editable && some,
        run: () => void carrying.fromMenu(true),
      },
      {
        id: 'copy',
        title: 'Copy',
        group: 'Edit',
        keys: 'Mod-C',
        native: true,
        keywords: ['clipboard'],
        enabled: some,
        run: () => void carrying.fromMenu(false),
      },
      {
        id: 'paste',
        title: 'Paste',
        group: 'Edit',
        keys: 'Mod-V',
        native: true,
        keywords: ['clipboard', 'insert'],
        enabled: editable,
        run: () => void carrying.pasteFromMenu(),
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
      ...tableCommands(editor),
      {
        id: 'rename',
        title: 'Rename',
        group: 'Edit',
        keys: 'F2',
        keywords: ['name', 'title', 'artboard', 'layer', 'label'],
        enabled: editable && selection.artboards.length === 1 && selection.keys.length < 2,
        run: () => {
          const [artboard] = selection.artboards;
          const [key] = selection.keys;
          if (key === undefined) return editor.rename(artboard!);
          if (!shows('layers')) toggle('layers');
          editor.set({ naming: { artboard: artboard!, id: idOf(key) } });
        },
      },
      {
        id: 'delete',
        title: 'Delete',
        group: 'Edit',
        keys: 'Delete',
        also: ['Backspace'],
        keywords: ['remove', 'trash', 'bin', 'erase', 'throw away'],
        enabled: editable && (some || cards || !!state.link),
        run: () => (state.link ? editor.removeLink(state.link) : editor.remove()),
      },
      {
        id: 'files',
        title: 'Add files',
        group: 'Edit',
        keys: 'Shift-A',
        keywords: ['picture', 'image', 'photo', 'sketch', 'reference', 'upload', 'document', 'pdf'],
        enabled: editable,
        run: () => chooseFiles((files) => void editor.incoming.paste(files)),
      },
      {
        id: 'all',
        title: elements ? 'Select everything beside it' : 'Select all artboards',
        group: 'Edit',
        keys: 'Mod-A',
        enabled: design.artboards.length > 0,
        run: () => {
          const id = selection.artboards[0];
          const node = id && elements ? editor.node(id, selection.keys[0]!) : undefined;
          if (id && node)
            editor.select({
              artboards: [id],
              keys: state.layouts[id]!.nodes.filter((n) => n.parent === node.parent).map(
                (n) => n.key,
              ),
            });
          else editor.select({ artboards: design.artboards.map((a) => a.id), keys: [] });
        },
      },
      {
        id: 'play',
        title: 'Play from the artboard',
        group: 'Prototype',
        keys: 'Alt-Enter',
        keywords: ['preview', 'try', 'interact', 'click', 'hover', 'scroll', 'flow'],
        enabled: selection.artboards.length === 1,
        run: () => editor.player.play(selection.artboards[0]!),
      },
      {
        id: 'present',
        title: 'Present full screen',
        group: 'Prototype',
        keys: 'Mod-Shift-Enter',
        keywords: ['play', 'preview', 'prototype', 'demo', 'device', 'fullscreen', 'slideshow'],
        enabled: design.artboards.length > 0,
        run: () =>
          state.playing
            ? editor.player.present()
            : editor.player.play(
                selection.artboards[0] ?? startOf(design.flows, design.artboards)!.id,
                'full',
              ),
      },
      {
        id: 'widths',
        title: state.widths ? 'Close the widths' : 'See at several widths',
        group: 'Prototype',
        keys: 'W',
        keywords: ['breakpoints', 'responsive', 'mobile', 'tablet', 'desktop'],
        enabled: !!state.widths || !!state.playing || selection.artboards.length === 1,
        run: () =>
          state.widths
            ? editor.widths.close()
            : editor.widths.open(state.playing?.at ?? selection.artboards[0]!),
      },
      {
        id: 'export',
        title: 'Export the design',
        group: 'Share',
        keys: 'Mod-Shift-E',
        keywords: [
          'download',
          'print',
          'save as',
          'picture',
          'image',
          'png',
          'pdf',
          'powerpoint',
          'pptx',
          'html',
          'zip',
          'deck',
          'review',
        ],
        enabled: design.artboards.length > 0,
        run: () => setExporting(true),
      },
      {
        id: 'handoff',
        title: 'Hand off to Claude Code',
        group: 'Share',
        keys: 'Alt-Shift-C',
        keywords: ['build', 'code', 'developer', 'implement', 'ship'],
        enabled: editable && design.artboards.length > 0,
        run: () => void editor.askForHandoff(),
      },
      {
        id: 'find',
        title: 'Find',
        group: 'Edit',
        keys: FIND,
        keywords: ['search', 'words', 'text', 'look for'],
        whileTyping: true,
        enabled: !taken,
        run: () => setFinding((n) => n + 1),
      },
      {
        id: 'comments.back',
        title: 'Bring comments back from a copy',
        group: 'Share',
        keys: 'Alt-Shift-I',
        keywords: ['import', 'review', 'feedback'],
        enabled: editable,
        run: () => bringBack(editor),
      },
      {
        id: 'group',
        title: 'Group',
        group: 'Arrange',
        keys: 'Mod-G',
        enabled: editable && elements && editor.canGroup,
        run: editor.group,
      },
      {
        id: 'ungroup',
        title: 'Ungroup',
        group: 'Arrange',
        keys: 'Mod-Shift-G',
        enabled: editable && editor.canUngroup,
        run: editor.ungroup,
      },
      ...ORDER.map(({ way, title, keys, keywords }): Command => ({
        id: way,
        title,
        group: 'Arrange',
        keys,
        keywords: ['layer', 'order', 'stack', 'z-index', ...keywords],
        enabled: editable && editor.canRestack,
        run: () => editor.restack(way),
      })),
      arrow('Left', 'Move left, or back one place', { x: -1, y: 0 }),
      arrow('Right', 'Move right, or on one place', { x: 1, y: 0 }),
      arrow('Up', 'Move up, or back one place', { x: 0, y: -1 }),
      arrow('Down', 'Move down, or on one place', { x: 0, y: 1 }),
      ...SIDES.map(({ side, label, keys }): Command => ({
        id: `align.${side}`,
        title: label,
        group: 'Arrange',
        keys,
        enabled: editable && editor.canAlign(side),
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
      {
        id: 'suggestion.next',
        title: 'Next suggestion',
        group: 'Review',
        keys: REVIEW_KEYS.next,
        anywhere: [REVIEW_KEYS.next],
        also: [']'],
        enabled: design.suggestions.length > 0,
        run: () => review.go(1),
      },
      {
        id: 'suggestion.before',
        title: 'Previous suggestion',
        group: 'Review',
        keys: REVIEW_KEYS.previous,
        anywhere: [REVIEW_KEYS.previous],
        also: ['['],
        enabled: design.suggestions.length > 0,
        run: () => review.go(-1),
      },
      {
        id: 'suggestion.side',
        title: 'Show the artboard before or after',
        group: 'Review',
        keys: 'Shift-B',
        keywords: ['compare', 'suggestion'],
        enabled: !!suggested && !review.adds(suggested),
        run: review.toggle,
      },
      {
        id: 'suggestion.accept',
        title: 'Accept the suggestion',
        group: 'Review',
        // The same keys end typing, and may still be down.
        keys: REVIEW_KEYS.accept,
        anywhere: [REVIEW_KEYS.accept],
        also: ['Mod-Enter'],
        once: true,
        enabled: editable && !!suggested && !review.blocked(suggested),
        run: () => void review.accept([suggested!]),
      },
      {
        id: 'suggestion.reject',
        title: 'Reject the suggestion',
        group: 'Review',
        keys: REVIEW_KEYS.reject,
        anywhere: [REVIEW_KEYS.reject],
        also: ['Mod-Backspace'],
        enabled: editable && !!suggested,
        run: () => review.reject([suggested!]),
      },
      ...settleAll({
        count: design.suggestions.length,
        editable,
        fits: design.suggestions.some((s) => !review.blocked(s)),
        accept: () => void review.accept(design.suggestions),
        reject: () => review.reject(design.suggestions),
      }),
      // These two put nothing down.
      ...tools.filter((t) => t.group === 'View'),
      {
        id: 'variants.compare',
        title: 'Show the variants side by side',
        group: 'View',
        keys: 'Shift-3',
        keywords: ['compare', 'directions', 'explore'],
        enabled: editor.hasVariants,
        run: editor.compareVariants,
      },
      {
        id: 'variants.use',
        title: 'Use this variant',
        group: 'Edit',
        keys: 'Alt-Shift-U',
        keywords: ['choose', 'direction', 'pick'],
        enabled: editor.canUseVariant,
        run: () => void editor.useVariant(),
      },
      {
        id: 'explorations',
        title: explored.open ? 'Hide saved directions' : 'Show saved directions',
        group: 'Panels',
        keys: 'Shift-E',
        keywords: ['save', 'direction', 'version', 'compare', 'return', 'bring back'],
        enabled: !explored.of,
        run: explorations.toggle,
      },
      {
        id: 'wireframe',
        title: editor.isWireframe ? 'Switch to full fidelity' : 'Switch to wireframe',
        group: 'View',
        keys: 'Shift-W',
        keywords: ['wireframe', 'fidelity', 'gray', 'grey', 'sketch', 'lo-fi', 'hi-fi'],
        enabled: editable && design.artboards.length > 0,
        run: editor.toggleWireframe,
      },
      {
        id: 'picture.replace',
        title: 'Replace the picture',
        group: 'Edit',
        keys: '',
        keywords: ['replace', 'swap', 'change', 'image', 'photo', 'file'],
        enabled: editable && !!editor.incoming.picture(),
        run: editor.incoming.choosePicture,
      },
      {
        id: 'fit.height',
        title: 'Fit height to content',
        group: 'Edit',
        keys: '',
        keywords: ['resize', 'hug', 'cut off', 'taller', 'artboard', 'below', 'edge'],
        enabled: editor.canFitHeight,
        run: () => void editor.fitHeight(),
      },
      {
        id: 'animation',
        title: 'Set the length of the animation',
        group: 'Edit',
        keys: '',
        keywords: ['animation', 'animate', 'motion', 'video', 'seconds', 'duration', 'timing'],
        enabled: editable && !!editor.current,
        run: () => {
          editor.select({ artboards: [editor.current!.id], keys: [] });
          if (!shows('properties')) toggle('properties');
          openField(animationField, () => {});
        },
      },
      {
        id: 'background',
        title: 'Set the background color',
        group: 'Edit',
        keys: '',
        keywords: ['background', 'fill', 'artboard', 'color', 'colour'],
        enabled: editable && !!editor.current && !!editor.backOf(editor.current.id),
        run: () => {
          editor.select({ artboards: [editor.current!.id], keys: [] });
          if (!shows('properties')) toggle('properties');
          openField(backgroundField, () => {});
        },
      },
      {
        id: 'comment',
        title: aiming ? 'Stop commenting' : 'Comment',
        group: 'Review',
        keys: 'C',
        keywords: ['note', 'feedback', 'ask AI', 'Claude'],
        enabled: editable,
        run: () => {
          editor.player.stop();
          talk.aim();
        },
      },
      {
        id: 'comment.selection',
        title: 'Comment on the selection',
        group: 'Review',
        keys: 'Alt-M',
        also: ['Shift-C'],
        keywords: ['note', 'feedback', 'ask AI', 'Claude'],
        enabled: editable && selection.artboards.length > 0 && !state.playing,
        run: editor.commentOnSelection,
      },
      {
        id: 'ask.selection',
        title: some ? 'Ask AI about the selection' : 'Ask AI',
        group: 'Review',
        keys: 'Alt-Shift-A',
        keywords: ['question', 'change', 'request', 'Claude'],
        enabled: editable && !state.playing,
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
          const first = !listed && !(suggested && said > 0) && design.suggestions.length > 0;
          if (first) review.go(1);
          if (said > 0 || !first) toggle('comments');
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
        run: () => toggle('comments'),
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
        enabled: some || cards,
        run: editor.fitSelection,
      },
      {
        id: 'findings',
        title: 'Read what the check found',
        group: 'View',
        keys: 'Shift-F',
        keywords: [
          'kit',
          'errors',
          'warnings',
          'contrast',
          'accessibility',
          'missing',
          'states',
          'problems',
          'issues',
          'a11y',
        ],
        enabled: design.artboards.length > 0,
        run: editor.readFindings,
      },
      {
        id: 'flows',
        title: state.flowView ? 'Hide links' : 'Show links',
        group: 'Prototype',
        keys: 'Shift-L',
        keywords: ['flow', 'connect', 'hotspots', 'arrows'],
        enabled: true,
        run: editor.toggleFlows,
      },
      {
        id: 'guides',
        title: state.guides ? 'Hide layout guides' : 'Show layout guides',
        group: 'View',
        keys: 'Shift-G',
        keywords: ['grid', 'columns'],
        enabled: true,
        run: () =>
          editor.set({
            guides: !state.guides,
            spoken: state.guides ? 'Layout guides hidden.' : 'Layout guides shown.',
          }),
      },
      {
        id: 'dark',
        title: state.dark ? 'Show artboards in light' : 'Show artboards in dark',
        group: 'View',
        keys: 'Alt-Shift-D',
        keywords: ['dark', 'light', 'theme', 'mode', 'night'],
        enabled: true,
        run: editor.toggleDark,
      },
      {
        id: 'layers',
        title: shows('layers') ? 'Hide layers' : 'Show layers',
        group: 'Panels',
        keys: 'Mod-Shift-\\',
        enabled: true,
        run: () => toggle('layers'),
      },
      {
        id: 'properties',
        title: shows('properties') ? 'Hide properties' : 'Show properties',
        group: 'Panels',
        keys: 'Mod-\\',
        whileTyping: true,
        enabled: true,
        run: () => toggle('properties'),
      },
      {
        id: 'kit',
        title: shows('kit') ? 'Hide the kit' : 'Show the kit',
        group: 'Panels',
        keys: 'Alt-Shift-K',
        keywords: ['tokens', 'colours', 'colors', 'type', 'brand', 'theme', 'design system'],
        enabled: true,
        run: () => toggle('kit'),
      },
      {
        id: 'review',
        title: shows('review') ? 'Hide the decisions' : 'Show the decisions',
        group: 'Review',
        keys: 'Alt-Shift-R',
        keywords: ['review', 'draft', 'approve', 'approved', 'decision', 'sign off', 'state'],
        enabled: true,
        run: () => toggle('review'),
      },
      {
        id: 'history',
        title: shows('history') ? 'Hide the version history' : 'Show the version history',
        group: 'Review',
        keys: 'Shift-H',
        keywords: ['versions', 'git', 'commits', 'restore', 'compare', 'before', 'earlier'],
        enabled: true,
        run: () => toggle('history'),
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
        enabled: !state.playing,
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
          editor.rows.pointsNoMore();
          setMenu(true);
        },
      },
      // Last, since there are many: they are for whoever types the name of one.
      ...piecesOf(state.kit).map((piece): Command => ({
        id: `piece.${piece.name}`,
        title: `Insert ${piece.label.toLowerCase()}`,
        group: 'Components',
        keys: '',
        keywords: [
          'add',
          'component',
          'components',
          piece.group,
          ...alsoCalled(piece.name).split(' '),
        ],
        enabled: editable && design.artboards.length > 0,
        run: () => void editor.incoming.putPiece(piece),
      })),
    ];
  })();
  // A design that is played is not changed: what is picked is behind it.
  if (state.playing)
    for (const c of commands)
      if (
        ['Insert', 'Components', 'Edit', 'Arrange', 'Review'].includes(c.group) &&
        c.id !== 'comment' &&
        // The panels beside it still change it.
        !(state.playing.place === 'here' && ['undo', 'redo'].includes(c.id))
      )
        c.enabled = false;
  // The widths of a screen cover everything else.
  if (state.widths)
    for (const c of commands) if (!['widths', 'dark'].includes(c.id)) c.enabled = false;
  // While the canvas is away, a key that would change something says why it does not.
  useCommandKeys(commands, () => editable || editor.guard());
  usePageMenu(
    editor.copy || state.playing || state.widths
      ? null
      : (at) => {
          const { w, h } = state.window;
          const to = toCanvas(view, { x: w / 2, y: h / 2 });
          editor.set({ hovered: null, menu: { ...at, to, on: 'page' } });
        },
  );
  const byId = (id: string) => commands.find((c) => c.id === id)!;
  useClipboardKeys(carrying, !state.playing && !state.widths);

  useOver(
    lying && !state.playing ? `[data-over='${lying}'] > [data-region]` : null,
    lying === 'comments' ? () => talk.list(false) : closeOver,
    editor.focusCanvas,
  );
  // The list of comments and what plays have the canvas to themselves too.
  const plays = !!state.playing;
  useEffect(() => {
    if (listed) closeOver();
  }, [listed]);
  useEffect(() => {
    if (plays) closeOver();
  }, [plays]);

  // The keyboard goes back to the canvas once it is there again.
  const away = !!state.playing || !!state.widths;
  useEffect(() => {
    if (away) return () => editor.focusCanvas();
  }, [away, editor]);

  const count = design.artboards.length;
  return (
    <TooltipProvider>
      {state.playing?.place === 'full' && <Present editor={editor} state={state} />}
      {state.widths && <WidthsView editor={editor} state={state} />}
      <CanvasShell typing={!!state.retyping} mainId="dz-stage" skipLabel="Skip to the canvas">
        <div data-region className="dz-top" role="presentation">
          <TopBar
            path={editor.path}
            title={
              <>
                <h1 className="dc-sr-only">{design.title || editor.path}</h1>
                <FileTitle
                  allFiles={allFiles}
                  onAllFiles={
                    state.connection === 'offline'
                      ? () => toAllFiles(allFiles, (note) => editor.set({ note }))
                      : undefined
                  }
                  title={design.title}
                  path={editor.path}
                  disabled={!editable}
                  renaming={renaming}
                  onRenaming={setRenaming}
                  onRename={editor.setTitle}
                />
                {explored.of && (
                  <a className="dz-back" href={explorations.addressOf(explored.of)}>
                    Back to the design
                  </a>
                )}
              </>
            }
            insert={
              <Insert editor={editor} state={state} open={inserting} onOpenChange={setInserting} />
            }
            commands={commands}
            suggestions={design.suggestions.length}
            said={said}
            listed={listed}
            review={{
              state: design.review.state,
              disabled: !editable,
              open: shows('review'),
              onState: (to) => void editor.decide({ state: to }),
            }}
            mode={design.mode}
            says={MODES}
            onMode={editor.setMode}
            editable={editable}
            view={[
              [
                { id: 'layers', name: 'Layers', Icon: PanelLeft, on: shows('layers') },
                {
                  id: 'properties',
                  name: 'Properties',
                  Icon: PanelRight,
                  on: shows('properties'),
                },
                { id: 'kit', name: 'Kit', Icon: SwatchBook, on: shows('kit') },
                ...(explored.of
                  ? []
                  : [
                      {
                        id: 'explorations',
                        name: 'Saved directions',
                        Icon: Split,
                        on: explored.open,
                      },
                    ]),
                {
                  id: 'history',
                  name: 'Version history',
                  Icon: HistoryIcon,
                  on: shows('history'),
                },
              ],
              [
                {
                  id: 'view.artboards',
                  name: 'On the artboards',
                  Icon: Frame,
                  within: [
                    { id: 'flows', name: 'Links', Icon: Workflow, on: state.flowView },
                    { id: 'guides', name: 'Layout guides', Icon: Grid3x3, on: state.guides },
                    { id: 'dark', name: 'Artboards in dark', Icon: Moon, on: state.dark },
                    {
                      id: 'wireframe',
                      name: 'Wireframe',
                      Icon: LayoutTemplate,
                      on: editor.isWireframe,
                    },
                    {
                      id: 'widths',
                      name: 'See at several widths',
                      Icon: MonitorSmartphone,
                    },
                  ],
                },
              ],
              [
                { id: 'find', name: 'Find', Icon: Search },
                { id: 'zoom.fit', name: 'Zoom to fit', Icon: Maximize },
                { id: 'zoom.full', name: 'Zoom to 100%', Icon: ZoomIn },
              ],
            ]}
            present
            exports={[
              { id: 'export', title: 'As a picture, PDF, slides or web page' },
              { id: 'handoff', title: 'Hand off to Claude Code' },
              { id: 'comments.back', title: 'Bring comments back from a copy' },
            ]}
            connection={
              unsaved && editable
                ? 'unsaved'
                : (state.unwritten || state.unsaved) && state.connection === 'connected'
                  ? 'saving'
                  : state.connection
            }
          />
        </div>
        <ConnectionNoticeSlot>
          {state.connection === 'offline' && !unsaved && (
            <ConnectionNotice tone="offline">
              The canvas has stopped. Your design stays here, and is saved once it is back.
            </ConnectionNotice>
          )}
          {unsaved && (
            <UnsavedNotice
              kind="design"
              path={editor.path}
              unsaved={unsaved}
              away={!editor.editable}
              look={lookAgain}
              say={(note) => editor.set({ note })}
            />
          )}
        </ConnectionNoticeSlot>
        {explored.open && !explored.of && <ExplorationsStrip editor={editor} state={state} />}
        {compared && <CompareVersions editor={editor} state={state} compared={compared} />}
        {beside && <Compare key={beside.id} editor={editor} state={state} saved={beside} />}
        <main
          className="dz-body"
          data-layers={(!narrower && layers) || undefined}
          data-properties={(!narrow && !!right) || undefined}
        >
          <Side over={lying === 'layers' && lying} onClose={closeOver}>
            {shows('layers') && <Layers editor={editor} state={state} />}
          </Side>
          <Lying value={side}>
            <Dropping editor={editor} state={state}>
              <Stage editor={editor} state={state} />
              {!state.playing && (
                <ToolDock
                  focusCanvas={() => editor.focusCanvas()}
                  tools={DESIGN_TOOLS}
                  tool={aiming ? 'comment' : tool}
                  onTool={drawing.pick}
                  disabled={!editable}
                />
              )}
              {state.playing?.place === 'here' && <PlayBar editor={editor} state={state} />}
              {!state.playing && <Suggestions editor={editor} state={state} />}
              {!state.playing && (
                <Comments
                  talk={talk}
                  find={editor.find}
                  view={view}
                  room={state.window}
                  disabled={!editable}
                  others={lyingIn(editor, state, side)}
                  names={namesOf(editor, state)}
                />
              )}
              {finding > 0 && !taken && (
                <FindInDesign
                  editor={editor}
                  state={state}
                  again={finding}
                  onClose={() => setFinding(0)}
                />
              )}
              {state.problem && <p className="dz-empty">{state.problem}</p>}
              {!state.synced && !state.problem && <p className="dz-empty">Opening the design.</p>}
              {known &&
                drawn === 0 &&
                things > 0 &&
                tool === 'select' &&
                (first.asked ??
                  (offered && (
                    <StartFromFiles
                      editor={editor}
                      of={empty}
                      references={references}
                      onAsked={first.look}
                      onClose={closeOffer}
                    />
                  )))}
              {known &&
                things === 0 &&
                tool === 'select' &&
                (first.asked ??
                  (offered ? (
                    <StartDesign
                      editor={editor}
                      of={empty}
                      onAsked={first.look}
                      onClose={closeOffer}
                    />
                  ) : (
                    <p className="dz-empty">
                      Nothing is on this canvas yet. Press A to draw an artboard, or ask the AI for
                      a screen.
                    </p>
                  )))}
              {!state.playing && editor.isBlank() && (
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
            </Dropping>
          </Lying>
          <Side
            over={lying !== 'layers' && lying}
            // These have a way to close them at any width.
            onClose={lying && OWN_CLOSE.has(lying) ? undefined : closeOver}
          >
            {shows('comments') && (
              <CommentsPanel talk={talk} find={editor.find} over={narrow} disabled={!editable} />
            )}
            {shows('history') && (
              <HistoryPanel editor={editor} state={state} onClose={() => close('history')} />
            )}
            {shows('review') && (
              <Decisions
                editor={editor}
                state={state}
                text={decision}
                setText={setDecision}
                rewording={rewording}
                setRewording={setRewording}
                onClose={() => close('review')}
              />
            )}
            {shows('kit') && (
              <Kit
                editor={editor}
                state={state}
                onInsert={() => setInserting(true)}
                onClose={() => close('kit')}
              />
            )}
            {shows('properties') && <Properties editor={editor} state={state} />}
          </Side>
        </main>
        <div data-region className="dz-bottom" role="presentation">
          <StatusBarShell>
            {claude?.status && design.artboards.some((a) => a.id === claude.artboard) ? (
              <Tooltip side="top" content="Show where the AI is working">
                <button type="button" className="dz-at-work" onClick={editor.goToClaude}>
                  <ClaudeStatus name="AI" status={claude.status} />
                </button>
              </Tooltip>
            ) : (
              <ClaudeStatus name="AI" status={claude?.status} />
            )}
            <StatusGroup>
              <span>
                {count} {count === 1 ? 'artboard' : 'artboards'}
              </span>
              <Menu
                align="end"
                label="Zoom"
                trigger={
                  <button
                    type="button"
                    className="dc-status-counts"
                    aria-label={`Zoom, ${Math.round(view.zoom * 100)}%`}
                  >
                    {Math.round(view.zoom * 100)}%
                  </button>
                }
              >
                {['zoom.in', 'zoom.out', 'zoom.fit', 'zoom.full', 'zoom.selection'].map((id) => {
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
        <DesignMenu editor={editor} state={state} commands={commands} />
        <PiecesFrame editor={editor} />
        {state.recording && <Recording recorder={editor.recorder} now={state.recording} />}
        <CommandMenu
          commands={commands}
          suits={elements ? FOR_ELEMENTS : some ? FOR_ARTBOARDS : cards ? FOR_CARDS : undefined}
          open={menu}
          onOpenChange={setMenu}
        />
        <ExportDialog editor={editor} state={state} open={exporting} onOpenChange={setExporting} />
        <Shortcuts commands={commands} open={shortcuts} onOpenChange={setShortcuts} />
        <div className="dc-sr-only" aria-live="polite">
          {state.spoken}
        </div>
      </CanvasShell>
    </TooltipProvider>
  );
}

// The menu under a right click. A canvas says where it opens and what for; its items are the canvas's
// own commands, so they have the same names and keys as everywhere else.
import {
  createContext,
  useContext,
  useEffect,
  useLayoutEffect,
  useRef,
  type ReactNode,
} from 'react';
import { DropdownMenu } from 'radix-ui';
import { MenuItem, MenuSeparator } from '@canvas/design';
import { MAC, shownKeys, type Command } from './commands';
import type { Point } from './geometry';
import {
  ArrowDownToLine,
  ArrowUpToLine,
  BadgeCheck,
  BringToFront,
  Check,
  ChevronRight,
  ClipboardPaste,
  Columns3,
  Command as CommandIcon,
  Copy,
  CopyPlus,
  Download,
  Eye,
  Frame,
  Group,
  Keyboard,
  LayoutTemplate,
  Maximize,
  MessageSquare,
  Moon,
  PencilLine,
  Play,
  Plus,
  ScanSearch,
  Scissors,
  Redo2,
  SendToBack,
  Sparkles,
  SquareDashed,
  Trash2,
  Undo2,
  Ungroup,
  Workflow,
  X,
  ZoomIn,
} from './icons';

/** A menu that is open. `On` is what it can be about. */
export interface Opened<On extends string> {
  /** Where it opens, in the page. */
  x: number;
  y: number;
  /** The same place on the canvas. */
  to: Point;
  /** It opened somewhere else than on the canvas, so nothing can go to that place. */
  aside?: boolean;
  on: On;
  /** The one it is about, where the canvas does not keep it as picked. */
  id?: string;
}

type Picture = (props: { size: number; 'aria-hidden': 'true' }) => ReactNode;

/** Claude's own sign. */
const Claude: Picture = (props) => <Sparkles {...props} className="dz-ask" />;

const ICONS: Record<string, Picture> = {
  play: Play,
  'comment.selection': MessageSquare,
  comments: MessageSquare,
  rename: PencilLine,
  cut: Scissors,
  copy: Copy,
  paste: ClipboardPaste,
  duplicate: CopyPlus,
  group: Group,
  ungroup: Ungroup,
  front: BringToFront,
  forward: ArrowUpToLine,
  backward: ArrowDownToLine,
  back: SendToBack,
  'zoom.selection': Maximize,
  'zoom.fit': Maximize,
  delete: Trash2,
  undo: Undo2,
  redo: Redo2,
  comment: MessageSquare,
  shortcuts: Keyboard,
  'tool.artboard': Frame,
  'ask.selection': Claude,
  menu: CommandIcon,
  export: Download,
  wireframe: LayoutTemplate,
  findings: ScanSearch,
  insert: Plus,
  all: SquareDashed,
  'zoom.full': ZoomIn,
  flows: Workflow,
  guides: Columns3,
  dark: Moon,
  'variants.use': BadgeCheck,
  'variants.compare': Columns3,
  'suggestion.accept': Check,
  'suggestion.reject': X,
  'suggestion.side': Eye,
};

interface Around {
  commands: Command[];
  /** Runs what was chosen, once the menu is gone and the keyboard is back where it was. */
  choose: (run: () => void) => void;
}
const Inside = createContext<Around>({ commands: [], choose: () => {} });

interface Props {
  label: string;
  commands: Command[];
  onClose: () => void;
  focusCanvas: () => void;
  children: ReactNode;
}

export function ContextMenu({ at, ...props }: Props & { at: Opened<string> | null }) {
  return (
    <DropdownMenu.Root modal={false} open={!!at} onOpenChange={(open) => !open && props.onClose()}>
      <DropdownMenu.Trigger asChild>
        <span
          className="dz-context-at"
          aria-hidden="true"
          style={{ left: at?.x ?? 0, top: at?.y ?? 0 }}
        />
      </DropdownMenu.Trigger>
      {at && <Contents {...props} />}
    </DropdownMenu.Root>
  );
}

/** The last menu that opened, and what had the keyboard before it. */
const last: { opening: object | null; from: HTMLElement | null } = { opening: null, from: null };

/** Whether the keyboard is somewhere already, and not in a menu that goes away. */
const movedOn = () => {
  const at = document.activeElement;
  return !!at && at !== document.body && !at.closest('[role="menu"]');
};

/** One opening of the menu. The next one may be there before this one has given the keyboard back. */
function Contents({ label, commands, onClose, focusCanvas, children }: Props) {
  const chosen = useRef<(() => void) | null>(null);
  /** Whether it closed because another menu opened, which has the keyboard from then on. */
  const elsewhere = useRef(false);
  const from = useRef<HTMLElement | null>(null);
  /** When it opened, and whether something in it was pressed since. */
  const opened = useRef(0);
  const pressed = useRef(false);
  useLayoutEffect(() => {
    const active = document.activeElement as HTMLElement | null;
    // One that opens while another goes gives the keyboard back to where that one had it from.
    from.current = active?.closest('[role="menu"]') ? last.from : active;
    Object.assign(last, { opening: from, from: from.current });
    opened.current = performance.now();
  }, []);
  const close = useRef(onClose);
  close.current = onClose;
  useEffect(() => pressOutside(() => close.current()), []);
  return (
    <DropdownMenu.Portal>
      <DropdownMenu.Content
        className="dc-menu dz-context"
        aria-label={label}
        aria-labelledby={undefined}
        side="right"
        align="start"
        sideOffset={2}
        collisionPadding={8}
        onContextMenu={(e) => e.preventDefault()}
        onPointerDownCapture={() => (pressed.current = true)}
        onPointerUpCapture={(e) => {
          // The press that opened it ends here. Held longer, it was to choose something.
          if (!pressed.current && performance.now() - opened.current < 400) e.stopPropagation();
        }}
        onPointerDownOutside={() => (elsewhere.current = true)}
        onCloseAutoFocus={(e) => {
          e.preventDefault();
          const run = chosen.current;
          if (!run && elsewhere.current) return;
          // The next menu has the keyboard already, and would close without it.
          // So has what opened by a key while this one was still fading out, such as a new comment.
          if (last.opening === from && !movedOn()) {
            if (from.current?.isConnected) from.current.focus({ preventScroll: true });
            else focusCanvas();
          }
          if (run) setTimeout(run);
        }}
      >
        <Inside value={{ commands, choose: (run) => (chosen.current = run) }}>{children}</Inside>
      </DropdownMenu.Content>
    </DropdownMenu.Portal>
  );
}

/** A press outside an open menu only closes it: nothing under the pointer hears of that press. One of
 * the other button goes through, since it opens the next menu. */
function pressOutside(close: () => void): () => void {
  const down = (e: PointerEvent) => {
    const other = e.button !== 0 || (MAC && e.ctrlKey);
    if (other || (e.target instanceof Element && e.target.closest('[role="menu"]'))) return;
    e.preventDefault();
    e.stopPropagation();
    // What follows from it, until the next press.
    const rest = ['mousedown', 'pointerup', 'mouseup', 'click'];
    const eat = (next: Event) => {
      next.preventDefault();
      next.stopPropagation();
      if (next.type === 'click') stop();
    };
    const stop = () => {
      for (const type of rest) removeEventListener(type, eat, true);
      for (const type of ['pointerdown', 'keydown']) removeEventListener(type, stop, true);
    };
    for (const type of rest) addEventListener(type, eat, true);
    // Not this press itself, which is still on its way.
    setTimeout(() => {
      for (const type of ['pointerdown', 'keydown']) addEventListener(type, stop, true);
    });
    close();
  };
  addEventListener('pointerdown', down, true);
  return () => removeEventListener('pointerdown', down, true);
}

/** A question for Claude about what the menu is for. Clay is only ever Claude. */
export const Ask = ({ disabled, run }: { disabled?: boolean; run: () => void }) => (
  <Choice Icon={Claude} disabled={disabled} run={run}>
    Ask AI
  </Choice>
);

/** Something to choose that no command stands for. */
export function Choice({
  children,
  Icon,
  keys,
  disabled,
  run,
}: {
  children: ReactNode;
  Icon?: Picture | undefined;
  keys?: string;
  disabled?: boolean | undefined;
  run: () => void;
}) {
  const { choose } = useContext(Inside);
  return (
    <MenuItem
      icon={Icon ? <Icon size={16} aria-hidden="true" /> : <span />}
      onSelect={() => choose(run)}
      {...(keys ? { shortcut: shownKeys(keys) } : {})}
      {...(disabled ? { disabled } : {})}
    >
      {children}
    </MenuItem>
  );
}

/** A command of the canvas. One that is only for `some` things is left out for the others. */
export function Do({ id, some, Icon }: { id: string; some?: boolean; Icon?: Picture }) {
  const command = useContext(Inside).commands.find((c) => c.id === id);
  if (!command || (some && !command.enabled)) return null;
  const { title, keys, enabled, run } = command;
  return (
    <Choice Icon={Icon ?? ICONS[id]} keys={keys} disabled={!enabled} run={run}>
      {title}
    </Choice>
  );
}

/** More choices behind a name. */
export function More({
  name,
  Icon,
  disabled = false,
  needs,
  children,
}: {
  name: string;
  Icon?: Picture;
  disabled?: boolean;
  /** Commands of which at least one has to be possible, or it is left out. */
  needs?: string[];
  children: ReactNode;
}) {
  const { commands } = useContext(Inside);
  if (needs && !commands.some((c) => c.enabled && needs.includes(c.id))) return null;
  return (
    <DropdownMenu.Sub>
      <DropdownMenu.SubTrigger className="dc-menu-item" disabled={disabled}>
        <span className="dc-menu-icon">{Icon && <Icon size={16} aria-hidden="true" />}</span>
        <span className="dc-menu-label">{name}</span>
        <ChevronRight size={14} aria-hidden="true" />
      </DropdownMenu.SubTrigger>
      <DropdownMenu.Portal>
        <DropdownMenu.SubContent
          className="dc-menu dz-context"
          sideOffset={4}
          collisionPadding={8}
          onContextMenu={(e) => e.preventDefault()}
        >
          {children}
        </DropdownMenu.SubContent>
      </DropdownMenu.Portal>
    </DropdownMenu.Sub>
  );
}

/** Whether the last thing the person used was the keyboard. Browsers do not agree on how they tell a
 * menu that a key asked for from one that a long press did. */
let byKey = false;
/** Whether words were marked before the last press. Some systems mark the word under a right click. */
let marked = false;
if (typeof addEventListener === 'function') {
  addEventListener('keydown', () => (byKey = true), true);
  addEventListener(
    'pointerdown',
    () => {
      byKey = false;
      marked = !getSelection()?.isCollapsed;
    },
    true,
  );
}

/** Whether a menu was asked for with the keyboard, and so for what is picked. */
export const byKeys = (e: { nativeEvent: Event }): boolean => byKey || !e.nativeEvent.isTrusted;

/** What a comment or a layer is about is picked with it. */
const OF_ITS_OWN = '[role="treeitem"], .dz-pin, .dz-thread, .dz-thread-item, #dz-stage';

/**
 * Open the menu with the keyboard: the one that a right click opens on what has it, such as a layer, a note or
 * a button, or else the one for what is picked. From a list of commands it is `picked`, whatever had the keyboard.
 */
export function askForMenu(picked = false) {
  const at = document.activeElement;
  // The bar over a selection is about that.
  const own =
    !!at &&
    at !== document.body &&
    !at.closest('.dz-floating') &&
    (!picked || !!at.closest(OF_ITS_OWN));
  (own ? at : document.getElementById('dz-stage'))?.dispatchEvent(
    new MouseEvent('contextmenu', { bubbles: true, cancelable: true }),
  );
}

/** Where a menu opens: at the press, or by the corner of what has the focus. */
export const menuAt = (e: {
  nativeEvent: Event;
  clientX: number;
  clientY: number;
  currentTarget: Element;
}) => {
  if (!byKeys(e)) return { x: e.clientX, y: e.clientY };
  const r = e.currentTarget.getBoundingClientRect();
  return { x: r.left + Math.min(16, r.width / 2), y: r.top + Math.min(32, r.height) };
};

/** Where the browser's own menu does more: in fields, on links, on words that are marked, and in what
 * has menus or keys of its own. */
const THEIRS =
  'input:not([type="checkbox"], [type="radio"], [type="range"]), textarea, [contenteditable="true"], ' +
  'a[href], iframe, video, [role="dialog"], [role="menu"]';

/** Whether the key for the menu is the browser's there. A page cannot open that menu itself. */
export const browsersMenu = (at: Element | null): boolean =>
  !!at?.matches('a[href], input:not([type="checkbox"], [type="radio"], [type="range"]), textarea');

/** Whether a right click there is for the browser's own menu. */
export function theirs(at: EventTarget | null): boolean {
  if (!(at instanceof Element)) return false;
  return !!at.closest(THEIRS) || (marked && !!getSelection()?.containsNode(at, true));
}

/** Open the menu of the page itself, where nothing under the pointer has one. `open` is null while the
 * page has none. */
export function usePageMenu(open: ((at: { x: number; y: number }) => void) | null) {
  const latest = useRef(open);
  latest.current = open;
  useEffect(() => {
    const onMenu = (e: MouseEvent) => {
      const at = e.target;
      if (e.defaultPrevented || !latest.current || !(at instanceof Element)) return;
      if (theirs(at)) return;
      e.preventDefault();
      if (!byKeys({ nativeEvent: e })) return latest.current({ x: e.clientX, y: e.clientY });
      const r = at.getBoundingClientRect();
      latest.current({ x: r.left + Math.min(16, r.width / 2), y: r.top + Math.min(32, r.height) });
    };
    addEventListener('contextmenu', onMenu);
    return () => removeEventListener('contextmenu', onMenu);
  }, []);
}

/** The menu of a canvas's page, around its canvas. `children` begin something new. */
export const ForPage = ({
  disabled,
  ask,
  children,
}: {
  disabled: boolean;
  ask: () => void;
  children: ReactNode;
}) => (
  <>
    <Do id="undo" />
    <Do id="redo" />
    <MenuSeparator />
    {children}
    <MenuSeparator />
    <Do id="comment" />
    <Ask disabled={disabled} run={ask} />
    <MenuSeparator />
    <Do id="menu" />
    <Do id="shortcuts" />
  </>
);

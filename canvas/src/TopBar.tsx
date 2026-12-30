// The right side of the top bar, alike for designs and boards: a few buttons, one menu for how the
// canvas is shown, and one menu for what has no room.
import { Fragment, useRef, useState, useSyncExternalStore, type ReactNode } from 'react';
import { DropdownMenu } from 'radix-ui';
import {
  ConnectionPill,
  IconButton,
  Kbd,
  Menu,
  MenuItem,
  MenuRadioGroup,
  MenuRadioItem,
  MenuSeparator,
  Tooltip,
} from '@canvas/design';
import { shownKeys, type Command } from './commands';
import type { Mode } from './design';
import {
  Check,
  ChevronDown,
  ChevronRight,
  CodeXml,
  Command as CommandIcon,
  Download,
  MessageSquare,
  MessageSquareReply,
  Monitor,
  MoreHorizontal,
  PencilLine,
  Presentation,
  Redo2,
  Sparkles,
  Undo2,
} from './icons';
import { useFolds } from './shell';

const WORDS = {
  connected: 'Saved',
  saving: 'Saving',
  connecting: 'Connecting',
  offline: 'Offline',
  unsaved: 'Not saved',
};

type Icon = typeof Undo2;

/** The commands that the Export button and its menu have. */
const SHARING: Record<string, Icon> = {
  export: Download,
  handoff: CodeXml,
  'comments.back': MessageSquareReply,
};

/** Something the View menu shows or hides, or does. */
export interface Shown {
  /** The command it runs. */
  id: string;
  name: string;
  Icon: Icon;
  /** Whether it shows now. Left out for what only does something. */
  on?: boolean;
}

/** Whether a media query holds, kept up to date. */
/** The page is in its dark theme. */
export const DARK_THEME = '(prefers-color-scheme: dark)';

export function useMedia(query: string): boolean {
  return useSyncExternalStore(
    (changed) => {
      const media = matchMedia(query);
      media.addEventListener('change', changed);
      return () => media.removeEventListener('change', changed);
    },
    () => matchMedia(query).matches,
  );
}

/** Runs what a menu chose, once the menu is gone and has given the keyboard back. */
const later = (run: () => void) => () => {
  const wait = () =>
    document.querySelector('[role="menu"]') ? requestAnimationFrame(wait) : setTimeout(run);
  setTimeout(wait);
};

/** A command as an item of a menu, under its own name or a shorter one. */
function Item({
  command,
  name,
  Icon,
  ticks,
}: {
  command: Command;
  name?: string;
  Icon?: Icon | undefined;
  /** Leaves room for the ticks that others in the menu have. */
  ticks?: boolean;
}) {
  return (
    <MenuItem
      shortcut={shownKeys(command.keys)}
      disabled={!command.enabled}
      icon={
        <>
          {ticks && <span className="dc-menu-check" />}
          {Icon && <Icon size={16} aria-hidden="true" />}
        </>
      }
      onSelect={later(command.run)}
    >
      {name ?? command.title}
    </MenuItem>
  );
}

/** An item that is on or off, with a tick while it is on. */
function Tick({ command, shown }: { command: Command; shown: Shown }) {
  return (
    <DropdownMenu.CheckboxItem
      className="dc-menu-item"
      checked={!!shown.on}
      disabled={!command.enabled}
      onSelect={later(command.run)}
    >
      <span className="dc-menu-check">
        <DropdownMenu.ItemIndicator>
          <Check size={14} aria-hidden="true" />
        </DropdownMenu.ItemIndicator>
      </span>
      <span className="dc-menu-icon">
        <shown.Icon size={16} aria-hidden="true" />
      </span>
      <span className="dc-menu-label">{shown.name}</span>
      <Kbd keys={shownKeys(command.keys)} />
    </DropdownMenu.CheckboxItem>
  );
}

/** More of a menu behind a name. In a narrow window it lies over the menu it came from. */
function Sub({ name, Icon, children }: { name: string; Icon: Icon; children: ReactNode }) {
  const trigger = useRef<HTMLDivElement>(null);
  // Back over the menu by its own width.
  const [back, setBack] = useState(0);
  const measure = (open: boolean) => {
    if (open && trigger.current) setBack(trigger.current.offsetWidth);
  };
  return (
    <DropdownMenu.Sub onOpenChange={measure}>
      <DropdownMenu.SubTrigger ref={trigger} className="dc-menu-item">
        <span className="dc-menu-icon">
          <Icon size={16} aria-hidden="true" />
        </span>
        <span className="dc-menu-label">{name}</span>
        <ChevronRight size={14} aria-hidden="true" />
      </DropdownMenu.SubTrigger>
      <DropdownMenu.Portal>
        <DropdownMenu.SubContent
          className="dc-menu dz-top-menu"
          sideOffset={-back}
          collisionPadding={8}
        >
          {children}
        </DropdownMenu.SubContent>
      </DropdownMenu.Portal>
    </DropdownMenu.Sub>
  );
}

export function TopActions({
  insert,
  commands,
  said,
  listed,
  review,
  mode,
  says,
  onMode,
  view,
  present,
  exports,
  connection,
}: {
  /** The Insert button, which comes first. */
  insert?: ReactNode;
  commands: Command[];
  /** How many comments are open, and whether their list shows. */
  said: number;
  listed: boolean;
  /** The review state of a design. It is beside the title, and here only in the menu of a narrow bar. */
  review?: { name: string; Icon: Icon };
  /** How Claude's edits land, and what each way does, in the order they are offered. */
  mode: Mode;
  says: Record<Mode, string>;
  onMode: (mode: Mode) => void;
  /** What the View menu has, in groups. */
  view: Shown[][];
  /** Whether it can be presented. */
  present?: boolean;
  /** The commands of the Export button: what a press does, then what its menu has. */
  exports: string[];
  connection: keyof typeof WORDS;
}) {
  const share = useRef<HTMLSpanElement>(null);
  const folds = useFolds(share);
  const viewsFolded = folds.includes('views');
  const shareFolded = folds.includes('share');
  const byId = (id: string) => commands.find((c) => c.id === id)!;
  const button = (id: string, name: string, Icon: Icon, className?: string) => {
    const word = className === 'dz-worded';
    const { keys, enabled, run } = byId(id);
    return (
      <IconButton
        label={name}
        shortcut={shownKeys(keys)}
        disabled={!enabled}
        onClick={run}
        {...(className ? { className } : {})}
      >
        <Icon size={16} aria-hidden="true" />
        {word && <span className="dz-word">{name}</span>}
      </IconButton>
    );
  };
  const rows = (group: Shown[]) =>
    group.map((shown) =>
      shown.on === undefined ? (
        <Item key={shown.id} command={byId(shown.id)} name={shown.name} Icon={shown.Icon} ticks />
      ) : (
        <Tick key={shown.id} command={byId(shown.id)} shown={shown} />
      ),
    );
  const groups = (all: Shown[][]) =>
    all.map((group, i) => (
      <div key={group[0]!.id} role="group">
        {i > 0 && <MenuSeparator />}
        {rows(group)}
      </div>
    ));
  const modes = (
    <>
      <MenuRadioGroup value={mode} onValueChange={(to) => onMode(to as Mode)}>
        {Object.entries(says).map(([id, words]) => (
          <MenuRadioItem key={id} value={id}>
            {words}
          </MenuRadioItem>
        ))}
      </MenuRadioGroup>
      <MenuSeparator />
      <Item command={byId('claude.undo')} Icon={Undo2} />
      <Item command={byId('claude.redo')} Icon={Redo2} />
    </>
  );
  const [first, ...rest] = exports;
  const saved = (
    <span className="dz-saved">
      <ConnectionPill state={connection === 'unsaved' ? 'offline' : connection}>
        <span className="dz-saved-word">{WORDS[connection]}</span>
      </ConnectionPill>
    </span>
  );
  return (
    <>
      {insert}
      {button('undo', 'Undo', Undo2)}
      {button('redo', 'Redo', Redo2, 'dz-views')}
      <IconButton
        label={said > 0 ? `Comments, ${said} open` : 'Comments'}
        shortcut="Mod-Alt-C"
        pressed={listed}
        onClick={byId('comments').run}
      >
        <MessageSquare size={16} aria-hidden="true" />
      </IconButton>
      {/* What goes into a menu, or comes out of one, takes its own open menu with it. */}
      <Fragment key={String(viewsFolded)}>
        <span className="dz-views">
          <Menu
            label="AI edits"
            trigger={
              <IconButton label="AI edits" className="dc-claude-mode dz-worded">
                <Sparkles size={16} aria-hidden="true" />
                <span className="dz-word">AI edits</span>
              </IconButton>
            }
          >
            {modes}
          </Menu>
          <Menu
            label="View"
            trigger={
              <IconButton label="View" className="dz-worded">
                <Monitor size={16} aria-hidden="true" />
                <span className="dz-word">View</span>
                <ChevronDown size={12} aria-hidden="true" />
              </IconButton>
            }
          >
            {groups(view)}
            <MenuSeparator />
            <Item command={byId('menu')} Icon={CommandIcon} ticks />
          </Menu>
        </span>
        <Menu
          label="More"
          trigger={
            <IconButton label="More" className="dz-top-more">
              <MoreHorizontal size={16} aria-hidden="true" />
            </IconButton>
          }
        >
          {shareFolded && (
            <>
              {exports.map((id) => (
                <Item key={id} command={byId(id)} Icon={SHARING[id]} />
              ))}
              <MenuSeparator />
            </>
          )}
          <Item command={byId('redo')} name="Redo" Icon={Redo2} />
          <MenuSeparator />
          {review && <Item command={byId('review')} name={review.name} Icon={review.Icon} />}
          <Sub name="AI edits" Icon={PencilLine}>
            {modes}
          </Sub>
          <Sub name="View" Icon={Monitor}>
            {groups(view)}
          </Sub>
          <MenuSeparator />
          <Item command={byId('menu')} Icon={CommandIcon} />
        </Menu>
      </Fragment>
      {present && button('present', 'Present', Presentation)}
      <span className="dz-split" ref={share}>
        {button(first!, 'Export', Download, 'dz-worded')}
        {rest.length > 0 && (
          <Menu
            key={String(shareFolded)}
            label="More ways to share"
            trigger={
              <IconButton label="More ways to share" className="dz-split-more">
                <ChevronDown size={12} aria-hidden="true" />
              </IconButton>
            }
          >
            {rest.map((id) => (
              <Item key={id} command={byId(id)} Icon={SHARING[id]} />
            ))}
          </Menu>
        )}
      </span>
      {folds.includes('saved') ? <Tooltip content={WORDS[connection]}>{saved}</Tooltip> : saved}
    </>
  );
}

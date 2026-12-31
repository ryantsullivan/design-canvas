// The top bar of a design or a board: the shared bar, filled from the commands of the page.
import { useEffect, useState, useSyncExternalStore, type ReactNode } from 'react';
import {
  CanvasBar,
  REVIEW_KEYS,
  useTheme,
  type Command as BarCommand,
  type MenuEntry,
} from '@canvas/design';
import { shownKeys, type Command } from './commands';
import { STATES, type ReviewState } from './decisions';
import type { Mode } from './design';
import { isListening } from './studio';
import {
  BadgeCheck,
  CodeXml,
  Download,
  Eye,
  MessageSquareReply,
  Presentation,
  Navigation,
  Sparkles,
} from './icons';

const WORDS = {
  connected: 'Saved',
  saving: 'Saving',
  connecting: 'Connecting',
  offline: 'Offline',
  unsaved: 'Not saved',
};

type Icon = typeof Eye;

/** What the Export menu has, and what stands before each. */
const SHARING: Record<string, Icon> = {
  export: Download,
  handoff: CodeXml,
  'comments.back': MessageSquareReply,
};

const REVIEWING = [
  'suggestion.next',
  'suggestion.before',
  'suggestion.accept',
  'suggestion.reject',
  'suggestion.side',
];

/** Something a menu shows or hides, or does. */
export interface Shown {
  /** The command it runs. */
  id: string;
  name: string;
  Icon: Icon;
  /** Whether it shows now. Left out for what only does something. */
  on?: boolean;
}

/** Several of them behind a name. */
export interface ShownIn {
  id: string;
  name: string;
  Icon: Icon;
  within: Shown[];
}

/** Whether a media query holds, kept up to date. */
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

/** How often the bar asks whether the AI listens. */
const LISTENS = 5000;

/** Whether what is asked reaches the AI at once, or null while that is not known. It listens again a moment
 * after it did something, so it takes two answers to say that it does not. */
function useListening(path: string): boolean | null {
  const [listening, setListening] = useState<boolean | null>(null);
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout>;
    let closed = false;
    let missed = 0;
    const look = async () => {
      const heard = await isListening(path).catch(() => null);
      if (closed) return;
      missed = heard === false ? missed + 1 : 0;
      if (heard === null || heard || missed > 1) setListening(heard);
      timer = setTimeout(() => void look(), LISTENS);
    };
    void look();
    return () => {
      closed = true;
      clearTimeout(timer);
    };
  }, [path]);
  return listening;
}

/** Whether the page is in its dark theme. */
export const useDark = (): boolean => useTheme().shown === 'dark';

/** The review of a design: where it stands, and the panel that keeps what was decided. */
export interface Standing {
  state: string;
  disabled: boolean;
  /** Whether the panel shows. */
  open: boolean;
  onState: (state: ReviewState) => void;
}

export function TopBar({
  path,
  title,
  insert,
  commands,
  suggestions,
  said,
  listed,
  review,
  mode,
  says,
  onMode,
  editable,
  follows,
  view,
  present,
  exports,
  connection,
}: {
  path: string;
  /** The way to all files, and the title. */
  title: ReactNode;
  /** The Insert button with its menu. */
  insert: ReactNode;
  commands: Command[];
  /** How many suggestions and comments are open, and whether the list of comments shows. */
  suggestions: number;
  said: number;
  listed: boolean;
  /** Left out for a board, which has no states. */
  review?: Standing;
  /** How Claude's edits land, and what each way does. */
  mode: Mode;
  says: Record<Mode, string>;
  onMode: (mode: Mode) => void;
  editable: boolean;
  /** Whether the view goes along with Claude, where it can. */
  follows?: boolean;
  /** What the View menu has, in groups. */
  view: (Shown | ShownIn)[][];
  /** Whether it can be presented. */
  present?: boolean;
  /** The commands of the Export menu. */
  exports: { id: string; title: string }[];
  connection: keyof typeof WORDS;
}) {
  const bar = (id: string, given: { title?: string; Icon?: Icon; on?: boolean } = {}) => {
    const { title, group, keys, enabled, run } = commands.find((c) => c.id === id)!;
    const { Icon } = given;
    return {
      id,
      title: given.title ?? title,
      group,
      keys: shownKeys(keys),
      enabled,
      run,
      ...(given.on !== undefined && { checked: given.on }),
      ...(Icon && {
        icon: (
          <Icon size={16} aria-hidden="true" className={Icon === Sparkles ? 'dz-ask' : undefined} />
        ),
      }),
    } satisfies BarCommand;
  };
  const shown = ({ id, name, Icon, on }: Shown) =>
    bar(id, { title: name, Icon, ...(on !== undefined && { on }) });
  const listening = useListening(path);
  const steps: MenuEntry[] = REVIEWING.map((id) =>
    bar(id, id === 'suggestion.side' ? { Icon: Eye } : {}),
  );
  return (
    <CanvasBar
      title={title}
      insert={insert}
      undo={bar('undo', { title: 'Undo' })}
      redo={bar('redo', { title: 'Redo' })}
      claude={{
        ask: bar('ask.selection', { title: 'Ask AI', Icon: Sparkles }),
        ...(listening !== null && { hears: { listening } }),
        ...(follows !== undefined && {
          more: [bar('follow', { title: 'Follow AI', Icon: Navigation, on: follows })],
        }),
        undo: bar('claude.undo'),
        redo: bar('claude.redo'),
        mode: { value: mode, says, disabled: !editable, onChange: onMode },
      }}
      review={{
        suggestions,
        comments: said,
        open: listed,
        toggle: {
          ...bar('reviewing', { title: 'Suggestions and comments' }),
          keys: REVIEW_KEYS.open,
        },
        groups: [
          steps,
          ...(review
            ? [[bar('review', { title: 'Decisions', Icon: BadgeCheck, on: review.open })]]
            : []),
        ],
        ...(review && {
          state: {
            // One that this version does not know shows as a review that goes on.
            value: STATES.some((s) => s.state === review.state)
              ? (review.state as ReviewState)
              : 'in-review',
            disabled: review.disabled,
            onChange: review.onState,
          },
        }),
      }}
      view={view.map((group) =>
        group.map((one) =>
          'within' in one
            ? {
                id: one.id,
                title: one.name,
                icon: <one.Icon size={16} aria-hidden="true" />,
                within: [one.within.map(shown)],
              }
            : shown(one),
        ),
      )}
      commandMenu={bar('menu')}
      shortcuts={bar('shortcuts')}
      {...(present && { present: [bar('present', { title: 'Present', Icon: Presentation })] })}
      exports={{
        groups: [exports.map(({ id, title }) => bar(id, { title, Icon: SHARING[id]! }))],
      }}
      saved={{
        state: connection === 'unsaved' ? 'offline' : connection,
        word: WORDS[connection],
        room: WORDS.saving,
      }}
    />
  );
}

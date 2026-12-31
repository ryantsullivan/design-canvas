// The versions of the design in git, for all of it or for the artboard that is picked, and two of
// them side by side.
import { useEffect, useRef, useState, useSyncExternalStore, type CSSProperties } from 'react';
import {
  Button,
  IconButton,
  Menu,
  MenuItem,
  MenuRadioGroup,
  MenuRadioItem,
  MenuSeparator,
} from '@canvas/design';
import { DropdownMenu } from 'radix-ui';
import type { Editor, State } from './editor';
import { useNewVersions } from './useNewVersions';
import { NOW, titleOf, type History, type HistoryState } from './history';
import { ChevronDown, MoreHorizontal, X } from './icons';
import { SideBySide, Still, useKeptSide, useNow, useSource, type Side } from './SideBySide';
import type { Touched, Version } from './studio';
import { ago } from './threads';

export const useHistory = (history: History): HistoryState =>
  useSyncExternalStore(history.subscribe, history.getState);

type Props = { editor: Editor; state: State };

/** The most of an artboard that stands beside a version, in pixels. */
const THUMB = { w: 72, h: 54 };

/** The most artboards that the menu of a version names. */
const BACK = 4;

/** How long after a change the versions are read again. */
const SOON = 1500;

/** The artboard as it was, once it is in view: a long list would draw hundreds. */
function Thumb({
  editor,
  version,
  about,
  dark,
}: {
  editor: Editor;
  version: Version;
  /** The artboard to show, or the first one when that is not there. */
  about: string | undefined;
  dark: boolean;
}) {
  const place = useRef<HTMLSpanElement>(null);
  const [seen, setSeen] = useState(false);
  useEffect(() => {
    const watch = new IntersectionObserver(([entry]) => setSeen(entry!.isIntersecting), {
      rootMargin: '200px',
    });
    watch.observe(place.current!);
    return () => watch.disconnect();
  }, []);
  const source = seen && !version.problem ? editor.history.sourceOf(version.id) : null;
  const { loaded } = useSource(source, dark, {
    key: about ?? '',
    pick: (then) =>
      (then.artboards.find((w) => w.board.id === about) ?? then.artboards[0])?.board.id,
  });
  const then = loaded && loaded !== 'failed' ? loaded : null;
  const boards = then?.direction.artboards;
  const board = (boards?.find((w) => w.board.id === about) ?? boards?.[0])?.board;
  const size: CSSProperties = { width: THUMB.w, height: THUMB.h };
  return (
    <span ref={place} className="dz-version-thumb" style={size} aria-hidden="true">
      {then && board && (
        <Still
          showcase={then.showcase}
          board={board}
          name={`${board.name}, in ${titleOf(version)}`}
          scale={Math.max(THUMB.w / board.width, THUMB.h / board.height)}
        />
      )}
    </span>
  );
}

const DONE = { added: 'added', changed: 'changed', removed: 'removed' } as const;

/** Which artboards a version touched, in a few words. */
function touchedIn(list: Touched[]): string {
  const say = (change: Touched['change']) => {
    const names = list.filter((t) => t.change === change).map((t) => t.name);
    if (names.length === 0) return [];
    const shown = names.length > 3 ? [...names.slice(0, 2), `${names.length - 2} more`] : names;
    const last = shown.pop()!;
    return [`${shown.length > 0 ? `${shown.join(', ')} and ` : ''}${last} ${DONE[change]}`];
  };
  const said = [...say('changed'), ...say('added'), ...say('removed')];
  return said.length > 0 ? said.join(', ') : 'No artboard looks different';
}

export function HistoryPanel({ editor, state, onClose }: Props & { onClose: () => void }) {
  const { history } = editor;
  const { list, failed, busy, answers } = useHistory(history);
  const { design, selection, dark, claude, connection } = state;
  // It is read again after every change, for what is not committed.
  const at = claude?.status;
  const opened = useRef(false);
  useEffect(() => {
    if (connection === 'offline') return;
    const soon = setTimeout(() => void history.refresh(), opened.current ? SOON : 0);
    opened.current = true;
    return () => clearTimeout(soon);
  }, [history, design, at, connection]);
  const waits = !!list && (list.now.length > 0 || list.versions.length === 0);
  useNewVersions(() => void history.refresh(), waits && connection !== 'offline', answers);

  const [only] = selection.artboards.length === 1 ? selection.artboards : [];
  const picked = design.artboards.find((a) => a.id === only);
  const touches = (touched: Touched[]) => !picked || touched.some((t) => t.id === picked.id);
  const versions = list?.versions.filter((v) => v.unsure || touches(v.artboards)) ?? [];
  const fresh = list?.now.filter((t) => !picked || t.id === picked.id) ?? [];
  const now = Date.now();
  const older = (
    <Button size="sm" variant="secondary" onClick={() => void history.older()}>
      Show older versions
    </Button>
  );
  return (
    <aside className="dz-properties" aria-label="Version history" data-region tabIndex={-1}>
      <div className="dz-kit-head">
        <h2>Version history</h2>
        <IconButton size="sm" label="Close the version history" onClick={onClose}>
          <X size={14} aria-hidden="true" />
        </IconButton>
      </div>
      {picked && !list?.problem && (
        <p className="dz-review-note">
          Versions of {picked.name}.{' '}
          <button
            type="button"
            className="dz-version-all"
            onClick={() => editor.select({ artboards: [], keys: [] })}
          >
            Show the whole design
          </button>
        </p>
      )}
      {!list && !failed && (
        <p className="dz-review-note">
          {connection === 'offline'
            ? 'The versions can be read once the canvas is back.'
            : 'Reading the versions.'}
        </p>
      )}
      {failed && (
        <p className="dz-review-note" role="alert">
          The versions could not be read.{' '}
          <button type="button" className="dz-version-all" onClick={() => void history.refresh()}>
            Try again
          </button>
        </p>
      )}
      {list?.problem && <p className="dz-review-note">{list.problem}</p>}
      {list && !list.problem && (
        <>
          <p className="dz-version-now">
            <b>Now</b>
            <span>
              {list.unknown
                ? 'The newest version cannot be read, so what changed since is not known'
                : fresh.length > 0
                  ? `Not in a version yet: ${touchedIn(fresh)}`
                  : 'The same as the newest version'}
            </span>
          </p>
          {versions.length === 0 && (
            <p className="dz-review-note">
              {picked && list.versions.length > 0
                ? `No version here touched ${picked.name}.`
                : 'There are no versions yet. Each time changes to the design are saved to the project’s history (a git commit), they show here as a version. Ask the AI to do it.'}
            </p>
          )}
          <ol className="dz-versions" aria-label="Versions, newest first">
            {versions.map((v) => {
              const about = picked?.id ?? v.artboards.find((t) => t.change !== 'removed')?.id;
              const had = v.artboards.find((t) => t.id === picked?.id)?.change !== 'removed';
              // Without one that is picked, those that the version touched.
              const back = picked ? [picked] : v.artboards.filter((t) => t.change !== 'removed');
              const title = v.subject || 'No message';
              return (
                <li key={v.id} aria-label={title}>
                  <button
                    type="button"
                    className="dz-version"
                    data-hint="Compare it with the design now"
                    disabled={!!v.problem}
                    onClick={() => history.compare([NOW, v.id])}
                  >
                    <Thumb editor={editor} version={v} about={about} dark={dark} />
                    <span className="dz-version-about">
                      <b data-hint={title}>{title}</b>
                      <span data-hint={new Date(v.date).toLocaleString('en')}>
                        {[v.author, ago(v.date, now)].filter(Boolean).join(', ')}
                      </span>
                      <span>
                        {v.problem ??
                          (v.oldest_here
                            ? 'This copy of the project begins here'
                            : touchedIn(v.artboards))}
                      </span>
                    </span>
                  </button>
                  <Menu
                    align="end"
                    label={`More for ${title}`}
                    trigger={
                      <IconButton size="sm" label={`More for ${title}`}>
                        <MoreHorizontal size={14} aria-hidden="true" />
                      </IconButton>
                    }
                  >
                    <MenuItem disabled={!!v.problem} onSelect={() => history.compare([NOW, v.id])}>
                      Compare with now
                    </MenuItem>
                    <MenuItem
                      disabled={!!v.problem || !before(list.versions, v)}
                      onSelect={() => history.compare([v.id, before(list.versions, v)!.id])}
                    >
                      Compare with the version before
                    </MenuItem>
                    {back.length > 0 && <MenuSeparator />}
                    {back.slice(0, BACK).map((one) => (
                      <MenuItem
                        key={one.id}
                        disabled={!!v.problem || !had || busy || !editor.editable}
                        onSelect={() => void history.restore(v.id, one.id)}
                      >
                        Bring back {one.name}
                      </MenuItem>
                    ))}
                    {back.length > BACK && (
                      <MenuItem
                        disabled={!!v.problem}
                        onSelect={() => history.compare([NOW, v.id])}
                      >
                        Bring back another artboard
                      </MenuItem>
                    )}
                    <MenuSeparator />
                    <MenuItem
                      onSelect={() => {
                        const copied = navigator.clipboard.writeText(v.id);
                        copied.then(
                          () => editor.set({ spoken: 'Copied.' }),
                          () =>
                            editor.set({ note: 'The browser did not let the canvas copy that.' }),
                        );
                      }}
                    >
                      Copy its ID for the AI
                    </MenuItem>
                  </Menu>
                </li>
              );
            })}
          </ol>
          {history.canShowOlder && <p className="dz-review-note">{older}</p>}
          {list.shallow && !list.more && (
            <p className="dz-review-note">
              This copy of the project has only its newest history, so older versions are missing.
            </p>
          )}
        </>
      )}
    </aside>
  );
}

/** The version before another, of those that can be read. */
const before = (all: Version[], v: Version): Version | undefined =>
  all.slice(all.indexOf(v) + 1).find((older) => !older.problem);

/** A list to choose one of the versions from. */
function VersionList({
  label,
  value,
  options,
  onChange,
}: {
  label: string;
  value: string;
  options: { value: string; label: string }[];
  onChange: (value: string) => void;
}) {
  const [within, setWithin] = useState<HTMLElement | null>(null);
  const said = options.find((o) => o.value === value)?.label ?? '';
  return (
    <DropdownMenu.Root
      modal={false}
      // The dialog lies over the rest of the page, so the list opens in it.
      onOpenChange={(open) => open && setWithin(document.querySelector<HTMLElement>('.dz-compare'))}
    >
      <DropdownMenu.Trigger asChild>
        <button type="button" className="dz-choice" aria-label={`${label}: ${said}`}>
          <span className="dz-choice-text">{said}</span>
          <ChevronDown size={12} aria-hidden="true" />
        </button>
      </DropdownMenu.Trigger>
      <DropdownMenu.Portal container={within}>
        <DropdownMenu.Content
          className="dc-menu dz-version-list"
          align="start"
          sideOffset={6}
          collisionPadding={8}
          aria-label={label}
        >
          <MenuRadioGroup value={value} onValueChange={(to) => to !== value && onChange(to)}>
            {options.map((o) => (
              <MenuRadioItem key={o.value} value={o.value}>
                {o.label}
              </MenuRadioItem>
            ))}
          </MenuRadioGroup>
        </DropdownMenu.Content>
      </DropdownMenu.Portal>
    </DropdownMenu.Root>
  );
}

/** Two versions, or one and the design as it is now. */
export function CompareVersions({
  editor,
  state,
  compared,
}: Props & { compared: [string, string] }) {
  const { history } = editor;
  const { list, busy } = useHistory(history);
  const listed = list?.versions.filter((v) => !v.problem) ?? [];
  // One that newer commits pushed off the list can still be compared.
  const versions = [...new Set([...listed, ...compared.flatMap((id) => history.find(id) ?? [])])];
  const now = Date.now();
  const nameOf = (id: string) => {
    const v = history.find(id);
    return v ? titleOf(v, now) : 'a version that is gone';
  };
  const choose = (side: 0 | 1) => (
    <h2>
      <VersionList
        label={side === 0 ? 'On the left' : 'On the right'}
        value={compared[side]}
        options={[
          { value: NOW, label: 'Now' },
          ...versions.map((v) => ({ value: v.id, label: titleOf(v, now) })),
        ]}
        onChange={(value) => {
          // Choosing what is on the other side swaps them.
          const other = value === compared[1 - side] ? compared[side] : compared[1 - side]!;
          history.compare(side === 0 ? [value, other] : [other, value]);
        }}
      />
    </h2>
  );
  /** With the files an artboard shows, since a commit may change nothing but a picture. */
  const withFiles = (side: Side, files: Record<string, string> | undefined): Side => ({
    ...side,
    looks: (id) => {
      const looks = side.looks(id);
      return looks && { ...looks, 'a file that it shows': files?.[id] ?? '' };
    },
  });
  const here = withFiles(useNow({ editor, state }), list?.files);
  const sourceOf = (id: string) => (id === NOW ? null : history.sourceOf(id));
  const left = useKeptSide(sourceOf(compared[0]), state.dark, nameOf(compared[0]), choose(0));
  const right = useKeptSide(sourceOf(compared[1]), state.dark, nameOf(compared[1]), choose(1));
  const [a, b] = compared;
  const blocked = busy || !editor.editable;
  return (
    <SideBySide
      sides={[
        a === NOW ? { ...here, title: choose(0) } : withFiles(left, left.direction?.files),
        b === NOW ? { ...here, title: choose(1) } : withFiles(right, right.direction?.files),
      ]}
      label={`${a === NOW ? 'The design now' : nameOf(a)} and ${b === NOW ? 'the design now' : nameOf(b)}`}
      note={state.note}
      onClose={() => history.compare(null)}
      act={(side, board) => {
        if (compared[side] === NOW) return null;
        const { direction } = side === 0 ? left : right;
        const back = direction && editor.explorations.coming(direction, board.id);
        return (
          <Button
            size="sm"
            variant="secondary"
            disabled={blocked || !back?.changes}
            data-hint={
              back?.changes === false
                ? (back.stays ?? 'There is nothing of it to bring back')
                : 'It waits on the canvas until you accept it'
            }
            aria-label={`Bring back ${board.name} from ${nameOf(compared[side])}`}
            onClick={() => void history.restore(compared[side], board.id)}
          >
            Bring back
          </Button>
        );
      }}
    />
  );
}

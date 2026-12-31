// The page of all designs and boards in the project: each by a picture, and a title to begin a new
// one with. It behaves as the page of all decks in deck-canvas does.
import { useCallback, useEffect, useRef, useState, type FocusEvent } from 'react';
import {
  Button,
  IconButton,
  MenuSeparator,
  TooltipProvider,
  justMade,
  useAllFiles,
} from '@canvas/design';
import { Beginnings } from './Beginnings';
import { ClearButton } from './ClearButton';
import { CommandMenu } from './CommandMenu';
import { typesIn, useCommandKeys } from './commands';
import { Choice, ContextMenu, Do, usePageMenu, type Opened } from './ContextMenu';
import { Disclosure } from './Disclosure';
import {
  addressOf,
  allWords,
  askToRepair,
  begin,
  deleted,
  duplicate,
  found,
  hitOf,
  listed,
  putBack,
  reasonOf,
  Refused,
  remove,
  rename,
  tellOthers,
  titleOf,
  whenOthers,
  type Deleted,
  type Inside,
  type Listed,
} from './home';
import { Card, KEYS, type Act } from './HomeCard';
import { homeCommands } from './homeCommands';
import {
  Copy,
  Frame,
  PencilLine,
  Plus,
  Search,
  ArrowUpRight,
  Command as CommandIcon,
  MessageSquare,
  Sparkles,
  StickyNote,
  Trash2,
  X,
} from './icons';
import { Shortcuts } from './Shortcuts';
import { ago } from './threads';

const AGAIN = 5000;
const AWAY =
  'The canvas is not answering, so this list may be out of date. Your files are safe. It comes back when Claude Code runs in this project.';

const KINDS = { all: 'All', design: 'Designs', board: 'Boards' } as const;
export type Kind = keyof typeof KINDS;

/** What the keys do here that no command stands for. */
const ON_PAGE: [string, string[]][] = [
  ['Go to the next', ['Tab']],
  ['Open the menu of a design or board', ['Shift-F10']],
  ['Clear the search', ['Escape']],
];

/** How long what was done is said, with a way to take it back. */
const SAID = 12_000;

/** Something that was done here and can be taken back. */
interface Done {
  /** "Delete Approvals", which the menu puts after "Undo:". */
  what: string;
  /** Where the file was that it was done to. */
  path: string;
  /** Takes it back, and gives the path of the file to go on with. */
  undo: () => Promise<string | null>;
}

const cardOf = (path: string) =>
  document.querySelector<HTMLElement>(`[data-file="${CSS.escape(path)}"]`);

/** Every design and board. The page of all files, which the engine serves for every canvas, comes first:
    this one is for an engine that is too old to have it. */
/** Where this page is itself, which is where all files are for an engine that has no page of them. */
const OWN = './';

export function Home() {
  const allFiles = useAllFiles(OWN);
  const [files, setFiles] = useState<Listed[] | null>(null);
  const [now, setNow] = useState(Date.now);
  const [away, setAway] = useState<string | null>(null);
  const [round, setRound] = useState(0);
  const wasAway = useRef(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [kind, setKind] = useState<Kind>('all');
  const [words, setWords] = useState('');
  /** Every word in the files, read once something is searched, and again after a change. */
  const [inside, setInside] = useState<Inside | null>(null);
  const field = useRef<HTMLInputElement>(null);
  const search = useRef<HTMLInputElement>(null);
  const [binOpen, setBinOpen] = useState(false);
  const [commanding, setCommanding] = useState(false);
  const [shortcuts, setShortcuts] = useState(false);
  /** The file whose card has the keyboard, also while a menu has it for a moment. */
  const [picked, setPicked] = useState<string | null>(null);
  const [bin, setBin] = useState<Deleted[]>([]);
  const [menu, setMenu] = useState<Opened<'page' | 'file'> | null>(null);
  const [renaming, setRenaming] = useState<{ path: string; typed: string } | null>(null);
  /** What was done here, the last at the end. */
  const [done, setDone] = useState<Done[]>([]);
  const [said, setSaid] = useState<{ text: string; undo: boolean } | null>(null);
  /** The file that gets the keyboard once it is in the list, or the way back where none is left. */
  const next = useRef<string | null>(null);
  const undoButton = useRef<HTMLButtonElement>(null);
  /** Counts what is changed from here, since a list that was asked for before that is an old one. */
  const acts = useRef(0);
  /** How many changes are on their way. */
  const changing = useRef(0);

  const read = useCallback(async () => {
    const before = acts.current;
    try {
      const [all, gone] = await Promise.all([listed(), deleted()]);
      if (before !== acts.current) return;
      setFiles(all);
      setBin(gone);
      setAway(null);
      if (wasAway.current) setRound((n) => n + 1);
      wasAway.current = false;
    } catch (why) {
      setAway(why instanceof Refused && why.message ? why.message : AWAY);
      wasAway.current = true;
    }
    setNow(Date.now());
  }, []);

  useEffect(() => {
    document.title = 'Designs and boards';
    // One at a time, since Claude may make or change something at any moment.
    let timer: ReturnType<typeof setTimeout> | undefined;
    let closed = false;
    const again = async () => {
      clearTimeout(timer);
      const start = performance.now();
      // What has not come by now is not waited for any longer.
      if (changing.current === 0) next.current = null;
      if (document.visibilityState === 'visible') await read();
      clearTimeout(timer);
      // Where looking through the project is slow, it is done less often.
      const slow = Math.min(AGAIN * 12, 10 * (performance.now() - start));
      const rest = wasAway.current ? AGAIN : Math.max(AGAIN, slow);
      if (!closed) timer = setTimeout(() => void again(), rest);
    };
    const seen = () => {
      if (document.visibilityState === 'visible') void again();
    };
    // The browser can bring this page back as it was left, with something being made.
    const back = (e: PageTransitionEvent) => {
      if (!e.persisted) return;
      setBusy(false);
      void again();
    };
    void again();
    document.addEventListener('visibilitychange', seen);
    window.addEventListener('pageshow', back);
    return () => {
      closed = true;
      clearTimeout(timer);
      document.removeEventListener('visibilitychange', seen);
      window.removeEventListener('pageshow', back);
    };
  }, [read]);

  // With nothing here yet, typing begins the first one.
  const empty = files?.length === 0;
  useEffect(() => {
    if (empty && acts.current === 0) field.current?.focus();
  }, [empty]);

  // Another page of this canvas changed something.
  useEffect(() => whenOthers(() => void read()), [read]);

  const searching = !!words.trim();
  const versions = files?.map((f) => `${f.path} ${f.changed} ${f.cover}`).join('\n');
  useEffect(() => {
    if (!searching || versions === undefined) return;
    let old = false;
    let timer: ReturnType<typeof setTimeout>;
    const look = async () => {
      const all = await allWords().catch(() => null);
      if (old) return;
      if (all) setInside(all);
      else timer = setTimeout(() => void look(), AGAIN);
    };
    void look();
    return () => {
      old = true;
      clearTimeout(timer);
    };
  }, [searching, versions, round]);

  // The keyboard goes to what came or stayed, once it is there.
  useEffect(() => {
    if (next.current === null) return;
    const to = next.current ? cardOf(next.current) : undoButton.current;
    if (!to) return;
    next.current = null;
    // Never out of a field someone went to meanwhile.
    if (typesIn(document.activeElement)) return;
    to.focus();
    to.scrollIntoView({ block: 'nearest' });
  }, [files, said]);

  useEffect(() => {
    if (!said) return;
    const timer = setTimeout(() => setSaid(null), SAID);
    return () => clearTimeout(timer);
  }, [said]);

  /** Do something to the files, and look at them again. */
  const change = async (run: () => Promise<void>, failed: string) => {
    acts.current += 1;
    changing.current += 1;
    try {
      await run();
    } catch (why) {
      setSaid({
        text: reasonOf(why, `${failed}, because the canvas is not answering.`),
        undo: false,
      });
    }
    acts.current += 1;
    await read();
    changing.current -= 1;
  };

  const undo = () => {
    const last = done.at(-1);
    if (!last) return;
    setDone(done.slice(0, -1));
    setSaid(null);
    void change(async () => {
      try {
        next.current = await last.undo();
      } catch (why) {
        // Without an answer it can be tried again.
        if (!(why instanceof Refused)) setDone((all) => [...all, last]);
        throw why;
      }
    }, 'That could not be undone');
  };

  const did = (text: string, one: Done) => {
    setDone((all) => [...all, one]);
    setSaid({ text, undo: true });
  };

  const renameTo = (file: Listed, title: string) => {
    const { path } = file;
    const was = titleOf(file);
    const show = (now: string) =>
      setFiles((all) => all && all.map((f) => (f.path === path ? { ...f, title: now } : f)));
    show(title);
    void change(async () => {
      try {
        await rename(path, title);
      } catch (why) {
        // What was typed is still there to try again.
        show(was);
        setRenaming({ path, typed: title });
        throw why;
      }
      did(`Renamed to “${title}”.`, {
        what: `Rename “${was}”`,
        path,
        undo: async () => {
          await rename(path, was);
          return path;
        },
      });
    }, 'The title was not changed');
  };

  const repair = (file: Listed) =>
    void change(async () => {
      await askToRepair(file.path);
      setSaid({ text: 'Waiting for the AI.', undo: false });
    }, 'The AI was not asked');

  const act = (file: Listed, what: Act) => {
    const { path } = file;
    const name = file.problem ? path : titleOf(file);
    if (what === 'rename') return setRenaming({ path, typed: titleOf(file) });
    if (what === 'duplicate')
      return void change(async () => {
        const made = await duplicate(path);
        next.current = made.path;
        // A search that hides the copy would make it look as if nothing happened.
        setWords('');
        did(`Made “${made.title}”.`, {
          what: `Duplicate “${name}”`,
          path: made.path,
          undo: async () => {
            await remove(made.path);
            tellOthers(made.path);
            return path;
          },
        });
      }, 'No copy was made');
    const at = shown.findIndex((f) => f.path === path);
    const beside = (shown[at + 1] ?? shown[at - 1])?.path ?? '';
    void change(async () => {
      const gone = await remove(path);
      tellOthers(path);
      next.current = beside;
      setFiles((all) => all && all.filter((f) => f.path !== path));
      did(`“${name}” was deleted.`, {
        what: `Delete “${name}”`,
        path,
        undo: () => back(gone),
      });
    }, 'Nothing was deleted');
  };

  /** Put a deleted one back, and give its path. */
  const back = async (one: Deleted) => {
    const { path } = await putBack(one.id);
    tellOthers(path);
    // The search may hide it.
    setWords('');
    setKind('all');
    if (path !== one.path) {
      // What was done to it before was done at its old place, where another one is now.
      setDone((all) => all.filter((did) => did.path !== one.path));
      setSaid({
        text: `“${one.title}” is now in ${path}, since its place was taken.`,
        undo: false,
      });
    }
    return path;
  };
  const putBackFromList = (one: Deleted) =>
    void change(async () => {
      next.current = await back(one);
    }, 'It could not be put back');

  usePageMenu((at) => setMenu({ ...at, to: { x: 0, y: 0 }, on: 'page' }));

  /** What Enter in the field makes: what was asked for last. */
  const [wanted, setWanted] = useState<Listed['kind']>('design');
  /** Whether one is being made. A second Enter comes before the page shows it. */
  const making = useRef(false);
  const make = async (what: Listed['kind']) => {
    if (making.current) return;
    const title = field.current!.value.trim();
    setWanted(what);
    if (!title) {
      setProblem(`Type a title for the new ${what} first.`);
      return field.current!.focus();
    }
    making.current = true;
    setBusy(true);
    setProblem(null);
    try {
      const { path } = await begin(title, what);
      justMade.keep(what, path);
      location.assign(addressOf({ kind: what, path }));
    } catch (why) {
      making.current = false;
      setBusy(false);
      setProblem(
        reasonOf(
          why,
          'Nothing was made, because the canvas is not answering. Try again in a moment.',
        ),
      );
    }
  };

  const both = new Set(files?.map((f) => f.kind)).size > 1;
  const of = both ? kind : 'all';
  const shown = found(files ?? [], words, inside).filter((f) => of === 'all' || f.kind === of);
  const what = of === 'design' ? 'designs' : of === 'board' ? 'boards' : 'designs or boards';
  const about = menu?.on === 'file' ? files?.find((f) => f.path === menu.id) : undefined;
  const last = done.at(-1);
  /** Begin one from the menu: with the title that is there, or by asking for one. */
  const start = (what: Listed['kind']) => {
    if (field.current!.value.trim()) return void make(what);
    setWanted(what);
    setProblem(null);
    field.current!.focus();
  };
  const many = !!files && files.length > 1;
  const commands = homeCommands({
    files: files ?? [],
    picked: shown.find((f) => f.path === picked),
    last: last?.what,
    both,
    many,
    bin: bin.length > 0,
    undo,
    start,
    search: () => search.current?.focus(),
    show: setKind,
    openBin: () => {
      setBinOpen(true);
      requestAnimationFrame(() => {
        const button = document.querySelector<HTMLElement>('.dz-home-bin .dz-disclosure');
        button?.focus();
        button?.scrollIntoView({ block: 'start' });
      });
    },
    open: (file, aside) =>
      aside ? window.open(addressOf(file), '_blank', 'noopener') : location.assign(addressOf(file)),
    act,
    repair,
    openMenu: () => setCommanding(true),
    openShortcuts: () => setShortcuts(true),
  });
  useCommandKeys(commands);
  // Nothing says that the keyboard left a card which a search, or another page, took away.
  useEffect(() => {
    setPicked((now) => (now !== null && cardOf(now) ? now : null));
  }, [files, kind, words]);
  // React also tells of what gets the keyboard in a menu, which is drawn elsewhere on the page.
  const follow = (e: FocusEvent<HTMLElement>) => {
    if (!e.currentTarget.contains(e.target)) return;
    const card = e.target.closest('.dz-card-place')?.querySelector<HTMLElement>('[data-file]');
    setPicked(card?.dataset.file ?? null);
  };
  const unfollow = (e: FocusEvent<HTMLElement>) => {
    if (e.currentTarget.contains(e.target) && !e.relatedTarget) setPicked(null);
  };
  return (
    <TooltipProvider>
      <main className="dz-home" data-empty={empty || undefined} onFocus={follow} onBlur={unfollow}>
        <header>
          {empty && <Beginnings />}
          {allFiles !== OWN && (
            <a className="dz-home-back" href={allFiles}>
              All files
            </a>
          )}
          <h1>Designs and boards</h1>
          {empty && (
            <p className="dz-home-none">
              There are no designs or boards in this project yet. Give one a title to begin, or ask
              the AI to make one.
            </p>
          )}
          <IconButton label="Command menu" shortcut="Mod-K" onClick={() => setCommanding(true)}>
            <CommandIcon size={16} aria-hidden="true" />
          </IconButton>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              void make(wanted);
            }}
          >
            <input
              ref={field}
              className="dz-home-field"
              aria-label="Title of a new design or board"
              aria-describedby={problem ? 'dz-home-problem' : undefined}
              placeholder={
                wanted === 'board' ? 'Title of the new board' : 'Title of a new design or board'
              }
              maxLength={200}
              autoComplete="off"
              dir="auto"
              aria-invalid={problem ? true : undefined}
              onChange={() => setProblem(null)}
            />
            <Button
              variant={wanted === 'design' ? 'primary' : 'secondary'}
              disabled={busy}
              onClick={() => void make('design')}
            >
              <Plus size={16} aria-hidden="true" />
              New design
            </Button>
            <Button
              variant={wanted === 'board' ? 'primary' : 'secondary'}
              disabled={busy}
              onClick={() => void make('board')}
            >
              <Plus size={16} aria-hidden="true" />
              New board
            </Button>
            <div role="alert" className="dz-home-problem">
              {problem && <p id="dz-home-problem">{problem}</p>}
            </div>
          </form>
          {empty && (
            <p className="dz-home-say">
              <MessageSquare size={16} aria-hidden="true" />
              <span>
                In the chat, say for example <q>Design a sign-up page for a booking app</q> or{' '}
                <q>Make a board to plan our launch</q>.
              </span>
            </p>
          )}
        </header>
        <div role="status">{away && <p className="dz-home-note">{away}</p>}</div>
        {many && (
          <div className="dz-home-find">
            <div className="dz-home-search">
              <Search size={16} aria-hidden="true" />
              <input
                ref={search}
                type="search"
                className="dz-home-field"
                aria-label="Search designs and boards"
                placeholder="Search"
                value={words}
                onChange={(e) => setWords(e.target.value)}
                onKeyDown={(e) => e.key === 'Escape' && setWords('')}
              />
              <ClearButton words={words} onClear={() => setWords('')} />
            </div>
            {both && (
              <div className="dc-mode-switch" role="group" aria-label="What to show">
                {Object.entries(KINDS).map(([id, label]) => (
                  <button
                    key={id}
                    type="button"
                    className="dc-mode-item"
                    data-state={kind === id ? 'on' : 'off'}
                    aria-pressed={kind === id}
                    onClick={() => setKind(id as Kind)}
                  >
                    {label}
                  </button>
                ))}
              </div>
            )}
          </div>
        )}
        {files && !empty && shown.length === 0 && (
          <p className="dz-home-none">
            {inside
              ? `No ${what} match “${words.trim()}”.`
              : `Looking for “${words.trim()}” inside the designs and boards.`}{' '}
            <button type="button" className="dz-home-clear" onClick={() => setWords('')}>
              Clear the search
            </button>
          </p>
        )}
        <ul aria-busy={!files || undefined}>
          {!files &&
            !away &&
            [1, 2, 3].map((n) => (
              <li key={n} className="dz-card" data-waiting aria-hidden="true">
                <span className="dz-card-cover" />
              </li>
            ))}
          {shown.map((file) => (
            <li key={`${file.kind}:${file.path}`}>
              <Card
                file={file}
                hit={hitOf(file, words, inside)}
                now={now}
                round={round}
                open={menu?.on === 'file' && menu.id === file.path}
                renaming={renaming?.path === file.path ? renaming.typed : null}
                onMenu={(at) => setMenu({ ...at, to: { x: 0, y: 0 }, on: 'file', id: file.path })}
                onRepair={() => repair(file)}
                onRenamed={(title, back) => {
                  setRenaming(null);
                  if (back) requestAnimationFrame(() => cardOf(file.path)?.focus());
                  if (title) renameTo(file, title);
                }}
              />
            </li>
          ))}
        </ul>
        {bin.length > 0 && (
          <Disclosure
            className="dz-home-bin"
            name={`Deleted (${bin.length.toLocaleString('en')})`}
            open={binOpen}
            onOpenChange={setBinOpen}
          >
            <ul>
              {bin.map((one) => {
                const Icon = one.kind === 'design' ? Frame : StickyNote;
                return (
                  <li key={one.id}>
                    <Icon size={16} aria-hidden="true" />
                    <span>
                      <strong dir="auto">{one.title}</strong>
                      <span className="dz-card-path">
                        {one.path}, deleted {ago(new Date(one.at).toISOString(), now)}
                      </span>
                    </span>
                    <Button size="sm" onClick={() => putBackFromList(one)}>
                      Put back<span className="dc-sr-only"> {one.title}</span>
                    </Button>
                  </li>
                );
              })}
            </ul>
          </Disclosure>
        )}
        <div className="dz-home-said" role="status">
          {said && (
            <div className="dz-notice">
              <span>{said.text}</span>
              {said.undo && last && (
                <Button ref={undoButton} size="sm" variant="ghost" onClick={undo}>
                  Undo
                </Button>
              )}
              <IconButton label="Dismiss" size="sm" onClick={() => setSaid(null)}>
                <X size={14} aria-hidden="true" />
              </IconButton>
            </div>
          )}
        </div>
        <ContextMenu
          at={menu}
          label={about ? 'File' : 'This page'}
          commands={commands}
          onClose={() => setMenu(null)}
          focusCanvas={() => {}}
        >
          {about && !about.problem && (
            <>
              <Choice keys="Enter" run={() => location.assign(addressOf(about))}>
                Open
              </Choice>
              <Choice
                Icon={ArrowUpRight}
                run={() => window.open(addressOf(about), '_blank', 'noopener')}
              >
                Open in a new tab
              </Choice>
              <MenuSeparator />
              <Choice Icon={Copy} keys={KEYS.duplicate} run={() => act(about, 'duplicate')}>
                Duplicate
              </Choice>
              <Choice Icon={PencilLine} keys={KEYS.rename} run={() => act(about, 'rename')}>
                Rename
              </Choice>
              <MenuSeparator />
            </>
          )}
          {about?.repair && (
            <>
              <Choice
                Icon={(props) => <Sparkles {...props} className="dz-ask" />}
                disabled={!!about.asked}
                run={() => repair(about)}
              >
                {about.asked ? 'Waiting for the AI' : 'Ask AI to repair it'}
              </Choice>
              <MenuSeparator />
            </>
          )}
          {about && (
            <Choice Icon={Trash2} keys={KEYS.delete} run={() => act(about, 'delete')}>
              Delete
            </Choice>
          )}
          {menu?.on === 'page' && (
            <>
              <Do id="undo" />
              <MenuSeparator />
              <Do id="new.design" Icon={Frame} />
              <Do id="new.board" Icon={StickyNote} />
              <MenuSeparator />
              <Do id="menu" />
              <Do id="shortcuts" />
            </>
          )}
        </ContextMenu>
        <CommandMenu commands={commands} open={commanding} onOpenChange={setCommanding} />
        <Shortcuts
          own={{ name: 'On this page', list: ON_PAGE }}
          commands={commands}
          open={shortcuts}
          onOpenChange={setShortcuts}
        />
      </main>
    </TooltipProvider>
  );
}

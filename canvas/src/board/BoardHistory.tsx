// The versions of the board in git: a picture of each, one beside the board as it is now, and a way to
// bring one back, which can be undone like any other change.
import { useEffect, useRef, useState } from 'react';
import { Button, IconButton, Menu, MenuItem } from '@canvas/design';
import { MoreHorizontal, X } from '../icons';
import { ago } from '../threads';
import { useNewVersions } from '../useNewVersions';
import type { BoardEditor, State } from './editor';
import {
  boardThen,
  differs,
  pictureOf,
  sayCounts,
  versionsOf,
  type BoardVersion,
  type BoardVersions,
} from './versions';

/** How many versions are listed at first, and how long after a change they are read again. */
const [SOME, MOST, SOON] = [50, 1000, 1500];

const titleOf = (v: BoardVersion) => v.subject || 'No message';

/** A picture of the board, or what to say while it is drawn and when there is none. */
function Picture({ src, alt }: { src: string; alt: string }) {
  const [is, setIs] = useState<'drawn' | 'empty' | 'failed' | null>(null);
  const [turn, setTurn] = useState(0);
  /** An image does not say why it did not load. */
  const why = () =>
    fetch(src).then(
      (answer) => setIs(answer.status === 204 ? 'empty' : 'failed'),
      () => setIs('failed'),
    );
  return (
    <>
      {is !== 'drawn' && (
        <div className="dz-compare-none" role="status">
          {is === null && 'Drawing the board.'}
          {is === 'empty' && 'Nothing was on the board.'}
          {is === 'failed' && (
            <>
              The board could not be drawn.
              <Button
                size="sm"
                variant="secondary"
                onClick={() => {
                  setIs(null);
                  setTurn(turn + 1);
                }}
              >
                Try again
              </Button>
            </>
          )}
        </div>
      )}
      {(is === null || is === 'drawn') && (
        <img
          key={turn}
          src={turn > 0 ? `${src}&turn=${turn}` : src}
          alt={alt}
          loading="lazy"
          data-waits={is ? undefined : true}
          onLoad={() => setIs('drawn')}
          onError={() => void why()}
        />
      )}
    </>
  );
}

/** The same, small and beside the name of a version, so it needs no words. */
const Thumb = ({ src }: { src: string }) => <img key={src} src={src} alt="" loading="lazy" />;

export function BoardHistory({
  editor,
  state,
  dark,
  onClose,
}: {
  editor: BoardEditor;
  state: State;
  dark: boolean;
  onClose: () => void;
}) {
  const { path } = editor;
  const { items, title, connection } = state;
  const [list, setList] = useState<BoardVersions | null>(null);
  const [failed, setFailed] = useState(false);
  const [answers, setAnswers] = useState(0);
  const [limit, setLimit] = useState(SOME);
  const [again, setAgain] = useState(0);
  const [compared, setCompared] = useState<BoardVersion | null>(null);
  const [busy, setBusy] = useState(false);
  const read = useRef(-1);
  const waits =
    !!list && (list.versions.length === 0 || Object.values(list.now ?? {}).some(Boolean));
  useNewVersions(() => setAgain((n) => n + 1), waits && connection !== 'offline', answers);
  // It is read again after every change, for what is not committed.
  useEffect(() => {
    if (connection === 'offline') return;
    let over = false;
    const ask = async () => {
      const list = await versionsOf(path, limit).catch(() => null);
      if (over) return;
      if (list) setList(list);
      setFailed(!list);
      setAnswers((n) => n + 1);
    };
    const soon = setTimeout(() => void ask(), read.current === again ? SOON : 0);
    read.current = again;
    return () => {
      over = true;
      clearTimeout(soon);
    };
  }, [path, limit, again, items, title, connection]);

  const bringBack = async (v: BoardVersion) => {
    setBusy(true);
    try {
      editor.bringBack(await boardThen(path, v.id), titleOf(v));
    } catch {
      editor.set({ note: 'That version could not be brought back. Nothing was changed.' });
    }
    // Also when it failed, since the note that says so is under the dialog.
    setCompared(null);
    setBusy(false);
  };
  const now = Date.now();
  return (
    <aside className="dz-properties" aria-label="Version history" data-region tabIndex={-1}>
      <div className="dz-kit-head">
        <h2>Version history</h2>
        <IconButton size="sm" label="Close the version history" onClick={onClose}>
          <X size={14} aria-hidden="true" />
        </IconButton>
      </div>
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
          <button
            type="button"
            className="dz-version-all"
            onClick={() => {
              read.current = -1;
              setAgain((n) => n + 1);
            }}
          >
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
              {!list.now
                ? 'The newest version cannot be read, so what changed since is not known'
                : differs(list.now)
                  ? `Not in a version yet: ${sayCounts(list.now)}`
                  : 'The same as the newest version'}
            </span>
          </p>
          {list.versions.length === 0 && (
            <p className="dz-review-note">
              There are no versions yet. Each time changes to the board are saved to the project’s
              history (a git commit), they show here as a version. Ask the AI to do it.
            </p>
          )}
          <ol className="dz-versions" aria-label="Versions, newest first">
            {list.versions.map((v) => (
              <li key={v.id} aria-label={titleOf(v)}>
                <button
                  type="button"
                  className="dz-version"
                  disabled={!!v.problem}
                  onClick={() => setCompared(v)}
                >
                  <span className="dz-version-thumb dz-board-thumb" aria-hidden="true">
                    {!v.problem && <Thumb src={pictureOf(path, { version: v.id }, dark)} />}
                  </span>
                  <span className="dz-version-about">
                    <b>{titleOf(v)}</b>
                    <span>{[v.author, ago(v.date, now)].filter(Boolean).join(', ')}</span>
                    <span>
                      {v.problem ??
                        (v.oldest_here
                          ? 'This copy of the project begins here'
                          : v.counts
                            ? sayCounts(v.counts)
                            : 'What it changed is not known')}
                    </span>
                  </span>
                </button>
                <Menu
                  align="end"
                  label={`More for ${titleOf(v)}`}
                  trigger={
                    <IconButton size="sm" label={`More for ${titleOf(v)}`}>
                      <MoreHorizontal size={14} aria-hidden="true" />
                    </IconButton>
                  }
                >
                  <MenuItem disabled={!!v.problem} onSelect={() => setCompared(v)}>
                    Compare with now
                  </MenuItem>
                  <MenuItem
                    disabled={!!v.problem || busy || !editor.editable}
                    onSelect={() => void bringBack(v)}
                  >
                    Bring back this version
                  </MenuItem>
                </Menu>
              </li>
            ))}
          </ol>
          {list.more && limit < MOST && (
            <p className="dz-review-note">
              <Button
                size="sm"
                variant="secondary"
                onClick={() => setLimit(Math.min(MOST, limit * 2))}
              >
                Show older versions
              </Button>
            </p>
          )}
          {list.shallow && !list.more && (
            <p className="dz-review-note">
              This copy of the project has only its newest history, so older versions are missing.
            </p>
          )}
        </>
      )}
      {compared && (
        <Compare
          path={path}
          version={compared}
          dark={dark}
          blocked={busy || !editor.editable}
          onBring={() => void bringBack(compared)}
          onClose={() => setCompared(null)}
        />
      )}
    </aside>
  );
}

/** The board now, and as it was. */
function Compare({
  path,
  version,
  dark,
  blocked,
  onBring,
  onClose,
}: {
  path: string;
  version: BoardVersion;
  dark: boolean;
  blocked: boolean;
  onBring: () => void;
  onClose: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [at] = useState(() => Date.now());
  useEffect(() => {
    const el = dialog.current!;
    if (!el.open) el.showModal();
    // A tooltip that shows takes Escape for itself, and the dialog would stay.
    const leave = (e: KeyboardEvent) => e.key === 'Escape' && el.close();
    window.addEventListener('keydown', leave);
    return () => window.removeEventListener('keydown', leave);
  }, []);
  const then = `${titleOf(version)}, ${ago(version.date, at)}`;
  return (
    <dialog
      ref={dialog}
      role="dialog"
      className="dz-compare dz-compare-boards"
      aria-label={`The board now, and in ${then}`}
      onClose={onClose}
    >
      <header>
        <h2>Now</h2>
        <div>
          <h2>{then}</h2>
          <Button size="sm" disabled={blocked} onClick={onBring}>
            Bring back
          </Button>
          <IconButton label="Close" onClick={() => dialog.current!.close()}>
            <X size={16} aria-hidden="true" />
          </IconButton>
        </div>
      </header>
      <div className="dz-compare-rows">
        <section>
          <div>
            <Picture
              key={`now ${dark}`}
              src={pictureOf(path, { now: at }, dark, true)}
              alt="The board now"
            />
          </div>
          <div>
            <Picture
              key={`then ${dark}`}
              src={pictureOf(path, { version: version.id }, dark, true)}
              alt={`The board in ${then}`}
            />
          </div>
        </section>
      </div>
    </dialog>
  );
}

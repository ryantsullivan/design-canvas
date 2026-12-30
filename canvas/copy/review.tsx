// The page of a copy for a reviewer: the canvas as it is in the project, where nothing can be changed.
// Comments stay on it until the reviewer saves them as a file and sends that back.
import {
  StrictMode,
  useEffect,
  useRef,
  useState,
  useSyncExternalStore,
  type FormEvent,
} from 'react';
import { createRoot } from 'react-dom/client';
import {
  Button,
  CanvasShell,
  IconButton,
  Menu,
  MenuItem,
  StatusBarShell,
  StatusGroup,
  TooltipProvider,
  TopBarShell,
} from '@canvas/design';
import '@canvas/design/styles.css';
import '../src/canvas.css';
import './copy.css';
import { Comments, useTalk } from '../src/Comments';
import { useCommandKeys, type Command } from '../src/commands';
import { Hint } from '../src/Hint';
import { MessageSquare, Moon, Pencil, Play, Sun, X } from '../src/icons';
import { Mishap } from '../src/Mishap';
import { PlayBar, Present } from '../src/Play';
import { nextRegion } from '../src/shell';
import { Stage } from '../src/Stage';
import { Away } from './away';
import { readCopy, type ReviewCopy } from './data';

/** Says what the page is for and asks who the reviewer is. */
function Welcome({ away, onDone }: { away: Away; onDone: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [name, setName] = useState(away.getState().name);
  const [wrong, setWrong] = useState(false);
  useEffect(() => {
    if (!dialog.current!.open) dialog.current!.showModal();
  }, []);
  const start = (e: FormEvent) => {
    e.preventDefault();
    if (!name.trim()) return setWrong(true);
    away.call(name.trim());
    dialog.current!.close();
  };
  return (
    <dialog
      ref={dialog}
      role="dialog"
      className="dz-welcome"
      aria-labelledby="dz-welcome-title"
      onClose={onDone}
    >
      <form onSubmit={start}>
        <h2 id="dz-welcome-title">Review {away.copy.title || 'this design'}</h2>
        <p>
          Press C, then press what your comment is about. Your comments stay in this browser. When
          you are done, save them as a file and send it to whoever sent you this page.
        </p>
        <label htmlFor="dz-welcome-name">Your name</label>
        <input
          id="dz-welcome-name"
          className="dz-field"
          value={name}
          maxLength={80}
          autoComplete="name"
          autoFocus
          aria-describedby={wrong ? 'dz-welcome-wrong' : undefined}
          aria-invalid={wrong || undefined}
          onChange={(e) => (setName(e.target.value), setWrong(false))}
        />
        {wrong && (
          <p id="dz-welcome-wrong" role="alert">
            Say who you are, so your comments have a name.
          </p>
        )}
        <div className="dz-welcome-ways">
          <Button type="button" variant="ghost" size="sm" onClick={() => dialog.current!.close()}>
            Only look
          </Button>
          <Button type="submit" variant="primary" size="sm">
            Start
          </Button>
        </div>
      </form>
    </dialog>
  );
}

function Review({ away }: { away: Away }) {
  const { editor, copy } = away;
  const state = useSyncExternalStore(editor.subscribe, editor.getState);
  const mine = useSyncExternalStore(away.subscribe, away.getState);
  const { talk, player } = editor;
  const { aiming, listed } = useTalk(talk);
  const { design, selection, view } = state;
  const canComment = copy.access === 'comment';
  const [asking, setAsking] = useState(canComment && !mine.name);
  /** What the person wanted when they were asked for their name. */
  const next = useRef<(() => void) | null>(null);

  // A comment has a name on it, so it is asked for first.
  useEffect(() => {
    editor.introduce = (then) => {
      next.current = then;
      setAsking(true);
    };
  }, [editor]);
  /** Whether the person knows that something they wrote is not in the file. */
  const warned = useRef(false);
  const save = () => {
    const out = talk.unsent;
    if (out && !warned.current) {
      warned.current = true;
      const last = talk.getState().kept.at(-1);
      if (last && !talk.getState().draft) talk.resume(last.n);
      editor.set({
        note: 'Something you wrote is not sent yet, so nothing was saved. Press Comment or Reply to add it, or save again to leave it out.',
      });
      return;
    }
    warned.current = false;
    const file = away.save();
    const without = out ? ', without what is not sent yet' : '';
    editor.set({ note: `Saved as ${file}${without}. Send it to whoever sent you this page.` });
  };

  const unsaved = !mine.saved;
  useEffect(() => {
    if (!unsaved) return;
    const ask = (e: BeforeUnloadEvent) => e.preventDefault();
    addEventListener('beforeunload', ask);
    return () => removeEventListener('beforeunload', ask);
  }, [unsaved]);
  useEffect(() => {
    if (!state.note) return;
    const timer = setTimeout(() => editor.set({ note: null }), 8000);
    return () => clearTimeout(timer);
  }, [state.note, editor]);
  const playing = !!state.playing;
  useEffect(() => {
    if (playing) return () => editor.focusCanvas();
  }, [playing, editor]);

  const from = selection.artboards[0] ?? copy.start;
  const command = (
    id: string,
    title: string,
    keys: string,
    run: () => void,
    more: Partial<Command> = {},
  ): Command => ({ id, title, group: 'View', keys, enabled: true, run, ...more });
  const zooms = [
    command('zoom.in', 'Zoom in', 'Mod-=', () => editor.zoomBy(1)),
    command('zoom.out', 'Zoom out', 'Mod-Minus', () => editor.zoomBy(-1)),
    command('zoom.fit', 'Zoom to fit', 'Mod-0', editor.fit, { also: ['Shift-1'] }),
    command('zoom.full', 'Zoom to 100%', 'Mod-Shift-0', () => editor.zoomTo(1), {
      also: ['Shift-0'],
    }),
  ];
  const comment = () => {
    player.stop();
    talk.aim();
  };
  useCommandKeys([
    ...zooms,
    command('zoom.selection', 'Zoom to the selection', 'Shift-2', editor.fitSelection),
    command('dark', 'Show in the other theme', 'Alt-Shift-D', editor.toggleDark),
    command('play', 'Play from the artboard', 'Alt-Enter', () => player.play(from)),
    command('present', 'Present full screen', 'Mod-Shift-Enter', () =>
      state.playing ? player.present() : player.play(from, 'full'),
    ),
    command('region.next', 'Next part of the page', 'F6', () => nextRegion(1)),
    command('region.before', 'Part of the page before', 'Shift-F6', () => nextRegion(-1)),
    ...(canComment
      ? [
          command('comment', 'Comment', 'C', comment),
          command(
            'comment.selection',
            'Comment on the selection',
            'Shift-C',
            editor.commentOnSelection,
          ),
          command('comments', 'All comments', 'Mod-Alt-C', () => talk.list(), {
            whileTyping: true,
          }),
        ]
      : []),
  ]);

  const count = design.artboards.length;
  return (
    <TooltipProvider>
      {state.playing?.place === 'full' && <Present editor={editor} state={state} />}
      <CanvasShell mainId="dz-stage" skipLabel="Skip to the canvas">
        <div data-region className="dz-top" role="presentation">
          <TopBarShell
            start={
              <div className="dz-copy-head">
                <h1 className="dz-copy-title">{design.title}</h1>
                <span className="dz-copy-kind">
                  {canComment ? 'Copy to review' : 'Copy to look at'}
                </span>
              </div>
            }
            actions={
              <>
                <IconButton
                  label={state.dark ? 'Show artboards in light' : 'Show artboards in dark'}
                  shortcut="Alt-Shift-D"
                  onClick={editor.toggleDark}
                >
                  {state.dark ? (
                    <Sun size={16} aria-hidden="true" />
                  ) : (
                    <Moon size={16} aria-hidden="true" />
                  )}
                </IconButton>
                <IconButton
                  label="Play"
                  shortcut="Alt-Enter"
                  disabled={playing || count === 0}
                  onClick={() => player.play(from)}
                >
                  <Play size={16} aria-hidden="true" />
                </IconButton>
                {canComment && (
                  <>
                    <IconButton
                      label={mine.count > 0 ? `Comments, ${mine.count}` : 'Comments'}
                      shortcut="Mod-Alt-C"
                      pressed={listed}
                      onClick={() => talk.list()}
                    >
                      <MessageSquare size={16} aria-hidden="true" />
                    </IconButton>
                    {mine.name && (
                      <Button variant="ghost" size="sm" onClick={() => setAsking(true)}>
                        <Pencil size={14} aria-hidden="true" />
                        <span className="dc-sr-only">Change your name, </span>
                        <span className="dz-who">{mine.name}</span>
                      </Button>
                    )}
                    <Button variant="secondary" size="sm" aria-pressed={aiming} onClick={comment}>
                      Comment
                    </Button>
                    <Button
                      size="sm"
                      variant={mine.saved ? 'secondary' : 'primary'}
                      disabled={mine.count === 0}
                      onClick={save}
                    >
                      Save comments
                    </Button>
                  </>
                )}
              </>
            }
          />
        </div>
        <main className="dz-body">
          <div className="dz-middle">
            <Stage editor={editor} state={state} />
            {state.playing?.place === 'here' && <PlayBar editor={editor} state={state} />}
            {!state.playing && canComment && (
              <Comments
                talk={talk}
                find={editor.find}
                view={view}
                room={state.window}
                disabled={false}
              />
            )}
            <div className="dz-notes" role="status">
              {state.note && (
                <div className="dz-notice">
                  <span>{state.note}</span>
                  <IconButton label="Dismiss" size="sm" onClick={() => editor.set({ note: null })}>
                    <X size={14} aria-hidden="true" />
                  </IconButton>
                </div>
              )}
            </div>
          </div>
        </main>
        <div data-region className="dz-bottom" role="presentation">
          <StatusBarShell>
            <span>
              {canComment && !mine.saved
                ? 'Your comments are only in this browser until you save them'
                : ''}
            </span>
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
                {zooms.map((c) => (
                  <MenuItem key={c.id} shortcut={c.keys} onSelect={c.run}>
                    {c.title}
                  </MenuItem>
                ))}
              </Menu>
            </StatusGroup>
          </StatusBarShell>
        </div>
        {asking && (
          <Welcome
            away={away}
            onDone={() => {
              setAsking(false);
              const then = next.current;
              next.current = null;
              if (away.getState().name) then?.();
            }}
          />
        )}
        <div className="dc-sr-only" aria-live="polite">
          {state.spoken}
        </div>
      </CanvasShell>
    </TooltipProvider>
  );
}

const away = new Away(readCopy<ReviewCopy>());
createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <Mishap>
      <Review away={away} />
      <Hint />
    </Mishap>
  </StrictMode>,
);

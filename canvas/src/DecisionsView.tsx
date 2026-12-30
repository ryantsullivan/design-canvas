// How far the review of the design is, and the log of what was decided.
import {
  useEffect,
  useId,
  useRef,
  useState,
  type Dispatch,
  type FormEvent,
  type KeyboardEvent,
  type MouseEvent,
  type SetStateAction,
} from 'react';
import { Button, IconButton, TextArea } from '@canvas/design';
import { sendsWords } from './commands';
import { byKeys, Choice, ContextMenu, theirs, type Opened } from './ContextMenu';
import { isWords, stateName, STATES, type Decision, type Rewording } from './decisions';
import type { Editor, State } from './editor';
import { Check, PencilLine, Trash2, X } from './icons';
import { ago, calledIn, sameName } from './threads';

/** The state in the top bar, which opens the panel. */
export function ReviewButton({
  state,
  open,
  onClick,
}: {
  state: string;
  open: boolean;
  onClick: () => void;
}) {
  return (
    <IconButton
      className="dc-review-state dz-worded"
      data-state={state}
      label={`Review: ${stateName(state)}`}
      shortcut="Alt-Shift-R"
      pressed={open}
      onClick={onClick}
    >
      <span className="dc-review-state-dot" aria-hidden="true" />
      {stateName(state)}
    </IconButton>
  );
}

/** Ctrl+Enter sends what is written, as in every field of more than one line. */
function submitOn(e: KeyboardEvent<HTMLTextAreaElement>) {
  if (!sendsWords(e) || e.nativeEvent.isComposing) return;
  e.preventDefault();
  e.currentTarget.form!.requestSubmit();
}

export function Decisions({
  editor,
  state,
  text,
  setText,
  rewording,
  setRewording,
  onClose,
}: {
  editor: Editor;
  state: State;
  /** The decision being written. It outlives the panel, so closing that loses nothing. */
  text: string;
  setText: Dispatch<SetStateAction<string>>;
  /** Those that are being written anew, for the same reason. */
  rewording: Rewording;
  setRewording: Dispatch<SetStateAction<Rewording>>;
  onClose: () => void;
}) {
  const { review, mode } = state.design;
  const sending = useRef(false);
  const name = useId();
  const record = async (e: FormEvent) => {
    e.preventDefault();
    const decision = text.trim();
    if (!decision || sending.current) return;
    sending.current = true;
    const done = await editor.decide({ decision });
    sending.current = false;
    // Something else may be typed by now.
    if (done) setText((now) => (now === text ? '' : now));
  };
  const [me, setMe] = useState('');
  useEffect(() => {
    void editor.me().then(setMe, () => {});
  }, [editor]);
  const now = Date.now();
  const newest = review.decisions.toReversed();
  const list = useRef<HTMLOListElement>(null);
  const say = useRef<HTMLTextAreaElement>(null);
  const [menu, setMenu] = useState<Opened<string> | null>(null);
  const byAi = (d: Decision) => d.by === 'AI' || d.by === 'Claude';
  /** Nobody writes in the name of somebody else, but what the AI wrote anyone can take out. */
  const mine = (d: Decision) => isWords(d) && !!me && !byAi(d) && sameName(d.by, me);
  const canDelete = (d: Decision) => isWords(d) && (mine(d) || byAi(d) || !d.by);
  /** The keyboard goes to an entry once what had it is gone. */
  const goTo = (key: string) =>
    requestAnimationFrame(() =>
      list.current?.querySelector<HTMLElement>(`[data-key="${CSS.escape(key)}"]`)?.focus(),
    );
  const write = (key: string, words: string) => setRewording((now) => ({ ...now, [key]: words }));
  const edit = (d: Decision) => write(d.key, rewording[d.key] ?? d.decision);
  const remove = (d: Decision) => {
    const at = newest.indexOf(d);
    if (!editor.reword(d.key, null)) return;
    const next = newest[at + 1] ?? newest[at - 1];
    if (next) goTo(next.key);
    // Not in the field, whose own undo would then answer Ctrl+Z.
    else say.current?.closest<HTMLElement>('[data-region]')?.focus();
  };
  const stop = (key: string) => {
    setRewording(({ [key]: _, ...others }) => others);
    goTo(key);
  };
  const save = (key: string) => (e: FormEvent) => {
    e.preventDefault();
    const words = rewording[key]?.trim();
    if (words && editor.reword(key, words)) stop(key);
  };
  const openMenu = (d: Decision) => (e: MouseEvent<HTMLElement>) => {
    if (!canDelete(d) || theirs(e.target)) return;
    e.preventDefault();
    e.stopPropagation();
    e.currentTarget.focus({ preventScroll: true });
    const r = e.currentTarget.getBoundingClientRect();
    const [x, y] = byKeys(e) ? [r.left + 16, r.top + 16] : [e.clientX, e.clientY];
    setMenu({ x, y, to: { x: 0, y: 0 }, on: 'decision', id: d.key });
  };
  const chosen = review.decisions.find((d) => d.key === menu?.id);
  return (
    <aside className="dz-properties" aria-label="Review" data-region tabIndex={-1}>
      <div className="dz-kit-head">
        <h2>Review</h2>
        <IconButton size="sm" label="Close the review" onClick={onClose}>
          <X size={14} aria-hidden="true" />
        </IconButton>
      </div>
      {/* Buttons and not radios: each press is an entry of the log, so the arrows must not choose. */}
      <div className="dz-review-states" role="group" aria-label="State of the design">
        {STATES.map((s) => (
          <button
            key={s.state}
            type="button"
            className="dc-review-state"
            data-state={s.state}
            aria-pressed={review.state === s.state}
            disabled={!editor.editable}
            onClick={() => void editor.decide({ state: s.state })}
          >
            <span className="dc-review-state-dot" aria-hidden="true" />
            <span>
              <b>{s.name}</b>
              <span>{s.says}</span>
            </span>
            {review.state === s.state && <Check size={14} aria-hidden="true" />}
          </button>
        ))}
      </div>
      {review.state !== 'draft' && mode !== 'direct' && (
        <p className="dz-review-note">AI only suggests changes until it is a draft again.</p>
      )}
      <form className="dz-review-say" onSubmit={(e) => void record(e)}>
        <label htmlFor={`${name}-say`}>Record a decision</label>
        <TextArea
          ref={say}
          id={`${name}-say`}
          className="dz-field"
          rows={2}
          maxLength={2000}
          value={text}
          placeholder="What was decided"
          onChange={(e) => setText(e.target.value)}
          onKeyDown={submitOn}
        />
        <Button type="submit" size="sm" disabled={!editor.editable || !text.trim()}>
          Record
        </Button>
      </form>
      <h3 className="dz-review-title">Decisions</h3>
      {review.decisions.length === 0 ? (
        <p className="dz-review-note">
          Nothing is decided yet. A new state and what you record are kept here, with the day and
          the name.
        </p>
      ) : (
        <ol ref={list} className="dz-review-log" aria-label="Decisions, newest first" reversed>
          {newest.map((d) => (
            <li
              key={d.key}
              data-key={d.key}
              tabIndex={-1}
              className="dc-review-state"
              data-state={d.state}
              onContextMenu={openMenu(d)}
            >
              {d.state && <span className="dc-review-state-dot" aria-hidden="true" />}
              {d.key in rewording ? (
                <form className="dz-review-say" onSubmit={save(d.key)}>
                  <TextArea
                    autoFocus
                    aria-label="Edit the decision"
                    className="dz-field"
                    rows={2}
                    maxLength={2000}
                    value={rewording[d.key]!}
                    onChange={(e) => write(d.key, e.target.value)}
                    onKeyDown={(e) => {
                      if (e.nativeEvent.isComposing) return;
                      if (e.key === 'Escape') {
                        e.preventDefault();
                        e.stopPropagation();
                        stop(d.key);
                      } else submitOn(e);
                    }}
                  />
                  <div className="dz-review-ways">
                    <Button
                      type="submit"
                      size="sm"
                      disabled={!editor.editable || !rewording[d.key]!.trim()}
                    >
                      Save
                    </Button>
                    <Button size="sm" variant="ghost" onClick={() => stop(d.key)}>
                      Cancel
                    </Button>
                  </div>
                </form>
              ) : (
                <p dir="auto">{d.decision}</p>
              )}
              <div>
                <p>
                  {/* A line that says nothing of who, written by hand, is nobody's in particular. */}
                  {!d.by || d.by === 'AI' || d.by === 'Claude'
                    ? d.by
                      ? 'AI'
                      : 'A person'
                    : calledIn({ kind: 'person', name: d.by }, me)}
                  {d.state &&
                    !STATES.some((s) => s.logged === d.decision) &&
                    `, ${stateName(d.state)}`}
                  {d.date && (
                    <>
                      {', '}
                      <time dateTime={d.date} data-hint={d.date}>
                        {ago(d.date, now) || d.date}
                      </time>
                    </>
                  )}
                </p>
                {!(d.key in rewording) && (
                  <>
                    {mine(d) && (
                      <IconButton
                        size="sm"
                        label="Edit the decision"
                        disabled={!editor.editable}
                        onClick={() => edit(d)}
                      >
                        <PencilLine size={14} aria-hidden="true" />
                      </IconButton>
                    )}
                    {canDelete(d) && (
                      <IconButton
                        size="sm"
                        label="Delete the decision"
                        disabled={!editor.editable}
                        onClick={() => remove(d)}
                      >
                        <Trash2 size={14} aria-hidden="true" />
                      </IconButton>
                    )}
                  </>
                )}
              </div>
            </li>
          ))}
        </ol>
      )}
      <ContextMenu
        at={chosen ? menu : null}
        label="Decision"
        commands={[]}
        onClose={() => setMenu(null)}
        focusCanvas={() => editor.focusCanvas()}
      >
        {chosen && mine(chosen) && (
          <Choice Icon={PencilLine} disabled={!editor.editable} run={() => edit(chosen)}>
            Edit
          </Choice>
        )}
        {chosen && (
          <Choice Icon={Trash2} disabled={!editor.editable} run={() => remove(chosen)}>
            Delete
          </Choice>
        )}
      </ContextMenu>
    </aside>
  );
}

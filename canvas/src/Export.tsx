// The dialog that makes files of the design, and the way back for what reviewers said in a copy.
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Dialog } from 'radix-ui';
import { Button, IconButton } from '@canvas/design';
import type { Editor, State } from './editor';
import { Elsewhere, useLacks } from './elsewhere';
import { curly } from './findings';
import { linksFrom, startOf } from './flows';
import {
  asked,
  cutIn,
  KINDS,
  notIncluded,
  notReached,
  remarks,
  waiting,
  type Choices,
} from './exports';
import { Pick } from './Fields';
import { useKeysBack } from './handBack';
import { ChevronRight, X } from './icons';
import { isAnimation } from './recorder';
import type { Exported, Studio } from './studio';

type Result =
  | { made: Exported; names: string[] }
  /** Why there is nothing, and whether it is a secret that the person can let go along. */
  | { wrong: string; secret?: boolean };

type Answer = ({ ok: true } & Exported) | { ok: false; message: string; secret?: boolean };

const AWAY = 'The canvas did not answer. Nothing was exported.';

/** The most time the studio gets to take the last changes, in milliseconds. */
const PATIENCE = 8000;

/** Wait until the studio has what the page has, but not for as long as it is away. */
function caughtUp(saved: () => Promise<void>): Promise<void> {
  let timer: ReturnType<typeof setTimeout>;
  const late = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error(AWAY)), PATIENCE);
  });
  return Promise.race([saved(), late]).finally(() => clearTimeout(timer));
}

const ready = (names: string[]) =>
  names.length === 1
    ? `${names[0]} is ready and downloads now.`
    : `${names.length} files are ready and download now, in one .zip.`;

function download(href: string) {
  const link = document.createElement('a');
  link.href = href;
  link.download = '';
  link.click();
}

/** The dialog around a form that makes files. */
export function ExportShell({
  title,
  open,
  onOpenChange,
  children,
}: {
  title: string;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  children: ReactNode;
}) {
  const { leave, back } = useKeysBack();
  return (
    <Dialog.Root open={open} onOpenChange={onOpenChange}>
      <Dialog.Portal>
        <Dialog.Overlay className="dc-dialog-overlay" />
        <Dialog.Content
          className="dc-dialog dz-export"
          aria-describedby={undefined}
          onOpenAutoFocus={(e) => {
            // On the chosen format, so the arrow keys go through them.
            e.preventDefault();
            leave();
            (e.currentTarget as HTMLElement).querySelector<HTMLElement>(':checked')?.focus();
          }}
          onCloseAutoFocus={back}
        >
          <header className="dc-dialog-header">
            <Dialog.Title className="dc-dialog-title">{title}</Dialog.Title>
            <Dialog.Close asChild>
              <IconButton label="Close" size="sm">
                <X size={16} aria-hidden="true" />
              </IconButton>
            </Dialog.Close>
          </header>
          {children}
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

/**
 * Making files, one time after another. `args` says what of, once the studio has every change. `make`
 * is for what the studio does not make alone, and `note` tells the person how it went when the dialog
 * is closed by then.
 */
export function useExport(
  studio: Studio,
  saved: () => Promise<void>,
  args: () => object,
  {
    make = (what) => studio.export(what),
    note,
  }: { make?: (what: object) => Promise<Answer>; note?: (words: string) => void } = {},
) {
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<Result | null>(null);
  const closed = useRef(false);
  useEffect(() => {
    closed.current = false;
    return () => {
      closed.current = true;
    };
  }, []);
  /** With `seen`, what the person was told of goes along, and nothing else. */
  const run = async (seen?: string) => {
    setBusy(true);
    setResult(null);
    const tell = (said: Result, words: string) => {
      if (!closed.current) setResult(said);
      else if (words) note?.(words);
    };
    try {
      // The studio exports its own copy, so it has to have what the page has.
      await caughtUp(saved);
      if (closed.current) return;
      const made = await make({
        ...args(),
        ...(seen ? { share_anyway: true, seen } : {}),
      });
      if (!made.ok) {
        return tell({ wrong: made.message, secret: made.secret }, made.message);
      }
      // What is for another canvas stays in the project.
      const stays = made.deck ?? made.doc ?? made.design;
      const files = stays ? [] : (made.files ?? []);
      const names = files.map(({ file }) => file.split('/').at(-1)!);
      tell(
        { made, names },
        [...(names.length > 0 ? [ready(names)] : []), ...remarks(made)].join(' '),
      );
      if (names.length > 0) download(studio.exported(names));
    } catch {
      tell({ wrong: AWAY }, AWAY);
    } finally {
      setBusy(false);
    }
  };
  return { busy, result, run, forget: () => setResult(null) };
}

/** The form: the formats, what else there is to choose, and what came of it. */
export function ExportForm<F extends string>({
  studio,
  making: { busy, result, run },
  kinds,
  format,
  onFormat,
  children,
  says,
  doing = 'Making the files.',
  progress,
  suggestions,
  stopped,
}: {
  studio: Studio;
  making: ReturnType<typeof useExport>;
  /** `cannot` is why there is none of a format now. */
  kinds: { format: F; name: string; says: string; cannot?: string }[];
  format: F;
  onFormat: (format: F) => void;
  children: ReactNode;
  /** What to say about files that stay in the project. */
  says: (made: Exported) => ReactNode;
  /** What to say meanwhile, and what to show of how far it is. */
  doing?: string;
  progress?: ReactNode;
  /** How many suggestions wait that the files do not have. */
  suggestions: number;
  /** Whether the canvas has stopped, so that nothing can be made. */
  stopped: boolean;
}) {
  const submit = useRef<HTMLButtonElement>(null);
  const start = (seen?: string) => {
    // What was pressed can go, or be off meanwhile. The keyboard waits on the button that stays.
    submit.current?.focus();
    void run(seen);
  };
  return (
    <form
      className="dz-export-form"
      aria-busy={busy}
      onSubmit={(e) => {
        e.preventDefault();
        if (!busy && !stopped) start();
      }}
    >
      <fieldset className="dz-export-kinds" disabled={busy}>
        <legend className="dc-sr-only">Format</legend>
        {kinds.map((kind) => (
          <label key={kind.format} className="dz-export-kind">
            <input
              type="radio"
              className="dc-radio"
              name="format"
              value={kind.format}
              checked={format === kind.format}
              disabled={!!kind.cannot}
              onChange={() => onFormat(kind.format)}
            />
            <span>
              <strong>{kind.name}</strong>
              <span>{kind.cannot ?? kind.says}</span>
            </span>
          </label>
        ))}
      </fieldset>
      <fieldset className="dz-export-options" disabled={busy}>
        <legend className="dc-sr-only">Options</legend>
        {children}
      </fieldset>
      {suggestions > 0 && <p className="dz-export-waiting">{notIncluded(suggestions)}</p>}
      {busy && progress}
      <div role="status" className="dz-export-said">
        {busy && <p>{doing}</p>}
        {stopped && !busy && (
          <p>The canvas has stopped, so nothing can be exported now. It can be once it is back.</p>
        )}
        {result && 'made' in result && (
          <>
            <p>{result.names.length === 0 ? says(result.made) : ready(result.names)}</p>
            <Remarks made={result.made} />
          </>
        )}
      </div>
      {result && 'wrong' in result && (
        <div role="alert" className="dz-errors dz-export-wrong">
          <p>{result.wrong}</p>
          {result.secret && (
            <Button size="sm" variant="secondary" onClick={() => start(result.wrong)}>
              Export it anyway
            </Button>
          )}
        </div>
      )}
      <footer>
        {result && 'made' in result && result.names.length > 0 && (
          <Button variant="secondary" onClick={() => download(studio.exported(result.names))}>
            Download again
          </Button>
        )}
        <Button
          ref={submit}
          type="submit"
          variant="primary"
          aria-disabled={busy || stopped || undefined}
        >
          Export
        </Button>
      </footer>
    </form>
  );
}

export function ExportDialog({
  editor,
  state,
  open,
  onOpenChange,
}: {
  editor: Editor;
  state: State;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  return (
    <ExportShell title="Export the design" open={open} onOpenChange={onOpenChange}>
      <Form editor={editor} state={state} />
    </ExportShell>
  );
}

function Form({ editor, state }: { editor: Editor; state: State }) {
  const { design, dark, recording } = state;
  const linked = design.flows.length > 0;
  const [choices, setChoices] = useState<Choices>({
    format: linked ? 'prototype' : 'review',
    picked: false,
    dark,
    scale: 2,
    comments: true,
    live: false,
    fps: 30,
  });
  useEffect(() => {
    editor.set({ measuring: true });
    return () => editor.set({ measuring: false });
  }, [editor]);
  const film = choices.format === 'mp4';
  // A video can be made only of what says how long it runs.
  const there = design.artboards.filter((a) => !film || isAnimation(a));
  const selected = state.selection.artboards.filter((id) => there.some((a) => a.id === id));
  const animated = design.artboards.some(isAnimation);
  const { studio, recorder } = editor;
  const making = useExport(
    studio,
    () => editor.saved(),
    () =>
      asked(
        { ...choices, start: first?.id },
        editor.getState().design,
        selected,
        editor.otherSamples(),
      ),
    {
      make: (what) => (film ? recorder.export(what) : studio.export(what)),
      // A recording goes on when the dialog is closed, and the person still hears how it went.
      note: (note) => editor.set({ note }),
    },
  );
  const lacks = useLacks();
  const kind = KINDS.find((k) => k.format === choices.format)!;
  const cut = cutIn(choices, design, selected, (id) => editor.belowEdge(id) > 0);
  // A prototype holds what can be got to from where it begins.
  const begins = design.artboards.filter(
    (a) => linksFrom(design.flows, design.artboards, a.id).length > 0,
  );
  const start = startOf(design.flows, design.artboards);
  const first =
    begins.find((a) => a.id === choices.start) ??
    begins.find((a) => a.id === start?.id) ??
    begins[0];
  const apart = choices.format === 'prototype' && first && notReached(design, first.id);
  const [name] = cut.map((id) => editor.artboard(id)!.name);
  const choose = (patch: Partial<Choices>) => {
    setChoices({ ...choices, ...patch });
    making.forget();
  };
  return (
    <ExportForm
      studio={studio}
      making={making}
      stopped={state.connection === 'offline'}
      kinds={KINDS.map((k) => ({
        ...k,
        cannot:
          k.format === 'prototype' && !linked
            ? 'Link the artboards first'
            : k.format === 'mp4' && !animated
              ? 'Give an artboard a length first'
              : lacks(k.format),
      }))}
      suggestions={waiting(choices, design, selected)}
      format={choices.format}
      onFormat={(format) => choose({ format })}
      says={({ deck }) => <Elsewhere kind="deck" path={deck!} />}
      doing={
        recording
          ? `Recording ${recording.artboard.name}${recording.of > 1 ? `, ${recording.nth} of ${recording.of}` : ''}. You can close this and go on working.`
          : undefined
      }
      progress={
        recording && (
          <div className="dz-export-film">
            <progress aria-label={`Recording ${recording.artboard.name}`} value={recording.done} />
            <Button size="sm" variant="secondary" onClick={recorder.stop}>
              Stop
            </Button>
          </div>
        )
      }
    >
      {!kind.whole && selected.length > 0 && selected.length < there.length && (
        <Check
          label={
            selected.length === 1
              ? 'Only the selected artboard'
              : `Only the ${selected.length} selected artboards`
          }
          on={choices.picked}
          set={(picked) => choose({ picked })}
        />
      )}
      {choices.format === 'prototype' && first && begins.length > 1 && (
        <Option
          label="Begins on"
          value={first.id}
          options={begins.map((a) => ({ value: a.id, label: a.name }))}
          onChange={(start) => choose({ start })}
        />
      )}
      {apart && <p className="dz-export-cut">{apart}</p>}
      {choices.format === 'review' && (
        <Check
          label="Let reviewers comment"
          on={choices.comments}
          set={(comments) => choose({ comments })}
        />
      )}
      {choices.format === 'deck' && (
        <Check
          label="Keep each slide up to date with the design, as one picture"
          on={choices.live}
          set={(live) => choose({ live })}
        />
      )}
      {!(choices.format === 'deck' && choices.live) && (
        <Check label="In dark" on={choices.dark} set={(dark) => choose({ dark })} />
      )}
      {cut.length > 0 && (
        <p className="dz-export-cut">
          {cut.length === 1
            ? `${name} goes on below its edge, and that part is left out. `
            : `${cut.length} artboards go on below their edge, and those parts are left out. `}
          <button
            type="button"
            className="dz-link"
            disabled={!editor.editable}
            onClick={() => void editor.fitHeight(cut)}
          >
            Fit height to content
          </button>
        </p>
      )}
      {film && (
        <Option
          label="Motion"
          value={choices.fps}
          options={[
            { value: 30, label: '30 pictures a second' },
            { value: 60, label: '60 pictures a second, smoother' },
          ]}
          onChange={(fps) => choose({ fps })}
        />
      )}
      {choices.format === 'png' && (
        <Sharpness scale={choices.scale} set={(scale) => choose({ scale })} as="As designed" />
      )}
    </ExportForm>
  );
}

/** How many pixels a picture has. */
export function Sharpness({
  scale,
  set,
  as,
}: {
  scale: number;
  set: (scale: number) => void;
  /** What one pixel for one is called. */
  as: string;
}) {
  return (
    <Option
      label="Size"
      value={scale}
      options={[
        { value: 1, label: as },
        { value: 2, label: 'Twice as sharp' },
        { value: 3, label: 'Three times as sharp' },
      ]}
      onChange={set}
    />
  );
}

/** One of a few, with its label before it. */
export const Option = <T extends string | number>(props: Parameters<typeof Pick<T>>[0]) => (
  <div className="dz-export-option">
    <span aria-hidden="true">{props.label}</span>
    <Pick {...props} />
  </div>
);

export function Check({
  label,
  on,
  set,
}: {
  label: string;
  on: boolean;
  set: (on: boolean) => void;
}) {
  return (
    <label className="dz-export-option dc-check">
      <input type="checkbox" checked={on} onChange={(e) => set(e.target.checked)} />
      {label}
    </label>
  );
}

/** How the renderer names the characters that it has no font for. */
const BOXES = 'No font here has these characters: ';

function Remarks({ made }: { made: Exported }) {
  const said = remarks(made);
  // Boxes in place of letters are for the person to know before the file goes to anyone.
  const [unwritten, missing] = [true, false].map((boxes) =>
    (made.missing ?? []).filter((words) => words.startsWith(BOXES) === boxes).map(curly),
  ) as [string[], string[]];
  return (
    <>
      {said.length > 0 && (
        <ul>
          {said.map((words) => (
            <li key={words}>{words}</li>
          ))}
        </ul>
      )}
      {unwritten.length > 0 && (
        <div role="alert" className="dz-errors dz-export-wrong">
          {`This computer has no font for some characters, so the file has boxes for them: ${unwritten.map((words) => words.slice(BOXES.length)).join(' ')}`}
        </div>
      )}
      {missing.length > 0 && (
        <details>
          <summary>
            <ChevronRight size={12} aria-hidden="true" />
            What may look different from the canvas
          </summary>
          <ul>
            {missing.map((words) => (
              <li key={words}>{words}</li>
            ))}
          </ul>
        </details>
      )}
    </>
  );
}

const counted = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

/** Why some comments are not attached yet, and what to do about that. */
function notYet(waits: number, on: { name: string; error: boolean }[]): string {
  const names = (error: boolean) =>
    new Intl.ListFormat('en').format(on.filter((a) => a.error === error).map((a) => a.name));
  const [asked, broken] = [names(false), names(true)];
  const many = on.filter((a) => !a.error).length > 1;
  const why = [
    asked && `${many ? 'suggestions are' : 'a suggestion is'} open on ${asked}`,
    broken && `the code of ${broken} has an error`,
  ].filter(Boolean);
  const first = [
    asked && `accept or reject ${many ? 'them' : 'it'}`,
    broken && 'correct the error',
  ].filter(Boolean);
  const then = `${first.join(' and ')}, then choose the file again.`;
  return `${counted(waits, 'comment is not attached to what it is', 'comments are not attached to what they are')} about yet, because ${why.join(' and ')}. ${then[0]!.toUpperCase()}${then.slice(1)}`;
}

/** Ask for the file a reviewer saved, and put what it says on the canvas. */
export function bringBack(editor: Editor) {
  const input = document.createElement('input');
  input.type = 'file';
  input.accept = '.json,application/json';
  input.addEventListener('change', () => {
    const file = input.files?.[0];
    if (file) void take(editor, file);
  });
  input.click();
}

async function take(editor: Editor, file: File) {
  const say = (note: string) => editor.set({ note });
  try {
    await caughtUp(() => editor.saved());
    const brought = await editor.studio.bringBack(await file.text());
    if (!brought.ok) return say(brought.message);
    const { comments, changed = 0, element_gone: gone = 0, in_resolved: closed = 0 } = brought;
    const { element_waits: waits = 0, waits_on: on = [], element_found: found = 0 } = brought;
    if (comments + changed + waits + found === 0)
      return say('Everything in this file is on the canvas already.');
    say(
      [
        comments > 0 && `${counted(comments, 'comment', 'comments')} came back.`,
        changed > 0 && `${counted(changed, 'comment says', 'comments say')} something new.`,
        closed > 0 &&
          `${counted(closed, 'is in a thread that is', 'are in threads that are')} resolved.`,
        gone > 0 &&
          `${counted(gone, 'is about something that is', 'are about things that are')} no longer there.`,
        found > 0 &&
          `${counted(found, 'comment is attached to what it is', 'comments are attached to what they are')} about again.`,
        waits > 0 && notYet(waits, on),
      ]
        .filter(Boolean)
        .join(' '),
    );
    if (!editor.talk.getState().listed) editor.talk.list();
  } catch {
    say('The canvas did not answer. No comments came back.');
  }
}

// What an empty canvas asks first: what it is for. Claude makes the first draft from that and from the files
// that go along. Beginning by hand stays beside it.
import { sendsWords } from './commands';
import { useId, useRef, useState } from 'react';
import { Button, IconButton, TextArea } from '@canvas/design';
import { FileText, Sparkles, X } from './icons';
import { chooseFiles, MOST_FILES } from './files';
import {
  LONGEST,
  along,
  askForDraft,
  briefs,
  canChange,
  takeBack,
  useAsked,
  type Empty,
  type ForClaude,
} from './first';

export function Brief({
  of,
  example,
  files: there = [],
  disabled,
  onAsked,
}: {
  of: Empty;
  /** What somebody could write, as an example in the field. */
  example: string;
  /** Files of the project that go along in any case. */
  files?: ForClaude[];
  disabled: boolean;
  /** Done once the request shows. */
  onAsked: () => Promise<void>;
}) {
  const [words, setWords] = useState(() => briefs.of(of.path));
  const [files, showFiles] = useState(() => briefs.filesOf(of.path));
  const [problem, setProblem] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const field = useRef<HTMLTextAreaElement>(null);
  const add = useRef<HTMLButtonElement>(null);
  const list = useRef<HTMLUListElement>(null);
  const why = useId();
  const write = (words: string) => {
    setWords(words);
    setProblem(null);
    briefs.keep(of.path, words);
  };
  /** They stay when this goes away for a moment, as the words do. */
  const setFiles = (files: ForClaude[]) => {
    showFiles(files);
    briefs.keepFiles(of.path, files);
  };
  const send = async () => {
    if (busy || disabled) return;
    if (!words.trim()) {
      setProblem('Say what it is for first. A sentence is enough.');
      return field.current!.focus();
    }
    setBusy(true);
    setProblem(null);
    try {
      // Claude finds the rest of those on the canvas by itself.
      const room = there.slice(0, MOST_FILES - files.length);
      await askForDraft(of, words, [...room, ...files]);
      briefs.sent(of.path);
      // Until the request is there, the same words could be sent again.
      await onAsked();
      setWords('');
      showFiles([]);
    } catch (e) {
      setProblem(e instanceof Error ? e.message : String(e));
    }
    setBusy(false);
  };
  const takeOut = (at: number) => {
    setFiles(files.filter((_, i) => i !== at));
    // The keys go to the one that takes its place, or to where another is chosen.
    requestAnimationFrame(() => {
      const left = [...(list.current?.querySelectorAll('button') ?? [])];
      (left[Math.min(at, left.length - 1)] ?? add.current)?.focus();
    });
  };
  return (
    <form
      className="dz-brief"
      onSubmit={(e) => {
        e.preventDefault();
        void send();
      }}
    >
      <TextArea
        ref={field}
        aria-label={`What this ${of.kind} is for`}
        aria-describedby={problem ? why : undefined}
        aria-invalid={problem && !words.trim() ? true : undefined}
        placeholder={`For example: ${example}`}
        rows={2}
        maxLength={LONGEST}
        dir="auto"
        disabled={disabled}
        readOnly={busy}
        value={words}
        onChange={(e) => write(e.target.value)}
        onKeyDown={(e) => {
          if (!sendsWords(e) || e.nativeEvent.isComposing) return;
          e.preventDefault();
          void send();
        }}
      />
      {files.length > 0 && (
        <ul ref={list} aria-label="Files for the AI">
          {files.map((file, i) => (
            <li key={`${i} ${file.name}`}>
              <FileText size={14} aria-hidden="true" />
              <span dir="auto">{file.name}</span>
              <IconButton
                label={`Take out ${file.name}`}
                size="sm"
                disabled={busy}
                onClick={() => takeOut(i)}
              >
                <X size={14} aria-hidden="true" />
              </IconButton>
            </li>
          ))}
        </ul>
      )}
      {problem && (
        <p id={why} role="alert">
          {problem}
        </p>
      )}
      <div>
        <Button
          ref={add}
          size="sm"
          disabled={busy || disabled}
          onClick={() =>
            chooseFiles((chosen) => {
              const [all, problem] = along(files, chosen);
              setFiles(all);
              setProblem(problem);
            })
          }
        >
          Add files
        </Button>
        <Button
          type="submit"
          size="sm"
          variant="primary"
          data-hint="Ask AI for a draft"
          data-hint-keys="Mod-Enter"
          disabled={busy || disabled}
        >
          <Sparkles size={14} aria-hidden="true" />
          {busy ? 'Asking AI…' : 'Ask AI for a draft'}
        </Button>
      </div>
    </form>
  );
}

/** What stands on the empty canvas while Claude has the brief. The card of the page says how that goes. */
function Asked({
  words,
  there,
  low,
  byHand,
  onChange,
  onClose,
}: {
  words: string;
  /** Claude has it beside other things, and may be done with it. */
  there: boolean;
  /** Files are on the canvas, which it leaves in view. */
  low: boolean;
  byHand: string;
  /** Takes it back. Left out while Claude is at it. */
  onChange?: (() => void) | undefined;
  onClose: () => void;
}) {
  return (
    <section
      className={`dz-start dz-asked ${low ? 'dz-start-files' : ''}`}
      data-scrolls
      aria-label="What the AI was asked for"
    >
      <h2>
        {there
          ? 'The AI has this request, and may be working on it. Its answer is where you talk with it.'
          : 'The first draft shows here as the AI makes it.'}
      </h2>
      {low && (
        <IconButton label="Close" size="sm" className="dz-start-close" onClick={onClose}>
          <X size={14} aria-hidden="true" />
        </IconButton>
      )}
      <blockquote dir="auto">{words}</blockquote>
      {onChange && (
        <Button size="sm" onClick={onChange}>
          {there ? 'Write another request' : 'Change the request'}
        </Button>
      )}
      <p>{byHand}</p>
    </section>
  );
}

/** What was asked for the first draft while the canvas is `empty`, and how to look at it again. With `low`
 * there are files on it. `onBack` shows the field again, which may have been closed. */
export function useFirstDraft(
  of: Empty,
  empty: boolean,
  byHand: string,
  onBack: () => void,
  low = false,
) {
  const [closed, setClosed] = useState<string | null>(null);
  const [asked, look] = useAsked(of, empty);
  const change = async () => {
    const back = await takeBack(asked!).catch(() => false);
    if (back) {
      briefs.again(of, asked!);
      onBack();
    }
    void look();
  };
  return {
    look,
    // One that was closed is still there, so there is no second field for it.
    asked:
      asked &&
      (low && closed === asked.id ? (
        <></>
      ) : (
        <Asked
          words={asked.text}
          there={asked.state === 'seen' && !!asked.there}
          low={low}
          byHand={byHand}
          onChange={canChange(asked) ? () => void change() : undefined}
          onClose={() => setClosed(asked.id)}
        />
      )),
  };
}

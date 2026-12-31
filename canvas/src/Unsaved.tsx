// The page has every change, and the engine too, but the file on disk cannot be written: it has both sides
// of a git merge in it, say. "Saved" would be untrue then, so the page says so and offers a way out.
import { useCallback, useEffect, useRef, useState } from 'react';
import { Button, ConnectionNotice } from '@canvas/design';
import { askToRepair, reasonOf, saveOver, unsavedOf, type Listed, type Unsaved } from './home';
import { Sparkles } from './icons';

/** Long enough for the engine to have tried, which it does half a second after the last change. */
const TRIED = [1000, 3000];
const WHILE_WRONG = 3000;
const OTHERWISE = 10_000;

/**
 * Why changes are not saved, or null. It is asked after `changes` is another one, and now and then,
 * while `on`. The second part asks now.
 */
export function useUnsaved(
  kind: Listed['kind'],
  path: string,
  changes: unknown,
  on: boolean,
): [Unsaved | null, () => Promise<void>] {
  const [unsaved, setUnsaved] = useState<Unsaved | null>(null);
  const turn = useRef(0);
  const look = useCallback(async () => {
    const mine = ++turn.current;
    // A canvas that does not answer says so itself.
    const now = await unsavedOf(kind, path).catch(() => undefined);
    if (now === undefined || mine !== turn.current) return;
    setUnsaved((was) => (JSON.stringify(was) === JSON.stringify(now) ? was : now));
  }, [kind, path]);

  useEffect(() => {
    if (!on) return;
    const timers = TRIED.map((wait) => setTimeout(() => void look(), wait));
    return () => timers.forEach(clearTimeout);
  }, [changes, on, look]);

  const wrong = !!unsaved;
  useEffect(() => {
    if (!on) return;
    const seen = () => {
      if (document.visibilityState === 'visible') void look();
    };
    const timer = setInterval(seen, wrong ? WHILE_WRONG : OTHERWISE);
    document.addEventListener('visibilitychange', seen);
    return () => {
      clearInterval(timer);
      document.removeEventListener('visibilitychange', seen);
    };
  }, [on, wrong, look]);
  // While the canvas is away, what was not saved is still only here.
  return [unsaved, look];
}

export function UnsavedNotice({
  kind,
  path,
  unsaved,
  away,
  look,
  say,
}: {
  kind: Listed['kind'];
  path: string;
  unsaved: Unsaved;
  /** The canvas has stopped, so nothing can be done from here. */
  away: boolean;
  look: () => Promise<void>;
  /** Says what came of it, in the canvas's own notes. */
  say: (note: string) => void;
}) {
  const [busy, setBusy] = useState(false);
  const run = async (work: () => Promise<string | null>) => {
    setBusy(true);
    const note = await work().catch((why: unknown) =>
      reasonOf(why, 'That did not work, because the canvas is not answering. Try again.'),
    );
    if (note) say(note);
    await look();
    setBusy(false);
  };
  const over = async () => {
    const { kept } = await saveOver(kind, path);
    return kept ? `Saved. The damaged file is kept as ${kept}.` : 'Saved.';
  };
  const repair = async () => {
    await askToRepair(path);
    return null;
  };
  return (
    <ConnectionNotice tone="offline">
      <span className="dz-unsaved">
        <span>
          <strong>Your changes are not being saved.</strong> {unsaved.why}{' '}
          {away
            ? 'The canvas has stopped too. Keep this page open, and start it again.'
            : unsaved.asked
              ? 'Waiting for the AI to repair it. Your changes are saved after that, so keep this page open.'
              : 'Keep this page open until that is put right.'}
        </span>
        {!away && (unsaved.over || unsaved.repair) && (
          <span className="dz-unsaved-ways">
            {unsaved.repair && !unsaved.asked && (
              <Button size="sm" disabled={busy} onClick={() => void run(repair)}>
                <Sparkles size={14} aria-hidden="true" className="dz-ask" />
                Ask AI to repair it
              </Button>
            )}
            {unsaved.over && (
              <Button size="sm" disabled={busy} onClick={() => void run(over)}>
                {unsaved.repair ? `Save this ${kind} over it` : `Save this ${kind} again`}
              </Button>
            )}
          </span>
        )}
      </span>
    </ConnectionNotice>
  );
}

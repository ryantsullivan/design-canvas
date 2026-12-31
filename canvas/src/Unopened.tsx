// What a link shows when its design or board did not open: that it is not here, or what is wrong with
// it and how to have it repaired.
import { useCallback, useEffect, useRef, useState } from 'react';
import { Button, useAllFiles } from '@canvas/design';
import { askToRepair, reasonOf, standingOf, type Listed, type Standing } from './home';
import { Sparkles, TriangleAlert, Unlink as Icon } from './icons';
import { GONE } from './studio';

const AGAIN = 2000;

/** What a link says that names neither a design nor a board. */
export const NOWHERE = {
  title: 'This link does not lead to a design or a board',
  why: 'A part of it may be missing. Look for what you need in all files.',
};

/** What a link shows when nothing is there, with the way to what is. */
export function NotHere({ title, why }: { title: string; why: string }) {
  const allFiles = useAllFiles();
  useEffect(() => {
    document.title = title;
  }, [title]);
  return (
    <main className="dz-unopened" data-card>
      <Icon size={20} aria-hidden="true" className="dz-unopened-icon" />
      <h1>{title}</h1>
      <p>{why}</p>
      <div className="dz-unopened-ways">
        <Button variant="primary" onClick={() => location.assign(allFiles)}>
          All files
        </Button>
      </div>
    </main>
  );
}

export function Unopened({
  kind,
  path,
  onOpen,
}: {
  kind: Listed['kind'];
  path: string;
  /** Try to open it once more. */
  onOpen: () => void;
}) {
  const [is, setIs] = useState<Standing | null>(null);
  const [away, setAway] = useState<string | null>(null);
  const [failed, setFailed] = useState<string | null>(null);
  const allFiles = useAllFiles();
  const open = useRef(onOpen);
  open.current = onOpen;

  const look = useCallback(async () => {
    try {
      const now = await standingOf(kind, path);
      setIs(now);
      setAway(null);
      return now;
    } catch (why) {
      const stopped = `The canvas has stopped. Your ${kind} stays here, and this page goes on once it is back.`;
      setAway(reasonOf(why, stopped));
      return null;
    }
  }, [kind, path]);

  useEffect(() => {
    let closed = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const again = async () => {
      const now = document.visibilityState === 'visible' ? await look() : null;
      if (closed) return;
      timer = setTimeout(() => (now?.state === 'open' ? open.current() : void again()), AGAIN);
    };
    void again();
    return () => {
      closed = true;
      clearTimeout(timer);
    };
  }, [look]);

  const broken = is?.state === 'broken';
  useEffect(() => {
    if (broken) document.title = `This ${kind} cannot be opened`;
  }, [broken, kind]);

  if (is?.state === 'missing') return <NotHere {...GONE[kind]} />;
  const stopped = away && <p>{away}</p>;
  if (is?.state !== 'broken')
    return (
      <main className="dz-unopened" aria-busy={!away}>
        <div role="status">{stopped || <p>Opening the {kind}.</p>}</div>
      </main>
    );

  const ask = async () => {
    setFailed(null);
    try {
      await askToRepair(path);
      await look();
    } catch (why) {
      setFailed(
        reasonOf(why, 'The AI was not asked, because the canvas is not answering. Try again.'),
      );
    }
  };
  return (
    <main className="dz-unopened" data-card>
      <TriangleAlert size={20} aria-hidden="true" className="dz-unopened-icon" />
      <h1>This {kind} cannot be opened</h1>
      <p>
        {is.why} Nothing was deleted: all its files are still in <span dir="auto">{path}</span>.
      </p>
      <div role="status">
        {is.repair && (
          <p>
            {is.asked
              ? `Waiting for the AI. The ${kind} opens here as soon as it is repaired. If nothing happens, send Claude Code any message, and it reads this first.`
              : `The AI can repair it, and it opens here as soon as that is done.`}
          </p>
        )}
        {stopped}
      </div>
      <div className="dz-unopened-ways">
        {is.repair && (
          <Button onClick={() => void ask()}>
            <Sparkles size={16} aria-hidden="true" className="dz-ask" />
            {is.asked ? 'Ask again' : 'Ask AI to repair it'}
          </Button>
        )}
        <Button onClick={() => location.assign(allFiles)}>All files</Button>
      </div>
      <p role="alert" className="dz-unopened-failed">
        {failed}
      </p>
    </main>
  );
}

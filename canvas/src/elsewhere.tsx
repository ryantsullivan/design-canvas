// The other kinds of file in the project, which open in the canvases of other plugins.
import { useEffect, useState } from 'react';

interface Listing {
  files: { kind: string; path: string; href?: string }[];
  kinds: { kind: string; canvas: string; state: string }[];
}

/** Every file of the project and the canvases that are here, or null where no engine lists them. */
async function listing(): Promise<Listing | null> {
  try {
    const response = await fetch('/api/home/files');
    return response.ok ? ((await response.json()) as Listing) : null;
  } catch {
    return null;
  }
}

/** Says why a deck cannot be opened in this project: its plugin is not here. A doc is Markdown, which
 * opens anywhere. */
export function useLacks(): (kind: string) => string | undefined {
  const [kinds, setKinds] = useState<Listing['kinds']>([]);
  useEffect(() => {
    let again: ReturnType<typeof setTimeout> | undefined;
    let closed = false;
    const ask = async () => {
      const all = await listing();
      if (closed) return;
      if (all) setKinds(all.kinds);
      // The engine is away, and may come back while this is open.
      else again = setTimeout(() => void ask(), 2000);
    };
    void ask();
    return () => {
      closed = true;
      clearTimeout(again);
    };
  }, []);
  return (kind) => {
    const stopped = kinds.find(
      (k) => k.kind === 'deck' && kind === 'deck' && k.state === 'stopped',
    );
    return stopped && `Needs the ${stopped.canvas} plugin`;
  };
}

/** Where a file of another kind is that was just made, with the way to it. */
export function Elsewhere({ kind, path }: { kind: 'doc' | 'deck'; path: string }) {
  const [href, setHref] = useState<string>();
  useEffect(() => {
    let closed = false;
    void listing().then((all) => {
      const file = all?.files.find((f) => f.kind === kind && f.path === path);
      if (!closed) setHref(file?.href);
    });
    return () => {
      closed = true;
    };
  }, [kind, path]);
  return (
    <>
      The {kind} is in {path}.{' '}
      {href ? <a href={href}>Open it</a> : kind === 'doc' && 'Any text editor opens it.'}
    </>
  );
}

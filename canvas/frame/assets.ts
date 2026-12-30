// The design's own files in an artboard. The frame can ask nothing of the network, so what an artboard
// writes as `assets/team.jpg` is asked for from the page and shown once it comes, from a blob.

import { createElement, useSyncExternalStore, type FunctionComponent } from 'react';

/** Files by the name the artboard has for them: where each shows from, or null when there is none. */
const files = new Map<string, { version: number; from: string | null }>();
/** The files asked for since the artboard was last loaded. */
const asked = new Set<string>();
let ask: (src: string, has: number) => void = () => {};

export const askWith = (fn: typeof ask) => {
  ask = fn;
};

/** With each new version of the artboard, a file may have come or changed, so it is asked for again. */
export const askAgain = () => asked.clear();

/** Whether a file that shows has yet to come. */
export const awaited = () => [...asked].some((src) => !files.has(src));

/** How long until a file that is not there is asked for again, since it may be on its way. */
const TRIES = [1000, 2000, 4000, 8000, 16000];
const tries = new Map<string, number>();

/** Counts what has come, for the tags that show it. */
let come = 0;
const count = () => come;
const showing = new Set<() => void>();
const watch = (changed: () => void) => {
  showing.add(changed);
  return () => void showing.delete(changed);
};
/** The files that styles name. Those are put in as an element is made, not as it is drawn. */
const inStyles = new Set<string>();

/** A file has come. Says whether the artboard has to be drawn again to show it. */
export function keep(src: string, file: Blob | null, version: number): boolean {
  const old = files.get(src)?.from;
  if (old) URL.revokeObjectURL(old);
  files.set(src, file ? { version, from: URL.createObjectURL(file) } : { version: -1, from: null });
  if (file) tries.delete(src);
  else {
    const n = tries.get(src) ?? 0;
    tries.set(src, n + 1);
    if (n < TRIES.length) setTimeout(() => ask(src, -1), TRIES[n]);
  }
  // Still not there: nothing looks different.
  if (!file && !old) return false;
  come++;
  for (const changed of [...showing]) changed();
  return inStyles.has(src);
}

/** Not an address with a scheme, a host, a root or a place in the page. */
const isFile = (src: string) => src !== '' && !/^(?:[a-z][a-z\d+.-]*:|\/|#)/i.test(src);

/** Where `src` shows from: itself unless it names a file, and nothing until the file has come. */
function shownFrom(src: string): string | undefined {
  if (!isFile(src)) return src;
  const file = files.get(src);
  if (!asked.has(src)) {
    asked.add(src);
    ask(src, file?.version ?? -1);
  }
  return file?.from ?? undefined;
}

const inStyle = (value: string) =>
  value.replace(/url\(\s*(['"]?)(.*?)\1\s*\)/g, (whole, _quote, src: string) => {
    if (!isFile(src)) return whole;
    inStyles.add(src);
    const from = shownFrom(src);
    return from ? `url("${from}")` : 'none';
  });

const inSet = (value: string) =>
  value
    // A comma ends a candidate after a space or its size; elsewhere it is part of the address.
    .split(/,\s+|(?<=\s[\d.]+[wxh]),/)
    .flatMap((part) => {
      const [src = '', size] = part.trim().split(/\s+/);
      const from = shownFrom(src);
      return from ? [size ? `${from} ${size}` : from] : [];
    })
    .join(', ') || undefined;

type Props = Record<string, unknown>;

/** The tags that are there to show a file, and the props that name it. */
const SHOWS: Record<string, string[]> = {
  audio: ['src'],
  embed: ['src'],
  image: ['href', 'xlinkHref'],
  img: ['src'],
  input: ['src'],
  source: ['src'],
  track: ['src'],
  use: ['href', 'xlinkHref'],
  video: ['src', 'poster'],
};

/**
 * What stands in for each of those tags: a component that puts the files in as it draws, and draws
 * again when one comes. So a picture also shows in an element that is made once and kept.
 */
const STANDS_IN = new Map(
  Object.entries(SHOWS).map(([tag, names]) => {
    const Shows = (props: Props) => {
      useSyncExternalStore(watch, count, count);
      const next = { ...props };
      for (const name of names) {
        const value = props[name];
        if (typeof value === 'string') next[name] = shownFrom(value);
      }
      if (typeof props.srcSet === 'string') next.srcSet = inSet(props.srcSet);
      return createElement(tag, next);
    };
    Shows.displayName = tag;
    return [tag, Shows as FunctionComponent<Props>];
  }),
);

/** The type to make in place of a tag. It goes by the tag alone, so an element never changes type. */
export const typeOf = (type: unknown): unknown =>
  (typeof type === 'string' && STANDS_IN.get(type)) || type;

/** The props of a plain tag with the files its style names in place. */
export function withFiles(type: unknown, props: unknown): unknown {
  if (typeof type !== 'string' || !props || typeof props !== 'object') return props;
  const { style } = props as Props;
  if (!style || typeof style !== 'object') return props;
  const urls = Object.entries(style).filter(
    (entry): entry is [string, string] => typeof entry[1] === 'string' && entry[1].includes('url('),
  );
  if (urls.length === 0) return props;
  const filled = Object.fromEntries(urls.map(([name, value]) => [name, inStyle(value)]));
  return { ...props, style: { ...style, ...filled } };
}

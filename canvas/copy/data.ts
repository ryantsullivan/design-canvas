// What an export holds, as `crates/design-canvas/src/export/copy.rs` writes it into the page.
import type { Artboard } from '../src/design';
import { flowOf, type Flow } from '../src/flows';
import type { SourceElement } from '../src/studio';
import type { Declared } from '../src/tweaks';

export interface Copy {
  version: 1;
  /** What the page does: play the artboards along their links, or show the one there is. */
  shows: 'prototype' | 'page';
  title: string;
  /** The artboard it opens on. */
  start: string;
  theme: 'light' | 'dark';
  kit: { id: string; module: string; css: string };
  artboards: Artboard[];
  flows: Flow[];
  drawn: Record<
    string,
    { code: string; tweaks: Declared[]; chosen: Record<string, unknown> | null; sample?: string }
  >;
  /** The files the artboards show, in base64, by their name in the design's folder. */
  files: Record<string, { type: string; data: string }>;
  /** The code of the libraries the artboards import, by the names they have for them. */
  libraries: Record<string, string>;
  /** The page an artboard's frame has. */
  frame: string;
}

/** What a copy for a reviewer holds beside that. */
export interface ReviewCopy extends Omit<Copy, 'shows' | 'drawn'> {
  shows: 'review';
  /** Tells one export from the next. */
  id: string;
  /** The name of its file, without the ending. */
  name: string;
  /** What the reviewer can do beside looking. */
  access: 'view' | 'comment';
  drawn: Record<
    string,
    Copy['drawn'][string] & {
      elements: SourceElement[];
      /** The code it was compiled from, which comments bring back to say what their elements were. */
      source: string;
    }
  >;
}

export function readCopy<T extends Copy | ReviewCopy = Copy>(): T {
  const copy = JSON.parse(document.getElementById('design')!.textContent) as T;
  return { ...copy, flows: copy.flows.flatMap((f) => flowOf(f.id, f) ?? []) };
}

/** The libraries as a frame takes them. */
export const librariesOf = (copy: Pick<Copy, 'libraries'>): Record<string, Blob> =>
  Object.fromEntries(
    Object.entries(copy.libraries).map(([name, code]) => [name, new Blob([code])]),
  );

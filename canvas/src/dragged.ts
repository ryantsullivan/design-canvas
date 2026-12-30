// Where things are during a drag. It changes with every move of the pointer, so only what shows it listens.
import { useSyncExternalStore } from 'react';
import type { Box } from './protocol';
import type { Editor } from './editor';

/** What the drag changes of elements by their key, in what they are in, or of artboards by their id. */
export type Places = Record<string, Partial<Box>>;

export class Dragged {
  private now: Places = {};
  private readonly heard = new Set<() => void>();
  subscribe = (fn: () => void) => {
    this.heard.add(fn);
    return () => void this.heard.delete(fn);
  };
  get = () => this.now;
  set(now: Places) {
    if (Object.keys(now).length + Object.keys(this.now).length === 0) return;
    this.now = now;
    for (const fn of this.heard) fn();
  }
}

export const useDragged = ({ dragged }: Editor): Places =>
  useSyncExternalStore(dragged.subscribe, dragged.get);

import * as kit from '@kit';
import { Fragment, jsx as plainJsx, jsxs as plainJsxs, type JSX } from 'react/jsx-runtime';

// Puts a data-dc-id on every element of an example, as the canvas's compiler does, and keeps the list
// so a test can ask which ones reached the page.
const names = new Map<unknown, string>(Object.entries(kit).map(([name, part]) => [part, name]));

declare global {
  interface Window {
    elementIds: Set<string>;
  }
}
window.elementIds = new Set();
let count = 0;

type Make = (type: never, props: Record<string, unknown>, key?: string) => JSX.Element;

const withId =
  (make: typeof plainJsx): Make =>
  (type, props, key) => {
    const name = names.get(type) ?? (typeof type === 'string' ? type : undefined);
    if (!name) return make(type, props as never, key);
    window.elementIds.add(name);
    return make(type, { 'data-dc-id': `${name}-${++count}`, ...props } as never, key);
  };
export const jsx = withId(plainJsx);
export const jsxs = withId(plainJsxs);
export const jsxDEV = (type: never, props: Record<string, unknown>, key?: string, many?: boolean) =>
  (many ? jsxs : jsx)(type, props, key);
export { Fragment };
export type { JSX };

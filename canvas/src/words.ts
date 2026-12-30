// The words of an element that a person can type over: which of its texts, and which of its settings.
import { dataIn } from './data.ts';
import type { Data, KitInfo, SourceElement } from './studio';

/** Whether an element shows words of its own: written in it, alone or beside an icon and other elements, or
 * in a list of the same file. */
export const holdsWords = (e: SourceElement): boolean =>
  e.text || e.texts.some((t) => t.trim()) || !!e.data?.some((d) => d.part !== undefined);

/** The settings of an element that are written out as words, such as the label of a figure. */
export function wordSettings(
  e: SourceElement,
  kit: KitInfo | null,
  valueOf: (name: string) => Data | undefined,
): Record<string, string> {
  const known = kit?.components[e.name.split('.')[0]!]?.props ?? {};
  return Object.fromEntries(
    [...new Set([...Object.keys(known), ...Object.keys(e.props)])].flatMap((name) => {
      // What is not set can show words of its own, such as "Choose a date".
      const value = e.props[name] ? valueOf(name) : known[name]?.default;
      const schema = known[name];
      // A number is one of the words only where it is what the component is for. A height is not.
      const counts = schema?.required || /^(value|defaultValue)$/.test(name);
      if (typeof value === 'number' ? !counts : typeof value !== 'string' || !value.trim())
        return [];
      const typed = schema
        ? !schema.options && schema.type !== 'icon'
        : /^(label|placeholder|title|value)$/.test(name);
      return typed ? [[name, String(value)]] : [];
    }),
  );
}

/** What the pieces of code in one copy of an element show, as far as it is written in the file. */
export function wordParts(e: SourceElement, copy: number, copies: number): Record<number, string> {
  return Object.fromEntries(
    (e.data ?? []).flatMap((d) => {
      const value = d.part === undefined ? null : dataIn(d, copy, copies);
      return value === null || value === undefined ? [] : [[d.part, String(value)]];
    }),
  );
}

/** New words for one of several texts, which keeps the spaces that part it from what is beside it. */
export function besides(was: string, text: string): string {
  const [before] = /^\s*/.exec(was)!;
  const [after] = /\s*$/.exec(was)!;
  return `${before}${text}${after}`;
}

/** Data that code shows as words: which piece of code, in which copy, and what it was. */
export interface Part {
  at: number;
  copy: number;
  was: string | number;
  /** How many values there were. */
  of: number;
  /** The set of sample data that it is in. */
  sample?: string | undefined;
}

/** Which of the values it is now, as `lineIn` says it of lines. */
export function partIn(values: Data[], { copy, was, of }: Part, wrote?: string | number): number {
  const said = wrote ?? was;
  if (values[copy] === said) return copy;
  const moved = values.indexOf(said);
  return moved >= 0 || values.length !== of ? moved : copy;
}

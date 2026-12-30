// Words of an element that have a look of their own, such as one bold word. They stand in elements inside it,
// which a person does not think of as things: what is set for the whole counts for them too.
import { inherits } from './lengths';
import type { SourceElement, StyleValues, Written } from './studio';

export const PIECE = /^(span|b|strong|i|em|u|s|small|mark)$/;
/** What a piece can have for itself. */
const LOOKS = ['fontWeight', 'fontStyle', 'textDecoration', 'color'];
/** What a tag gives its words without a style. */
const BY_TAG: Record<string, [string, string]> = {
  b: ['fontWeight', '700'],
  strong: ['fontWeight', '700'],
  i: ['fontStyle', 'italic'],
  em: ['fontStyle', 'italic'],
  u: ['textDecoration', 'underline'],
};

/** The pieces in an element, and those in them. */
export function piecesOf(e: SourceElement, elements: SourceElement[]): SourceElement[] {
  if (e.whole === undefined) return [];
  const inside = elements.filter((p) => p.parent === e.id && p.direct && PIECE.test(p.name));
  return inside.flatMap((p) => [p, ...piecesOf({ ...p, whole: p.whole ?? '' }, elements)]);
}

/** What a piece says of a look, or nothing when it is as the words around it. */
export const saysOf = (p: SourceElement, name: string): Written | undefined => {
  const written = p.style[name];
  if (written) return inherits(written) ? undefined : written;
  const [of, value] = BY_TAG[p.name] ?? [];
  return of === name && value !== undefined ? { value } : undefined;
};

/** Whether some words of an element differ from the rest of it in a look. */
export const hasOther = (e: SourceElement, elements: SourceElement[], name: string): boolean =>
  LOOKS.includes(name) &&
  piecesOf(e, elements).some((p) => {
    const says = saysOf(p, name);
    return !!says && JSON.stringify(says) !== JSON.stringify(e.style[name]);
  });

/** What has to change in the pieces so that a style of the whole counts for all of its words. */
export function evened(
  e: SourceElement,
  elements: SourceElement[],
  style: StyleValues,
): { op: 'setStyle'; id: string; style: StyleValues }[] {
  const names = Object.keys(style).filter((name) => LOOKS.includes(name));
  if (names.length === 0) return [];
  return piecesOf(e, elements).flatMap((p) => {
    const all = names.flatMap((name): [string, string | null][] => {
      const says = saysOf(p, name);
      // One that code works out stays as it is.
      if (!says || 'code' in says) return [];
      return [[name, BY_TAG[p.name]?.[0] === name ? 'inherit' : null]];
    });
    return all.length > 0 ? [{ op: 'setStyle', id: p.id, style: Object.fromEntries(all) }] : [];
  });
}

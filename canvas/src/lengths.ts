// Text sizes and spaces, which a component of the kit takes as a setting of its own and anything else as a
// style. The kit's own go where the component has them, and any other number is written as a style over it.
import type { Written } from './studio';
import { pixelsOf } from './inUse';
import { shared, type Shared } from './Fields';
import type { KitInfo, Op, SourceElement, StyleValues } from './studio';
import { spacesOf, tokensOf, type Token } from './tokens';

export type LengthStyle = 'fontSize' | 'gap' | 'padding' | 'paddingInline' | 'paddingBlock';

/** What a component calls its setting for each, and the group of the kit that it takes one of. */
const SETTING: Record<LengthStyle, { name: string; group: 'size' | 'space' }> = {
  fontSize: { name: 'size', group: 'size' },
  gap: { name: 'gap', group: 'space' },
  padding: { name: 'padding', group: 'space' },
  paddingInline: { name: 'paddingX', group: 'space' },
  paddingBlock: { name: 'paddingY', group: 'space' },
};

export const styleOfSetting = (name: string) =>
  (Object.keys(SETTING) as LengthStyle[]).find((style) => SETTING[style].name === name);

export function lengthTokens(kit: KitInfo | null, style: LengthStyle): Token[] {
  if (SETTING[style].group === 'space') return spacesOf(kit);
  const px = (t: Token) => pixelsOf(t.shows) ?? 0;
  // Of two that are as large, a number typed for a paragraph is not the one for headings.
  const late = (t: Token) => Number(/^h\d$/.test(t.name));
  return tokensOf(kit, 'size').sort((a, b) => px(a) - px(b) || late(a) - late(b));
}

/** The setting that a component has for it, when all it takes are values of the kit. */
export function settingFor(kit: KitInfo | null, name: string, style: LengthStyle) {
  const setting = SETTING[style];
  const schema = kit?.components[name.split('.')[0]!]?.props?.[setting.name];
  if (schema?.token !== setting.group || !schema.options) return null;
  const tokens = lengthTokens(kit, style);
  const all = schema.options.every((o) => tokens.some((t) => t.name === String(o)));
  return all ? { name: setting.name, options: schema.options } : null;
}

/** Whether a style only takes what is around the element, as a group in the flow does. What that comes to is
 * what people want to see. */
export const inherits = (written: Written | undefined): boolean =>
  !!written && 'value' in written && written.value === 'inherit';

/** What is written for it: the style, which counts over the setting, or the setting as the kit's value. */
export function lengthWritten(
  kit: KitInfo | null,
  elements: SourceElement[],
  style: LengthStyle,
): Shared {
  const tokens = lengthTokens(kit, style);
  const of = (e: SourceElement): Written | undefined => {
    const written = e.style[style];
    if (inherits(written)) return undefined;
    if (written) {
      const px = 'value' in written && typeof written.value === 'string' && pixelsOf(written.value);
      return typeof px === 'number' ? { value: px } : written;
    }
    const setting = settingFor(kit, e.name, style);
    const own = setting && e.props[setting.name];
    if (!own || !('value' in own)) return own ?? undefined;
    const token = tokens.find((t) => t.name === String(own.value));
    return token ? { value: token.value } : own;
  };
  return shared(elements.map(of));
}

const AXES = [
  ['paddingInline', ['paddingLeft', 'paddingRight', 'paddingInlineStart', 'paddingInlineEnd']],
  ['paddingBlock', ['paddingTop', 'paddingBottom', 'paddingBlockStart', 'paddingBlockEnd']],
] as const;

/** Whether code works out the padding on two of the sides, such as from a tweak. */
const coded = (e: SourceElement, side: LengthStyle, parts: readonly string[]) =>
  [e.props[SETTING[side].name], ...[side, ...parts].map((name) => e.style[name])].some(
    (v) => v && 'code' in v,
  );

/** The styles a length is written as. A padding leaves out the sides that code works out. */
export function writtenAs(e: SourceElement, style: LengthStyle): LengthStyle[] {
  if (style !== 'padding') return [style];
  const free = AXES.filter(([side, parts]) => !coded(e, side, parts)).map(([side]) => side);
  return free.length === AXES.length ? [style] : free;
}

/** The changes that give an element another one: a value of the kit, a number, or null for none. */
export function lengthOps(
  kit: KitInfo | null,
  e: SourceElement,
  style: LengthStyle,
  to: string | number | null,
): Op[] {
  const setting = settingFor(kit, e.name, style);
  const token = lengthTokens(kit, style).find((t) => t.value === to);
  const own = setting && token && setting.options.find((o) => String(o) === token.name);
  // A padding that is written as a style counts over every setting for padding, and so does what follows it.
  const over = (style === 'paddingInline' || style === 'paddingBlock') && !!e.style.padding;
  const plain = token?.value === '0' ? 0 : to;
  const asSetting = own !== undefined && own !== null && !over;
  const ops: Op[] = [];
  if (setting && (asSetting || e.props[setting.name]))
    ops.push({ op: 'setProp', id: e.id, name: setting.name, value: asSetting ? own : null });
  const styles: StyleValues = {};
  if (e.style[style]) styles[style] = null;
  if (!asSetting && plain !== null) for (const name of writtenAs(e, style)) styles[name] = plain;
  if (style === 'padding' && to !== null)
    // It is for all four sides. One that code works out stays with the code.
    for (const [side, parts] of AXES) {
      if (coded(e, side, parts)) continue;
      const { name } = SETTING[side];
      if (setting && e.props[name]) ops.push({ op: 'setProp', id: e.id, name, value: null });
      for (const part of [side, ...parts]) if (e.style[part]) styles[part] ??= null;
    }
  if (Object.keys(styles).length > 0) ops.push({ op: 'setStyle', id: e.id, style: styles });
  return ops;
}

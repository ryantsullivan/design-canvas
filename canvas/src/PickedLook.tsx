// How the picked elements look: what is written on them, what comes out by itself, and the fields for text
// size, color and fill, which the properties panel and the bar over a selection share.
import type { Editor, State } from './editor';
import { tokenAt } from './Another';
import { shared, inCode, heard, plain, saidOf, TokenField, TokenMenu, type Shared } from './Fields';
import { Baseline, ChevronDown } from './icons';
import { colourInUse, fillInUse, lengthInUse, pixelsOf, type InUse } from './inUse';
import { inherits, lengthTokens, lengthWritten, writtenAs, type LengthStyle } from './lengths';
import { idOf } from './protocol';
import { hasOther } from './wordPieces';
import { holdsWords as ownWords } from './words';
import { swatchRows, tokensOf, type Token } from './tokens';

/** What is picked, or nothing when no element is. */
export function lookOf(editor: Editor, state: State) {
  const picked = editor.picked();
  if (!picked || picked.elements.length === 0) return null;
  const { artboard, elements, nodes } = picked;
  const inspected = nodes.flatMap(
    (n) => state.layouts[artboard]?.inspected.find((i) => i.key === n.key) ?? [],
  );
  const all = state.drawn[artboard]?.elements ?? [];
  const style = (...names: string[]): Shared => {
    if (elements.some((e) => names.some((n) => hasOther(e, all, n)))) return 'mixed';
    return shared(
      elements.map((e) => {
        const written = names.map((n) => e.style[n]).find((v) => v !== undefined);
        return inherits(written) ? undefined : written;
      }),
    );
  };
  /** Whether what comes out in the browser is not the same for all of them. */
  const differs = (name: string) => new Set(inspected.map((i) => i.computed[name])).size > 1;
  /** What comes out in the browser, when that is known and the same for all of them. */
  const laid = (name: string): string | undefined =>
    differs(name) ? undefined : inspected[0]?.computed[name];
  // Also those that code writes there, as in the rows of a list.
  const holdsWords =
    elements.some((e) => e.texts.length > 0 || ownWords(e)) || nodes.some((n) => n.words);
  // Also a component that is a drawing, such as an icon.
  const drawn =
    elements.every((e) => e.name === 'svg') ||
    (nodes.length > 0 && nodes.every((n) => n.tag === 'svg'));
  const lines =
    drawn &&
    elements.every(({ name, props: { fill, stroke } }) =>
      name === 'svg'
        ? stroke && fill && 'value' in fill && fill.value === 'none'
        : laid('fill') === 'none',
    ) &&
    // What somebody gave it can be seen and changed.
    !['background', 'backgroundColor', 'borderRadius', 'boxShadow', 'padding'].some((name) =>
      elements.some((e) => e.style[name] !== undefined),
    );
  const pictures = elements.every((e) => /^(img|video|Image)$/.test(e.name));
  return {
    style,
    /** Whether a style is written on any of them, or on some of their words, so that it counts over a
     * setting. */
    writes: (name: string) =>
      elements.some((e) => e.style[name] !== undefined || hasOther(e, all, name)),
    laid,
    /** What comes out for one of them. */
    of: (id: string, name: string): string | undefined =>
      inspected.find((i) => idOf(i.key) === id)?.computed[name],
    /** What to say is in use. Several that differ have no one value. */
    inUse: (name: string, one: InUse): InUse => (differs(name) ? { text: 'Mixed' } : one),
    differs,
    /** What to paint for a color that is not the same for all: some of those there are, side by side. */
    several: (name: string): string => {
      const all = [...new Set(inspected.flatMap((i) => i.computed[name] ?? []))].slice(0, 3);
      const stops = all.map(
        (c, i) => `${c} ${(i * 100) / all.length}% ${((i + 1) * 100) / all.length}%`,
      );
      return `linear-gradient(90deg, ${stops.join(', ')})`;
    },
    /** Whether they are drawings, such as a line. */
    drawn,
    /** Whether they are only lines, which have nothing to fill and no box to be seen. */
    lines,
    /** Whether they have words, whose size can be set. */
    holdsWords,
    pictures,
    /** Whether they have the color of text: words, and lines, which take it too. */
    hasColour: holdsWords || drawn,
    /** Whether a fill is what people would change first. */
    hasFill:
      !drawn &&
      !pictures &&
      (!holdsWords ||
        fillInUse(laid('backgroundColor'), laid('backgroundImage'), []).text !== 'None'),
    // A shorthand and its long form fight, so a change goes to whichever is written.
    fill: elements.some((e) => e.style.backgroundColor) ? 'backgroundColor' : 'background',
  };
}

export type Look = NonNullable<ReturnType<typeof lookOf>>;

interface Props {
  editor: Editor;
  state: State;
  look: Look;
  /** On the bar over a selection, where the button says only the value. */
  bar?: boolean;
}

/** What is in use where nothing is written, from what the browser laid out. */
const LAID: Record<LengthStyle, string[]> = {
  fontSize: ['fontSize'],
  gap: ['gap'],
  padding: ['paddingTop', 'paddingRight', 'paddingBottom', 'paddingLeft'],
  paddingInline: ['paddingLeft', 'paddingRight'],
  paddingBlock: ['paddingTop', 'paddingBottom'],
};

/** A text size or a space: one of the kit's, or any number. */
export function LengthField({
  editor,
  state,
  look,
  bar,
  of,
  label,
}: Props & { of: LengthStyle; label: string }) {
  const tokens = lengthTokens(state.kit, of);
  const value = lengthWritten(state.kit, editor.picked()!.elements, of);
  // A gap is two when they differ, and the first of them is the one between rows.
  const laid = LAID[of].map((name) => look.laid(name)?.split(' ')[0]);
  const inUse = LAID[of].some(look.differs) ? { text: 'Mixed' } : lengthInUse(laid, tokens);
  const written = plain(value);
  const first = laid[0] === undefined ? null : pixelsOf(laid[0]);
  const lengths = {
    what: of === 'fontSize' ? 'size' : 'space',
    least: of === 'fontSize' ? 1 : 0,
    from: value === 'mixed' ? null : typeof written === 'number' ? written : first,
    onTry: (px: number | null) =>
      editor.tryLook(
        px === null
          ? null
          : (id) => {
              const e = editor.picked()?.elements.find((e) => e.id === id);
              return Object.fromEntries((e ? writtenAs(e, of) : [of]).map((n) => [n, `${px}px`]));
            },
      ),
    // By the kit's own name where it has one, so that it follows the kit.
    onSave: (px: number) => editor.setLength(of, tokenAt(tokens, px)?.value ?? px),
  };
  const onChange = (to: string | null) => editor.setLength(of, to);
  const field = { value, tokens, lengths, onChange };
  if (!bar) return <TokenField label={label} inUse={inUse} {...field} />;
  const said = saidOf(value, tokens, inUse);
  return (
    <TokenMenu
      label={label}
      align="center"
      {...field}
      trigger={
        <button
          type="button"
          className="dc-bubble-button dc-bubble-button-wide dz-bar-size"
          disabled={inCode(value)}
          aria-label={heard(label, said)}
          data-hint={said.off ? 'This size is not in the kit' : undefined}
        >
          {(said.detail || said.text).replace(/ px$/, '')}
          {said.off && <span className="dz-off">Off kit</span>}
          <ChevronDown size={12} aria-hidden="true" />
        </button>
      }
    />
  );
}

/** The color of the words, or the fill behind them. */
export function ColourField({
  editor,
  state,
  look,
  bar,
  of,
  none,
}: Props & {
  of: 'text' | 'fill';
  /** Whether there is none when nothing is written. */
  none?: boolean;
}) {
  const fill = of === 'fill';
  const likely = fill ? /^(canvas|surface|accent)/ : /^text/;
  const written = fill ? look.fill : 'color';
  const value = look.style(written);
  const tokens: Token[] = tokensOf(state.kit, 'color', state.dark);
  const rows = swatchRows(state.kit, state.dark, likely);
  const name = fill ? 'backgroundColor' : 'color';
  const laid = look.laid(name);
  const inUse =
    fill && look.differs('backgroundImage')
      ? { text: 'Mixed' }
      : look.inUse(
          name,
          fill
            ? fillInUse(laid, look.laid('backgroundImage'), tokens, likely)
            : colourInUse(laid, tokens, likely),
        );
  // One that is around everything but has nothing on it yet has no height that a fill would show on.
  const picked = editor.picked();
  const [node, ...more] = picked?.nodes ?? [];
  const flat =
    fill && node?.box.h === 0 && more.length === 0 && editor.backOf(picked!.artboard) === node.key;
  const onChange = (to: string | null) =>
    flat ? void editor.setBackground(picked!.artboard, to) : void editor.style({ [written]: to });
  const onTry = flat
    ? undefined
    : (to: string | null) => editor.tryLook(to === null ? null : { [written]: to });
  if (!bar)
    return (
      <TokenField
        label={fill ? 'Fill' : 'Color'}
        value={value}
        tokens={tokens}
        rows={rows}
        inUse={inUse}
        none={none}
        onTry={onTry}
        onChange={onChange}
      />
    );
  const said = saidOf(value, tokens, inUse);
  const label = fill ? 'Fill' : 'Color';
  const shows = said.text === 'Mixed' ? look.several(name) : said.swatch;
  return (
    <TokenMenu
      label={label}
      align="center"
      value={value}
      tokens={tokens}
      rows={rows}
      none={none}
      from={said.from}
      onTry={onTry}
      onChange={onChange}
      trigger={
        <button
          type="button"
          className="dc-bubble-button"
          disabled={inCode(value)}
          aria-label={heard(label, said)}
        >
          {fill || look.drawn ? (
            <span className="dz-swatch dz-bar-fill" style={{ background: shows }} />
          ) : (
            <span className="dz-bar-color">
              <Baseline size={16} aria-hidden="true" />
              <span style={{ background: shows }} />
            </span>
          )}
        </button>
      }
    />
  );
}

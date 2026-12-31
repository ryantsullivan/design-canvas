// The outline of what is picked: its color, how thick it is and how it is drawn. The code has them in one
// `border`, so each is changed with the others as they are.
import type { Editor, State } from './editor';
import { inCode, NumberField, SelectField, TokenField, plain } from './Fields';
import { colourInUse, pixelsOf } from './inUse';
import type { Look } from './PickedLook';
import type { StyleValues } from './studio';
import { swatchRows, tokensOf } from './tokens';

const LINES = [
  { value: 'solid', label: 'Solid' },
  { value: 'dashed', label: 'Dashed' },
  { value: 'dotted', label: 'Dotted' },
];

/** `2px solid red` in its parts. Null for what is not written like that. */
export function borderOf(css: unknown): { width: string; line: string; colour: string } | null {
  if (typeof css !== 'string') return null;
  const [, width, line, colour] = /^([\d.]+(?:px)?)\s+([a-z]+)\s+(\S.*)$/.exec(css.trim()) ?? [];
  return width && line && colour ? { width, line, colour } : null;
}

export function OutlineFields({
  editor,
  state,
  look,
  bare,
}: {
  editor: Editor;
  state: State;
  look: Look;
  /** Whether they have no outline of their own accord. */
  bare: boolean;
}) {
  const { style, laid } = look;
  const written = style('border');
  const said = borderOf(plain(written));
  const own = editor.picked()!.elements.flatMap((e) => Object.keys(e.style));
  const parts = [...new Set(own)].filter((n) => /^border(Width|Style|Color)$/.test(n));
  const tokens = tokensOf(state.kit, 'color', state.dark);
  const width = laid('borderWidth');
  const thick = width === undefined ? null : pixelsOf(width);
  const mixed = written === 'mixed' || look.differs('borderWidth') || look.differs('borderColor');
  const colour = laid('borderColor');
  // By the kit's name where it has one, so that it goes on following the kit.
  const named = (css: string | undefined) => colourInUse(css, tokens, /border/).token?.value ?? css;
  const inUse = mixed
    ? { text: 'Mixed' }
    : thick === 0
      ? { text: 'None', swatch: 'transparent' }
      : // Not the same on every side.
        thick === null
        ? { text: 'Uneven' }
        : colourInUse(colour, tokens, /border/);
  const line = said?.line ?? laid('borderStyle')?.split(' ')[0];
  // One that cannot be seen has no thickness to speak of.
  const has = !!thick && !mixed && inUse.text !== 'None';
  // Otherwise it is the kit's, and shown as faintly as its color is.
  const isOwn = !!written || parts.length > 0;
  /** The whole outline of one of them with a part changed, and the rest as it is. */
  const drawn = (id: string, to: { width?: number; line?: string; colour?: string }) => {
    const own = editor.picked()?.elements.find((e) => e.id === id)?.style;
    const as = (name: string) => own?.[name] && plain(own[name]);
    const parts = borderOf(as('border'));
    const now = pixelsOf(look.of(id, 'borderWidth')?.split(' ')[0] ?? '') ?? 0;
    const by = to.width ?? (now || 1);
    const drawnAs = look.of(id, 'borderStyle')?.split(' ')[0];
    const how = to.line ?? (now && drawnAs && drawnAs !== 'none' ? drawnAs : 'solid');
    const paint =
      to.colour ??
      parts?.colour ??
      as('borderColor') ??
      named(look.of(id, 'borderColor')) ??
      'var(--color-border)';
    return by === 0 ? 'none' : `${by}px ${how} ${paint}`;
  };
  const set = (to: { width?: number; line?: string; colour?: string } | null, tag?: string) => {
    const off = Object.fromEntries(parts.map((name) => [name, null]));
    const borders = new Map(
      editor.picked()?.elements.map((e) => [e.id, to && drawn(e.id, to)] as const),
    );
    editor.style((id): StyleValues => {
      const border = borders.get(id);
      return border === undefined ? {} : { ...off, border };
    }, tag);
  };
  return (
    <>
      <TokenField
        label="Outline"
        value={inCode(written) ? written : said && has ? { value: said.colour } : null}
        none={bare}
        tokens={tokens}
        rows={swatchRows(state.kit, state.dark, /border/)}
        inUse={inUse}
        onTry={(to) =>
          editor.tryLook(to === null ? null : (id) => ({ border: drawn(id, { colour: to }) }))
        }
        onChange={(to) => set(to === null ? null : { colour: to })}
      />
      {has && !inCode(written) && (
        <>
          <div className="dz-property">
            <span className="dz-property-label" aria-hidden="true">
              Thickness
            </span>
            <NumberField
              unit="px"
              name="Outline thickness"
              least={0}
              value={isOwn ? thick : null}
              shows={String(thick)}
              onChange={(n) => set(n === null ? null : { width: n }, 'border')}
            />
          </div>
          <SelectField
            label="Line"
            value={line && isOwn ? { value: line } : null}
            inUse={line}
            options={LINES}
            required
            onChange={(to) => to && set({ line: to })}
          />
        </>
      )}
    </>
  );
}

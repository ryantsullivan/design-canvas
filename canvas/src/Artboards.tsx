// What the properties panel says about artboards beyond their place: how they are drawn, and which
// direction a variant is.
import { Button } from '@canvas/design';
import { variantNumber, type Artboard } from './design';
import { NO_BACKGROUND, type Editor, type State } from './editor';
import { NumberField, Section, SelectField, TokenField, type Shared } from './Fields';
import { fillInUse } from './inUse';
import { LONGEST, SHORTEST } from './recorder';
import { swatchRows, tokensOf } from './tokens';

const FIDELITY = [
  { value: 'full', label: 'Full fidelity' },
  { value: 'wireframe', label: 'Wireframe' },
];

/** How finished some artboards look. A wireframe is the same design, drawn in the kit's grey form. */
export function FidelityField({ editor, artboards }: { editor: Editor; artboards: Artboard[] }) {
  const all = new Set(artboards.map((a) => a.fidelity ?? 'full'));
  const value: Shared = all.size === 1 ? { value: [...all][0]! } : 'mixed';
  return (
    <Section title="Look">
      <SelectField
        label="Drawn in"
        value={value}
        options={FIDELITY}
        required={all.size === 1}
        onChange={(to) =>
          to &&
          editor.setFidelity(
            artboards.map((a) => a.id),
            to as 'full' | 'wireframe',
          )
        }
      />
    </Section>
  );
}

/** What a background is called first, of several names for one color. */
const LIKELY = /^(canvas|surface|accent)/;

/** The color behind everything on an artboard. */
export function BackgroundField({
  editor,
  state,
  artboard: a,
}: {
  editor: Editor;
  state: State;
  artboard: Artboard;
}) {
  const root = editor.backOf(a.id);
  const element = state.drawn[a.id]?.elements.find((e) => e.id === root);
  const drawn = state.drawn[a.id];
  if (!element) {
    // Nothing is known of one that is not drawn yet, or whose code is broken.
    if (!drawn || drawn.errors.length > 0) return null;
    return (
      <Section title="Background">
        <p className="dz-quiet">{NO_BACKGROUND}</p>
      </Section>
    );
  }
  const tokens = tokensOf(state.kit, 'color', state.dark);
  const seen = state.layouts[a.id]?.inspected.find((i) => i.key === root);
  const inUse = fillInUse(
    seen?.computed.backgroundColor,
    seen?.computed.backgroundImage,
    tokens,
    LIKELY,
  );
  return (
    <Section title="Background">
      <div data-field="background">
        <TokenField
          label="Color"
          value={element.style.background ?? element.style.backgroundColor ?? null}
          tokens={tokens}
          rows={swatchRows(state.kit, state.dark, LIKELY)}
          inUse={inUse}
          onChange={(colour) => void editor.setBackground(a.id, colour)}
        />
      </div>
    </Section>
  );
}

/** How long an animation runs, which is how long a video of it is. */
export function AnimationField({ editor, artboard: a }: { editor: Editor; artboard: Artboard }) {
  return (
    <Section title="Animation">
      <NumberField
        label="Length"
        name="Length, seconds in a video"
        unit="s"
        shows="Not set"
        value={a.animation?.seconds ?? null}
        step={0.5}
        fit={(n) => Math.min(LONGEST, Math.max(SHORTEST, Math.round(n * 100) / 100))}
        onChange={(seconds) => editor.setAnimation(a.id, seconds)}
      />
    </Section>
  );
}

/** Which direction a variant is, what it was mixed from, and the way to go with it. */
export function VariantSection({
  editor,
  state,
  artboard: a,
}: {
  editor: Editor;
  state: State;
  artboard: Artboard;
}) {
  const { design } = state;
  const number = variantNumber(design, a);
  const of = design.artboards.find((x) => x.id === a.of);
  if (!number || !of) return null;
  const mixed = (a.mixes ?? []).flatMap((id) => {
    const from = design.artboards.find((x) => x.id === id);
    const n = from && variantNumber(design, from);
    return from ? [n ? `${n}, ${from.name}` : from.name] : [];
  });
  return (
    <Section title={`Variant ${number}`}>
      <p className="dz-quiet">Another direction for {of.name}.</p>
      {mixed.length > 0 && (
        <>
          <p className="dz-quiet">A mix of:</p>
          <ul className="dz-mixes">
            {mixed.map((name) => (
              <li key={name}>{name}</li>
            ))}
          </ul>
        </>
      )}
      <Button size="sm" disabled={!editor.canUseVariant} onClick={() => void editor.useVariant()}>
        Use for {of.name}
      </Button>
    </Section>
  );
}

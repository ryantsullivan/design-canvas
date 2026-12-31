import { useEffect, useRef, useState } from 'react';
import type { Artboard } from './design';
import type { Editor, State } from './editor';
import { NumberField, Section, SelectField, TokenField } from './Fields';
import { swatchRows, tokenOf, tokensOf } from './tokens';
import { snapped, tweaksOf, valueOf, type Slider, type Tweak, type TweakValue } from './tweaks';

/**
 * The controls Claude made for an artboard. Moving one draws the artboard again at once, with no
 * request to anyone, and letting go saves the value.
 */
export function Tweaks({
  editor,
  state,
  artboard,
  title = 'Tweaks',
}: {
  editor: Editor;
  state: State;
  artboard: Artboard;
  title?: string;
}) {
  const tweaks = tweaksOf(state.drawn[artboard.id]?.tweaks ?? []);
  if (tweaks.length === 0) return null;
  const chosen = state.design.tweaks.get(artboard.id) ?? {};
  const changed = tweaks.filter((t) => valueOf(t, chosen[t.name]) !== t.value);
  return (
    <Section
      title={title}
      action={
        changed.length > 0 && (
          <button
            type="button"
            className="dz-link"
            aria-label={`Reset ${title === 'Tweaks' ? 'the tweaks' : title}`}
            onClick={() => editor.resetTweaks(artboard.id)}
          >
            Reset
          </button>
        )
      }
    >
      {tweaks.map((t) => (
        <Control
          key={t.name}
          editor={editor}
          state={state}
          artboard={artboard.id}
          tweak={t}
          value={valueOf(t, chosen[t.name])}
        />
      ))}
    </Section>
  );
}

function Control({
  editor,
  state,
  artboard,
  tweak: t,
  value,
}: {
  editor: Editor;
  state: State;
  artboard: string;
  tweak: Tweak;
  value: TweakValue;
}) {
  const save = (to: TweakValue | null) => editor.setTweak(artboard, t.name, to);
  if (t.type === 'slider')
    return (
      <SliderField
        tweak={t}
        value={value as number}
        onTry={(to) => editor.tryTweak(artboard, t.name, to)}
        onSave={save}
      />
    );
  if (t.type === 'toggle')
    return (
      <label className="dz-property">
        <span className="dz-property-label">{t.label}</span>
        <span className="dc-check">
          <input
            type="checkbox"
            checked={value as boolean}
            onChange={(e) => save(e.currentTarget.checked)}
          />
        </span>
      </label>
    );
  if (t.type === 'select')
    return (
      <SelectField
        label={t.label}
        value={{ value }}
        options={t.options.map((o) => {
          // By its name in the kit, where it is one of the kit's.
          const token = tokenOf(state.kit, o, state.dark);
          const swatch = String(o).startsWith('var(--color-') ? token?.shows : undefined;
          return { value: String(o), label: token?.label ?? String(o), swatch };
        })}
        onChange={(to) => save(t.options.find((o) => String(o) === to) ?? null)}
        required
      />
    );
  return (
    <TokenField
      label={t.label}
      value={{ value }}
      tokens={tokensOf(state.kit, 'color', state.dark)}
      rows={swatchRows(state.kit, state.dark)}
      onChange={save}
    />
  );
}

function SliderField({
  tweak: t,
  value,
  onTry,
  onSave,
}: {
  tweak: Slider;
  value: number;
  onTry: (value: number | null) => void;
  onSave: (value: number | null) => void;
}) {
  const range = useRef<HTMLInputElement>(null);
  const [draft, setDraft] = useState<number | null>(null);
  const saves = useRef(onSave);
  saves.current = onSave;
  // The browser's own `change` comes once, when the slider is let go. React's comes at every step.
  useEffect(() => {
    const el = range.current!;
    const done = () => {
      setDraft(null);
      saves.current(Number(el.value));
    };
    el.addEventListener('change', done);
    return () => el.removeEventListener('change', done);
  }, []);
  // Whatever was only tried goes when the slider does.
  const tries = useRef(onTry);
  tries.current = onTry;
  useEffect(() => () => tries.current(null), []);
  /** The slider was let go. When no `change` came, it is back where it was. */
  const drop = () =>
    setTimeout(() => {
      setDraft(null);
      tries.current(null);
    });
  const now = draft ?? value;
  return (
    <div className="dz-slider">
      <span className="dz-property-label" aria-hidden="true">
        {t.label}
      </span>
      <NumberField
        name={`${t.label}, value`}
        unit={t.unit}
        value={now}
        step={t.step}
        fit={(n) => snapped(t, n)}
        onChange={onSave}
      />
      <input
        ref={range}
        type="range"
        className="dc-range"
        aria-label={t.label}
        aria-valuetext={`${now}${t.unit ? ` ${t.unit}` : ''}`}
        min={t.min}
        max={t.max}
        step={t.step}
        value={now}
        onChange={(e) => {
          const to = Number(e.currentTarget.value);
          setDraft(to);
          onTry(to);
        }}
        onPointerUp={drop}
        onPointerCancel={drop}
        onBlur={drop}
      />
    </div>
  );
}

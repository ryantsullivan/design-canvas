// Choosing a color that the kit does not have: a field of shades, a slider for the hue, and its code. It
// says when the kit does have it, and that it does not otherwise.
import { useRef, useState, type KeyboardEvent, type PointerEvent, type RefObject } from 'react';
import { Beside, useTrying } from './BesideView';
import { hexOf } from './colours';
import { hexOfHsv, hsvOf, type Hsv } from './hsv';
import type { SwatchRow } from './tokens';

const STEP = 0.01;
const held = (n: number) => Math.max(0, Math.min(1, n));

export function Mixer({
  label,
  title = `Another color for ${label}`,
  says,
  anchor,
  from,
  written,
  rows,
  onTry,
  onSave,
  onClose,
}: {
  /** What the color is for. */
  label: string;
  /** What it is called, where that is not enough. */
  title?: string;
  /** What to say of a color, instead of whether the kit has it. */
  says?: string;
  /** The button it opens at, which gets the keyboard back. */
  anchor: RefObject<HTMLElement | null>;
  /** The color to begin with, as any CSS. */
  from: string | undefined;
  /** Whether that color is what the code says, and not only how it looks. */
  written: boolean;
  /** The kit's colors, each by the name that suits the place. */
  rows: SwatchRow[];
  /** Show a color before it is written. Null takes it off again. */
  onTry?: (colour: string | null) => void;
  /** It can say that it did not work, and then the same color can be tried again. */
  onSave: (colour: string) => void | Promise<boolean>;
  onClose: () => void;
}) {
  const [first] = useState(() => {
    const hex = from ? hexOf(from) : '#000000ff';
    // One that cannot be seen is no place to begin.
    return hex.endsWith('00') ? '#808080ff' : hex;
  });
  /** What is written. */
  const last = useRef(written && from ? hexOf(from) : null);
  const { attempt, kept } = useTrying(onTry);
  /** How clear it is, as the end of its code. */
  const [alpha, setAlpha] = useState(() => clearOf(first));
  const [now, setNow] = useState<Hsv>(() => hsvOf(first));
  const [typed, setTyped] = useState<string | null>(null);
  const area = useRef<HTMLDivElement>(null);
  const field = useRef<HTMLInputElement>(null);
  const hex = hexOfHsv(now) + alpha;
  const known = (colour: string) =>
    rows.flatMap((row) => row.swatches).find((t) => hexOf(t.shows) === hexOf(colour));
  const same = known(hex);
  const wrong = typed !== null && !CSS.supports('color', coded(typed));

  const change = (to: Partial<Hsv>) => {
    const next = { ...now, ...to };
    setNow(next);
    setTyped(null);
    attempt(hexOfHsv(next) + alpha);
    return next;
  };
  const save = (to: Hsv = now) => {
    const colour = hexOfHsv(to) + alpha;
    if (hexOf(colour) === last.current) return attempt(null);
    last.current = hexOf(colour);
    kept();
    // By the kit's own name where it has one, so that it follows the kit.
    void Promise.resolve(onSave(known(colour)?.value ?? colour)).then((worked) => {
      if (worked === false && last.current === hexOf(colour)) last.current = null;
    });
  };
  const point = (e: PointerEvent) => {
    const box = area.current!.getBoundingClientRect();
    return change({
      s: held((e.clientX - box.left) / box.width),
      v: held(1 - (e.clientY - box.top) / box.height),
    });
  };
  const step = (e: KeyboardEvent) => {
    const by = STEP * (e.shiftKey ? 10 : 1);
    const { s, v } = now;
    const to = {
      ArrowLeft: { s: held(s - by) },
      ArrowRight: { s: held(s + by) },
      ArrowDown: { v: held(v - by) },
      ArrowUp: { v: held(v + by) },
    }[e.key];
    if (!to) return;
    e.preventDefault();
    change(to);
  };
  const type = (text: string) => {
    setTyped(text);
    const css = coded(text);
    if (!CSS.supports('color', css)) return;
    const code = hexOf(css);
    setNow(hsvOf(code));
    setAlpha(clearOf(code));
    attempt(code.slice(0, 7) + clearOf(code));
  };

  return (
    <Beside
      label={title}
      className="dz-mixer"
      anchor={anchor}
      onOpen={() => field.current?.select()}
      onPressElsewhere={() => {
        if (typed === null || wrong) return;
        setTyped(null);
        save();
      }}
      onClose={onClose}
      // The color it is at is not the one that the design has then.
      onUndo={onClose}
    >
      <div
        ref={area}
        className="dz-mixer-area"
        role="slider"
        tabIndex={0}
        aria-label="Shade"
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={Math.round(now.s * 100)}
        aria-valuetext={`${Math.round(now.s * 100)}% strong, ${Math.round(now.v * 100)}% bright`}
        style={{ backgroundColor: hexOfHsv({ h: now.h, s: 1, v: 1 }) }}
        onPointerDown={(e) => {
          e.currentTarget.setPointerCapture(e.pointerId);
          point(e);
        }}
        onPointerMove={(e) => e.currentTarget.hasPointerCapture(e.pointerId) && point(e)}
        onPointerUp={(e) => save(point(e))}
        onPointerCancel={() => save()}
        onKeyDown={step}
        onKeyUp={(e) => e.key.startsWith('Arrow') && save()}
      >
        <span style={{ left: `${now.s * 100}%`, top: `${(1 - now.v) * 100}%`, background: hex }} />
      </div>
      <input
        type="range"
        className="dz-mixer-hue"
        aria-label="Hue"
        min={0}
        max={359}
        value={Math.round(now.h)}
        onChange={(e) => change({ h: Number(e.currentTarget.value) })}
        onPointerUp={() => save()}
        onKeyUp={(e) => e.key !== 'Tab' && save()}
      />
      <label className="dz-mixer-code">
        <span className="dz-swatch" style={{ background: hex }} aria-hidden="true" />
        <input
          ref={field}
          className="dz-text"
          type="text"
          spellCheck={false}
          autoComplete="off"
          aria-label="Color code"
          aria-invalid={wrong || undefined}
          value={typed ?? hex}
          data-settled={typed === null ? '' : undefined}
          onChange={(e) => type(e.currentTarget.value)}
          onBlur={() => {
            if (typed !== null && !wrong) save();
            setTyped(null);
          }}
          onKeyDown={(e) => {
            if (e.key !== 'Enter' || e.nativeEvent.isComposing || wrong) return;
            save();
            onClose();
          }}
        />
      </label>
      <p className="dz-quiet" role="status">
        {wrong
          ? 'Type a color such as #2456c7.'
          : says
            ? says
            : same
              ? `This is ${same.label} in the kit.`
              : 'This color is not in the kit, so it does not change when the kit does.'}
      </p>
    </Beside>
  );
}

/** The end of `#rrggbbaa`, or nothing for a color that is not clear. */
const clearOf = (hex: string) => (hex.slice(7) === 'ff' ? '' : hex.slice(7));

/** A code as people paste it, also without its number sign. */
const coded = (text: string) => text.trim().replace(/^(?=[\da-f]{3}([\da-f]{3})?$)/i, '#');

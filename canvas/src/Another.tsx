// A size that the kit does not have, in pixels. It says when the kit does have it, and that it does not
// otherwise.
import { useRef, useState, type RefObject } from 'react';
import { Beside, useTrying } from './BesideView';
import { pixelsOf } from './inUse';
import { sumOf } from './sums';
import type { Token } from './tokens';

/** What a field for a length takes besides the kit's own. */
export interface Lengths {
  /** Such as `size` or `space`, after "Another". */
  what: string;
  /** The smallest number that makes sense. */
  least: number;
  most?: number;
  /** It is no length but a share of the size of the words, such as 1.5. */
  share?: true;
  /** The one in use, where another one begins. */
  from: number | null;
  /** Shows one before it is written. Null takes it off again. */
  onTry: (px: number | null) => void;
  onSave: (px: number) => void;
}

/** A number as people type it, `72`, `72px`, `7,5` or `64+8`, when it is one to use. */
export function typedLength(text: string, least: number, most = 9999): number | null {
  const n = sumOf(text);
  const px = n === null ? NaN : Math.round(n * 100) / 100;
  return px >= least && px <= most ? px : null;
}

/** The token of the kit that is this long. */
export const tokenAt = (tokens: Token[], n: number, share = false) =>
  tokens.find((t) => (share ? Number(t.shows) : pixelsOf(t.shows)) === n);

export function Another({
  label,
  anchor,
  typed: begun,
  tokens,
  lengths: { what, least, most, share, from, onTry, onSave },
  onClose,
}: {
  /** What the size is for. */
  label: string;
  anchor: RefObject<HTMLElement | null>;
  /** What the person typed while the list was still open. */
  typed: string;
  tokens: Token[];
  lengths: Lengths;
  onClose: () => void;
}) {
  const { attempt, kept } = useTrying(onTry);
  const field = useRef<HTMLInputElement>(null);
  const [typed, setTyped] = useState<string | null>(begun || null);
  const text = typed ?? String(from ?? '');
  const px = typedLength(text, least, most);
  const same = px === null ? undefined : tokenAt(tokens, px, share);
  const type = (to: string) => {
    setTyped(to);
    attempt(typedLength(to, least, most));
  };
  const save = () => {
    if (typed === null || px === null) return;
    kept();
    setTyped(null);
    onSave(px);
  };
  return (
    <Beside
      label={what === label ? `Another ${what}` : `Another ${what} for ${label}`}
      className="dz-another"
      anchor={anchor}
      onOpen={() => {
        field.current?.focus();
        if (!begun) return field.current?.select();
        attempt(px);
      }}
      onPressElsewhere={save}
      onClose={onClose}
      onUndo={onClose}
    >
      <label className="dz-number">
        <input
          ref={field}
          type="text"
          inputMode="decimal"
          autoComplete="off"
          aria-label={`${what[0]!.toUpperCase()}${what.slice(1)}${share ? '' : ' in pixels'}`}
          aria-invalid={(typed !== null && px === null) || undefined}
          value={text}
          data-settled={typed === null ? '' : undefined}
          onChange={(e) => type(e.currentTarget.value)}
          onBlur={save}
          onKeyDown={(e) => {
            if (e.nativeEvent.isComposing) return;
            if (e.key === 'Enter' && px !== null) {
              save();
              onClose();
            } else if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
              e.preventDefault();
              const by = (e.key === 'ArrowUp' ? 1 : -1) * (e.shiftKey ? 10 : 1) * (share ? 0.1 : 1);
              const to = Math.round(((px ?? least) + by) * 100) / 100;
              type(String(Math.min(most ?? to, Math.max(least, to))));
            }
          }}
        />
        {!share && <span aria-hidden="true">px</span>}
      </label>
      <p className="dz-quiet" role="status">
        {px === null
          ? share
            ? `Type how many times the size of the words, from ${least} to ${most}, such as 1.5.`
            : `Type a number of pixels, ${least} or more.`
          : same
            ? `This is ${same.label} in the kit.`
            : `This ${what} is not in the kit, so it does not change when the kit does.`}
      </p>
    </Beside>
  );
}

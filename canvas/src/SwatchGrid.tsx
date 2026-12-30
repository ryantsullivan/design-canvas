// The kit's colors as rows of swatches in a menu. The arrow keys go to the swatch beside, above or below.
import { useId, useState, type KeyboardEvent } from 'react';
import { DropdownMenu } from 'radix-ui';
import type { Swatch, SwatchRow } from './tokens';

const holds = (s: Swatch, value: string) =>
  s.value === value || s.also.some((t) => t.value === value);
/** Its name, with the others that it goes by. */
const nameOf = (s: Swatch) =>
  s.also.length > 0 ? `${s.label}, also ${s.also.map((t) => t.label).join(', ')}` : s.label;

/** The swatch an arrow key leads to: the next one, or the nearest in the row above or below. */
function towards(key: string, from: HTMLElement, all: HTMLElement[]): HTMLElement | undefined {
  const at = all.indexOf(from);
  if (key === 'ArrowRight') return all[at + 1];
  if (key === 'ArrowLeft') return all[at - 1];
  const here = from.getBoundingClientRect();
  const [down, list] = key === 'ArrowDown' ? [1, all] : [-1, [...all].reverse()];
  const past = list
    .map((el) => ({ el, box: el.getBoundingClientRect() }))
    .filter(({ box }) => (box.top - here.top) * down > here.height / 2);
  const line = past.filter(({ box }) => Math.abs(box.top - past[0]!.box.top) < 2);
  const far = ({ box }: (typeof line)[number]) => Math.abs(box.left - here.left);
  return line.sort((a, b) => far(a) - far(b))[0]?.el;
}

/** Part of a menu, in its radio group. `now` is the color that is written. */
export function SwatchGrid({ rows, now }: { rows: SwatchRow[]; now: string }) {
  const id = useId();
  const [over, setOver] = useState<Swatch | null>(null);
  const chosen = rows.flatMap((r) => r.swatches).find((s) => holds(s, now));
  const named = over ?? chosen;
  // Before the menu itself, which would go through the swatches one by one.
  const keys = (e: KeyboardEvent<HTMLElement>) => {
    if (!/^Arrow(Up|Down|Left|Right)$/.test(e.key)) return;
    const all = [...e.currentTarget.querySelectorAll<HTMLElement>('.dz-swatch-item')];
    const to = towards(e.key, e.target as HTMLElement, all);
    e.preventDefault();
    e.stopPropagation();
    if (to) return to.focus();
    if (e.key !== 'ArrowUp') return;
    // Over the first row is the choice before the swatches.
    const items = [
      ...e.currentTarget
        .closest('[role="menu"]')!
        .querySelectorAll<HTMLElement>('[role="menuitemradio"]'),
    ];
    items[items.indexOf(all[0]!) - 1]?.focus();
  };
  return (
    <div className="dz-swatches" onKeyDownCapture={keys} onPointerLeave={() => setOver(null)}>
      {rows.map((row, i) => (
        <div key={row.title} role="group" aria-labelledby={`${id}${i}`} className="dz-swatch-row">
          <span id={`${id}${i}`} className="dz-swatch-title">
            {row.title}
          </span>
          <span className="dz-swatch-line" role="presentation">
            {row.swatches.map((s) => (
              <DropdownMenu.RadioItem
                key={s.value}
                // The name that is written stays, when the color has two.
                value={holds(s, now) ? now : s.value}
                className="dz-swatch-item"
                aria-label={nameOf(s)}
                onFocus={() => setOver(s)}
              >
                <span className="dz-swatch" style={{ background: s.shows }} />
              </DropdownMenu.RadioItem>
            ))}
          </span>
        </div>
      ))}
      <div className="dz-swatch-name" aria-hidden="true">
        {named ? (
          <>
            <b>{named.label}</b>
            {named.also.length > 0 && (
              <span>also {named.also.map((t) => t.label.toLowerCase()).join(', ')}</span>
            )}
          </>
        ) : (
          <span>Colors from the kit</span>
        )}
      </div>
    </div>
  );
}

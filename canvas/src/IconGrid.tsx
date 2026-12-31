// The icons of the kit as pictures, with a search by everyday words, and the field that opens them.
import { useMemo, useRef, useState, type KeyboardEvent } from 'react';
import { ClearButton } from './ClearButton';
import { Beside } from './BesideView';
import { inCode, plain, type Shared } from './Fields';
import { ChevronDown, Search } from './icons';
import { findIcons, iconLabel, type KitIcon } from './kitIcons';
import { nextTile } from './tiles';

/** The drawing of one, in the color of the text around it if it has none of its own. */
export function IconPicture({ icon }: { icon: KitIcon }) {
  if (!icon.url) return <span aria-hidden="true">{icon.label.slice(0, 2)}</span>;
  return icon.inked ? (
    <span
      className="dz-icon-picture"
      style={{ maskImage: `url("${icon.url}")` }}
      aria-hidden="true"
    />
  ) : (
    <img className="dz-icon-picture" src={icon.url} alt="" />
  );
}

export function IconTiles({
  icons,
  current,
  onChoose,
}: {
  icons: KitIcon[];
  current?: string | null;
  onChoose: (icon: KitIcon) => void;
}) {
  return (
    <div className="dz-icon-grid">
      {icons.map((icon) => (
        <button
          key={icon.name}
          type="button"
          className="dz-icon"
          aria-label={icon.label}
          aria-pressed={current === undefined ? undefined : icon.name === current}
          data-hint={icon.label}
          onClick={() => onChoose(icon)}
        >
          <IconPicture icon={icon} />
        </button>
      ))}
    </div>
  );
}

/** All of them, with a search. */
export function IconGrid({
  icons,
  current,
  words: begun = '',
  onChoose,
  onNone,
}: {
  icons: KitIcon[];
  current?: string | null;
  /** What was searched for on the way here. */
  words?: string;
  onChoose: (icon: KitIcon) => void;
  /** Takes the icon away, where there can be none. */
  onNone?: () => void;
}) {
  const [words, setWords] = useState(begun);
  const found = useMemo(() => findIcons(icons, words), [icons, words]);
  const list = useRef<HTMLDivElement>(null);
  const arrows = (e: KeyboardEvent<HTMLElement>) => {
    const next = nextTile([...list.current!.querySelectorAll<HTMLElement>('button')], e.key);
    if (!next) return;
    e.preventDefault();
    e.stopPropagation();
    if (next === 'field') e.currentTarget.querySelector('input')!.focus();
    else next.focus();
  };
  return (
    <div className="dz-icons" onKeyDown={arrows}>
      <div className="dc-command-search">
        <Search size={16} aria-hidden="true" />
        <input
          className="dc-command-input"
          type="search"
          autoFocus
          aria-label="Search icons"
          placeholder="Search icons"
          value={words}
          onChange={(e) => setWords(e.currentTarget.value)}
          onKeyDown={(e) => {
            if (e.key !== 'Enter' || e.nativeEvent.isComposing || !words.trim()) return;
            e.preventDefault();
            if (found[0]) onChoose(found[0]);
          }}
        />
        <ClearButton words={words} onClear={() => setWords('')} />
      </div>
      <div ref={list} className="dz-insert-list">
        {onNone && !words.trim() && (
          <button type="button" className="dz-icon-none" onClick={onNone}>
            Take this icon off
          </button>
        )}
        <IconTiles icons={found} current={current ?? null} onChoose={onChoose} />
        {found.length === 0 && (
          <p className="dz-quiet" role="status">
            {`This kit has no icon for “${words.trim()}”. Try another word for it.`}
          </p>
        )}
      </div>
    </div>
  );
}

/** Which icon something has: it shows, and a press opens the grid. */
export function IconField({
  label,
  value,
  icons,
  required,
  own,
  onChange,
}: {
  label: string;
  value: Shared;
  icons: KitIcon[];
  required?: boolean;
  /** What the component shows by itself: the name of its icon, or nothing when that is not known. */
  own?: string | undefined;
  onChange: (name: string | null) => void;
}) {
  const [open, setOpen] = useState(false);
  const anchor = useRef<HTMLDivElement>(null);
  const name = plain(value);
  const icon = icons.find((i) => i.name === (name ?? own));
  const said = inCode(value)
    ? 'Set elsewhere'
    : name === null
      ? (icon?.label ?? (own === undefined ? 'None' : 'Its own'))
      : (icon?.label ?? iconLabel(String(name)));
  const choose = (to: string | null) => {
    setOpen(false);
    if (to !== name) onChange(to);
  };
  return (
    <div className="dz-property">
      <span className="dz-property-label" aria-hidden="true">
        {label}
      </span>
      <div ref={anchor} className="dz-anchor">
        <button
          type="button"
          className="dz-choice"
          data-unset={name === null || undefined}
          disabled={inCode(value)}
          aria-haspopup="dialog"
          aria-expanded={open}
          aria-label={`${label}: ${said}${name === null || icon ? '' : ', not in this kit'}`}
          onClick={() => setOpen(true)}
        >
          {icon && <IconPicture icon={icon} />}
          <span className="dz-choice-text">{said}</span>
          {name !== null && !icon && <span className="dz-off">Not in this kit</span>}
          <ChevronDown size={12} aria-hidden="true" />
        </button>
      </div>
      {open && (
        <Beside
          label={`${label}: choose an icon`}
          className="dz-icon-choice"
          anchor={anchor}
          onOpen={() => document.querySelector<HTMLElement>('.dz-icon-choice input')?.focus()}
          onPressElsewhere={() => {}}
          onClose={() => setOpen(false)}
        >
          <IconGrid
            icons={icons}
            current={name === null ? null : String(name)}
            onChoose={(i) => choose(i.name)}
            onNone={required || name === null ? undefined : () => choose(null)}
          />
        </Beside>
      )}
    </div>
  );
}

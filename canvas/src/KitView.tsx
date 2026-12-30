import { useEffect, useId, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { Button, IconButton, Menu, MenuRadioGroup, MenuRadioItem } from '@canvas/design';
import type { Editor, State } from './editor';
import { ChevronDown, ChevronRight, Redo2, Undo2, X } from './icons';
import { groupsOf, refusal, steppedValue, trialCss, typedValue, type KitToken } from './kit';
import { Mixer } from './Mixer';

/** Open from the start; the others are a press away. */
const OPEN = new Set(['color', 'font', 'size']);

/** The kit of the design: its colours, type and sizes, to look at and, where it is made, to change. */
const NEXT = 'design-canvas.kit-next';

/** The kit is open in the design that comes next in this tab, which is drawn to look at it. */
function keepKitOpen() {
  try {
    sessionStorage.setItem(NEXT, 'yes');
  } catch {
    // Without storage the person opens it there.
  }
}

/** Whether the kit was left open for this design. */
export function kitWasKept(): boolean {
  try {
    return sessionStorage.getItem(NEXT) !== null;
  } catch {
    return false;
  }
}

/** Only for the one design. */
export function forgetKept() {
  try {
    sessionStorage.removeItem(NEXT);
  } catch {
    // There is nothing to forget.
  }
}

export function Kit({
  editor,
  state,
  onInsert,
  onClose,
}: {
  editor: Editor;
  state: State;
  /** Shows the components, to put one on an artboard. */
  onInsert: () => void;
  onClose: () => void;
}) {
  const { kit, dark } = state;
  const { desk } = editor;
  const { about, making, canUndo, canRedo } = useSyncExternalStore(desk.subscribe, desk.getState);
  const groups = useMemo(() => (kit ? groupsOf(kit, dark) : []), [kit, dark]);
  const look = kit?.look;
  useEffect(() => {
    if (look) void desk.read();
  }, [desk, look]);
  // The words are about the kit on show, not the one before it.
  const now = about?.id === kit?.id ? about : null;
  const can = !!now && !now.fixed && editor.editable;
  const wrong = [...(now?.errors ?? []), ...(now?.warnings ?? [])];

  const specimen = async () => {
    const path = await desk.specimen();
    if (!path || path === editor.path) return;
    const link = new URL(location.href);
    link.searchParams.set('doc', `design:${path}`);
    keepKitOpen();
    location.assign(link);
  };

  return (
    <aside
      className="dz-properties"
      aria-label="Kit"
      data-region
      tabIndex={-1}
      onKeyDown={(e) => {
        // The kit's own changes, while the keyboard is here and there are any. A field that is being
        // typed in keeps its own.
        const way = undoes(e);
        if (!way || e.defaultPrevented || !(way === 'undo' ? canUndo : canRedo)) return;
        e.preventDefault();
        void desk.undo(way);
      }}
    >
      <div className="dz-kit-head">
        <h2>Kit</h2>
        {can && (
          <>
            <IconButton
              size="sm"
              label="Undo the change to the kit"
              disabled={!canUndo}
              onClick={() => void desk.undo('undo')}
            >
              <Undo2 size={14} aria-hidden="true" />
            </IconButton>
            <IconButton
              size="sm"
              label="Make the change to the kit again"
              disabled={!canRedo}
              onClick={() => void desk.undo('redo')}
            >
              <Redo2 size={14} aria-hidden="true" />
            </IconButton>
          </>
        )}
        <IconButton size="sm" label="Close the kit" onClick={onClose}>
          <X size={14} aria-hidden="true" />
        </IconButton>
      </div>
      {kit && <h3 className="dz-kit-name">{kit.name}</h3>}
      {now && (
        <div className="dz-kit-about">
          <p>
            Version {now.version}
            {now.description ? `. ${now.description}` : ''}
          </p>
          <p>
            {now.fixed ?? 'A change here goes into the kit, and into every design drawn with it.'}
          </p>
          {now.kits.length > 1 && !now.locked && !now.specimen && (
            <Menu
              align="end"
              label="Kit of this design"
              trigger={
                <button
                  type="button"
                  className="dz-choice"
                  disabled={!editor.editable}
                  aria-label={`Kit of this design: ${now.name}`}
                >
                  <span className="dz-choice-text">{now.name}</span>
                  <ChevronDown size={12} aria-hidden="true" />
                </button>
              }
            >
              <MenuRadioGroup
                value={now.id}
                onValueChange={(kit) => {
                  desk.leave();
                  editor.useKit(kit);
                }}
              >
                {now.kits.map((k) => (
                  <MenuRadioItem key={k.id} value={k.id}>
                    {k.name}
                  </MenuRadioItem>
                ))}
              </MenuRadioGroup>
            </Menu>
          )}
          {!now.specimen && (
            <>
              <Button size="sm" disabled={!editor.editable} onClick={onInsert}>
                See every component
              </Button>
              <p>
                To judge the kit as a whole, draw all of it: every color, size and component, as a
                new design that is saved in this project.
              </p>
            </>
          )}
          <Button
            size="sm"
            {...(now.specimen ? {} : { variant: 'secondary' as const })}
            disabled={making}
            onClick={() => void specimen()}
          >
            {making
              ? 'Drawing the kit'
              : now.specimen
                ? 'Draw these boards again'
                : 'Make a design of the kit'}
          </Button>
        </div>
      )}
      {wrong.length > 0 && (
        <Group title={`To look at (${wrong.length})`} open={!!now?.errors.length}>
          <ul className="dz-kit-wrong">
            {wrong.map((text) => (
              <li key={text}>{text}</li>
            ))}
          </ul>
        </Group>
      )}
      <div className="dz-kit-theme" role="group" aria-label="Theme">
        {[false, true].map((is) => (
          <button
            key={String(is)}
            type="button"
            aria-pressed={dark === is}
            onClick={() => dark !== is && editor.toggleDark()}
          >
            {is ? 'Dark' : 'Light'}
          </button>
        ))}
      </div>
      {groups.map((group) => (
        <Group key={group.id} title={group.title} open={OPEN.has(group.id)}>
          {group.tokens.map((token) => (
            <TokenRow
              // Another theme or kit has values of its own.
              key={`${kit!.id} ${token.theme} ${token.path}`}
              token={token}
              can={can}
              editor={editor}
            />
          ))}
        </Group>
      ))}
    </aside>
  );
}

function Group({
  title,
  open,
  children,
}: {
  title: string;
  open: boolean;
  children: React.ReactNode;
}) {
  return (
    <details className="dz-kit-group" open={open}>
      <summary>
        <ChevronRight size={12} aria-hidden="true" />
        <h3>{title}</h3>
      </summary>
      <div>{children}</div>
    </details>
  );
}

function TokenRow({ token, can, editor }: { token: KitToken; can: boolean; editor: Editor }) {
  const { desk } = editor;
  const [draft, setDraft] = useState<string | null>(null);
  // What was just set, until the kit has it, so the old value never flashes.
  const [sent, setSent] = useState<string | null>(null);
  /** Why what is typed cannot be the value. It stays, to be put right. */
  const [wrong, setWrong] = useState<string | null>(null);
  const why = useId();
  const sending = useRef(0);
  const drafting = useRef(false);
  drafting.current = draft !== null;
  const shows = draft ?? sent ?? token.shows;
  // Whether the artboards show a value of this row that is not written.
  const trying = useRef(false);
  const attempt = (value: string) => {
    trying.current = true;
    editor.tryStyles(trialCss(token, value, editor.getState().dark));
  };
  const settle = () => {
    if (trying.current) editor.tryStyles('');
    trying.current = false;
  };
  // The row can go in the middle of it, with the panel or for the other theme.
  useEffect(
    () => () => {
      if (trying.current) editor.tryStyles('');
    },
    [editor],
  );
  /** Whether the kit has it afterwards. */
  const save = async (typed: string): Promise<boolean> => {
    const value = typedValue(typed, token.value);
    // While a value is on its way, the one before it is a change too.
    const same = sending.current === 0 && JSON.stringify(value) === JSON.stringify(token.value);
    const refused = typed.trim() && !same ? refusal(token, value) : null;
    setWrong(refused);
    if (refused) {
      settle();
      return false;
    }
    setDraft(null);
    if (!typed.trim() || same) {
      settle();
      return true;
    }
    setSent(typed.trim());
    sending.current++;
    const worked = await desk.change(token, value);
    if (--sending.current > 0) return !!worked;
    setSent(null);
    // One that was refused is taken off again.
    if (!drafting.current) settle();
    return !!worked;
  };
  const [mixing, setMixing] = useState(false);
  const swatch = useRef<HTMLSpanElement>(null);
  // It does not open again by itself.
  if (mixing && !can) setMixing(false);
  const label = (
    <span className="dz-property-label" data-hint={token.name}>
      {token.label}
    </span>
  );
  return (
    <div className="dz-property dz-kit-token">
      {label}
      <span className="dz-kit-value">
        {token.colour && (
          <span ref={swatch} className="dz-anchor">
            {can ? (
              <button
                type="button"
                className="dz-swatch"
                style={{ background: shows }}
                aria-label={`Pick ${token.label}`}
                aria-haspopup="dialog"
                aria-expanded={mixing}
                onClick={() => setMixing(true)}
              />
            ) : (
              <span className="dz-swatch" style={{ background: shows }} />
            )}
          </span>
        )}
        {mixing && can && (
          <Mixer
            label={token.label}
            title={`Color for ${token.label}`}
            says="Every design with this kit takes the new color."
            anchor={swatch}
            // What was refused is no color to begin with.
            from={wrong === null ? shows : (sent ?? token.shows)}
            written
            rows={[]}
            onTry={(colour) => {
              setDraft(colour);
              setWrong(null);
              // One that is on its way stays until the kit has it.
              if (colour === null) {
                if (sending.current === 0) settle();
              } else attempt(colour);
            }}
            onSave={save}
            onClose={() => setMixing(false)}
          />
        )}
        <input
          className="dz-text"
          type="text"
          spellCheck={false}
          autoComplete="off"
          aria-label={token.label}
          value={shows}
          readOnly={!can}
          data-hint={token.shows}
          aria-invalid={wrong !== null || undefined}
          aria-describedby={wrong === null ? undefined : why}
          onChange={(e) => {
            setDraft(e.currentTarget.value);
            setWrong(null);
          }}
          onBlur={(e) => draft !== null && void save(e.currentTarget.value)}
          onKeyDown={(e) => {
            if (!can || e.nativeEvent.isComposing) return;
            // What is being typed has an undo of its own.
            if (draft !== null && undoes(e)) e.stopPropagation();
            else if (e.key === 'Enter') void save(e.currentTarget.value);
            else if (e.key === 'Escape' && (draft !== null || wrong !== null)) {
              setDraft(null);
              setWrong(null);
              settle();
              e.stopPropagation();
            } else if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
              const by = (e.key === 'ArrowUp' ? 1 : -1) * (e.shiftKey ? 10 : 1);
              const next = steppedValue(e.currentTarget.value, by);
              if (next === null) return;
              e.preventDefault();
              setDraft(next);
              setWrong(null);
              attempt(next);
            }
          }}
        />
      </span>
      {wrong !== null && (
        <p id={why} role="alert" className="dz-kit-refused">
          {wrong}
        </p>
      )}
    </div>
  );
}

/** Which way a key press goes through the changes, if it does. */
function undoes(e: React.KeyboardEvent): 'undo' | 'redo' | null {
  if (!(e.ctrlKey || e.metaKey) || e.altKey) return null;
  const key = e.key.toLowerCase();
  if (key === 'z') return e.shiftKey ? 'redo' : 'undo';
  return key === 'y' && !e.shiftKey ? 'redo' : null;
}

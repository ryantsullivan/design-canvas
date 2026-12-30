import { useRef } from 'react';
import { Dialog } from 'radix-ui';
import { IconButton, Kbd } from '@canvas/design';
import { shownKeys, type Command } from './commands';
import { useKeysBack } from './handBack';
import { X } from './icons';

/** What the pointer and the keys do on the canvas itself, which no command stands for. */
const IN_DESIGN: [string, string[]][] = [
  ['Go to the next artboard', ['Tab']],
  ['Go in, or edit words', ['Enter']],
  ['Make a new line in words', ['Enter']],
  ['Finish the words, or go out one step', ['Escape']],
  ['Move by one pixel, or change places', ['←', '→', '↑', '↓']],
  ['Move by ten pixels', ['Shift-←', 'Shift-→', 'Shift-↑', 'Shift-↓']],
  ['Pan', ['Space']],
  ['Show distances', ['Alt']],
  ['Drag a copy', ['Alt']],
  ['Drag without snapping', ['Mod']],
  ['Pick what is inside a card or a group', ['Mod']],
];

const ON_BOARD: [string, string[]][] = [
  ['Go to the next item', ['Tab']],
  ['Stop writing, or select nothing', ['Escape']],
  ['Move by 1, or by 10 with Shift', ['←', '→', '↑', '↓']],
  ['Make wider or narrower', ['Mod-→', 'Mod-←']],
  ['Make taller or shorter', ['Mod-↓', 'Mod-↑']],
  ['Drag a copy', ['Alt']],
  ['Pan', ['Space']],
  ['Drag without snapping', ['Mod']],
];
/** What the keys do in the list of layers. */
const IN_LAYERS: [string, string[]][] = [
  ['Move up or down', ['Alt-↑', 'Alt-↓']],
  ['Move into the one above', ['Alt-→']],
  ['Move out', ['Alt-←']],
];

/** Every key in one place. */
export function Shortcuts({
  commands,
  board,
  own,
  open,
  onOpenChange,
}: {
  commands: Command[];
  /** Whether it is about a board. */
  board?: boolean;
  /** What the keys do on a page that is neither a design nor a board. */
  own?: { name: string; list: [string, string[]][] };
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const list = useRef<HTMLDivElement>(null);
  const { leave, back } = useKeysBack();
  const groups = [...new Set(commands.filter((c) => c.keys).map((c) => c.group))];
  return (
    <Dialog.Root open={open} onOpenChange={onOpenChange}>
      <Dialog.Portal>
        <Dialog.Overlay className="dc-dialog-overlay" />
        <Dialog.Content
          className="dc-dialog dz-shortcuts"
          aria-describedby={undefined}
          onOpenAutoFocus={(e) => {
            // On the list, so the arrow keys scroll it and Escape has no tooltip to close first.
            e.preventDefault();
            leave();
            list.current?.focus();
          }}
          onCloseAutoFocus={back}
        >
          <header className="dc-dialog-header">
            <Dialog.Title className="dc-dialog-title">Keyboard shortcuts</Dialog.Title>
            <Dialog.Close asChild>
              <IconButton label="Close" size="sm">
                <X size={16} aria-hidden="true" />
              </IconButton>
            </Dialog.Close>
          </header>
          <div
            ref={list}
            className="dz-shortcut-list"
            tabIndex={0}
            role="group"
            aria-label="Shortcuts"
          >
            {(own
              ? [own]
              : board
                ? [{ name: 'On the board', list: ON_BOARD }]
                : [
                    { name: 'On the canvas', list: IN_DESIGN },
                    { name: 'In the layers', list: IN_LAYERS },
                  ]
            ).map(({ name, list }) => (
              <section key={name}>
                <h3>{name}</h3>
                <dl>
                  {list.map(([what, keys]) => (
                    <div key={what}>
                      <dt>{what}</dt>
                      <dd>
                        {keys.map((k) => (
                          <Kbd key={k} keys={k} />
                        ))}
                      </dd>
                    </div>
                  ))}
                </dl>
              </section>
            ))}
            {groups.map((group) => (
              <section key={group}>
                <h3>{group}</h3>
                <dl>
                  {commands
                    .filter((c) => c.group === group && c.keys)
                    .map((c) => (
                      <div key={c.id}>
                        <dt>{c.title}</dt>
                        <dd>
                          <Kbd keys={shownKeys(c.keys)} />
                        </dd>
                      </div>
                    ))}
                </dl>
              </section>
            ))}
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

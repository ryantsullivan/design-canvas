import { DropdownMenu } from 'radix-ui';
import { useEffect, type ReactNode, type SyntheticEvent } from 'react';
import type { Artboard } from './design';
import type { Editor, Checked } from './editor';
import { inWords } from './findings';
import { CircleAlert, TriangleAlert } from './icons';
import type { Finding } from './studio';

/** A finding's message, with the code in it set as code. */
const said = (message: string): ReactNode[] =>
  message.split('`').map((part, i) => (i % 2 === 1 ? <code key={i}>{part}</code> : part));

/** The list is drawn beside the stage but told to React as part of it, which would act on it too. */
const keep = (e: SyntheticEvent) => e.stopPropagation();

/** What is worth knowing, and no fault. */
const QUIET = new Set(['missing-state', 'tap-target', 'below-edge']);

/** The quiet things in a few words. */
function hintOf(told: Finding[]): string {
  const small = told.filter((f) => f.rule === 'tap-target').length;
  const pressed = `${small === 1 ? 'something is' : `${small} things are`} small to press`;
  const all = [
    ...(told.length > small ? ['its content goes on below the edge'] : []),
    ...(small > 0 ? [pressed] : []),
  ].join(', and ');
  return all.charAt(0).toUpperCase() + all.slice(1);
}

const count = (n: number, one: string, more: string) => `${n} ${n === 1 ? one : more}`;

/** What the list holds, in the same words on the mark, in its tooltip and as the name of the list. */
export function countOf(list: Finding[]): string {
  const quiet = list.filter((f) => QUIET.has(f.rule)).length;
  return [
    ...(list.length > quiet ? [count(list.length - quiet, 'finding', 'findings')] : []),
    ...(quiet > 0 ? [count(quiet, 'thing to know', 'things to know')] : []),
  ].join(' and ');
}

/**
 * How many things on an artboard do not follow the kit, beside its label, and the list of them. It
 * is not among the stops of the Tab key, which goes from artboard to artboard; it has a key of its own.
 */
export function Findings({
  editor,
  artboard,
  found,
  open,
}: {
  editor: Editor;
  artboard: Artboard;
  found: Checked;
  open: boolean;
}) {
  const { list, rev } = found;
  // A screen without its other states is unfinished, not wrong, and a kit's usual button is a little
  // small for a finger. Counted on the label, nearly every plain page would have a warning, and people
  // would learn to look past it. What is small to press has a quiet mark, and so has a screen that is longer
  // than its artboard, which many are on purpose. The list says all of it.
  const faults = list.filter((f) => !QUIET.has(f.rule));
  const told = list.filter((f) => f.rule !== 'missing-state');
  // With the last finding gone the list goes too, and does not come back by itself with the next one.
  useEffect(
    () => () => {
      if (editor.getState().reading === artboard.id) editor.set({ reading: null, hovered: null });
    },
    [editor, artboard.id],
  );
  if (told.length === 0 && !open) return null;
  const lacking = list.filter((f) => f.rule === 'missing-state');
  const quiet = told.filter((f) => QUIET.has(f.rule));
  const wrong = list.some((f) => f.severity === 'error');
  const Icon = wrong ? CircleAlert : TriangleAlert;
  const item = (f: Finding, i: number) => {
    const about = editor.aboutOf(artboard.id, f, rev);
    const dead = editor.deadLink(artboard.id, f);
    return (
      <DropdownMenu.Item
        key={`${f.rule} ${i}`}
        className="dc-menu-item dz-finding"
        data-wrong={f.severity === 'error' || undefined}
        onSelect={() => {
          if (dead) editor.removeLink(dead.id);
          else editor.goTo(artboard.id, f, rev);
        }}
        // The pointer and the arrow keys give a line the focus alike.
        onFocus={() => editor.set({ hovered: about && { artboard: artboard.id, key: about.key } })}
        onBlur={() => editor.set({ hovered: null })}
      >
        {f.severity === 'error' ? (
          <CircleAlert size={14} aria-label="Error" />
        ) : (
          <TriangleAlert size={14} aria-label="Warning" />
        )}
        <span className="dc-menu-option">
          {about && (
            <span className="dz-finding-name" dir="auto">
              {about.name}
            </span>
          )}
          {dead ? (
            <span>
              A link to “<bdi>{dead.to}</bdi>” starts on something that is not here any more. Press
              to remove the link.
            </span>
          ) : (
            <span>{said(inWords(f))}</span>
          )}
        </span>
      </DropdownMenu.Item>
    );
  };
  return (
    <DropdownMenu.Root
      modal={false}
      open={open}
      onOpenChange={(open) => {
        if (open) {
          // As with a press anywhere else outside the artboard.
          editor.player.stop();
          editor.set({ reading: artboard.id });
        }
        // By then the list of another artboard may be the open one.
        else if (editor.getState().reading === artboard.id)
          editor.set({ reading: null, hovered: null });
      }}
    >
      <DropdownMenu.Trigger asChild>
        <button
          type="button"
          className="dz-findings"
          data-wrong={wrong || undefined}
          data-quiet={faults.length === 0 || undefined}
          tabIndex={-1}
          aria-label={`${artboard.name}, ${countOf(list)}`}
          data-hint={
            faults.length > 0
              ? countOf(list)
              : told.length > 0
                ? hintOf(told)
                : 'What the design still lacks'
          }
          // The stage would take the press for one on the canvas.
          onPointerDown={keep}
          onDoubleClick={keep}
        >
          <Icon size={12} aria-hidden="true" />
          {faults.length > 0 && <span>{faults.length}</span>}
        </button>
      </DropdownMenu.Trigger>
      <DropdownMenu.Portal>
        <DropdownMenu.Content
          className="dc-menu dz-findings-list"
          align="start"
          sideOffset={6}
          collisionPadding={8}
          aria-label={`${artboard.name}, ${countOf(list)}`}
          onPointerDown={keep}
          onPointerMove={keep}
          onPointerUp={keep}
          onDoubleClick={keep}
          onKeyDown={keep}
          onCloseAutoFocus={(e) => {
            e.preventDefault();
            // Unless a press somewhere else has put the focus there by now.
            const at = document.activeElement;
            if (!at || at === document.body) editor.focusCanvas();
          }}
        >
          {faults.map(item)}
          {faults.length > 0 && quiet.length > 0 && (
            <DropdownMenu.Label className="dc-menu-label dz-findings-lacking">
              Good to know
            </DropdownMenu.Label>
          )}
          {quiet.map(item)}
          {lacking.length > 0 && (
            <DropdownMenu.Label className="dc-menu-label dz-findings-lacking">
              Not drawn yet
            </DropdownMenu.Label>
          )}
          {lacking.map(item)}
        </DropdownMenu.Content>
      </DropdownMenu.Portal>
    </DropdownMenu.Root>
  );
}

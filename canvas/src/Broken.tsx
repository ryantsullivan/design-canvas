// An artboard that cannot be drawn: said in plain words on the artboard and beside its name, with a way
// to have it repaired.
import { useState, useSyncExternalStore, type SyntheticEvent } from 'react';
import { AI_COMMANDS, Button } from '@canvas/design';
import { Popover } from 'radix-ui';
import type { Artboard } from './design';
import { Disclosure } from './Disclosure';
import { UNANSWERED, type Editor } from './editor';
import type { Box } from './geometry';
import { QuestionStatus } from './Comments';
import { Sparkles, TriangleAlert, Undo2 } from './icons';
import type { Diagnostic } from './studio';

/** It is drawn beside the stage but told to React as part of it, which would act on it too. */
const keep = (e: SyntheticEvent) => e.stopPropagation();

const exactly = ({ line, message }: Diagnostic) =>
  line > 0 ? `Line ${line}: ${message}` : message;

const silent = (errors: Diagnostic[]) => errors[0]?.message === UNANSWERED;

/** The button that asks Claude, and that it was asked, until it has answered. */
function AskToRepair({ editor, id }: { editor: Editor; id: string }) {
  const [asking, setAsking] = useState(false);
  useSyncExternalStore(editor.talk.subscribe, editor.talk.getState);
  const asked = editor.askedToRepair(id);
  return (
    <span role="status">
      {asked ? (
        <QuestionStatus talk={editor.talk} thread={asked.id} asked={asked.comments.at(-1)!} />
      ) : (
        <Button
          size="sm"
          disabled={asking}
          onClick={() => {
            setAsking(true);
            void editor.askToRepair(id).finally(() => setAsking(false));
          }}
        >
          <Sparkles size={14} aria-hidden="true" className="dz-ask" />
          Ask AI to repair it
        </Button>
      )}
    </span>
  );
}

interface About {
  editor: Editor;
  artboard: Artboard;
  errors: Diagnostic[];
}

function Explained({
  editor,
  artboard,
  errors,
  ways = true,
}: About & {
  /** Whether it has the buttons. */
  ways?: boolean;
}) {
  const drawn = editor.showsSomething(artboard.id);
  const [exact, setExact] = useState(false);
  return (
    <>
      <strong>This artboard cannot be drawn</strong>
      <p>
        Something in its code is wrong{drawn && ', so it shows how it looked before'}. Nothing is
        lost, and your other artboards are not affected.
      </p>
      {ways && editor.editable && (
        <div className="dz-broken-ways">
          <AskToRepair editor={editor} id={artboard.id} />
          <Button size="sm" onClick={() => void editor.undoClaudes()}>
            <Undo2 size={14} aria-hidden="true" />
            {AI_COMMANDS.undo}
          </Button>
        </div>
      )}
      <Disclosure name="What is wrong" open={exact} onOpenChange={setExact}>
        <ul className="dz-broken-exact">
          {errors.map((error, i) => (
            <li key={i}>{exactly(error)}</li>
          ))}
        </ul>
      </Disclosure>
    </>
  );
}

/** Beside the artboard's name: that it cannot be drawn, and behind it the rest. */
export function BrokenLabel(props: About) {
  const { editor, artboard, errors } = props;
  // It is asked again by itself, and nothing is wrong with the code.
  if (silent(errors))
    return (
      <span className="dz-problem" role="status" data-hint={UNANSWERED}>
        <TriangleAlert size={12} aria-hidden="true" />
        <span>{UNANSWERED}</span>
      </span>
    );
  return (
    <span className="dz-problem-at" role="status">
      <Popover.Root>
        <Popover.Trigger asChild>
          <button
            type="button"
            className="dz-problem"
            aria-label={`${artboard.name} cannot be drawn`}
            data-hint="This artboard cannot be drawn"
            onPointerDown={keep}
            onDoubleClick={keep}
            onKeyDown={keep}
          >
            <TriangleAlert size={12} aria-hidden="true" />
            <span>Cannot be drawn</span>
          </button>
        </Popover.Trigger>
        <Popover.Portal>
          <Popover.Content
            className="dc-menu dz-broken"
            align="start"
            sideOffset={6}
            collisionPadding={8}
            aria-label={`${artboard.name} cannot be drawn`}
            onPointerDown={keep}
            onPointerMove={keep}
            onPointerUp={keep}
            onDoubleClick={keep}
            onKeyDown={keep}
            onCloseAutoFocus={(e) => {
              e.preventDefault();
              const at = document.activeElement;
              if (!at || at === document.body) editor.focusCanvas();
            }}
          >
            <Explained {...props} />
          </Popover.Content>
        </Popover.Portal>
      </Popover.Root>
    </span>
  );
}

/** The room it takes on an artboard, in screen pixels. */
const ROOM = { w: 300, h: 220 };

/** On an artboard that has nothing to show: what is wrong, or from afar only that something is. */
export function BrokenArtboard({ editor, artboard, errors, box }: About & { box: Box }) {
  if (editor.showsSomething(artboard.id) || silent(errors)) return null;
  // What is beside its name has the rest, for the keyboard and a screen reader too.
  if (!hasRoom(box))
    return (
      <div
        className="dz-broken-place dz-broken-far"
        style={{ left: box.x, top: box.y, width: box.w, height: box.h }}
        aria-hidden="true"
      >
        <div style={{ padding: Math.min(8, box.w / 10, box.h / 10) }}>
          <TriangleAlert size={Math.min(24, box.w / 2, box.h / 2)} />
          {box.w >= 140 && box.h >= 80 && <span>Cannot be drawn</span>}
        </div>
      </div>
    );
  return (
    <div
      className="dz-broken-place"
      style={{ left: box.x, top: box.y, width: box.w, height: box.h }}
    >
      <div className="dz-broken" onPointerDown={keep} onDoubleClick={keep} onKeyDown={keep}>
        <Explained editor={editor} artboard={artboard} errors={errors} />
      </div>
    </div>
  );
}

const hasRoom = (box: { w: number; h: number }) => box.w >= ROOM.w && box.h >= ROOM.h;

/** Over the properties of the artboard. One with nothing to show has the buttons on itself, where they
 * fit. */
export function BrokenProperties(props: About & { zoom: number }) {
  const { editor, artboard, errors, zoom } = props;
  const shows = editor.showsSomething(artboard.id);
  const ways = shows || !hasRoom({ w: artboard.width * zoom, h: artboard.height * zoom });
  return (
    <div className="dz-errors" role="status">
      {silent(errors) ? <p>{UNANSWERED}</p> : <Explained {...props} ways={ways} />}
    </div>
  );
}

/** In place of a screen that is played, or shown at several widths. */
export const BrokenScreen = ({ problem }: { problem: string }) => (
  <p className="dz-screen-broken">
    {problem === UNANSWERED
      ? UNANSWERED
      : 'This screen cannot be drawn, because something in its code is wrong. Nothing is lost. Its artboard on the canvas has a way to repair it.'}
  </p>
);

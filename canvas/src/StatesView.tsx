// What a screen shows besides its best day: its states, each an artboard of its own, and the sample data
// it can be drawn with.
import { ToolbarSeparator } from '@canvas/design';
import type { Artboard } from './design';
import type { Editor, State } from './editor';
import { Pick, Section, SelectField } from './Fields';
import { Check, Plus, Sparkles } from './icons';
import { spaced } from './names';
import type { PlayedOn } from './player';
import { missingStates, sampleOf, screenOf, stateLabel, statesOf, withSuggested } from './states';

interface Props {
  editor: Editor;
  state: State;
}

/** The same for a design that is played, which can be in an export. */
interface Played {
  editor: PlayedOn;
  state: ReturnType<PlayedOn['getState']>;
}

/** The states of a screen: go to one, add one that is missing, or have Claude draw them. */
export function StatesSection({ editor, state, artboard }: Props & { artboard: Artboard }) {
  const { artboards } = state.design;
  const screen = screenOf(artboards, artboard);
  if (!screen) return null;
  const missing = missingStates(withSuggested(state.design), screen.id, state.kit?.states);
  return (
    <Section title="States">
      <div className="dz-states" role="group" aria-label={`States of ${screen.name}`}>
        {[screen, ...statesOf(artboards, screen.id)].map((a) => (
          <button
            key={a.id}
            type="button"
            className="dz-state"
            aria-pressed={a.id === artboard.id}
            data-hint={a.name}
            onClick={() => editor.showArtboard(a.id)}
          >
            {a.id === artboard.id && <Check size={12} aria-hidden="true" />}
            {a === screen ? 'As usual' : stateLabel(a.state ?? a.name)}
          </button>
        ))}
        {missing.map((value) => (
          <button
            key={value}
            type="button"
            className="dz-state"
            data-missing
            disabled={!editor.editable}
            aria-label={`Add ${stateLabel(value).toLowerCase()}`}
            data-hint={`Add a copy of ${screen.name} to draw this state on`}
            onClick={() => editor.addState(screen.id, value)}
          >
            <Plus size={12} aria-hidden="true" />
            {stateLabel(value)}
          </button>
        ))}
      </div>
      {editor.wantedStates(screen.id) && (
        <button
          type="button"
          className="dz-link dz-link-claude"
          disabled={!editor.editable}
          onClick={() => void editor.askForStates(screen.id)}
        >
          <Sparkles size={12} aria-hidden="true" className="dz-ask" />
          Ask AI to draw the missing ones
        </button>
      )}
    </Section>
  );
}

const options = (names: string[]) => names.map((n) => ({ value: n, label: spaced(n) }));

/** The sample data an artboard is drawn with, when it brings more than one set. */
export function SampleSection({ editor, state, artboard }: Props & { artboard: Artboard }) {
  const names = state.samples[artboard.id] ?? [];
  if (names.length < 2) return null;
  return (
    <Section title="Sample data">
      <SelectField
        label="Shows"
        required
        value={{ value: sampleOf(state, artboard.id)! }}
        options={options(names)}
        onChange={(name) => name !== null && editor.showSample(artboard.id, name)}
      />
    </Section>
  );
}

/** The same choice for a bar over the design. */
export function SamplePick({ editor, state, artboard }: Played & { artboard: string }) {
  const names = state.samples[artboard] ?? [];
  if (names.length < 2) return null;
  return (
    <Pick
      className="dz-playbar-select"
      label="Sample data"
      value={sampleOf(state, artboard)!}
      options={options(names)}
      onChange={(name) => editor.showSample(artboard, name)}
    />
  );
}

/** The states and the data of the screen that is played, for the bar. */
export function PlayedStates({ editor, state }: Played) {
  const { artboards } = state.design;
  const at = artboards.find((a) => a.id === state.playing?.at);
  const screen = at && screenOf(artboards, at);
  const all = screen ? [screen, ...statesOf(artboards, screen.id)] : [];
  const names = (at && state.samples[at.id]) ?? [];
  if (!at || (all.length < 2 && names.length < 2)) return null;
  return (
    <>
      <ToolbarSeparator />
      {all.length > 1 && (
        <Pick
          className="dz-playbar-select"
          label="State"
          value={at.id}
          options={all.map((a) => ({
            value: a.id,
            label: a === screen ? 'As usual' : stateLabel(a.state ?? a.name),
          }))}
          onChange={(id) => editor.player.jump(id)}
        />
      )}
      <SamplePick editor={editor} state={state} artboard={at.id} />
      <ToolbarSeparator />
    </>
  );
}

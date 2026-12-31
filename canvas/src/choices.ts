// What is chosen in a menu or a panel, as commands too, so that the command menu finds each by its words.
import type { Command } from './commands';
import type { ReviewState } from './decisions';
import type { Mode } from './design';
import type { Editor, State } from './editor';
import { spaced } from './names';
import { missingStates, sampleOf, screenOf, stateLabel, withSuggested } from './states';

const MODES: [Mode, string][] = [
  ['auto', 'AI changes: auto'],
  ['suggest', 'AI changes: always suggest'],
  ['direct', 'AI changes: edit directly'],
];

/** How the AI's changes land, as its menu in the top bar has it. */
export const modeCommands = (
  now: Mode,
  editable: boolean,
  says: Record<Mode, string>,
  choose: (mode: Mode) => void,
): Command[] =>
  MODES.map(([mode, title]) => ({
    id: `mode.${mode}`,
    title,
    about: mode === now ? `${says[mode]}, as now` : says[mode],
    group: 'Review',
    keys: '',
    keywords: ['mode', 'land', 'suggestions', 'approve', 'permission', 'ask first', 'Claude'],
    searched: true,
    enabled: editable && mode !== now,
    run: () => choose(mode),
  }));

const STATES: [ReviewState, string][] = [
  ['draft', 'Mark the design as a draft'],
  ['in-review', 'Mark the design as in review'],
  ['approved', 'Mark the design as approved'],
];

/** The states of the screen that is picked, the sample data that it shows, and where the design stands. */
export function choiceCommands(editor: Editor, state: State): Command[] {
  const { design, kit, samples } = state;
  const { editable, current } = editor;
  const screen = current && screenOf(design.artboards, current);
  const missing = screen ? missingStates(withSuggested(design), screen.id, kit?.states) : [];
  const names = (current && Object.hasOwn(samples, current.id) && samples[current.id]) || [];
  const shown = current && sampleOf(state, current.id);
  const command = (id: string, title: string, keywords: string[], run: () => void): Command => ({
    id,
    title,
    group: 'Edit',
    keys: '',
    keywords,
    searched: true,
    enabled: editable,
    run,
  });
  return [
    ...missing.map((value) =>
      command(
        `state.${value}`,
        `Add a state: ${stateLabel(value).toLowerCase()}`,
        ['state', 'screen', 'draw', 'missing', value],
        () => editor.addState(screen!.id, value),
      ),
    ),
    ...(screen && editor.wantedStates(screen.id)
      ? [
          command('states.ask', 'Ask AI to draw the missing states', ['state', 'screen'], () => {
            void editor.askForStates(screen.id);
          }),
        ]
      : []),
    ...(names.length > 1 ? names : [])
      .filter((name) => name !== shown)
      .map((name) => ({
        ...command(
          `sample.${name}`,
          `Show the sample data “${spaced(name)}”`,
          ['data', 'sample', 'switch', 'set', 'content'],
          () => editor.showSample(current!.id, name),
        ),
        // It only changes what this person sees.
        enabled: true,
      })),
    ...STATES.map(([to, title]) => ({
      ...command(
        `review.${to}`,
        title,
        ['review', 'status', 'state', 'approve', 'stands', 'ready'],
        () => void editor.decide({ state: to }),
      ),
      group: 'Review' as const,
      enabled: editable && design.review.state !== to,
    })),
  ];
}

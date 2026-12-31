import { expect, it } from 'vitest';
import { stepsBack, undoneNow } from '../src/wordSteps';

const event = (inputType: string) => ({ inputType }) as InputEvent;

it('counts what is taken back of the words, until new ones are typed', () => {
  const after = (...types: string[]) => types.map(event).reduce(undoneNow, 0);
  expect(after('insertText', 'historyUndo', 'historyUndo')).toBe(2);
  expect(after('historyUndo', 'historyUndo', 'historyRedo')).toBe(1);
  expect(after('historyUndo', 'insertText')).toBe(0);
});

it('brings back just that, also when the last undo changed something else', () => {
  const answers = (...all: boolean[]) => {
    let asked = 0;
    const redo = () => all[asked++] ?? true;
    return [redo, () => asked] as const;
  };
  const [own, ownAsked] = answers(true, true);
  expect(stepsBack(2, own)).toBe(2);
  expect(ownAsked()).toBe(2);
  // The first one puts back what is not of these words.
  const [other, otherAsked] = answers(false, true, true);
  expect(stepsBack(2, other)).toBe(2);
  expect(otherAsked()).toBe(3);
  const [none, noneAsked] = answers();
  expect(stepsBack(0, none)).toBe(0);
  expect(noneAsked()).toBe(0);
});

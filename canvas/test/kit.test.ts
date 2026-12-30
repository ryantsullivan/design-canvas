import { expect, it, vi } from 'vitest';
import type { Beside } from '../src/undo';
import { KitDesk, groupsOf, refusal, steppedValue, trialCss, typedValue } from '../src/kit';
import { Refused, type KitInfo, type Studio, type TokenChange } from '../src/studio';

const token = ($value: unknown) => ({ $value });
const kit = (accent = '#111111') =>
  ({
    id: 'acme',
    look: accent,
    tokens: {
      base: {
        font: { sans: token(['Acme Sans', 'serif']) },
        shadow: { md: token('0 1px 2px red') },
      },
      light: {
        color: { accent: token(accent), 'chart-1': token('#222222'), comment: token('#333333') },
      },
      dark: { color: { accent: token('#eeeeee') }, shadow: { md: token('none') } },
    },
  }) as unknown as KitInfo;

it('groups the tokens of one theme, with the file each stands in', () => {
  const shown = (dark: boolean) =>
    groupsOf(kit(), dark).map((g) => [
      g.id,
      ...g.tokens.map((t) => `${t.theme} ${t.name}: ${t.shows}`),
    ]);
  expect(shown(false)).toEqual([
    ['color', 'light --color-accent: #111111'],
    ['font', "base --font-sans: 'Acme Sans', serif"],
    ['shadow', 'base --shadow-md: 0 1px 2px red'],
    ['chart', 'light --color-chart-1: #222222'],
    ['canvases', 'light --color-comment: #333333'],
  ]);
  expect(shown(true)[0]).toEqual(['color', 'dark --color-accent: #eeeeee']);
  expect(shown(true)[2]).toEqual(['shadow', 'dark --shadow-md: none']);
});

it('reads what is typed as the kind of value there was', () => {
  expect(typedValue(' 500 ', 400)).toBe(500);
  expect(typedValue('bold', 400)).toBe('bold');
  expect(typedValue(' #fff ', '#000')).toBe('#fff');
  expect(typedValue(`'Acme, Inc', "B C", serif`, ['A'])).toEqual(['Acme, Inc', 'B C', 'serif']);
  expect(typedValue('cubic-bezier(0, 0, .2, 1)', [0, 0, 1, 1])).toEqual([0, 0, 0.2, 1]);
  expect(typedValue('ease-in', [0, 0, 1, 1])).toBe('ease-in');
});

it('steps a number and keeps its unit', () => {
  expect(steppedValue('0.75rem', 1)).toBe('0.8125rem');
  expect(steppedValue('8px', -10)).toBe('0px');
  expect(steppedValue('400', 1)).toBe('500');
  expect(steppedValue('-0.02em', -1)).toBe('-0.025em');
  expect(steppedValue('none', 1)).toBeNull();
});

it('tries a colour only in its own theme', () => {
  const [colors] = groupsOf(kit(), true);
  const css = trialCss(colors!.tokens[0]!, '#abcdef', true);
  expect(css.match(/\[data-theme='dark'\]\{--color-accent:#abcdef\}/g)).toHaveLength(2);
  // What only the light file has, the dark theme shows too.
  const light = { ...colors!.tokens[0]!, theme: 'light' as const };
  expect(trialCss(light, '#abcdef', true)).not.toContain('data-theme');
  expect(trialCss(light, '#abcdef', false)).toContain("[data-theme='light']");
});

/** A desk on a studio that keeps one colour. */
function desk() {
  let now = kit();
  const tell = vi.fn();
  const steps: Record<'undo' | 'redo', () => Promise<Beside>>[] = [];
  const changeTokens = vi.fn((_: string, changes: TokenChange[]) => {
    const [change] = changes;
    if (change!.from !== now.look) return Promise.reject(new Refused('Changed meanwhile.', true));
    // Nothing of its own to begin with, so going back takes it out.
    const own = now.look === '#111111' ? null : change!.from;
    now = kit((change!.to as string | null) ?? '#111111');
    return Promise.resolve([own]);
  });
  const about = () => Promise.resolve({ id: shown.id, specimen: true });
  const specimen = vi.fn(() => Promise.resolve('designs/acme-specimen'));
  let shown = now;
  const made = new KitDesk(
    { changeTokens, about, specimen } as unknown as Studio,
    {
      kit: () => shown,
      reload: () => Promise.resolve(void (shown = now)),
      tell,
      speak: () => {},
      step: (undo, redo) => {
        steps.push({ undo, redo });
        return () => null;
      },
    },
    (_, css) => css.startsWith('#'),
  );
  const accent = () => groupsOf(shown, false)[0]!.tokens[0]!;
  /** Somebody else changes the file; the page shows it once it has asked. */
  const other = (accent: string) => (now = shown = kit(accent));
  const swap = (id: string) => (shown = { ...shown, id });
  return { made, accent, tell, steps, changeTokens, specimen, other, swap };
}

it('writes changes one after the other, and takes them back and makes them again', async () => {
  const { made, accent, changeTokens } = desk();
  await Promise.all([made.change(accent(), '#222222'), made.change(accent(), '#333333')]);
  expect(changeTokens.mock.calls.map(([, [c]]) => [c!.from, c!.to])).toEqual([
    ['#111111', '#222222'],
    ['#222222', '#333333'],
  ]);
  await made.undo('undo');
  expect(accent().value).toBe('#222222');
  await made.undo('undo');
  expect(changeTokens.mock.lastCall![1][0]!.to).toBeNull();
  expect(made.getState()).toMatchObject({ canUndo: false, canRedo: true });
  await made.undo('redo');
  await made.undo('redo');
  expect(accent().value).toBe('#333333');
  await made.undo('redo');
  expect(made.getState()).toMatchObject({ canUndo: true, canRedo: false });
});

it('is a step of the page too, whichever of the two takes it back', async () => {
  const { made, accent, steps } = desk();
  await made.change(accent(), '#222222');
  await made.change(accent(), '#333333');
  expect(steps).toHaveLength(2);
  // From the page.
  expect(await steps[1]!.undo()).toBe('done');
  expect(accent().value).toBe('#222222');
  expect(await steps[1]!.undo()).toBe('done');
  expect(accent().value).toBe('#222222');
  // From the panel, once the page does not know the step any more.
  await made.undo('redo');
  expect(accent().value).toBe('#333333');
  expect(steps).toHaveLength(3);
  await Promise.all([made.undo('undo'), made.undo('undo')]);
  expect(accent().value).toBe('#111111');
  expect(made.getState()).toMatchObject({ canUndo: false, canRedo: true });
});

it('says why a change was refused, and has nothing to undo', async () => {
  const { made, accent, tell } = desk();
  await made.change(accent(), 'bad');
  expect(tell).toHaveBeenCalledWith('“bad” is not a color. Write one such as #0b5d4b.');
  expect(made.getState().canUndo).toBe(false);
  await made.change(accent(), '#444444');
  expect(accent().value).toBe('#444444');
});

it('leaves a newer change by somebody else alone, and goes on to the undo before it', async () => {
  const { made, accent, tell, other } = desk();
  await made.change(accent(), '#222222');
  await made.change(accent(), '#333333');
  other('#444444');
  await made.undo('undo');
  expect(tell).toHaveBeenCalledWith('Changed meanwhile.');
  expect(accent().value).toBe('#444444');
  other('#222222');
  await made.undo('undo');
  expect(accent().value).toBe('#111111');
});

it('keeps an undo that failed for another reason', async () => {
  const { made, accent, changeTokens } = desk();
  await made.change(accent(), '#222222');
  changeTokens.mockRejectedValueOnce(new Refused('The disk is full.'));
  await made.undo('undo');
  expect(made.getState().canUndo).toBe(true);
  await made.undo('undo');
  expect(accent().value).toBe('#111111');
});

it('never takes a change to one kit back in another', async () => {
  const { made, accent, changeTokens, swap } = desk();
  await made.change(accent(), '#222222');
  swap('birch');
  await made.undo('undo');
  expect(changeTokens).toHaveBeenCalledTimes(1);
  expect(made.getState().canUndo).toBe(false);
});

it('makes the specimen new after a change that came before the page knew it was one', async () => {
  vi.useFakeTimers();
  try {
    const { made, accent, specimen } = desk();
    await made.change(accent(), '#222222');
    await vi.advanceTimersByTimeAsync(5000);
    expect(specimen).not.toHaveBeenCalled();
    await made.read();
    await vi.advanceTimersByTimeAsync(5000);
    expect(specimen).toHaveBeenCalledTimes(1);
    await made.read();
    await vi.advanceTimersByTimeAsync(5000);
    expect(specimen).toHaveBeenCalledTimes(1);
  } finally {
    vi.useRealTimers();
  }
});

it('asks the browser whether a value can be used', () => {
  const asked: string[] = [];
  const no = (property: string, css: string) => !asked.push(`${property}: ${css}`);
  const [color, font, shadow] = groupsOf(kit(), false).map((g) => g.tokens[0]!);
  expect(refusal(color!, 'bluish', no)).toContain('not a color');
  expect(refusal(font!, ['A B', 'serif'], no)).toContain(
    "Write a value such as 'Acme Sans', serif.",
  );
  expect(refusal({ ...shadow!, path: 'size.md' }, '16', no)).toContain('“16”');
  expect(refusal({ ...shadow!, path: 'other.md' }, 'x', no)).toBeNull();
  expect(asked).toEqual(['color: bluish', "font-family: 'A B', serif", 'padding-left: 16']);
});

// The controls an artboard declares with `export const tweaks`, and the values they give it as props.

/** A tweak as the compiler reads it from the code. Its value is plain data of any shape. */
export interface Declared {
  name: string;
  value: unknown;
}

export type TweakValue = number | string | boolean;

interface Of<Type extends string, Value> {
  name: string;
  label: string;
  type: Type;
  /** What it is until the person chooses. */
  value: Value;
}
export type Slider = Of<'slider', number> & {
  min: number;
  max: number;
  step: number;
  unit?: string;
};
export type Select = Of<'select', number | string> & { options: (number | string)[] };
export type Tweak = Slider | Select | Of<'color', string> | Of<'toggle', boolean>;

const words = (name: string) => {
  const text = name.replace(/([a-z\d])([A-Z])/g, '$1 $2').toLowerCase();
  return text[0]!.toUpperCase() + text.slice(1);
};

const isNumber = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);

/** The names a prop can have. React keeps `key` and `ref` to itself, and `children` is not one to set.
 * `sample` is the data an artboard is drawn with. */
const isName = (name: string) =>
  /^[A-Za-z_$][\w$]*$/.test(name) && !['key', 'ref', 'children', 'sample'].includes(name);

/** The step of a slider that names none: whole numbers, or about a hundredth of a finer range. */
const stepFor = (min: number, max: number, value: number) =>
  [min, max, value].every(Number.isInteger) && max - min > 1
    ? 1
    : 10 ** Math.floor(Math.log10((max - min) / 50));

const decimals = (n: number) => {
  const [, part = '', power = '0'] = /^-?\d*\.?(\d*)(?:e([+-]?\d+))?$/.exec(String(n)) ?? [];
  return Math.min(20, Math.max(0, part.length - Number(power)));
};

/** The nearest value a slider can stand at. */
export function snapped({ min, max, step }: Pick<Slider, 'min' | 'max' | 'step'>, n: number) {
  const last = Math.floor((max - min) / step + 1e-6);
  const at = Math.min(last, Math.max(0, Math.round((n - min) / step)));
  return Number((min + at * step).toFixed(Math.max(decimals(min), decimals(step))));
}

function read({ name, value: said }: Declared): Tweak | null {
  if (!isName(name) || !said || typeof said !== 'object') return null;
  const t = said as Record<string, unknown>;
  const { type, value } = t;
  const own = { name, label: typeof t.label === 'string' && t.label ? t.label : words(name) };
  if (type === 'slider') {
    const { min, max, unit } = t;
    if (!isNumber(min) || !isNumber(max) || !isNumber(value) || min >= max) return null;
    const { step = stepFor(min, max, value) } = t;
    if (!isNumber(step) || step <= 0) return null;
    if (Math.abs(snapped({ min, max, step }, value) - value) > step * 1e-6) return null;
    return { ...own, type, value, min, max, step, ...(typeof unit === 'string' ? { unit } : {}) };
  }
  if (type === 'select') {
    if (!Array.isArray(t.options)) return null;
    const options = t.options.filter((o) => typeof o === 'string' || isNumber(o));
    const start = options.find((o) => o === value);
    if (start === undefined || options.length < t.options.length) return null;
    return { ...own, type, value: start, options };
  }
  if (type === 'color') return typeof value === 'string' ? { ...own, type, value } : null;
  if (type === 'toggle') return typeof value === 'boolean' ? { ...own, type, value } : null;
  return null;
}

/**
 * The controls to show. One that is not written as docs/FORMAT.md says is left out, and the engine
 * tells Claude why (`tweak_problem` in crates/design-canvas/src/code.rs).
 */
export const tweaksOf = (declared: Declared[]): Tweak[] => declared.flatMap((d) => read(d) ?? []);

/** What a tweak is now: the value chosen, when the control still offers it, or else its default. */
export function valueOf(tweak: Tweak, chosen: unknown): TweakValue {
  if (tweak.type === 'slider') return isNumber(chosen) ? snapped(tweak, chosen) : tweak.value;
  if (tweak.type === 'select') return tweak.options.find((o) => o === chosen) ?? tweak.value;
  return typeof chosen === typeof tweak.value ? (chosen as string | boolean) : tweak.value;
}

/** The props an artboard gets from its tweaks. */
export const propsOf = (declared: Declared[], chosen: Record<string, unknown> = {}) =>
  Object.fromEntries(tweaksOf(declared).map((t) => [t.name, valueOf(t, chosen[t.name])]));

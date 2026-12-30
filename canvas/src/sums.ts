// What a person types in a field for a number: the number itself, or a sum such as 300+26.

/** What it comes to, or null when it is neither. A comma counts as a point, and `px` or the field's own
 * `unit` may stand after a number. */
export function sumOf(typed: string, unit = ''): number | null {
  const text = typed
    .trim()
    .toLowerCase()
    .replaceAll(',', '.')
    .replaceAll('−', '-')
    .replaceAll('×', '*');
  const units = ['px', ...(unit ? [unit] : [])];
  let at = 0;
  const skip = () => {
    while (text[at] === ' ') at++;
  };
  const takes = (signs: string) => {
    skip();
    return at < text.length && signs.includes(text[at]!) ? text[at++]! : null;
  };
  const one = (): number => {
    if (takes('-')) return -one();
    if (takes('+')) return one();
    if (takes('(')) {
      const inner = sum();
      return takes(')') ? inner : NaN;
    }
    skip();
    const digits = /^(\d+\.?\d*|\.\d+)/.exec(text.slice(at))?.[0];
    if (!digits) return NaN;
    at += digits.length;
    skip();
    const after = units.find((u) => text.startsWith(u, at));
    if (after) at += after.length;
    return Number(digits);
  };
  const product = (): number => {
    let all = one();
    for (let sign = takes('*/'); sign; sign = takes('*/'))
      all = sign === '*' ? all * one() : all / one();
    return all;
  };
  const sum = (): number => {
    let all = product();
    for (let sign = takes('+-'); sign; sign = takes('+-'))
      all = sign === '+' ? all + product() : all - product();
    return all;
  };
  const all = sum();
  skip();
  if (at < text.length || !Number.isFinite(all)) return null;
  if (/^-?[\d.]+\D*$/.test(text)) return all;
  // A sum is to the hundredth, since a third of something has no end.
  return Math.round(all * 100) / 100;
}

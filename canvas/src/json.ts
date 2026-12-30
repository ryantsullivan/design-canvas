// Values as JSON, whatever order their fields are in: the page and the engine each have their own.

/** A value with the fields of its objects in one order. */
const ordered = (_: string, value: unknown): unknown =>
  value && typeof value === 'object' && !Array.isArray(value)
    ? Object.fromEntries(Object.entries(value).sort(([a], [b]) => (a < b ? -1 : 1)))
    : value;

export const inOneOrder = (value: unknown): string | undefined => JSON.stringify(value, ordered);

export const equal = (a: unknown, b: unknown): boolean =>
  a === b || (typeof a === 'object' && typeof b === 'object' && inOneOrder(a) === inOneOrder(b));

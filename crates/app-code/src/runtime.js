// Runs the files of a bundle, each when it is first asked for. `lib.rs` writes these before it:
/* global shared, entries, files */
// and this after it:
/* global names */
const process = {
  env: { NODE_ENV: 'production' },
  browser: true,
  version: '',
  platform: 'browser',
  argv: [],
  cwd: () => '/',
  nextTick: (run, ...rest) => void Promise.resolve().then(() => run(...rest)),
};
const made = [];
/** For a renderer without a graphics card: what some files export instead, by number. */
const replaced = {};
export const replace = (link, parts) => void (replaced[link] = parts);
function get(link) {
  if (link === false) return {};
  if (typeof link === 'string') return shared[link];
  if (made[link]) return made[link].exports;
  const [name, links, run] = files[link];
  const module = (made[link] = { exports: {} });
  const require = (asked) => {
    const found = Object.hasOwn(links, asked) ? links[asked] : null;
    if (found !== null) return get(found);
    const error = new Error(`${name} asks for ${asked}, which is not in this design.`);
    error.code = 'MODULE_NOT_FOUND';
    throw error;
  };
  try {
    run.call(module.exports, module, module.exports, require, process);
  } catch (error) {
    made[link] = undefined;
    throw error;
  }
  if (Object.hasOwn(replaced, link)) {
    // An export of a module can be read but not set, so this is another object with all of them.
    const parts = Object.getOwnPropertyDescriptors({ ...replaced[link] });
    const all = Object.getOwnPropertyDescriptors(module.exports);
    module.exports = Object.defineProperties({}, { ...all, ...parts });
  }
  return module.exports;
}
/** What a file of the app exports, by name. */
export function load(from) {
  const all = get(entries[from]);
  const own = all?.__esModule ? all : Object.assign(Object.create(all ?? null), { default: all });
  for (const name of names[from])
    if (own[name] === undefined) {
      const has = Object.keys(all ?? {}).filter((n) => n !== '__esModule');
      const there = has.length > 0 ? `It has: ${has.join(', ')}.` : 'It exports nothing.';
      throw new Error(`${from} has no export called ${name}. ${there}`);
    }
  return own;
}

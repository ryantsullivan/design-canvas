// Whether a component can be given a style. One that takes none leaves out what is written on it, so a new
// size or color would go into the code and change nothing.

/** The function that draws, also of one that is wrapped with `memo` or `forwardRef`. */
function drawing(type: unknown): unknown {
  if (typeof type !== 'object' || type === null) return type;
  const { type: inner, render } = type as { type?: unknown; render?: unknown };
  return drawing(inner ?? render);
}

/** The first of what a function takes, as written, and what comes after it. */
function taken(code: string): [string, string] | null {
  const alone = /^(?:async\s+)?([\w$]+)\s*=>/.exec(code);
  if (alone) return [alone[1]!, code.slice(alone[0].length)];
  const start = code.indexOf('(') + 1;
  if (start === 0) return null;
  let deep = 0;
  for (let i = start; i < code.length; i++) {
    // Brackets in words are none.
    const quoted = /^(["'`])(?:\\[^]|(?!\1)[^\\])*\1/.exec(code.slice(i, i + 1000));
    if (quoted) i += quoted[0].length - 1;
    else if ('({['.includes(code[i]!)) deep++;
    else if (deep === 0 && ',)'.includes(code[i]!))
      return [code.slice(start, i).trim(), code.slice(i + 1)];
    else if (')}]'.includes(code[i]!)) deep--;
  }
  return null;
}

/** Whether a component surely does nothing with a style. When its code does not tell, it may take one. */
export function takesNoStyle(type: unknown): boolean {
  const draw = drawing(type);
  if (typeof draw !== 'function' || draw.prototype?.isReactComponent) return false;
  const code = Function.prototype.toString.call(draw);
  // One that was made with `bind` does not show its code.
  if (code.includes('[native code]')) return false;
  const [props, rest] = taken(code) ?? [];
  if (props === undefined || rest === undefined) return false;
  if (props === '') return !/\barguments\b/.test(rest);
  if (props.startsWith('{')) return !/\.\.\.|\bstyle\b/.test(props);
  if (!/^[\w$]+$/.test(props)) return false;
  // Each use has to name another prop, since one that is handed on as a whole can end anywhere.
  const uses = rest
    .split(new RegExp(`(?<![\\w$.])${props.replaceAll('$', '\\$')}(?![\\w$])`))
    .slice(1);
  return uses.every((after) => /^\??\.(?!style\b)[\w$]+/.test(after));
}

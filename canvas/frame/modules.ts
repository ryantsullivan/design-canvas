// What an artboard and the kit import by name. The frame loads nothing, so React is handed to them from
// this script, and the kit from the code the page sent, each as a small module of its own.
import * as React from 'react';
import * as Jsx from 'react/jsx-runtime';
import * as ReactDOM from 'react-dom';
import * as Client from 'react-dom/client';
import { parse } from 'es-module-lexer/js';
import { typeOf, withFiles } from './assets';

type Make = (type: unknown, props: unknown, ...rest: unknown[]) => unknown;
const filling =
  (make: unknown): Make =>
  (type, props, ...rest) =>
    (make as Make)(typeOf(type), withFiles(type, props), ...rest);

/** A copy of an element may be given another style, with other files in it. */
const cloneElement = ((element: React.ReactElement, props: unknown, ...rest: React.ReactNode[]) =>
  React.cloneElement(
    element,
    withFiles('', props) as object,
    ...rest,
  )) as typeof React.cloneElement;

const same = (a: object, b: object) => {
  const [one, other] = [a, b] as Record<string, unknown>[];
  const names = Object.keys(one!);
  return (
    names.length === Object.keys(other!).length &&
    names.every((n) => Object.hasOwn(other!, n) && Object.is(one![n], other![n]))
  );
};
/** While a file that has come is put into styles, nothing counts as drawn already. */
let filing = false;
export function drawAll(draw: () => void) {
  filing = true;
  try {
    draw();
  } finally {
    filing = false;
  }
}
const memo = ((component: React.FunctionComponent, equal?: typeof same | null) =>
  React.memo(component, (a, b) => !filing && (equal ?? same)(a, b))) as typeof React.memo;

const SHARED: Record<string, object> = {
  react: { ...React, createElement: filling(React.createElement), cloneElement, memo },
  'react/jsx-runtime': { ...Jsx, jsx: filling(Jsx.jsx), jsxs: filling(Jsx.jsxs) },
  'react-dom': { ...ReactDOM },
  'react-dom/client': { ...Client },
};

const HELD = '__shared';

export const moduleOf = (code: string) =>
  URL.createObjectURL(new Blob([code], { type: 'text/javascript' }));

const pictures = new Map<string, string>();
/** A module that gives the name of one of the design's files, for a tag to show. */
function pictureModule(src: string): string {
  const url = pictures.get(src) ?? moduleOf(`export default ${JSON.stringify(src)};`);
  pictures.set(src, url);
  return url;
}

/** The part of the app that an artboard uses, once it has come. */
export interface AppCode {
  /** The module it is in, which gives what a file of the app exports. */
  url: string;
  css: string;
}

/** What to ask the page for: what the last line of an artboard's code says that it uses of the app. */
export function appOf(code: string): string | null {
  const mark = '\n//# app=';
  const at = code.lastIndexOf(mark);
  return at < 0 ? null : `@repo:${code.slice(at + mark.length).trim()}`;
}

const apps = new Map<string, AppCode>();
const comingApps = new Map<
  string,
  { done: (file: Blob) => void; failed: (error: Error) => void }
>();

/** The code of the app by the name `appOf` gave, which `ask` asks the page for once. */
export async function appCode(name: string, ask: (name: string) => void): Promise<AppCode> {
  const known = apps.get(name);
  if (known) return known;
  // A load that is overtaken by the next one leaves its question to that one.
  const file = await new Promise<Blob>((done, failed) => {
    const before = comingApps.get(name);
    comingApps.set(name, {
      done: (file) => (before?.done(file), done(file)),
      failed: (error) => (before?.failed(error), failed(error)),
    });
    if (!before) ask(name);
  });
  const url = URL.createObjectURL(new Blob([file], { type: 'text/javascript' }));
  const { css } = (await import(/* @vite-ignore */ url)) as { css: string };
  const app = { url, css };
  apps.set(name, app);
  return app;
}

/** Take a file from the page if it is the code of the app. */
export function takeApp(name: string, file: Blob | null): boolean {
  if (!name.startsWith('@repo:')) return false;
  const waiting = comingApps.get(name);
  comingApps.delete(name);
  if (file) waiting?.done(file);
  else waiting?.failed(new Error("The app's components could not be loaded."));
  return true;
}

/** A module with the names that an artboard takes from one file of the app. */
function appModule(app: AppCode, from: string, names: string[]): string {
  const all = names.map((name, i) => `const v${i} = all[${JSON.stringify(name)}];`);
  const out = names.map((name, i) => `v${i} as ${name}`);
  return moduleOf(
    `import { load } from ${JSON.stringify(app.url)};\n` +
      `const all = load(${JSON.stringify(from)});\n` +
      `${all.join('\n')}\nexport { ${out.join(', ')} };\n`,
  );
}

/** Code with some of its imports pointed elsewhere: at what `to` gives for the name, if anything. */
async function pointed(
  code: string,
  to: (from: string) => string | undefined | Promise<string>,
): Promise<string> {
  let out = '';
  let at = 0;
  for (const { n: from, s, e, d } of parse(code)[0]) {
    const url = d === -1 && from !== undefined && (await to(from));
    if (!url) continue;
    out += code.slice(at, s) + url;
    at = e;
  }
  return out + code.slice(at);
}

/** Each library as a module, once: an artboard that is loaded again goes on with the same one. */
const libraries = new Map<string, Promise<string>>();

function libraryModule(name: string, given: Record<string, Blob>): Promise<string> | undefined {
  const known = libraries.get(name);
  if (known || !Object.hasOwn(given, name)) return known;
  const made = given[name]!.text()
    .then((code) => pointed(code, (from) => libraryModule(from, given)))
    .then(moduleOf);
  libraries.set(name, made);
  return made;
}

/**
 * An artboard's compiled code as a module. A blob has no folder, so `../assets/team.jpg` could not be
 * found from it: each such import is pointed at a module that gives the file's name. The imports of
 * `given`, the libraries that came with it, are pointed at theirs, and each of the app's at one that
 * gives what it exports.
 */
export async function artboardModule(
  code: string,
  given: Record<string, Blob>,
  app: AppCode | null,
): Promise<string> {
  const wanted = app && appOf(code);
  const want = wanted
    ? (JSON.parse(wanted.slice('@repo:'.length)) as { want: Record<string, string[]> }).want
    : {};
  return moduleOf(
    await pointed(code, (from) => {
      if (app && Object.hasOwn(want, from)) return appModule(app, from, want[from]!);
      if (from.startsWith('../assets/')) return pictureModule(from.slice('../'.length));
      return libraryModule(from, given);
    }),
  );
}

/** Make every shared module and the kit importable by name. Before any module is loaded, and once. */
export function share(kit: string) {
  Object.defineProperty(globalThis, HELD, { value: SHARED });
  const imports: Record<string, string> = { '@kit': moduleOf(kit) };
  for (const [name, module] of Object.entries(SHARED)) {
    const names = Object.keys(module).filter(
      (n) => n !== 'default' && /^[A-Za-z_$][\w$]*$/.test(n),
    );
    imports[name] = moduleOf(
      `const m = globalThis.${HELD}[${JSON.stringify(name)}];\n` +
        `export default m;\nexport const { ${names.join(', ')} } = m;\n`,
    );
  }
  const map = document.createElement('script');
  map.type = 'importmap';
  map.textContent = JSON.stringify({ imports });
  document.head.append(map);
}

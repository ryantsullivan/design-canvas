// The studio's own routes the page calls: compiling an artboard, writing direct edits into its code,
// and the kit. Compiling and editing are pure functions of the source, so the page puts the result into
// its own live text and undo stays the person's.
import type { Flow } from './flows';
import type { TokenGroup } from '@canvas/design/kit';
import { librariesFor, type Libraries } from './libraries.ts';
import type { Said, SomeWords } from './line';
import type { Drawing } from './protocol';
import type { Declared, TweakValue } from './tweaks.ts';
import type { Reference, Suggestion, Whole } from './design';
import { addAsset, upload, type Asset } from './files.ts';

/** What a prop or a style is set to: a plain value, or code the page only shows. */
export type Written = { value: string | number | boolean | null } | { code: string };

/** Plain data, with `{ $date: '2030-05-14' }` for a day. */
export type Data = string | number | boolean | null | Data[] | { [key: string]: Data };

/** Data that code gives to an element, which `setData` changes where it is written. */
export interface Datum {
  /** The prop that takes it, or which piece of code among the children shows it. */
  prop?: string;
  part?: number;
  /** The set of sample data that it comes from. The same place is listed once for each set. */
  sample?: string;
  /** Whether each copy that a loop draws has its own. */
  each: boolean;
  /** Null for a copy whose value code works out. */
  values: Data[];
}

/** One element in an artboard's source. */
export interface SourceElement {
  id: string;
  /** The id of the element around it; the outermost has none. */
  parent?: string;
  /** The part of the artboard whose code it is in, when that is not the artboard's own. */
  component?: string;
  /** The tag as it is written: `div`, `Button`, `Card.Title`. */
  name: string;
  /** Whether it holds only plain words, which can be retyped. */
  text: boolean;
  /** The words it holds, run by run. */
  texts: string[];
  /** All its words as they are read, when some stand in elements inside the line, such as one bold word. */
  whole?: string;
  /** Its words with the elements in the line that hold some of them, stretch by stretch. Left out when each
   * of `texts` stands alone. */
  lines?: Said[][];
  /** Whether its id is written in the code. */
  pinned?: boolean;
  /** Whether a loop makes it, so it may show several times. */
  repeated: boolean;
  /** Whether it is straight inside its parent, not in code that decides if and where it goes. */
  direct: boolean;
  props: Record<string, Written>;
  style: Record<string, Written>;
  data?: Datum[];
  /** For what a loop draws once for each item of a list in the file: how many there are, for each set of
   * sample data that the list is in. */
  items?: { sample?: string; count: number }[];
}

/** One of the copies of an element that a loop draws, from 0. */
export interface CopyAt {
  id: string;
  copy: number;
}

export interface Diagnostic {
  message: string;
  line: number;
  column: number;
}

export interface Compiled {
  /** The artboard as an ES module; empty when there are errors. */
  code: string;
  elements: SourceElement[];
  /** The controls it declares, in the order of the code. */
  tweaks: Declared[];
  errors: Diagnostic[];
  /** What its code imports besides React and the kit. */
  libraries: Libraries;
}

export type StyleValues = Record<string, string | number | null>;

export type Op =
  /** `run` picks one of its `texts` when it holds more than words. */
  | { op: 'setText'; id: string; text: string; run?: number }
  /** One of its lines, with the elements around some of the words. `skip` stays as it is on both sides. */
  | { op: 'setWords'; id: string; line: number; skip: [number, number]; words: SomeWords[] }
  | { op: 'setStyle'; id: string; style: StyleValues }
  | { op: 'setProp'; id: string; name: string; value: string | number | boolean | null }
  /** `copy` is the copy of the element that a loop draws. */
  | {
      op: 'setData';
      id: string;
      prop?: string;
      part?: number;
      copy?: number;
      sample?: string | undefined;
      value: Data;
    }
  | { op: 'move'; id: string; parent?: string; index: number }
  | { op: 'duplicate'; id: string; style?: StyleValues }
  | { op: 'remove'; id: string }
  /** Once more what a loop draws for some items of its list, or with a `source`, which is the file as it was,
   * those of `from` in there after the first of `of`. */
  | { op: 'copyItems'; of: CopyAt[]; source?: string; from?: CopyAt[]; sample?: string }
  | { op: 'removeItems'; of: CopyAt[]; sample?: string }
  /** An element in what a loop draws that shows a new field of each item. */
  | {
      op: 'insertLike';
      id: string;
      index: number;
      text?: string;
      field?: boolean;
      cells?: boolean;
    }
  | { op: 'copyField'; id: string }
  | { op: 'group'; ids: string[]; style: StyleValues }
  | { op: 'ungroup'; id: string }
  | { op: 'insert'; parent: string; index: number; jsx: string }
  /** Show a file of the design's assets, with the kit's own component for pictures if it has one. */
  | { op: 'insertPicture'; parent: string; index: number; src: string; style: StyleValues }
  /** Let a picture that is there show another file. */
  | { op: 'replacePicture'; id: string; src: string }
  /** The same as for a picture, for a component of the kit, with everything it needs. */
  | {
      op: 'insertComponent';
      parent: string;
      index: number;
      name: string;
      /** Settings in place of those it is offered with. */
      props?: Record<string, string>;
      style: StyleValues;
    }
  /** Put in an element of other code, with what it imports. `id` is what it is called in there. Without
   * `source` it is from the same code as the one pasted before it. */
  | {
      op: 'paste';
      parent: string;
      index: number;
      source?: string;
      /** What the tweaks of that artboard are, for a place that has none of them. */
      values?: Record<string, TweakValue>;
      /** What that artboard shows, for a place in another one. */
      shown?: { sample?: string };
      id: string;
      style: StyleValues;
    }
  /** An import, unless the code has it. */
  | { op: 'import'; from: string; name: string; local: string }
  /** Write an element's id into the code, so it keeps it. */
  | { op: 'pin'; id: string; name?: string };

export type EditResult =
  | {
      ok: true;
      source: string;
      /** Every element that is still there: the id it had, and the one it has now. */
      ids: Record<string, string>;
      /** For each op, the id of the element it made, or null. */
      created: (string | null)[];
    }
  | { ok: false; message: string; reason?: string };

/** Code from elsewhere, fitted to an artboard. */
export interface Replaced {
  source: string;
  /** As in an edit. */
  ids: Record<string, string>;
  /** The elements that comments or links point at and the new code does not have. */
  gone: string[];
}

/** A direction the design was saved in. */
export interface Exploration {
  id: string;
  name: string;
  /** Its own design folder. */
  path: string;
  /** When it was saved, or nothing when that is not known. */
  saved_at: string;
  artboards: number;
  /** Why it cannot be read, when it cannot. */
  problem?: string;
}

/** What is in a saved direction. */
export interface Direction {
  name: string;
  kit: string;
  artboards: Whole[];
  flows: (Partial<Flow> & { id: string })[];
  notes: { id: string }[];
  tweaks: Record<string, Record<string, unknown>>;
  /** In a version: as in `Versions`. */
  files?: Record<string, string>;
}

/** An artboard that looks otherwise than before. */
export interface Touched {
  id: string;
  name: string;
  change: 'added' | 'changed' | 'removed';
}

/** A commit that changed the design. */
export interface Version {
  /** The commit. */
  id: string;
  subject: string;
  author: string;
  date: string;
  artboards: Touched[];
  /** Whether this copy of the project begins here, so what it touched is not known. */
  oldest_here?: boolean;
  /** Whether it may have touched artboards that are not listed. */
  unsure?: boolean;
  /** Why the design cannot be read as it was then, when it cannot. */
  problem?: string;
}

export interface Versions {
  /** The newest first. */
  versions: Version[];
  /** Whether there are older ones than those listed. */
  more: boolean;
  /** Whether this copy of the project has only its newest commits. */
  shallow: boolean;
  /** What is different now from the newest commit. */
  now: Touched[];
  /** Whether that cannot be told, because the newest commit cannot be read. */
  unknown?: boolean;
  /** By artboard, a text that is another when any file it shows is another. */
  files?: Record<string, string>;
  /** Why there is no history, when there is none. */
  problem?: string;
}

/** What an export made. */
export interface Exported {
  /** The files, each with its path in the project. */
  files?: { file: string; bytes: number }[];
  /** The folder of a deck, which stays in the project. */
  deck?: string;
  /** A doc or a design made of a board, which stay there too. */
  doc?: string;
  design?: string;
  /** What of a board is on no wireframe. */
  left_out?: string[];
  /** What a browser would show and a picture may not. */
  missing?: string[];
  /** What artboards threw while they were drawn. */
  errors?: string[];
  /** What whoever opens it needs. */
  fonts?: string[];
  /** Nothing to stop for, but it may not be meant for others. */
  look_at?: { file: string; line: number; what: string }[];
  kit_problem?: string;
  /** What else the person should know. */
  remarks?: string[];
}

/** What to record: the studio looked at it, and takes the videos by this id. */
export interface Filming {
  id: string;
  /** The artboards, in the order their videos are taken. */
  artboards: string[];
  /** Pictures in a second. */
  fps: number;
  theme: 'light' | 'dark';
  /** Pixels for each of the artboard's. The page chooses when missing. */
  scale?: number;
  /** The sample data to show in place of an artboard's first set, by its id. */
  samples?: Record<string, string>;
}

/** Comments that came back from a copy. */
export interface Brought {
  threads: number;
  /** The new ones. */
  comments: number;
  /** Those that say something else than before. */
  changed?: number;
  /** Threads whose element is not there any more. */
  element_gone?: number;
  /** Threads that cannot be put on their element now, and are at its place. */
  element_waits?: number;
  /** The artboards that those are on, and whether code that has an error keeps them waiting, or a suggestion. */
  waits_on?: { name: string; error: boolean }[];
  /** Threads from before that are on their element now. */
  element_found?: number;
  /** Comments in threads that stay resolved. */
  in_resolved?: number;
}

export type Saved = { ok: true } | { ok: false; message: string };

export type Way =
  | {
      ok: true;
      /** What has the design as it was, when all of a direction comes back. */
      kept: { name: string } | null;
      /** The files that are not what they were when the direction was saved. */
      files_changed: string[];
      /** The files of a version that are not in this copy of the project. */
      files_missing?: string[];
    }
  | { ok: false; message: string };

export type MergeResult =
  | {
      ok: true;
      /** The artboard with the suggestion in it, or null when that takes it away. */
      result: Whole | null;
      /** As in an edit. */
      ids: Record<string, string>;
      /** Its changes in the order they were made, when there are several. */
      changes: OneChange[];
      /** How many are not in it, because the same was changed since. */
      left_out: number;
    }
  /** Why it cannot be accepted any more. */
  | { ok: false; message: string };

/** One of several changes in a suggestion. */
export interface OneChange {
  reason: string;
  /** The elements it touches, as they are called in the artboard as suggested. */
  touches: string[];
  /** Why it cannot be accepted or rejected without the others, or null when it can. */
  accept: string | null;
  reject: string | null;
  /** Whether something of it is left out, because the same was changed since. */
  left_out: boolean;
}

export type SettleResult =
  | {
      ok: true;
      result: Whole;
      ids: Record<string, string>;
      /** The suggestion with the changes that are left, or null when that was the last. */
      rest: Omit<Suggestion, 'id'> | null;
    }
  | { ok: false; message: string };

/** A prop of a kit component, from the kit's catalog. */
export interface PropSchema {
  type?: string;
  options?: (string | number)[];
  default?: string | number | boolean;
  description?: string;
  required?: boolean;
  /** What a list or a value of another type is made of, such as `Date`. */
  of?: string;
  /** The group of the kit’s values that it takes one of, such as `size`. */
  token?: string;
}

export interface KitStates {
  screen: string[];
  optional: string[];
}

/** A component as the catalog of a kit lists it. */
export interface Listed {
  props?: Record<string, PropSchema>;
  group?: string;
  description?: string;
  /** The component it is a part of. */
  partOf?: string;
  /** False when it draws no element of its own. */
  element?: boolean;
  /** What is put on an artboard when a person inserts it. False for one that is not offered. */
  insert?: { code: string; says?: string; width?: number | 'full'; over?: boolean } | false;
}

export interface KitInfo {
  id: string;
  name: string;
  /** Why another kit stands in for the design's own, when one does. */
  problem?: string;
  /** Its components as one ES module, and its styles with their fonts inside, for the frames. */
  module: string;
  css: string;
  tokens: { light: TokenGroup; dark: TokenGroup; base: TokenGroup };
  /** The kit's components, by name. */
  components: Record<string, Listed>;
  /** The drawings of its icons, by the names that its components take. */
  icons?: Record<string, string | null>;
  /** The states each screen needs by the kit's rules, and those worth having. */
  states: KitStates;
  /** Another text whenever the kit looks otherwise. */
  look: string;
}

export type TokenValue = string | number | (string | number)[];

export interface TokenChange {
  theme: 'light' | 'dark' | 'base';
  /** The token's path in its file, such as `color.accent`. */
  path: string;
  from: TokenValue;
  /** Null takes the token out of the kit's own file. */
  to: TokenValue | null;
}

/** What the kit panel says beside the tokens. */
export interface KitAbout {
  id: string;
  name: string;
  version: string;
  description: string | null;
  /** Why it cannot be changed here, when it cannot. */
  fixed: string | null;
  /** Whether the project keeps to one kit. */
  locked: boolean;
  /** The kits a design here can have. */
  kits: { id: string; name: string }[];
  errors: string[];
  warnings: string[];
  /** Whether the open design is the specimen of this kit. */
  specimen: boolean;
}

/** Where the page finds a file of a design. */
export const fileUrl = (design: string, src: string): string =>
  `/api/design/asset?${new URLSearchParams({ design, src })}`;

/** Where the page finds the code of the app that a frame asks for, if that is what `src` names. */
const repoUrl = (src: string): string | null => {
  if (!src.startsWith('@repo:')) return null;
  const { want } = JSON.parse(src.slice('@repo:'.length)) as { want: object };
  return `/api/design/repo?${new URLSearchParams({ want: JSON.stringify(want) })}`;
};

/** Something that does not follow the kit, or that the design lacks. */
export interface Finding {
  rule: string;
  severity: 'error' | 'warning';
  message: string;
  artboard?: string;
  /** The id of the element it is about. */
  element?: string;
  line?: number;
  /** The link that it is about. */
  flow?: string;
  /** The states that a screen has no artboard for. */
  missing?: string[];
}

/** All that decides how an artboard looks. */
export interface Look {
  source: string;
  width: number;
  height: number;
  fidelity: 'full' | 'wireframe';
  tweaks: Record<string, unknown>;
  kit: string;
  /** The `look` of the kit it is drawn with. */
  kit_look: string;
}

export interface Measured {
  artboard: string;
  look: Look;
  drawn: Drawing[];
}

export interface Report {
  findings: Finding[];
  /** The artboards whose contrast and tap targets are only guessed from their code. */
  unmeasured: string[];
  /** What is wrong with the kit or its rules, when something else had to stand in. */
  problem?: string;
}

/** The page an artboard's frame loads. */
export const FRAME = '/api/design/frame';

/** Words that were still being typed when the page went: a text, or data that code shows there. */
export interface LastWords {
  id: string;
  text: string;
  run?: number;
  /** Words that look different, in one of the lines of the element. */
  line?: number;
  skip?: [number, number];
  words?: SomeWords[];
  part?: number;
  copy?: number;
  sample?: string | undefined;
  value?: Data;
  style?: StyleValues;
  /** The `dir` that the element gets for them, or nothing in it for none. */
  dir?: string;
}

export interface Studio {
  kit(): Promise<KitInfo>;
  /** The `look` the kit has now. */
  look(): Promise<string>;
  about(): Promise<KitAbout>;
  /** Write tokens into the kit's files. Gives what each was in its own file, null for nothing. */
  changeTokens(kit: string, changes: TokenChange[]): Promise<(TokenValue | null)[]>;
  /** Make the specimen of the design's kit, or make it new, and give the design it is in. */
  specimen(): Promise<string>;
  /** One of the design's own files, or null when there is none by that name. */
  asset(src: string): Promise<Blob | null>;
  /** Put a file into the design's assets. */
  addAsset(file: File): Promise<Asset>;
  /**
   * Keep a file as something the design is drawn from. The page puts it on the canvas, unless it was
   * `known`: on there already.
   */
  addReference(file: File): Promise<{ reference: Reference; known: boolean }>;
  compile(artboard: string, source: string): Promise<Compiled>;
  edit(artboard: string, source: string, ops: Op[]): Promise<EditResult>;
  /** Have words written that are still being typed as the page closes, which does not hear of it. */
  lastWords(artboard: string, source: string, words: LastWords[]): void;
  /** Hold the design to its kit, with what frames measured of its artboards. */
  check(measured: Measured[]): Promise<Report>;
  /** Fit other code to an artboard, so what its comments and links point at stays what it was. */
  replace(artboard: string, before: string, source: string): Promise<Replaced>;
  /** What accepting a suggestion makes of its artboard as it is now. */
  merge(suggestion: string, now: Whole | null): Promise<MergeResult>;
  /** The same for one of its changes, counted from 0, which is accepted or not. */
  settle(suggestion: string, now: Whole, change: number, accept: boolean): Promise<SettleResult>;
  /** The saved directions, and the design this one was saved from when it is one itself. */
  explorations(): Promise<{ saved: Exploration[]; of: string | null }>;
  exploration(id: string): Promise<Direction>;
  /** Save the design, as the studio has it, under a name. */
  saveExploration(name: string): Promise<Saved>;
  /**
   * Put what artboards need on disk before they are brought back. For all of them (`null`), the design
   * as it is now is saved first.
   */
  makeWay(exploration: string, artboards: string[] | null): Promise<Way>;
  /** The commits that changed the design, no more than `limit`. */
  history(limit: number): Promise<Versions>;
  /** The design as it was in a commit. */
  version(id: string): Promise<Direction>;
  /** The studio for a version, which has the kit, the code and the files of that time. */
  at(version: string): Pick<Studio, 'kit' | 'compile' | 'asset'>;
  /** Put the files on disk that artboards from a version need. */
  makeWayFrom(version: string, artboards: string[]): Promise<Way>;
  /** Make files of the design, with what the `export` tool takes, or `convert_board` for a board. */
  export(
    args: object,
  ): Promise<({ ok: true } & Exported) | { ok: false; message: string; secret: boolean }>;
  /** Begin videos that this page records. */
  film(
    args: object,
  ): Promise<({ ok: true } & Filming) | { ok: false; message: string; secret: boolean }>;
  /** Take on videos that Claude asked for. One page gets them. */
  claimFilm(id: string): Promise<({ ok: true } & Filming) | { ok: false; message: string }>;
  /** Say that the recording goes on. False when nobody waits for it any more. */
  filming(id: string): Promise<boolean>;
  /** Hand in the next video. With the last, the answer is what an export gives. */
  filmed(
    id: string,
    video: Blob,
    remarks: string[],
  ): Promise<({ ok: true } & Exported) | { ok: false; message: string }>;
  /** Give up, and say why. */
  stopFilming(id: string, why: string): Promise<void>;
  /** Where to download files of an export, as one `.zip` when there are several. */
  exported(names: string[]): string;
  /** Take in the file a reviewer saved in a copy. */
  bringBack(saved: string): Promise<({ ok: true } & Brought) | { ok: false; message: string }>;
  /** The name the person goes by in the project, for what they say in comments. */
  me(): Promise<string>;
}

/** The studio understood, and will not do it: asking again changes nothing. */
export class Refused extends Error {
  constructor(
    message: string,
    /** What the page shows is not what is there any more. */
    readonly stale = false,
    /** The design is there and cannot be opened. */
    readonly broken = false,
  ) {
    super(message);
  }
}

/** What the person is called. */
export async function whoAmI(): Promise<string> {
  const response = await fetch('/api/design/me');
  if (!response.ok) throw new Error(await response.text());
  return ((await response.json()) as { name: string }).name;
}

/** Where a request to Claude stands: it waits, Claude has read it, or no Claude is listening for it. */
export type Asked = 'waiting' | 'seen' | 'away';

/** Where what waits on Claude in a thread stands. */
export async function askedIn(kind: 'design' | 'board', path: string, thread: string) {
  const about = new URLSearchParams({ path, thread, ...(kind === 'board' && { board: 'true' }) });
  const response = await fetch(`/api/design/asked?${about}`);
  if (!response.ok) throw new Error(await response.text());
  return ((await response.json()) as { state: Asked }).state;
}

/** Whether the AI listens for what is asked of it in a design or a board. */
export async function isListening(path: string): Promise<boolean> {
  const response = await fetch(`/api/design/listening?${new URLSearchParams({ path })}`);
  if (!response.ok) throw new Error(await response.text());
  return ((await response.json()) as { listening: boolean }).listening;
}

/** What a page says when the studio answers and what it should show is not in the project. */
const gone = (what: string) => {
  const title = `This ${what} is not here`;
  const why = 'It may have been renamed, moved or deleted.';
  return { title, why, said: `${title}. ${why}` };
};
export const GONE = { design: gone('design'), board: gone('board') };

/** What tells one version of some code from another: its length and an FNV-1a hash of its UTF-16. */
export function markOf(source: string): string {
  let hash = 0x811c9dc5;
  for (let i = 0; i < source.length; i++) hash = Math.imul(hash ^ source.charCodeAt(i), 0x01000193);
  return `${source.length}-${hash >>> 0}`;
}

/** The studio over HTTP, for one design. */
export function httpStudio(design: string): Studio {
  const get = async <T>(route: string, more = {}): Promise<T> => {
    const response = await fetch(
      `/api/design/${route}?${new URLSearchParams({ design, ...more })}`,
    );
    if (!response.ok) throw new Error(await response.text());
    return (await response.json()) as T;
  };
  const kit = async (): Promise<KitInfo> => {
    const response = await fetch(`/api/design/kit?${new URLSearchParams({ design })}`);
    if (response.ok) return (await response.json()) as KitInfo;
    const why = (await response.json().catch(() => null)) as {
      message?: string;
      missing?: boolean;
      broken?: boolean;
    } | null;
    // It answered, so its own words say what is wrong with the design or its kit.
    if (why?.missing) throw new Refused(GONE.design.said);
    throw why?.message
      ? new Refused(why.message, false, why.broken)
      : new Error('The kit did not come.');
  };
  const post = (route: string, body: object, how: RequestInit = {}) =>
    fetch(`/api/design/${route}`, {
      ...how,
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ design, ...body }),
    });
  /** A request whose refusal is a sentence for the person. */
  const change = async <T>(route: string, body: object): Promise<T> => {
    const response = await post(route, body).catch(() => null);
    if (!response) throw new Error('The canvas did not answer, so the kit may not have changed.');
    if (response.ok) return (await response.json()) as T;
    const why = (await response.json().catch(() => null)) as {
      message?: string;
      stale?: boolean;
    } | null;
    throw new Refused(why?.message ?? 'The canvas could not do that.', why?.stale);
  };
  /** Ask for something that can be refused, with a reason the person can read. */
  const ask = async <T extends { ok: boolean }>(route: string, body: object): Promise<T> => {
    const response = await post(route, body);
    const refused = response.status === 409;
    if (!response.ok && !refused) throw new Error(await response.text());
    return { ok: !refused, ...((await response.json()) as object) } as T;
  };
  const file = async (route: string, about: Record<string, string>): Promise<Blob | null> => {
    // The app is not part of a version, so one is drawn with the app as it is now.
    const repo = about.src ? repoUrl(about.src) : null;
    const response = await fetch(
      repo ?? `/api/design/${route}?${new URLSearchParams({ design, ...about })}`,
    );
    if (response.ok) return response.blob();
    // There is no such file, or the app has changed since the artboard was compiled.
    if (response.status === 404 || (repo && response.status === 422)) return null;
    throw new Error(await response.text());
  };
  const compile = async (artboard: string, source: string, version?: string) => {
    const response = await post('compile', { artboard, source, ...(version && { version }) });
    if (!response.ok) throw new Error(await response.text());
    const answer = (await response.json()) as Omit<Compiled, 'libraries'> & { libraries: string[] };
    return { ...answer, libraries: await librariesFor(answer.libraries) };
  };
  return {
    kit,
    look: async () => (await get<{ look: string }>('kit/look')).look,
    about: () => get('kit/about'),
    changeTokens: async (kit, changes) =>
      (await change<{ were: (TokenValue | null)[] }>('kit/tokens', { kit, changes })).were,
    specimen: async () => (await change<{ path: string }>('kit/specimen', {})).path,
    asset: (src) => file('asset', { src }),
    compile: (artboard, source) => compile(artboard, source),
    addAsset: (file) => addAsset(design, file),
    addReference: (file) => upload('reference', design, file),
    check: async (measured) => {
      const response = await post('check', { measured });
      if (!response.ok) throw new Error(await response.text());
      return (await response.json()) as Report;
    },
    replace: async (artboard, before, source) => {
      const response = await post('replace', { artboard, before, source });
      if (!response.ok) throw new Error(await response.text());
      return (await response.json()) as Replaced;
    },
    edit: (artboard, source, ops) => ask<EditResult>('edit', { artboard, source, ops }),
    lastWords: (artboard, source, words) =>
      // The browser sends no more than 64 KB for a page that closes, so the code goes as its mark.
      void post('words', { artboard, mark: markOf(source), words }, { keepalive: true }).catch(
        () => {},
      ),
    me: whoAmI,
    explorations: () => get('explorations'),
    exploration: (id) => get('exploration', { id }),
    saveExploration: (name) => ask<Saved>('explorations', { name }),
    export: (args) => ask('export', args),
    film: (args) => ask('film', args),
    claimFilm: (id) => ask('film/claim', { id }),
    filming: async (id) => (await post('film/goes-on', { id })).ok,
    filmed: async (id, video, remarks) => {
      const about = new URLSearchParams({ design, id, remarks: JSON.stringify(remarks) });
      const response = await fetch(`/api/design/film/video?${about}`, {
        method: 'POST',
        headers: { 'content-type': 'application/octet-stream' },
        body: video,
      });
      const refused = response.status === 409;
      if (!response.ok && !refused) throw new Error(await response.text());
      return { ...((await response.json()) as object), ok: !refused } as { ok: true };
    },
    stopFilming: async (id, why) => void (await post('film/stop', { id, why })),
    exported: (names) =>
      `/api/design/export?${new URLSearchParams({ design, files: JSON.stringify(names) })}`,
    bringBack: (saved) => ask('comments', { saved }),
    makeWay: (exploration, artboards) => ask<Way>('make-way', { exploration, artboards }),
    history: (limit) => get('history', { limit: String(limit) }),
    version: (id) => get('version', { id }),
    at: (version) => ({
      kit: () => get('kit', { version }),
      asset: (src) => file('version/asset', { id: version, src }),
      compile: (artboard, source) => compile(artboard, source, version),
    }),
    makeWayFrom: (version, artboards) => ask<Way>('make-way', { version, artboards }),
    merge: (suggestion, now) => ask<MergeResult>('merge', { suggestion, now }),
    settle: (suggestion, now, change, accept) =>
      ask<SettleResult>('merge', { suggestion, now, change, accept }),
  };
}

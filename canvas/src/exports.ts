// What can be exported from the page, and what the person hears about it afterwards.
import type { Design } from './design';
import { curly } from './findings';
import { reachedFrom } from './flows';
import { isAnimation } from './recorder';
import type { Exported } from './studio';

export type Format =
  'prototype' | 'review' | 'page' | 'png' | 'pdf' | 'pptx' | 'mp4' | 'zip' | 'deck';

export interface Kind {
  format: Format;
  name: string;
  says: string;
  /** What goes along is the design as a whole, not the artboards that are chosen. */
  whole?: boolean;
}

export const KINDS: Kind[] = [
  {
    format: 'prototype',
    name: 'Prototype',
    says: 'Plays the linked artboards offline',
    whole: true,
  },
  {
    format: 'review',
    name: 'Copy to review',
    says: 'To look at and comment on, offline',
  },
  { format: 'page', name: 'Pages', says: 'One HTML page for each artboard' },
  { format: 'png', name: 'PNG', says: 'A picture of each artboard' },
  { format: 'pdf', name: 'PDF', says: 'A sharp page for each artboard' },
  { format: 'pptx', name: 'PowerPoint', says: 'Slides with text and shapes to edit' },
  { format: 'mp4', name: 'Video', says: 'An MP4 of each animation' },
  {
    format: 'zip',
    name: 'Design files',
    says: 'Its folder, for another project',
    whole: true,
  },
  { format: 'deck', name: 'Deck', says: 'Slides to work on in this project' },
];

/** What the person chose. */
export interface Choices {
  format: Format;
  /** The artboard that a prototype begins on, when that was chosen. */
  start?: string | undefined;
  /** Only the artboards that are selected. */
  picked: boolean;
  dark: boolean;
  scale: number;
  /** Whether reviewers can comment, or only look. */
  comments: boolean;
  /** Whether the slides of a deck show the design as it is at any time. */
  live: boolean;
  /** Pictures in a second of a video. */
  fps: number;
}

const isWhole = (format: Format) => !!KINDS.find((k) => k.format === format)!.whole;

/** The artboards that go along when the design does not as a whole, in the order of the canvas,
 * whatever was pressed first. */
function going({ format, picked }: Choices, design: Design, selected: string[]): string[] {
  const some = picked && selected.length > 0;
  return design.artboards
    .filter((a) => format !== 'mp4' || isAnimation(a))
    .map((a) => a.id)
    .filter((id) => !some || selected.includes(id));
}

/** How many open suggestions are about what is exported, which has none of them. */
export function waiting(choices: Choices, design: Design, selected: string[]): number {
  const { format, picked } = choices;
  const some = format === 'mp4' || (picked && selected.length > 0 && !isWhole(format));
  const ids = going(choices, design, selected);
  // One that adds an artboard is about none that is there.
  return design.suggestions.filter((s) => !some || ids.includes(s.artboard)).length;
}

/** What to say of suggestions that wait while something goes out without them. */
export const notIncluded = (count: number): string =>
  count === 1
    ? '1 suggestion is not included. Accept it first if you want it in.'
    : `${count} suggestions are not included. Accept them first if you want them in.`;

/** What goes out as a picture or a page of the artboard's own size, which ends at its edge. */
const ENDS = new Set<Format>(['png', 'pdf', 'pptx', 'mp4', 'deck']);

/** The artboards that go along without all that they hold, since it goes on below their edge. */
export const cutIn = (
  choices: Choices,
  design: Design,
  selected: string[],
  isCut: (id: string) => boolean,
): string[] => (ENDS.has(choices.format) ? going(choices, design, selected).filter(isCut) : []);

/** What the studio is asked for. */
export function asked(
  choices: Choices,
  design: Design,
  selected: string[],
  /** The sample data that artboards show in place of their first set. */
  samples: Record<string, string> = {},
): object {
  const { format, dark, scale, comments, live, fps, start } = choices;
  const artboards = going(choices, design, selected);
  const others = Object.fromEntries(
    Object.entries(samples).filter(([id]) => isWhole(format) || artboards.includes(id)),
  );
  return {
    format,
    theme: dark ? 'dark' : 'light',
    ...(isWhole(format) ? {} : { artboards }),
    ...(Object.keys(others).length > 0 && !(format === 'deck' && live) ? { samples: others } : {}),
    ...(format === 'prototype' && start ? { start } : {}),
    ...(format === 'png' ? { scale } : {}),
    ...(format === 'mp4' ? { fps } : {}),
    ...(format === 'review' ? { access: comments ? 'comment' : 'view' } : {}),
    ...(format === 'deck' && live ? { live } : {}),
  };
}

/** What to say of the artboards that a prototype cannot get to from where it begins, if there are any. */
export function notReached({ flows, artboards }: Design, start: string): string | null {
  const reached = reachedFrom(flows, artboards, start);
  const out = artboards.filter((a) => !reached.has(a.id)).map((a) => `“${a.name}”`);
  if (out.length === 0) return null;
  const names = out.length > 4 ? [...out.slice(0, 3), `${out.length - 3} more`] : out;
  return out.length === 1
    ? `No link from there leads to ${names[0]}, so it is left out.`
    : `No links from there lead to ${listed(names)}, so they are left out.`;
}

export const listed = (words: string[]): string =>
  words.length < 2 ? (words[0] ?? '') : `${words.slice(0, -1).join(', ')} and ${words.at(-1)}`;

/** What the person should know before they send it. */
export function remarks(made: Exported): string[] {
  const { fonts = [], errors = [], look_at = [], left_out = [], remarks = [], kit_problem } = made;
  return [
    ...(fonts.length > 0
      ? [
          `Whoever opens it needs ${fonts.length === 1 ? 'the font' : 'the fonts'} ${listed(fonts)}.`,
        ]
      : []),
    ...look_at.map(({ file, line, what }) => `${file}, line ${line}, has ${what}.`),
    ...errors,
    ...remarks,
    ...left_out,
    ...(kit_problem ? [kit_problem] : []),
  ].map(curly);
}

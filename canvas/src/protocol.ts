// What the page and an artboard's frame say to each other over postMessage. The frame is sandboxed without an
// origin and may ask nothing of the network, so this is the only way in or out. Everything is in the artboard's own pixels.

import type { Said } from './line';

export interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
}

/** The computed styles the properties panel shows, by CSS property in camel case. */
export type Styles = Record<string, string>;

/** One column or row of a grid. */
export interface Track {
  from: number;
  size: number;
}

/** One element with an id, as it is laid out. */
export interface LaidOut {
  /** Its id, with `~n` after it for the second and later copies a loop makes. */
  key: string;
  parent: string | null;
  tag: string;
  box: Box;
  /** The part that shows, when something around it clips it; an empty box when none of it does. */
  seen?: Box;
  /** Where the dialog, menu or panel is that it has open, which lies outside of it and is what is seen. */
  opens?: Box;
  /** Placed freely (absolute or fixed), or in the flow of what it sits in. */
  free: boolean;
  /** Its left and top as a style would set them, for a free element. */
  at?: { x: number; y: number };
  /** For a group that shows nothing itself: how far what it holds begins from its left and top. Its box is
   * the one around what it holds, whatever size its style says. */
  holding?: { x: number; y: number };
  /** The words in it, for what a loop draws several times. */
  says?: string;
  /** Whether words stand straight in it. */
  words?: true;
  /** The name of the first icon that it draws by itself, or nothing in it when it does not say which. */
  icon?: string;
  /** For free words without a width, which are as wide as they need up to the edge of what they are in: the
   * width that keeps their lines as they are, and how far they can go to the end before it is needed. */
  hugs?: { width: 'max-content' | number; room: number };
  /** Where the one of its texts is that is being typed over. */
  typing?: Box;
  /** Whether it has an edge of its own as a card does: a border around it, round corners or a shadow. */
  edged?: true;
  /** Whether it has a background of its own. */
  filled?: true;
  /** Where the left and top of a free element beside it are measured from. */
  from: { x: number; y: number };
  /** The same for a free element right inside it, when it is placed itself. */
  holds?: { x: number; y: number };
  /** Whether it is in a flow that reads from right to left, so that its right side stays where it is. */
  leftward?: true;
  /** Which way what it holds is laid out, when it is a flex or grid container. */
  lays?: 'row' | 'column' | 'grid';
  /** Whether a flex container goes on to a next line when it is full. */
  wraps?: true;
  /** How many pixels a flex container keeps between the things in it. */
  gap?: number;
  /** How much of the free room of its flex container it takes, and whether that is all of its size. */
  grows?: { by: number; even?: true };
  /** How wide what it holds can be, when it keeps space at its sides. */
  inner?: number;
  /** The space that it keeps around itself, in the flow. */
  margins?: { top: number; right: number; bottom: number; left: number };
  /** The columns and rows of a grid: where each begins, and how large it is. */
  tracks?: Record<'columns' | 'rows', Track[]>;
  /** How many columns and rows of its grid it takes, where that is known. */
  spans?: Record<'columns' | 'rows', number | null>;
  /** What the limits written on its size come to: in pixels, or as the browser says them when that depends on
   * what it is in. */
  limits?: Partial<Record<'maxWidth' | 'minWidth' | 'maxHeight' | 'minHeight', number | string>>;
  /** Whether a flex container shows what it holds in the opposite order. */
  reversed?: true;
  /** For one that shows nothing at all, and so has no height or width: how high a line of words in it is. */
  blank?: number;
  /** Whether a container lays out from right to left. */
  rtl?: true;
  /** Whether it is a component that lies around the elements it draws, each of which has an id of its own. */
  part?: true;
  /** Whether it is a component that takes no style, so that its size and look only change in its own code. */
  fixed?: true;
}

/** More about an element, for the ones the page asks about. */
export interface Inspected {
  key: string;
  computed: Styles;
  /** What is written on the element itself, such as `var(--color-accent)`. */
  inline: Styles;
}

/** The elements that hold the words the page looks for, and where the words are. */
export interface Has {
  words: string;
  found: { key: string; box: Box }[];
}

/** Words as they are drawn, for the check of their contrast. */
export interface WordsSeen {
  /** The key of the closest element around them. */
  element: string;
  color: string;
  background: string;
  /** In CSS pixels. */
  size: number;
  weight: number;
}

/** The room something to press takes. */
export interface PressBox {
  element: string;
  width: number;
  height: number;
}

/** What was measured of an artboard in one theme. */
export interface Drawing {
  dark: boolean;
  texts: WordsSeen[];
  controls: PressBox[];
  /** How many pixels of what it holds are past its lower edge. Left out when there are none. */
  below?: number;
}

/** How some words look, as they are drawn. */
export type Look = Record<Lettering, boolean>;

/** Words that look alike in the text that is typed over. */
export interface Bit {
  text: string;
  /** The elements in its line that they stand in, from the outside in, as they were when it was opened. */
  in: string[];
  look: Look;
  /** Where words that were pasted as a link lead. */
  link?: string;
}

/** A text with words in it that look different. */
export interface Lettered {
  bits: Bit[];
  /** How the element looked itself as it was opened, and each element in the line. */
  own: Look;
  pieces: Record<string, Look>;
  /** Whether the person gave some of them another look. */
  changed: boolean;
}

/** Which words of an element are typed over: part of one of its lines, or what a piece of code shows. */
export interface Which {
  line?: number;
  /** How many parts of the line come before them, and after them, and are not typed over. */
  skip?: [number, number];
  part?: number;
  /** What the `dir` of the element is to be for the words as they are now, or null for none. */
  dir?: string | null;
}

export interface Among {
  /** Its words with the elements in the line. */
  lines: Said[][];
  settings: Record<string, string>;
  /** What its pieces of code show, where that is written in the file, by their number. */
  parts: Record<number, string>;
  /** Whether all of its words stand in elements for how they look. */
  bare?: true;
}

export type ToFrame =
  /**
   * The artboard is recorded: before the kit, and once. Its time stands still from then on, and only
   * `shoot` moves it. `scale` is how many pixels a picture has for each of the artboard's.
   */
  | { type: 'record'; scale: number }
  /** Go on to this moment, in sixtieths of a second since it was drawn, and take a picture. */
  | { type: 'shoot'; tick: number }
  /** The kit, once, before the first artboard. */
  | { type: 'kit'; module: string; css: string }
  /** The same kit with other styles, or a rule to try over them until the next of these. */
  | { type: 'restyle'; css?: string; trial?: string }
  | {
      type: 'load';
      rev: number;
      /** Counts up with all that is given to draw. Left out when nobody asks how it measures. */
      turn?: number | null;
      code: string;
      /** The code of the libraries it imports, by the names it has for them. */
      libraries: Record<string, Blob>;
      /** What the artboard gets as props: a value for each of its tweaks. */
      props: Record<string, unknown>;
      /** Which of its `samples` the artboard is drawn with. Its own default when missing. */
      sample?: string;
      kit: string;
      theme: 'light' | 'dark';
      wireframe: boolean;
    }
  /** Draw the same artboard with other props, keeping what it is in the middle of. */
  | { type: 'props'; turn?: number | null; props: Record<string, unknown>; sample?: string }
  /** A file the frame asked for, or null when the design has none by that name. */
  | { type: 'asset'; src: string; file: Blob | null; version: number }
  /** Show styles before they are written. Null takes one off. With `copies`, what they are for also
   * stays where it is, as it was. */
  | { type: 'preview'; styles: Record<string, Record<string, string | null>>; copies?: boolean }
  /** Take every preview off again. */
  | { type: 'settle' }
  | { type: 'inspect'; keys: string[] }
  /** Say with every layout which elements hold these words, until they are empty. */
  | { type: 'find'; words: string }
  /**
   * Open the words of an element for typing. When they are not all it holds, `among` says what can be
   * typed over: the texts in its code, and its settings by their names. The one at `at` is meant, or else
   * the first. `piece` is the element in a line that was asked for, whose line is meant. `typed` is typed
   * over them at once. In the cells of a table, Tab in it goes on to the next one.
   */
  | {
      type: 'retype';
      key: string;
      /** The version of the artboard that this is about. */
      rev: number;
      all: boolean;
      among?: Among;
      /** The words of an element that holds nothing else, which can show more by itself, such as a badge. */
      says?: string;
      piece?: string;
      at?: { x: number; y: number };
      typed?: string[];
      /** It was just made, and its words are one step to undo with that. */
      joined?: true;
    }
  /** A key that was pressed for the open words before the frame had the keyboard. Escape and Tab end
   * them. */
  | { type: 'press'; typed: string }
  /** Make the words that are marked while they are typed bold, italic or underlined. */
  | { type: 'letter'; what: Lettering }
  /** Tab was pressed in the last cell, so nothing opens for what was typed after it. */
  | { type: 'stay' }
  /** The keyboard went elsewhere on the page. The browser says so too, but maybe before `retype` came. */
  | { type: 'left' }
  /** An answer to `beside`: all that was heard on the page before is here now. */
  | { type: 'beside' }
  /** Put back the words that could not be written. `key` says which, when others may be open. Without it all is
   * written that was typed, or only what `saved` says. */
  | { type: 'unretype'; key?: string; saved?: string }
  /**
   * The person plays the artboard: the pointer and the keys are its own, and these elements lead on to
   * another one. No `element` means all of it. Null ends its turn.
   */
  | { type: 'play'; spots: Spot[] | null; full?: boolean };

/** What can be done to words with a key. */
export type Lettering = 'bold' | 'italic' | 'underline';

/** Something on an artboard that leads on to another one when it is played. */
export interface Spot {
  flow: string;
  on: 'click' | 'hover';
  element: string | null;
}

/**
 * What the frame says. The first word, `ready`, is a message to the page's window and brings the port
 * that everything else goes over, both ways. The artboard's code runs in the same window as the frame's
 * own script, and never gets hold of that port.
 */
export type FromFrame =
  | { type: 'ready' }
  /** It is drawn. `samples` names the sets of data it can be drawn with. */
  | { type: 'loaded'; rev: number; samples: string[] }
  | { type: 'failed'; rev: number; message: string }
  | {
      type: 'layout';
      rev: number;
      nodes: LaidOut[];
      inspected: Inspected[];
      has?: Has;
      /** How high the artboard was when this was so. */
      height: number;
    }
  /** What was measured of the artboard as it was given in `turn`, at this size, in both themes. */
  | { type: 'audit'; turn: number; width: number; height: number; drawn: Drawing[] }
  /** The artboard shows one of the design's own files, or uses the app's components. */
  | {
      type: 'asset';
      /** Such as `assets/team.jpg`. For the app, `@repo:` and then what is used of it, as JSON. */
      src: string;
      /** The version of it the frame has, or -1 for none. */
      has: number;
    }
  /** A picture of the artboard as it is recorded, or what went wrong. */
  | { type: 'shot'; tick: number; image: ImageBitmap | null; message?: string }
  /** What is typed so far, also for an element that is not drawn yet. */
  | ({
      type: 'typing';
      key: string;
      text: string;
      lettered?: Lettered | undefined;
      undrawn?: true;
    } & Which)
  /** Retyping ended: with new words, or null when nothing changed. */
  | ({
      type: 'retyped';
      key: string;
      text: string | null;
      was: string;
      lettered?: Lettered | undefined;
      how: 'keys' | 'leave';
      /** Tab ended it in a cell of a table, to go on in the next one, or with Shift in the one before. */
      on?: 1 | -1 | undefined;
      /** Why nothing was opened: the words are a setting, or come from code, or `piece` stands apart from
       * the words around it. */
      instead?: { setting: string } | 'code' | 'nothing' | 'apart';
    } & Which)
  /** Where some of the open words are marked and how they look, or null when none are. */
  | { type: 'marking'; box: Box | null; look?: Look | undefined }
  /** The open words come from data, and get another look: all of them, or only `some`. */
  | { type: 'lettered'; key: string; what: Lettering; some: boolean }
  /** A key that goes to the next screen or the one before. */
  | { type: 'step'; by: 1 | -1 }
  /** The person pressed beside words that are not open yet, or were just now. */
  | { type: 'beside' }
  /** A key pressed or let go after the words were done, before the page had the keyboard back. */
  | ({ type: 'key'; press: 'keydown' | 'keyup' } & Pick<KeyboardEventInit, 'key' | 'code' | Held>)
  /** The page has the keyboard back, so no more of those come. */
  | { type: 'handed' }
  /** The person pressed Escape while playing. */
  | { type: 'leave' }
  /** The person did what a link waits for. */
  | { type: 'follow'; flow: string }
  /** The person clicked, and nothing came of it. */
  | { type: 'missed' };

type Held = 'ctrlKey' | 'metaKey' | 'altKey' | 'shiftKey' | 'repeat';

/** The id an element's key stands for. */
export const idOf = (key: string): string => key.split('~')[0]!;

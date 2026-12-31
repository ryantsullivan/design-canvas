// How large the words of a sticky note are: as large as there is room for, so that a few words in a
// large note can be read from afar. The engine works out the same sizes when it draws a board with no
// page open (`crates/board-draw/src/letters.rs`), so both go by this one list of widths and not by what
// a browser measures. `test/board-draw.test.ts` holds the two together.

/** The size and the height of a line that words on a board have when nothing else is said. */
export const SIZE = 16;
export const LINE = 24;

/** The least and the most that a size may be. */
export const LEAST_SIZE = 8;
export const MOST_SIZE = 512;

/** The sizes there are. In steps, so that a word more does not change all the others a little. */
export const TEXT_SIZES = [
  8, 10, 12, 14, 16, 20, 24, 28, 32, 40, 48, 56, 64, 80, 96, 112, 128, 160, 192, 224, 256, 320, 384,
  448, 512,
];
/** The words of a note are at most this share of its shorter side. */
export const SHARE = 8;

/** What a line may take of its width, as pairs of letters can be a little wider than each alone. */
export const FILLS = 980;

/** How much wider bold words are than others. */
export const BOLD = 1.06;

/** How wide the letters of the board's font are, in thousandths of their size. */
export const WIDTHS = {
  /** From the space to the tilde. */
  ascii: [
    281, 288, 466, 633, 642, 982, 644, 300, 365, 365, 501, 662, 288, 460, 288, 360, 631, 407, 610,
    618, 646, 593, 620, 566, 619, 620, 288, 302, 662, 662, 662, 511, 966, 690, 654, 730, 722, 601,
    590, 746, 743, 269, 571, 672, 565, 903, 753, 765, 639, 765, 644, 642, 646, 744, 690, 985, 682,
    679, 629, 365, 360, 365, 471, 456, 323, 562, 612, 571, 612, 583, 370, 613, 591, 242, 242, 549,
    242, 876, 591, 600, 612, 612, 376, 528, 327, 591, 562, 818, 546, 562, 552, 426, 333, 426, 662,
  ],
  /** From the Russian А to я. */
  cyrillic: [
    690, 646, 654, 579, 819, 601, 960, 618, 753, 753, 672, 748, 903, 743, 765, 743, 639, 730, 646,
    628, 828, 682, 721, 700, 958, 972, 816, 883, 649, 730, 1015, 644, 562, 594, 565, 436, 613, 583,
    810, 494, 591, 591, 542, 575, 770, 588, 600, 588, 612, 571, 466, 562, 687, 546, 597, 578, 822,
    837, 644, 736, 559, 571, 843, 554,
  ],
  /** Every other letter of an alphabet: about the widest, since words that are thought too narrow would
   * be cut off, and ones that are thought too wide are only smaller. */
  other: 770,
  /** Quotation marks and the shorter dash. */
  marks: 500,
  /** Chinese, Japanese and Korean characters, the longer dash, three dots, arrows and other signs. */
  full: 1000,
  emoji: 1300,
};

function widthOf(letter: string): number {
  const code = letter.codePointAt(0)!;
  if (code >= 0x20 && code < 0x7f) return WIDTHS.ascii[code - 0x20]!;
  if (code >= 0x410 && code < 0x450) return WIDTHS.cyrillic[code - 0x410]!;
  if (code < 0x1100) return WIDTHS.other;
  if (code === 0x2013 || (code >= 0x2018 && code < 0x2020)) return WIDTHS.marks;
  return code < 0x10000 ? WIDTHS.full : WIDTHS.emoji;
}

/** About how wide a bold line is, for each pixel of its size. */
export const boldWidth = (line: string): number =>
  [...line].reduce((sum, letter) => sum + widthOf(letter), 0) * (BOLD / 1000);

const ALPHABETIC = /[\p{Alphabetic}\p{N}]/u;
const DIGIT = /\p{N}/u;
/**
 * Whether a line may end after `last`, with `before` ahead of it and `next` following: at a hyphen, a dash, a
 * question mark and three dots inside what has no space, as the field does in which words are written.
 */
export function endsAfter(before: string, last: string, next: string): boolean {
  if (next === '—') return ALPHABETIC.test(last);
  if (!ALPHABETIC.test(next)) return false;
  // A minus belongs to its number.
  if (last === '-' || last === '‐') return !DIGIT.test(next) || ALPHABETIC.test(before);
  if (last === '–') return before.trim() !== '';
  return last === '—' || last === '?' || last === '…';
}

/** How many lines words take in a width, in thousandths of their size. A word that is longer than a line breaks
 * where that is allowed, and otherwise there is no answer. */
function linesIn(text: string, width: number, breaks: boolean): number | null {
  let lines = 0;
  for (const line of text.split('\n')) {
    lines += 1;
    let [used, gap, word] = [0, 0, 0];
    let letters: number[] = [];
    const all = [...line, ' '];
    for (const [i, letter] of all.entries()) {
      const isSpace = letter === ' ' || letter === '\t' || letter === '\r';
      if (!isSpace) {
        letters.push(widthOf(letter));
        word += widthOf(letter);
        if (!endsAfter(all[i - 1] ?? '', letter, all[i + 1]!)) continue;
      }
      if (word > width) {
        if (!breaks) return null;
        if (used > 0) lines += 1;
        [used, gap, word] = [0, 0, 0];
        for (const wide of letters) {
          if (used > 0 && used + wide > width) {
            lines += 1;
            used = 0;
          }
          used += wide;
        }
      }
      letters = [];
      if (word > 0) {
        const more = used + gap + word;
        if (used > 0 && more > width) lines += 1;
        used = used > 0 && more > width ? word : more;
        [gap, word] = [0, 0];
      }
      if (isSpace) gap += WIDTHS.ascii[0]!;
    }
  }
  return lines;
}

export const lineOf = (size: number): number =>
  size === SIZE ? LINE : Math.round((size * 27) / 20);

/** The sizes that are offered, and the steps from one to the next with the keys. */
export const NAMED_SIZES = [
  { name: 'Small', size: 16 },
  { name: 'Medium', size: 24 },
  { name: 'Large', size: 40 },
  { name: 'Extra large', size: 64 },
  { name: 'Huge', size: 96 },
];
export const steppedSize = (size: number, by: 1 | -1): number =>
  (by > 0 ? TEXT_SIZES.find((s) => s > size) : TEXT_SIZES.findLast((s) => s < size)) ?? size;

/** The largest size at which `text` fits in `room`, in a note whose shorter side is `side`. */
export function sizeFor(
  text: string,
  room: { w: number; h: number },
  side: number,
  bold = false,
): number {
  if (!text.trim()) return SIZE;
  const fills = bold ? FILLS / BOLD : FILLS;
  let best = LEAST_SIZE;
  for (const size of TEXT_SIZES) {
    if (size > SIZE && size * SHARE > side) break;
    const lines = linesIn(text, (room.w * fills) / size, size <= SIZE);
    if (lines === null || lines * lineOf(size) > room.h) break;
    best = size;
  }
  return best;
}

/** Whether `text` reads from right to left, which its first letter says. */
export const isRtl = (text = ''): boolean => {
  return hasRtl(/\p{Alphabetic}/u.exec(text)?.[0] ?? '');
};
/** Whether some letter of `text` does. */
export const hasRtl = (text: string): boolean =>
  /[\u0590-\u08ff\ufb1d-\ufdff\ufe70-\ufefc\u{10800}-\u{10fff}\u{1e800}-\u{1efff}]/u.test(text);

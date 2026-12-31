// Draws a board on a canvas element: only what is in the window, and only as much of it as can be
// seen at that zoom, so thousands of items pan and zoom without dropped frames.
import { contains, meets, type Box, type Point } from '../geometry';
import type { Size, View } from '../view';
import { LIGHT, usual, type Look } from './colors';
import {
  farTitles,
  isFar,
  besideTitle,
  boundTo,
  boxOf,
  isBold,
  titleBox,
  titleLine,
  type Item,
} from './items';
import type { Lines } from './lines';
import type { Media } from './media';
import type { Mark } from './review';
import type { Spot } from './label';
import { spotOn } from './lines';
import { lies, outline, room } from './shapes';
import { paintSticker, stickerOf } from './stickers';
import { LINE, SIZE, isRtl, lineOf } from './letters';
import {
  FONT,
  FOOT,
  fontOf,
  footOf,
  isBroken,
  labelBox,
  labelOf,
  linkedIn,
  linesOf,
  measured,
  sizeOf,
  startsOf,
  widthAt,
} from './words';
import { boldIn, piecesOf } from './bolds';

export interface Scene {
  media: Media;
  /** Another number each time a picture came that can be drawn now. */
  pictures: number;
  /** Every item, from the back to the front. */
  order: Item[];
  /** Where items are while they are dragged, by id. */
  boxes: Map<string, Box> | null;
  /** Items as they would be, such as an arrow being drawn. */
  extra: Item[];
  view: View;
  /** Whether the view is another one than a frame ago. */
  moving: boolean;
  size: Size;
  /** Screen pixels for each pixel of the page. */
  ratio: number;
  look: Look;
  lines: Lines;
  /** The item whose words are open in a field over the canvas. */
  writing: string | null;
  /** What suggestions are about. */
  marks: ReadonlyMap<string, Mark>;
  /** The items that are selected, and those under the pointer. An arrow has a glow for it. */
  picked: readonly string[];
  hovered: readonly string[];
  /** Only the items, on nothing: no paper and no grid. */
  bare?: boolean;
  /** What is under them, when that is not drawn. */
  under?: Item[];
}

/** Below this size on the screen words are only a grey smudge, and slow to draw. A bar for each line
 * says as much, down to where the bars would run into each other. */
const READABLE = 5;
const BARS = 2;
/** The time a frame may spend on finding lines, and while the board moves. One line can take a few
 * milliseconds more than that. */
const BUDGET = 12;
const MOVING = 1;
/** Corners rounder than this on the screen can be seen to be round. */
const ROUND = 1;
const HEAD = 11;
/** From the middle of a line down to where its letters stand, for each pixel of their size: the same as
 * in the field they are written in, so words stay where they are when it opens. */
const DROP = 0.364;

type Pen = CanvasRenderingContext2D;

/** A picture as an item with its description for words, the same one each time, so that its lines are
 * known. */
const captions = new WeakMap<Item, Item>();
function captioned(item: Item): Item {
  let as = captions.get(item);
  if (!as) captions.set(item, (as = { ...item, text: item.alt || item.src || '' }));
  return as;
}

function trace(pen: Pen, points: Point[]) {
  pen.beginPath();
  points.forEach((p, i) => (i === 0 ? pen.moveTo(p.x, p.y) : pen.lineTo(p.x, p.y)));
  pen.closePath();
}

/** As much of a line as there is room for. */
function cut(pen: Pen, text: string, most: number): string {
  if (pen.measureText(text).width <= most) return text;
  const letters = [...text];
  let [fits, over] = [0, letters.length];
  while (over - fits > 1) {
    const half = (fits + over) >> 1;
    if (pen.measureText(`${letters.slice(0, half).join('')}…`).width <= most) fits = half;
    else over = half;
  }
  return `${letters.slice(0, fits).join('').trimEnd()}…`;
}

/** How round the corners of a box are; nothing for the shapes that are no box. */
function corner(item: Item, b: Box): number | null {
  if (item.type === 'section') return 12;
  if (item.type === 'note') return 3;
  if (item.shape === 'rounded') return Math.min(24, b.h / 2);
  return item.type !== 'shape' || !item.shape || item.shape === 'rectangle' ? 4 : null;
}

function shapePath(pen: Pen, item: Item, b: Box) {
  const round = corner(item, b);
  if (round !== null) {
    pen.beginPath();
    pen.roundRect(b.x, b.y, b.w, b.h, round);
  } else if (item.shape === 'ellipse') {
    pen.beginPath();
    pen.ellipse(b.x + b.w / 2, b.y + b.h / 2, b.w / 2, b.h / 2, 0, 0, 2 * Math.PI);
  } else if (item.shape === 'cylinder') {
    const lid = Math.min(b.h * 0.12, 24);
    pen.beginPath();
    pen.moveTo(b.x, b.y + lid);
    pen.ellipse(b.x + b.w / 2, b.y + lid, b.w / 2, lid, 0, Math.PI, 2 * Math.PI);
    pen.lineTo(b.x + b.w, b.y + b.h - lid);
    pen.ellipse(b.x + b.w / 2, b.y + b.h - lid, b.w / 2, lid, 0, 0, Math.PI);
    pen.closePath();
    // The rim of the lid, in front.
    pen.moveTo(b.x + b.w, b.y + lid);
    pen.ellipse(b.x + b.w / 2, b.y + lid, b.w / 2, lid, 0, 0, Math.PI);
  } else trace(pen, outline(item, b));
}

function linePath(pen: Pen, path: Point[], round: boolean) {
  pen.beginPath();
  pen.moveTo(path[0]!.x, path[0]!.y);
  for (let i = 1; i < path.length - 1; i++) {
    const [a, b, c] = [path[i - 1]!, path[i]!, path[i + 1]!];
    if (!round) pen.lineTo(b.x, b.y);
    else {
      const r = Math.min(
        10,
        Math.hypot(b.x - a.x, b.y - a.y) / 2,
        Math.hypot(c.x - b.x, c.y - b.y) / 2,
      );
      pen.arcTo(b.x, b.y, c.x, c.y, r);
    }
  }
  pen.lineTo(path.at(-1)!.x, path.at(-1)!.y);
}

function head(pen: Pen, tip: Point, from: Point) {
  const turn = Math.atan2(tip.y - from.y, tip.x - from.x);
  const at = (by: number) => ({
    x: tip.x - HEAD * Math.cos(turn + by),
    y: tip.y - HEAD * Math.sin(turn + by),
  });
  trace(pen, [tip, at(0.45), at(-0.45)]);
  pen.fill();
}

/** Draw the board, or only `part` of the window. Gives whether some lines or words are still to be
 * worked out, so that another frame is due. */
export function paint(pen: Pen, scene: Scene, part?: Box): boolean {
  if (!part) return within(pen, scene, { x: 0, y: 0, ...scene.size });
  pen.save();
  pen.setTransform(scene.ratio, 0, 0, scene.ratio, 0, 0);
  pen.beginPath();
  pen.rect(part.x, part.y, part.w, part.h);
  pen.clip();
  const rough = within(pen, scene, part);
  pen.restore();
  return rough;
}

function within(pen: Pen, scene: Scene, part: Box): boolean {
  const { order, boxes, view, size, ratio, look, lines, writing, marks } = scene;
  pen.setTransform(ratio, 0, 0, ratio, 0, 0);
  if (scene.bare) pen.clearRect(0, 0, size.w, size.h);
  else {
    pen.fillStyle = look.paper;
    pen.fillRect(0, 0, size.w, size.h);
    dots(pen, view, size, look);
  }
  pen.setTransform(ratio * view.zoom, 0, 0, ratio * view.zoom, ratio * view.x, ratio * view.y);
  const seen: Box = {
    x: (part.x - view.x) / view.zoom,
    y: (part.y - view.y) / view.zoom,
    w: part.w / view.zoom,
    h: part.h / view.zoom,
  };
  const readable = SIZE * view.zoom >= READABLE;
  // A line on the screen is never thinner than a pixel looks.
  const thin = Math.max(1, 0.75 / view.zoom);
  // Only the time that goes into it counts, so that each frame gets some of it done, however long the
  // rest of the board takes to draw.
  let left = scene.moving ? MOVING : BUDGET;
  const timed = <T>(work: () => T): T => {
    const start = performance.now();
    const out = work();
    left -= performance.now() - start;
    return out;
  };
  let rough = false;
  // Words on lines come last, so that no other line runs through them.
  const labels: (() => void)[] = [];
  // The sections in view, larger ones first, for what is behind those words.
  const washes: [Box, string][] = [];
  // The titles of sections, and what could cover them.
  const titles: [Box, Item, Box][] = [];
  /** Each with whether it has words. */
  const covers: [Box, boolean][] = [];
  // The sections, notes and shapes so far, which are light in dark too.
  const fills: (readonly [Item, Box])[] = (scene.under ?? []).map((i) => [i, boxOf(i)]);
  /** Where in the dark something without a fill lies: on what is light, on the board, or on both. */
  const lying = (b: Box) => (look.dark ? lies(b, fills) : 'off');

  const write = (item: Item, b: Box) => {
    if (item.id === writing) return;
    // Large words can still be read when the usual ones cannot.
    const size = sizeOf(item, b);
    const line = lineOf(size);
    const readable = size * view.zoom >= READABLE;
    const bars = !readable && size * view.zoom >= BARS;
    if (!(readable || bars)) return;
    const inside = room(item, b);
    const width = widthAt(inside.w, size);
    const foot = item.type === 'text' ? '' : footOf(item);
    const center = item.type === 'shape';
    const free = inside.h - (foot ? FOOT : 0);
    // One more than there is room for, which is where the rest is cut off.
    const most = item.type === 'text' ? Infinity : Math.max(1, Math.ceil(free / line)) + 1;
    const known = isBroken(item, width, most);
    if (!known && left <= 0) {
      rough = true;
      return;
    }
    const lines = () => linesOf(item, width, most);
    const text = known ? lines() : timed(lines);
    const tall = text.length * line;
    const top = inside.y + (center ? Math.max(0, (free - tall) / 2) : 0);
    pen.font = fontOf(size, isBold(item));
    const rtl = isRtl(item.text);
    pen.textAlign = center ? 'center' : rtl ? 'right' : 'left';
    pen.direction = rtl ? 'rtl' : 'ltr';
    pen.textBaseline = 'alphabetic';
    const x = inside.x + (center ? inside.w / 2 : rtl ? inside.w : 0);
    const solid = pen.globalAlpha;
    if (bars) pen.globalAlpha = solid * 0.35;
    const some = readable ? boldIn(item) : [];
    const starts = some.length > 0 ? startsOf(item.text ?? '', text) : [];
    /** The words of a line up to `to`, each piece as heavy as it is, and drawn from `left` if that is given. */
    const pieces = (i: number, to = Infinity, from?: { x: number; y: number }): number => {
      let long = 0;
      const line = text[i]!.slice(0, to);
      for (const { words, bold } of piecesOf(line, starts[i]!, some)) {
        pen.font = fontOf(size, bold);
        const w = pen.measureText(words).width;
        if (from) pen.fillText(words, from.x + (rtl ? -long : long), from.y);
        long += w;
      }
      pen.font = fontOf(size, false);
      return long;
    };
    if (item.text)
      for (const [i, words] of text.entries()) {
        // What does not fit is not drawn over what is below.
        if (i > 0 && (i + 1) * line > free + line / 2 && item.type !== 'text') break;
        const y = top + (i + 0.5) * line + size * DROP;
        // The last line that is drawn says that there are more.
        const more =
          item.type !== 'text' &&
          (i + 2) * line > free + line / 2 &&
          !!item.text.slice(startsOf(item.text, text)[i]! + words.length).trim();
        if (readable && some.length > 0) {
          pen.textAlign = rtl ? 'right' : 'left';
          const sign = more ? pen.measureText('…').width : 0;
          let to = words.length;
          while (more && to > 0 && pieces(i, to) + sign > inside.w) to--;
          const long = pieces(i, to);
          const half = center ? (long + sign) / 2 : 0;
          pieces(i, to, { x: rtl ? x + half : x - half, y });
          if (more) pen.fillText('…', rtl ? x + half - long : x - half + long, y);
          pen.textAlign = center ? 'center' : rtl ? 'right' : 'left';
        } else if (readable) pen.fillText(more ? cut(pen, `${words}…`, inside.w) : words, x, y);
        else if (words) {
          const w = Math.min((measured(words, isBold(item)) * size) / SIZE, inside.w);
          pen.fillRect(center ? x - w / 2 : rtl ? x - w : x, top + (i + 0.3) * line, w, line * 0.4);
        }
      }
    // An address can be opened, and looks like it.
    if (readable && !rtl && item.text)
      for (const { line: i, from, to } of linkedIn(item.text, text)) {
        if (i > 0 && (i + 1) * line > free + line / 2 && item.type !== 'text') break;
        const words = text[i]!;
        const long = (to: number) =>
          some.length > 0 ? pieces(i, to) : pen.measureText(words.slice(0, to)).width;
        const start = (center ? x - long(words.length) / 2 : x) + long(from);
        const under = top + (i + 0.5) * line + size * (DROP + 0.12);
        pen.fillRect(start, under, long(to) - long(from), Math.max(size / 16, 1 / view.zoom));
      }
    pen.globalAlpha = solid;
    if (!foot || SIZE * view.zoom < READABLE) return;
    pen.font = `500 13px ${FONT}`;
    pen.fillText(foot, x, inside.y + inside.h - FOOT / 2 + 4 + 13 * DROP, inside.w);
  };

  /** Draw the dashes of a suggestion. In dark their colour is light, so they get a dark line behind them
   * to be seen on what is light as well. */
  const backed = (stroke: () => void) => {
    if (look.dark) {
      pen.save();
      pen.setLineDash([]);
      pen.strokeStyle = look.paper;
      pen.lineWidth *= 2;
      stroke();
      pen.restore();
    }
    stroke();
  };

  const arrow = (item: Item) => {
    const moves =
      boxes && (boundTo(item).some((on) => boxes.has(on)) || scene.extra.includes(item));
    let path: Point[] | null;
    if (moves || scene.extra.includes(item))
      path = lines.moving(item, boxes ?? new Map(), scene.extra);
    else {
      const find = (until?: number) => lines.of(item, until);
      const found = left <= 0 || lines.ready(item) ? find(0) : timed(find);
      if (!found.path || !found.area || !meets(found.area, seen)) {
        rough ||= found.rough;
        return;
      }
      rough ||= found.rough;
      path = found.path;
    }
    if (!path) return;
    const own = item.color && item.color !== 'white' ? look.shades[item.color] : undefined;
    const mark = marks.get(item.id);
    const color = mark ? look.marks[mark.change] : (own?.edge ?? look.line);
    pen.strokeStyle = pen.fillStyle = color;
    pen.lineWidth = Math.max(2, 1 / view.zoom);
    pen.setLineDash(item.dashed || mark ? [8, 6] : []);
    const heads = item.heads ?? 'end';
    linePath(pen, path, item.route !== 'curved' && 10 * view.zoom >= ROUND);
    const picked = scene.picked.includes(item.id);
    if (picked || scene.hovered.includes(item.id)) {
      pen.save();
      pen.setLineDash([]);
      pen.lineCap = pen.lineJoin = 'round';
      pen.strokeStyle = look.picked;
      pen.globalAlpha = picked ? 0.45 : 0.25;
      pen.lineWidth += 8 / view.zoom;
      pen.stroke();
      pen.restore();
    }
    if (mark) backed(() => pen.stroke());
    else pen.stroke();
    pen.setLineDash([]);
    if (heads !== 'none') head(pen, path.at(-1)!, path.at(-2)!);
    if (heads === 'both') head(pen, path[0]!, path[1]!);
    const line = path;
    if (item.text && readable && item.id !== writing) labels.push(() => label(item, spotOn(line)));
  };

  const label = (item: Item, at: Spot) => {
    const { lines } = labelOf(item, at.room);
    const ground = labelBox(item, at);
    const top = ground.y;
    const wash = washes.findLast(([b]) => contains(b, at))?.[1];
    pen.fillStyle = wash ?? look.paper;
    pen.beginPath();
    pen.roundRect(ground.x, top, ground.w, ground.h, 6);
    pen.fill();
    pen.fillStyle = wash ? LIGHT.white.ink : look.ink;
    pen.font = `14px ${FONT}`;
    pen.textAlign = 'center';
    pen.direction = isRtl(item.text) ? 'rtl' : 'ltr';
    pen.textBaseline = 'alphabetic';
    for (const [i, line] of lines.entries())
      pen.fillText(line, at.x, top + (i + 0.5) * LINE + 14 * DROP);
  };

  /** From far away a title is larger on the board, so that it can still be read. */
  const isLarge = isFar(view.zoom);
  const title = ({ text = '', color = 'white' }: Item, b: Box, covered = false) => {
    const shade = look.shades[color] ?? look.shades.white;
    const { size, y, h } = titleLine(b, view.zoom);
    pen.font = `600 ${size}px ${FONT}`;
    const rtl = isRtl(text);
    pen.textAlign = rtl ? 'right' : 'left';
    pen.direction = rtl ? 'rtl' : 'ltr';
    pen.textBaseline = 'alphabetic';
    const most = Math.max(1, b.w - besideTitle(view.zoom));
    const words = cut(pen, text.trim(), most);
    // Letters that go over the edge of the section stand on a tab with an edge of its own.
    const over = y + 0.2 * size < b.y;
    if (covered || over) {
      const wide = Math.min(most, pen.measureText(words).width);
      const beside = 0.4 * size;
      pen.fillStyle = shade.wash;
      pen.beginPath();
      pen.roundRect(
        rtl ? b.x + b.w - 40 - wide - beside : b.x + 40 - beside,
        y - 0.1 * size,
        wide + 2 * beside,
        1.6 * size,
        0.3 * size,
      );
      pen.fill();
      if (over) {
        pen.strokeStyle = `${shade.edge}80`;
        pen.lineWidth = 1 / view.zoom;
        pen.stroke();
      }
    }
    pen.fillStyle = shade.ink;
    pen.fillText(words, rtl ? b.x + b.w - 40 : b.x + 40, y + h / 2 + size * DROP, most);
  };

  const draw = (item: Item) => {
    if (item.type === 'arrow') return arrow(item);
    const b = boxes?.get(item.id) ?? boxOf(item);
    if (!meets(b, seen)) return;
    if (['note', 'shape', 'image', 'video'].includes(item.type))
      covers.push([b, !!item.text?.trim()]);
    const shade = look.shades[item.color ?? usual(item.type)] ?? look.shades.white;
    switch (item.type) {
      case 'section':
        washes.push([b, shade.wash]);
        fills.push([item, b]);
        pen.fillStyle = shade.wash;
        pen.strokeStyle = shade.edge;
        pen.lineWidth = thin;
        shapePath(pen, item, b);
        pen.fill();
        {
          const was = pen.globalAlpha;
          pen.globalAlpha = was / 2;
          pen.stroke();
          pen.globalAlpha = was;
        }
        if (item.id === writing || isLarge) break;
        {
          const at = titleBox(item, b);
          if (!at) break;
          titles.push([at, item, b]);
          title(item, b);
        }
        break;
      case 'text': {
        const where = lying(b);
        if (where === 'across' && item.id !== writing) {
          // No colour can be read on both, so the board shows behind these words.
          pen.fillStyle = look.paper;
          pen.fillRect(b.x, b.y, b.w, b.h);
        }
        const { [item.color ?? 'white']: own, white } = where === 'on' ? LIGHT : look.shades;
        pen.fillStyle = (own ?? white).words;
        write(item, b);
        break;
      }
      case 'stroke': {
        const own = boxOf(item);
        const [sx, sy] = [own.w ? b.w / own.w : 1, own.h ? b.h / own.h : 1];
        const drawn = item.color && item.color !== 'white' ? look.shades[item.color] : undefined;
        const where = lying(b);
        const plain = { on: LIGHT.white.words, off: look.shades.white.words, across: look.line };
        pen.strokeStyle = drawn?.edge ?? plain[where];
        pen.lineWidth = Math.max(3, thin);
        pen.lineCap = pen.lineJoin = 'round';
        pen.beginPath();
        {
          // From far away most points fall on the one before, so they are passed over.
          const points = item.points ?? [];
          let [px, py] = [NaN, NaN];
          for (const [i, [x, y]] of points.entries()) {
            const [qx, qy] = [b.x + x * sx, b.y + y * sy];
            const near = Math.max(Math.abs(qx - px), Math.abs(qy - py)) * view.zoom < 0.7;
            if (near && i < points.length - 1) continue;
            if (i === 0) pen.moveTo(qx, qy);
            else pen.lineTo(qx, qy);
            [px, py] = [qx, qy];
          }
        }
        pen.stroke();
        pen.lineCap = 'butt';
        break;
      }
      case 'sticker': {
        const sticker = stickerOf(item.sticker);
        const at = { x: b.x + b.w / 2, y: b.y + b.h / 2 };
        if (sticker) {
          paintSticker(pen, sticker, at, Math.min(b.w, b.h) * 0.85);
          break;
        }
        pen.fillStyle = look.ink;
        pen.textAlign = 'center';
        pen.textBaseline = 'middle';
        pen.font = `12px ${FONT}`;
        pen.fillText(item.sticker ?? '', at.x, at.y, b.w);
        break;
      }
      case 'image':
      case 'video': {
        const wide = Math.max(b.w, b.h) * view.zoom * ratio;
        const shows = scene.media.of(item.src ?? '', item.type === 'video', wide);
        if (typeof shows === 'string') {
          pen.fillStyle = look.shades.white.wash;
          pen.fillRect(b.x, b.y, b.w, b.h);
          pen.strokeStyle = look.shades.white.edge;
          pen.lineWidth = thin;
          pen.strokeRect(b.x, b.y, b.w, b.h);
          pen.fillStyle = LIGHT.grey.words;
          write(captioned(item), b);
          break;
        }
        // All of it, in the middle, whatever shape its box was given.
        const by = Math.min(b.w / shows.width, b.h / shows.height);
        const [w, h] = [shows.width * by, shows.height * by];
        pen.drawImage(shows, b.x + (b.w - w) / 2, b.y + (b.h - h) / 2, w, h);
        break;
      }
      default:
        if (item.type === 'note' && view.zoom > 0.3) {
          pen.fillStyle = look.dark ? 'rgb(0 0 0 / 0.35)' : 'rgb(0 0 0 / 0.1)';
          pen.fillRect(b.x + 2, b.y + 4, b.w - 1, b.h);
        }
        fills.push([item, b]);
        pen.fillStyle = shade.fill;
        pen.strokeStyle = shade.edge;
        pen.lineWidth = Math.max(1.5, thin);
        // Corners too small to look round are square, which is much quicker to draw.
        if ((corner(item, b) ?? Infinity) * view.zoom < ROUND) {
          pen.fillRect(b.x, b.y, b.w, b.h);
          if (item.type !== 'note') pen.strokeRect(b.x, b.y, b.w, b.h);
        } else {
          shapePath(pen, item, b);
          pen.fill();
          if (item.type !== 'note') pen.stroke();
        }
        // A thin edge, so that a note on another of its colour is seen to be one. The renderer of the
        // engine draws the same.
        if (item.type === 'note' && view.zoom > 0.3) {
          pen.strokeStyle = `${shade.edge}80`;
          pen.lineWidth = thin;
          const [x, y] = [b.x + thin / 2, b.y + thin / 2];
          pen.strokeRect(x, y, b.w - thin, b.h - thin);
        }
        pen.fillStyle = shade.ink;
        write(item, b);
    }
  };
  /** A dashed line around what is only suggested. What would go is faint. */
  const drawMarked = (item: Item) => {
    const mark = marks.get(item.id);
    if (mark?.change === 'removed') pen.globalAlpha = 0.4;
    draw(item);
    pen.globalAlpha = 1;
    if (!mark || item.type === 'arrow') return;
    const b = boxes?.get(item.id) ?? boxOf(item);
    const off = 4 / view.zoom;
    const around = { x: b.x - off, y: b.y - off, w: b.w + 2 * off, h: b.h + 2 * off };
    if (!meets(around, seen)) return;
    pen.strokeStyle = look.marks[mark.change];
    pen.lineWidth = 2 / view.zoom;
    pen.setLineDash([7 / view.zoom, 5 / view.zoom]);
    backed(() => pen.strokeRect(around.x, around.y, around.w, around.h));
    pen.setLineDash([]);
  };
  for (const item of order) drawMarked(item);
  for (const item of scene.extra) drawMarked(item);
  // A picture or an empty shape on the title of a section leaves it to be read. Over words, the title
  // would hide those in its turn.
  for (const [at, item, b] of titles) {
    const over = covers.filter(([c]) => meets(c, at));
    if (over.length > 0 && !over.some(([, says]) => says)) title(item, b, true);
  }
  if (isLarge)
    for (const { at, item, box } of farTitles([...order, ...scene.extra], view.zoom, boxes))
      if (item.id !== writing && meets(at, seen))
        title(
          item,
          box,
          covers.some(([c]) => meets(c, at)),
        );
  for (const each of labels) each();
  return rough;
}

/** A quiet grid, for a sense of place while panning. It thins out as the board gets smaller. */
function dots(pen: Pen, view: View, size: Size, look: Look) {
  let gap = 40 * view.zoom;
  if (gap < 8) return;
  while (gap < 24) gap *= 2;
  pen.fillStyle = look.dots;
  const from = (at: number) => ((at % gap) + gap) % gap;
  for (let x = from(view.x); x < size.w; x += gap)
    for (let y = from(view.y); y < size.h; y += gap) pen.fillRect(x - 0.75, y - 0.75, 1.5, 1.5);
}

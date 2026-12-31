// How things on a board look, what it can start with, and its sections, as commands. There are many, so the command
// menu shows them once something is typed that finds them.
import type { Command } from '../commands';
import { shownOn } from './colors';
import type { BoardEditor } from './editor';
import { holdsWords, type Item } from './items';
import { NAMED_SIZES } from './letters';
import { COLORS, hasColor, isArrow, isShape } from './SelectionBar';
import { TEMPLATES } from './StartBoard';
import { STICKERS } from './stickers';
import { SHAPES } from './Tiles';

const LINES: [string, Partial<Item>, string[]][] = [
  ['Line with corners', { route: 'elbow' }, ['elbow', 'bent']],
  ['Straight line', { route: 'straight' }, []],
  ['Curved line', { route: 'curved' }, ['curve', 'round']],
  ['Head at the end', { heads: 'end' }, ['one end']],
  ['Heads at both ends', { heads: 'both' }, ['two']],
  ['No heads', { heads: 'none' }, ['plain']],
];

export function looks(editor: BoardEditor, dark: boolean): Command[] {
  const { editable, picked } = editor;
  const arrows = picked.filter(isArrow);
  const words = picked.filter(holdsWords);
  const look = (id: string, title: string, on: boolean, keywords: string[], run: () => void) => ({
    id,
    title,
    group: 'Look' as const,
    keys: '',
    searched: true,
    keywords,
    enabled: editable && on,
    run,
  });
  const shown = shownOn(picked.filter(hasColor), editor.getState().order, dark);
  const line = ['line', 'arrow', 'connector', 'style'];
  const solid = arrows.length > 0 && arrows.every((i) => i.dashed);
  // By what they are called, so that typing it leads there.
  const places = [...editor.getState().items.values()].filter(
    (i) => i.type === 'section' && i.text,
  );
  return [
    ...places.map(({ id, text }): Command => ({
      id: `go.${id}`,
      title: text!,
      about: 'Section of this board',
      group: 'View',
      keys: '',
      searched: true,
      enabled: true,
      run: () => {
        editor.select([id]);
        editor.fitSelection();
      },
    })),
    ...COLORS.map((color) => {
      const { name, says } = shown(color);
      const title = `Color: ${[name, says].filter(Boolean).join(', ').toLowerCase()}`;
      const others = ['fill', 'background', 'colour', 'paint', color];
      return look(`color.${color}`, title, picked.some(hasColor), others, () =>
        editor.style({ color }, hasColor),
      );
    }),
    look(
      'size.auto',
      'Text size: automatic',
      words.some((i) => i.type === 'note'),
      ['font', 'fit'],
      () => editor.setSize(undefined),
    ),
    ...NAMED_SIZES.map(({ name, size }) =>
      look(
        `size.${size}`,
        `Text size: ${name.toLowerCase()}`,
        words.length > 0,
        ['font', String(size)],
        () => editor.setSize(size),
      ),
    ),
    ...SHAPES.map(({ id, label }) =>
      look(
        `shape.${id}`,
        `Shape: ${label.toLowerCase()}`,
        picked.some(isShape),
        ['turn into', 'change'],
        () => editor.style({ shape: id }, isShape),
      ),
    ),
    ...SHAPES.map(({ id, label }) =>
      look(
        `add.${id}`,
        `Draw a shape: ${label.toLowerCase()}`,
        true,
        ['insert', 'add', 'new', 'tool'],
        () => editor.takeShape(id),
      ),
    ),
    ...STICKERS.map(({ name, label }) =>
      look(
        `sticker.${name}`,
        `Sticker: ${label.toLowerCase()}`,
        true,
        ['insert', 'add', 'emoji', 'reaction'],
        () => editor.takeSticker(name),
      ),
    ),
    ...LINES.map(([title, fields, more]) =>
      look(`line.${Object.values(fields)[0]}`, title, arrows.length > 0, [...line, ...more], () =>
        editor.style(fields, isArrow),
      ),
    ),
    look(
      'line.dashed',
      solid ? 'Make the line solid' : 'Make the line dashed',
      arrows.length > 0,
      [...line, 'dotted'],
      () => editor.style({ dashed: solid ? undefined : true }, isArrow),
    ),
    ...TEMPLATES.map(({ name, items }): Command => ({
      id: `template.${name}`,
      title: `Template: ${name.toLowerCase()}`,
      group: 'Insert',
      keys: '',
      searched: true,
      keywords: ['start', 'new', 'layout'],
      enabled: editable,
      run: () => editor.start(items, name),
    })),
  ];
}

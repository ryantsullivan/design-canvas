// What an element is called in the panels: by its words first, and by what it is in plain words, never by
// the name it has in the code.
import type { SourceElement } from './studio';

/** What an element is, which decides its icon. */
export type Sort =
  | 'box'
  | 'button'
  | 'card'
  | 'chart'
  | 'ellipse'
  | 'field'
  | 'grid'
  | 'heading'
  | 'icon'
  | 'line'
  | 'link'
  | 'list'
  | 'navigation'
  | 'part'
  | 'person'
  | 'picture'
  | 'row'
  | 'stack'
  | 'table'
  | 'text'
  | 'video';

export interface Kind {
  name: string;
  sort: Sort;
}

const TAGS: Record<string, Kind> = {
  a: { name: 'Link', sort: 'link' },
  article: { name: 'Article', sort: 'box' },
  aside: { name: 'Aside', sort: 'box' },
  b: { name: 'Text', sort: 'text' },
  button: { name: 'Button', sort: 'button' },
  canvas: { name: 'Drawing', sort: 'picture' },
  div: { name: 'Box', sort: 'box' },
  em: { name: 'Text', sort: 'text' },
  footer: { name: 'Footer', sort: 'box' },
  form: { name: 'Form', sort: 'box' },
  header: { name: 'Header', sort: 'box' },
  hr: { name: 'Line', sort: 'line' },
  i: { name: 'Text', sort: 'text' },
  img: { name: 'Image', sort: 'picture' },
  input: { name: 'Field', sort: 'field' },
  label: { name: 'Label', sort: 'text' },
  li: { name: 'List item', sort: 'text' },
  main: { name: 'Main area', sort: 'box' },
  nav: { name: 'Navigation', sort: 'navigation' },
  ol: { name: 'List', sort: 'list' },
  p: { name: 'Paragraph', sort: 'text' },
  section: { name: 'Section', sort: 'box' },
  select: { name: 'Field', sort: 'field' },
  small: { name: 'Text', sort: 'text' },
  span: { name: 'Text', sort: 'text' },
  strong: { name: 'Text', sort: 'text' },
  svg: { name: 'Drawing', sort: 'picture' },
  table: { name: 'Table', sort: 'table' },
  tbody: { name: 'Table body', sort: 'table' },
  td: { name: 'Table cell', sort: 'text' },
  textarea: { name: 'Field', sort: 'field' },
  th: { name: 'Table heading', sort: 'text' },
  thead: { name: 'Table header', sort: 'table' },
  tr: { name: 'Table row', sort: 'row' },
  ul: { name: 'List', sort: 'list' },
  video: { name: 'Video', sort: 'video' },
};

/** Components whose names say little to somebody who does not write code. */
const COMPONENTS: Record<string, string> = {
  Kbd: 'Keyboard key',
  Nav: 'Navigation',
  NavItem: 'Navigation item',
  NavLabel: 'Navigation label',
  Prose: 'Long text',
  ScreenMain: 'Main area',
  ScreenSplit: 'Split screen',
};

/** What people call a component of a kit. */
export const componentName = (name: string): string => COMPONENTS[name] ?? spaced(name);

/** What a component is, by the words in its name. The first that fits counts. */
const SORTS: [RegExp, Sort][] = [
  [/chart|sparkline|segmented bar|\bstat$/, 'chart'],
  [/avatar/, 'person'],
  [/\bicon$/, 'icon'],
  [/button|toggle|trigger|\b(action|close|cancel)$/, 'button'],
  [/image|picture|placeholder/, 'picture'],
  [/video|film/, 'video'],
  [/heading|\btitle$|legend/, 'heading'],
  [/link/, 'link'],
  [/\b(text|label|description|code|key|term|value|caption|badge|error)$/, 'text'],
  [/^(navigation|breadcrumb) item$/, 'link'],
  [/^(navigation|breadcrumb|tabs|sidebar|pagination|stepper|top bar)/, 'navigation'],
  [/table/, 'table'],
  [/field|input|textarea|select|combobox|checkbox|radio|slider|switch|picker/, 'field'],
  [/separator/, 'line'],
  [/list|\bgroup$/, 'list'],
  [/^row$/, 'row'],
  [/^stack$/, 'stack'],
  [/^grid$/, 'grid'],
  [/card|dialog|sheet|popover|alert/, 'card'],
  [/^(split )?screen$|\b(area|media|content|header|body|footer|container)$/, 'box'],
];

/** `ItemDescription`, `Card.Title` or `rowGap` as words. */
export const spaced = (name: string): string => {
  const words =
    name
      .replace(/[._-]+/g, ' ')
      .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
      .trim()
      .toLowerCase() || 'none';
  return words[0]!.toUpperCase() + words.slice(1);
};

const plain = (e: SourceElement, name: string, from: 'props' | 'style' = 'props') => {
  const v = e[from][name];
  return v && 'value' in v ? v.value : undefined;
};

/** The components that open over the page. */
const OPENS = /^(Alert)?(Dialog|Sheet|Drawer|Popover|HoverCard|Tooltip|DropdownMenu)$/;

/** Whether an element shows by itself: it has a fill or a border. */
const painted = (e: SourceElement) =>
  ['background', 'backgroundColor', 'border'].some((name) => e.style[name] !== undefined);

/** The one element that all of an artboard is in, when there is one. */
export function outermostOf(all: SourceElement[]): SourceElement | undefined {
  // The other components in the file have elements that stand in none too.
  const tops = all.filter((e) => !e.parent && (e.pinned || e.id.startsWith('default/')));
  return tops.length === 1 ? tops[0] : undefined;
}

/** What an element is. `inside` is what stands straight in it, which tells a drawn shape from a box. */
export function kindOf(e: SourceElement, inside: SourceElement[] = [], outermost = false): Kind {
  if (/^[A-Z]/.test(e.name)) {
    const name = componentName(e.name);
    const sort = SORTS.find(([is]) => is.test(name.toLowerCase()))?.[1] ?? 'part';
    return { name, sort };
  }
  if (/^h[1-6]$/.test(e.name)) return { name: `Heading ${e.name[1]}`, sort: 'heading' };
  if (e.name === 'svg') {
    const [path, ...more] = inside;
    const d = path && more.length === 0 && plain(path, 'd');
    // As the line tool writes it: from one point straight to another.
    if (typeof d === 'string' && /^M[\d.\s-]+L[\d.\s-]+$/.test(d))
      return { name: 'Line', sort: 'line' };
  }
  if (e.name === 'div') {
    const drawnIn = outermost && e.texts.length === 0 && !plain(e, 'display', 'style');
    // What an artboard is drawn in is no shape or group on it, whatever it holds.
    if (drawnIn) return { name: 'Frame', sort: 'box' };
    // One that was drawn stays what it is when something is put on it.
    const drawn = plain(e, 'position', 'style') === 'absolute' && !plain(e, 'display', 'style');
    if ((inside.length === 0 || drawn) && e.texts.length === 0 && painted(e))
      return plain(e, 'borderRadius', 'style') === '50%'
        ? { name: 'Ellipse', sort: 'ellipse' }
        : { name: 'Rectangle', sort: 'box' };
    if (e.texts.length > 0) return { name: 'Text', sort: 'text' };
    const display = plain(e, 'display', 'style');
    if (display === 'grid') return { name: 'Grid', sort: 'grid' };
    if (display === 'flex')
      return String(plain(e, 'flexDirection', 'style') ?? 'row').startsWith('row')
        ? { name: 'Row', sort: 'row' }
        : { name: 'Stack', sort: 'stack' };
    if (inside.length > 1 && !painted(e)) return { name: 'Group', sort: 'box' };
    // One that is only there to hold what opens over the page is called what that is.
    const [only] = inside;
    if (only && OPENS.test(only.name)) return kindOf(only);
  }
  return TAGS[e.name] ?? { name: spaced(e.name), sort: 'box' };
}

/** The props that say what something without words of its own is. */
const SAYS = ['label', 'title', 'alt', 'aria-label', 'name', 'placeholder'];

/** The prop that keeps the name a person gave a layer. */
export const NAME = 'data-name';

/** The name a person gave an element. */
export const givenName = (e: SourceElement): string => String(plain(e, NAME) ?? '').trim();

const told = (texts: string[]) => texts.join(' ').replace(/\s+/g, ' ').trim();

/**
 * The words an element is known by: the name a person gave it, its own, those of a prop that names it, or those of its title, as a
 * card has. Empty when it has none.
 */
export function wordsOf(
  e: SourceElement,
  insideOf: (id: string) => SourceElement[] = () => [],
): string {
  const own = givenName(e) || told(e.whole === undefined ? e.texts : [e.whole]);
  if (own) return own;
  // What stands in a field is seen, and what it is called for a screen reader is not.
  const says = kindOf(e).sort === 'field' ? ['label', 'placeholder', ...SAYS] : SAYS;
  for (const name of says) {
    const v = plain(e, name);
    if (typeof v !== 'string' || !v.trim()) continue;
    return e.name.endsWith('Icon') ? spaced(v) : v.trim();
  }
  if (!/^[A-Z]/.test(e.name)) return '';
  // A label further down is of a part, not of the whole.
  const [first] = insideOf(e.id);
  if (first?.name === `${e.name}Label`) return told(first.texts);
  const titles = [`${e.name}Title`, `${e.name}Legend`, `${e.name}Term`];
  const titleIn = (id: string, deep: number): string => {
    for (const child of insideOf(id)) {
      if (titles.includes(child.name)) return told(child.texts);
      const further = deep > 0 && titleIn(child.id, deep - 1);
      if (further) return further;
    }
    return '';
  };
  return titleIn(e.id, 2);
}

/**
 * The words of something that is only words, such as a heading, and so says as much without its look. Null
 * for everything else, also when a prop or a title in it says what it is.
 */
export function onlyWords(e: SourceElement, inside: SourceElement[] = []): string | null {
  const { sort } = kindOf(e);
  if (!['heading', 'text', 'link'].includes(sort) || painted(e)) return null;
  // Small components with a look of their own.
  if (/^[A-Z].*(Badge|Code|Key|Kbd)$|^(Badge|Code|Kbd)$/.test(e.name)) return null;
  // What stands inside is a word or two in the line, or else a part such as an icon.
  if (inside.length > 0 && e.whole === undefined) return null;
  return told(e.whole === undefined ? e.texts : [e.whole]) || null;
}

/** What stands straight in each element, in the order of the code. */
export function insideOf(elements: SourceElement[]): (id: string | undefined) => SourceElement[] {
  const inside = new Map<string | undefined, SourceElement[]>();
  for (const e of elements) {
    const beside = inside.get(e.parent);
    if (beside) beside.push(e);
    else inside.set(e.parent, [e]);
  }
  return (id) => inside.get(id) ?? [];
}

/** The elements without the parts of drawings, since a drawing is picked and moved as one. */
export function laidOutOf<T extends { id: string; name: string; parent?: string }>(
  elements: T[],
): T[] {
  // A part comes after what holds it.
  const drawings = new Set<string>();
  return elements.filter((e) => {
    const part = e.parent !== undefined && drawings.has(e.parent);
    if (part || e.name === 'svg') drawings.add(e.id);
    return !part;
  });
}

// The settings of the properties panel as commands, by the words people look for them with.
import type { Command } from './commands';
import type { Editor, State } from './editor';
import { letteringOf } from './lettering';
import { lookOf } from './PickedLook';
import type { Lettering } from './protocol';

/** The control in the properties with this name, in the section with this title or in any. */
const control = (name: string, section?: string): HTMLElement | null => {
  const panel = document.querySelector('.dz-properties');
  const all =
    panel?.querySelectorAll<HTMLElement>(
      'button[aria-label], input[aria-label], [role="group"][aria-label]',
    ) ?? [];
  const titled = (el: HTMLElement) =>
    !section || el.closest('.dz-section')?.querySelector('h3')?.textContent === section;
  const found = [...all].find((el) => (el.ariaLabel ?? '').split(': ')[0] === name && titled(el));
  if (found?.getAttribute('role') !== 'group') return found ?? null;
  // Of a few buttons side by side, the one that is on.
  return found.querySelector<HTMLElement>('[aria-pressed="true"]') ?? found.querySelector('button');
};

/** Go to a field in the properties, once the panel shows it, and open its menu when it has one. */
export function openField(find: () => HTMLElement | null, lacks: () => void, tries = 20) {
  requestAnimationFrame(() => {
    const el = find();
    if (!el) return tries > 0 ? openField(find, lacks, tries - 1) : lacks();
    el.focus();
    if (el instanceof HTMLInputElement) el.select();
    const has = el.getAttribute('aria-haspopup');
    if (has === 'dialog') el.click();
    else if (has && el instanceof HTMLButtonElement)
      el.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true }));
  });
}
/** The field of a component's own setting. */
export const settingField = (name: string) => (): HTMLElement | null =>
  document.querySelector<HTMLElement>(`.dz-properties [data-setting="${CSS.escape(name)}"]`);
export const backgroundField = () => control('Color', 'Background');
export const animationField = () => control('Length, seconds in a video', 'Animation');

type On = 'words' | 'color' | 'fill' | 'element' | 'any' | 'opens';
const SETTINGS: {
  name: string;
  section: string;
  /** What a component calls its own setting for it. */
  own?: string;
  title: string;
  on: On;
  keywords: string[];
}[] = [
  {
    name: 'Size',
    section: 'Text',
    own: 'Size',
    title: 'Set the text size',
    on: 'words',
    keywords: ['font', 'bigger', 'larger', 'smaller', 'heading'],
  },
  {
    name: 'Weight',
    section: 'Text',
    own: 'Weight',
    title: 'Set the text weight',
    on: 'words',
    keywords: ['font', 'bold', 'thin'],
  },
  {
    name: 'Line height',
    section: 'Text',
    title: 'Set the line height',
    on: 'words',
    keywords: ['leading', 'line spacing', 'text', 'font'],
  },
  {
    name: 'Spacing',
    section: 'Text',
    title: 'Set the letter spacing',
    on: 'words',
    keywords: ['tracking', 'kerning', 'letters', 'text', 'font'],
  },
  {
    name: 'Color',
    section: 'Text',
    title: 'Set the color',
    on: 'color',
    keywords: ['colour', 'text', 'font'],
  },
  {
    name: 'Fill',
    section: 'Look',
    title: 'Set the fill',
    on: 'fill',
    keywords: ['background', 'color', 'colour'],
  },
  {
    name: 'Width',
    section: 'Place and size',
    title: 'Set the width and height',
    on: 'any',
    keywords: ['size', 'resize', 'wide', 'tall', 'dimensions', 'pixels'],
  },
  {
    name: 'Left',
    section: 'Place and size',
    title: 'Set the position',
    on: 'any',
    keywords: ['place', 'move', 'left', 'top', 'coordinates'],
  },
  {
    name: 'Text alignment',
    section: 'Text',
    own: 'Align',
    title: 'Align the text',
    on: 'words',
    keywords: ['center', 'centre', 'left', 'right', 'font'],
  },
  {
    name: 'Direction',
    section: 'Layout',
    title: 'Set the direction of the layout',
    on: 'element',
    keywords: ['row', 'column', 'across', 'down', 'stack', 'horizontal', 'vertical'],
  },
  {
    name: 'Along',
    section: 'Layout',
    own: 'Spread',
    title: 'Place things along the layout',
    on: 'element',
    keywords: ['justify', 'distribute', 'space between', 'center'],
  },
  {
    name: 'Across',
    section: 'Layout',
    own: 'Align',
    title: 'Place things across the layout',
    on: 'element',
    keywords: ['align items', 'center', 'stretch', 'middle'],
  },
  {
    name: 'Opens',
    section: 'Links',
    own: 'Also opens',
    title: 'Choose what this opens',
    on: 'opens',
    keywords: ['open', 'opens', 'link', 'click', 'prototype', 'go to', 'connect', 'navigate'],
  },
  {
    name: 'Outline',
    section: 'Look',
    title: 'Set the outline',
    on: 'element',
    keywords: ['border', 'stroke', 'line'],
  },
  {
    name: 'Gap',
    section: 'Layout',
    own: 'Gap',
    title: 'Set the gap',
    on: 'element',
    keywords: ['space', 'spacing', 'between', 'distance'],
  },
  {
    name: 'Padding',
    section: 'Look',
    own: 'Padding',
    title: 'Set the padding',
    on: 'element',
    keywords: ['space', 'spacing', 'inside', 'inset'],
  },
  {
    name: 'Corners',
    section: 'Look',
    own: 'Radius',
    title: 'Set the corners',
    on: 'element',
    keywords: ['round', 'radius'],
  },
  {
    name: 'Shadow',
    section: 'Look',
    own: 'Shadow',
    title: 'Set the shadow',
    on: 'element',
    keywords: ['elevation', 'depth'],
  },
  {
    name: 'Opacity',
    section: 'Look',
    title: 'Set the opacity',
    on: 'element',
    keywords: ['transparent', 'fade'],
  },
];

export const LETTERING: { id: Lettering; title: string; keys: string; keywords: string[] }[] = [
  {
    id: 'bold',
    title: 'Bold',
    keys: 'Mod-B',
    keywords: ['text', 'font', 'weight', 'strong'],
  },
  {
    id: 'italic',
    title: 'Italic',
    keys: 'Mod-I',
    keywords: ['text', 'font', 'slanted', 'emphasis'],
  },
  {
    id: 'underline',
    title: 'Underlined',
    keys: 'Mod-U',
    keywords: ['text', 'font', 'underline', 'line'],
  },
];

export function settingCommands(editor: Editor, state: State, show: () => void): Command[] {
  const look = lookOf(editor, state);
  const has: Record<On, boolean> = {
    words: !!look?.holdsWords,
    color: !!look?.hasColour,
    fill: !!look && !look.pictures,
    element: !!look,
    any:
      !!editor.picked()?.elements.some((e) => e.parent) ||
      (state.selection.artboards.length === 1 && state.selection.keys.length === 0),
    opens: false,
  };
  has.opens =
    state.design.artboards.length > 1 &&
    state.selection.artboards.length === 1 &&
    state.selection.keys.length < 2;
  const letters = letteringOf(editor, state);
  return [
    ...LETTERING.map(({ id, title, keys, keywords }): Command => ({
      id,
      title: letters.on[id] === true ? `Not ${title.toLowerCase()}` : title,
      group: 'Edit',
      keys,
      keywords,
      enabled: editor.editable && has.words,
      run: () => editor.style(letters.turned(id)),
    })),
    ...SETTINGS.map(({ name, section, own, title, on, keywords }): Command => ({
      id: `set.${name.toLowerCase().replace(' ', '')}`,
      title,
      group: 'Edit',
      keys: '',
      keywords,
      enabled: editor.editable && has[on],
      run: () => {
        show();
        openField(
          () =>
            control(name, section) ??
            (own && !(on === 'element' && has.words)
              ? (control(own, 'Settings') ?? control(own, section))
              : null) ??
            (name === 'Color' ? control(name, 'Look') : null),
          () => editor.set({ note: 'What is selected has no setting for that.' }),
        );
      },
    })),
  ];
}

/** What an address has for our own page of designs and boards, which has what was deleted there before all files
 * had one page. */
export const OWN_LIST = 'list';

/** Go to all files, or say why not while the canvas has stopped: the browser would show a page of its own
 * in place of the work that is still here. */
export async function toAllFiles(allFiles: string, say: (note: string) => void) {
  try {
    await fetch('/api/home/where', { cache: 'no-store' });
  } catch {
    return say('The canvas has stopped, so all files cannot open now. They will once it is back.');
  }
  location.assign(allFiles);
}

/** The way back to all files, which `useAllFiles` knows, by the words people look for it with. */
export const homeCommand = (go: () => void): Command => ({
  id: 'home',
  title: 'All files',
  group: 'View',
  keys: '',
  keywords: [
    'home',
    'new',
    'back',
    'designs',
    'boards',
    'open',
    'close',
    'exit',
    'trash',
    'recover',
  ],
  enabled: true,
  run: go,
});

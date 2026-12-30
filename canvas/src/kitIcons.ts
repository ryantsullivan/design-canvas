// The icons of the kit, and the everyday words that people look for them with.
import { iconWords } from './iconWords';
import type { KitInfo } from './studio';

export interface KitIcon {
  /** Its name in the code, such as `trash-2`. */
  name: string;
  /** What people read: `Trash`. */
  label: string;
  /** Its drawing as an address, when the kit has it. */
  url: string | null;
  /** Whether it takes the color of the text around it. */
  inked: boolean;
}

/** `trash-2` is "Trash", and `arrow-up-left` is "Arrow up left". */
export function iconLabel(name: string): string {
  const words = name
    .replace(/([a-z])([A-Z])/g, '$1 $2')
    .replace(/[-_]+/g, ' ')
    .trim()
    .toLowerCase();
  return words.charAt(0).toUpperCase() + words.slice(1);
}

const known = new WeakMap<object, KitIcon[]>();

export function iconsOf(kit: KitInfo | null): KitIcon[] {
  const icons = kit?.icons;
  if (!icons) return [];
  let all = known.get(icons);
  if (!all) {
    all = Object.entries(icons).map(([name, svg]) => ({
      name,
      label: iconLabel(name),
      url: svg && `data:image/svg+xml,${encodeURIComponent(svg)}`,
      inked: !!svg?.includes('currentColor'),
    }));
    known.set(icons, all);
  }
  return all;
}

/** "Boats" is about a boat. */
const stem = (word: string) => (word.length > 3 ? word.replace(/(?<!s)s$/, '') : word);

/** The icons that all of `words` are about: those called that first, then those that stand for it. */
export function findIcons(icons: KitIcon[], words: string): KitIcon[] {
  const wanted = words
    .toLowerCase()
    .split(/[\s-]+/)
    .filter(Boolean)
    .map(stem);
  if (wanted.length === 0) return icons;
  /** 0 when it is called that, more the further off it is. */
  const far = ({ name, label }: KitIcon): number => {
    const own = `${name} ${label}`.toLowerCase().split(/[\s-]+/);
    const said = iconWords(name);
    return Math.max(
      ...wanted.map((word) => {
        if (own.some((o) => stem(o) === word)) return 0;
        if (said.includes(word)) return 1;
        if (own.some((o) => o.startsWith(word))) return 2;
        if (said.some((s) => s.startsWith(word))) return 3;
        return word.length > 3 && own.some((o) => o.includes(word)) ? 4 : Infinity;
      }),
    );
  };
  return icons
    .map((icon) => ({ icon, far: far(icon) }))
    .filter((i) => i.far < Infinity)
    .sort((a, b) => a.far - b.far)
    .map((i) => i.icon);
}

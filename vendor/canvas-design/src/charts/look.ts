import { useSyncExternalStore } from 'react';

/** The font and colors that a chart is drawn in. */
export interface ChartLook {
  font: string;
  dark: boolean;
  /** Tokens without `--color-`, such as `chart-1`, each as `#rrggbb`. */
  colors: Record<string, string>;
}

/** The colors a chart is drawn with, and those that its settings can name. */
const TOKENS = [
  ...[1, 2, 3, 4, 5, 6].map((n) => `chart-${n}`),
  ...['text', 'text-muted', 'border', 'border-strong', 'accent', 'surface'],
  ...['success', 'warning', 'danger', 'info'],
];

/** `rgb(1, 2, 3)`, `#abc` or `#aabbcc` as `#rrggbb`. Null for a color written in another way. */
export function asHex(color: string): string | null {
  const text = color.trim().toLowerCase();
  if (/^#[0-9a-f]{6}$/.test(text)) return text;
  if (/^#[0-9a-f]{3}$/.test(text)) return `#${[...text.slice(1)].map((c) => c + c).join('')}`;
  const parts = /^rgba?\(\s*(\d+)[\s,]+(\d+)[\s,]+(\d+)\s*\)$/.exec(text);
  if (!parts) return null;
  return `#${parts
    .slice(1)
    .map((n) => Number(n).toString(16).padStart(2, '0'))
    .join('')}`;
}

/** The look of the page now: its theme, and the colors of its kit. */
export function readChartLook(at: Element = document.documentElement): ChartLook {
  const style = getComputedStyle(at);
  const colors: Record<string, string> = {};
  for (const token of TOKENS) {
    const color = asHex(style.getPropertyValue(`--color-${token}`));
    if (color) colors[token] = color;
  }
  const font = style.getPropertyValue('--font-sans').split(',')[0]!.replace(/["']/g, '').trim();
  return { font: font || 'Inter', dark: style.colorScheme === 'dark', colors };
}

let look: ChartLook | null = null;
let key = '';
const listeners = new Set<() => void>();
let stop: (() => void) | null = null;

function check() {
  const next = readChartLook();
  const now = JSON.stringify(next);
  if (now === key) return;
  [look, key] = [next, now];
  for (const changed of listeners) changed();
}

function subscribe(changed: () => void) {
  listeners.add(changed);
  if (!stop) {
    const media = matchMedia('(prefers-color-scheme: dark)');
    const observer = new MutationObserver(check);
    observer.observe(document.documentElement, {
      attributeFilter: ['data-theme', 'style', 'class'],
    });
    // A kit puts its colors on the page as a stylesheet.
    observer.observe(document.head, { childList: true, subtree: true, characterData: true });
    media.addEventListener('change', check);
    stop = () => {
      observer.disconnect();
      media.removeEventListener('change', check);
      stop = null;
    };
    check();
  }
  return () => {
    listeners.delete(changed);
    if (!listeners.size) stop?.();
  };
}

/** The look of the page, and again when its theme or its colors change. */
export function useChartLook(): ChartLook {
  return useSyncExternalStore(subscribe, () => {
    if (!look) {
      look = readChartLook();
      key = JSON.stringify(look);
    }
    return look;
  });
}

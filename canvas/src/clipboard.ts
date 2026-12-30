// The clipboard, which a menu has to ask the browser for: only the keys bring it along by themselves.
// What is copied carries itself in the HTML of its words, the one place that every way of copying and
// pasting keeps, and that other programs pass over.
import { useEffect } from 'react';

const OWN = 'data-design-canvas';

/** The HTML that carries `own`, with its words for other programs. */
export function packed(own: string, words: string): string {
  const box = document.createElement('div');
  box.setAttribute(OWN, own);
  for (const line of words.split('\n')) box.append(line, document.createElement('br'));
  return box.outerHTML;
}

/** What `packed` put into some HTML. Nothing when there are other words around it: then it was pasted
 * into a text, and that text is what was copied. */
export function unpacked(html: string): string | null {
  if (!html.includes(OWN)) return null;
  const { body } = new DOMParser().parseFromString(html, 'text/html');
  const box = body.querySelector(`[${OWN}]`);
  return box?.textContent.trim() === body.textContent.trim() ? box.getAttribute(OWN) : null;
}

/** Put words and their HTML in the clipboard. False when the browser does not let the page. */
export async function toClipboard(words: string, html: string): Promise<boolean> {
  const blob = (text: string, type: string) => new Blob([text], { type });
  try {
    await navigator.clipboard.write([
      new ClipboardItem({
        'text/plain': blob(words, 'text/plain'),
        'text/html': blob(html, 'text/html'),
      }),
    ]);
    return true;
  } catch {
    return false;
  }
}

/** What is in the clipboard, as a paste by key would bring it. Null when the browser keeps it. */
export async function fromClipboard(): Promise<DataTransfer | null> {
  try {
    const data = new DataTransfer();
    for (const item of await navigator.clipboard.read())
      for (const type of item.types) {
        const blob = await item.getType(type);
        if (type.startsWith('text/')) data.setData(type, await blob.text());
        else data.items.add(new File([blob], `image.${type.split('/')[1]}`, { type }));
      }
    return data;
  } catch {
    return null;
  }
}

/** Said when the browser keeps the clipboard to itself. */
export const NO_CLIPBOARD =
  'The browser did not share the clipboard. Allow it for this page, or use the keys to copy and paste.';

/** What a canvas does with the clipboard. Each says whether it did something. */
interface Carries {
  copy: (data: DataTransfer) => boolean;
  cut: (data: DataTransfer) => boolean;
  paste: (data: DataTransfer) => boolean;
}

/** Copy, cut and paste by their keys, which belong to the canvas while nobody is typing in a field. */
export function useClipboardKeys(canvas: Carries, on: boolean) {
  useEffect(() => {
    if (!on) return;
    const mine = (e: ClipboardEvent) => {
      const at = e.target instanceof Element ? e.target : null;
      const own = at?.closest('input, textarea, select, [contenteditable="true"], [role="dialog"]');
      return !e.defaultPrevented && !own && !document.querySelector('dialog:modal');
    };
    const take = (e: ClipboardEvent) => {
      if (!mine(e) || !e.clipboardData) return;
      // Words that are marked on the page, such as those of a comment, are what the person means.
      if (!document.getSelection()?.isCollapsed) return;
      if (e.type === 'cut' ? canvas.cut(e.clipboardData) : canvas.copy(e.clipboardData))
        e.preventDefault();
    };
    // On Linux a middle click pastes what was last marked anywhere, but here that button moves the canvas.
    let middle = -Infinity;
    // A press on a button or on the canvas leaves marked words as they are in the browser. What is picked
    // with it is what the person means then.
    const press = (e: PointerEvent) => {
      const at = e.target instanceof Element ? e.target : null;
      const marked = document.getSelection();
      if (e.button !== 0 || e.shiftKey || !marked || marked.isCollapsed) return;
      if (!at?.closest('input, textarea, [contenteditable="true"], [role="menu"]'))
        marked.removeAllRanges();
    };
    const release = (e: PointerEvent) => {
      if (e.button === 1) middle = performance.now();
    };
    const paste = (e: ClipboardEvent) => {
      if (performance.now() - middle < 300) return e.preventDefault();
      if (mine(e) && e.clipboardData && canvas.paste(e.clipboardData)) e.preventDefault();
    };
    document.addEventListener('pointerdown', press, true);
    document.addEventListener('pointerup', release, true);
    document.addEventListener('copy', take);
    document.addEventListener('cut', take);
    document.addEventListener('paste', paste);
    return () => {
      document.removeEventListener('pointerdown', press, true);
      document.removeEventListener('pointerup', release, true);
      document.removeEventListener('copy', take);
      document.removeEventListener('cut', take);
      document.removeEventListener('paste', paste);
    };
  }, [canvas, on]);
}

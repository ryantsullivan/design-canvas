// Files dropped on the page and pasted into it, as a browser hands them over.
import type { Page } from '@playwright/test';
import { crc32, deflateSync } from 'node:zlib';

export interface Given {
  name: string;
  type: string;
  bytes: Buffer;
}

/** A PNG of one colour. */
export function png(width: number, height: number): Buffer {
  const chunk = (kind: string, data: Buffer) => {
    const body = Buffer.concat([Buffer.from(kind), data]);
    const [length, sum] = [Buffer.alloc(4), Buffer.alloc(4)];
    length.writeUInt32BE(data.length);
    sum.writeUInt32BE(crc32(body));
    return Buffer.concat([length, body, sum]);
  };
  const head = Buffer.alloc(13);
  head.writeUInt32BE(width, 0);
  head.writeUInt32BE(height, 4);
  head.set([8, 0], 8);
  const lines = Buffer.alloc((width + 1) * height, 0x99);
  for (let y = 0; y < height; y++) lines[y * (width + 1)] = 0;
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', head),
    chunk('IDAT', deflateSync(lines)),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

export const SKETCH: Given = { name: 'Team sketch.png', type: 'image/png', bytes: png(80, 60) };
export const TALL: Given = { name: 'Tall.png', type: 'image/png', bytes: png(40, 80) };

const packed = (files: Given[]) =>
  files.map(({ name, type, bytes }) => ({ name, type, data: bytes.toString('base64') }));

/** Drag files to a place in the window, and let go unless told to hold. */
export const drop = (
  page: Page,
  [x, y]: [number, number],
  files: Given[],
  { alt = false, hold = false } = {},
) =>
  page.evaluate(
    ({ x, y, files, alt, hold }) => {
      const transfer = new DataTransfer();
      for (const { name, type, data } of files) {
        const bytes = Uint8Array.from(atob(data), (c) => c.charCodeAt(0));
        transfer.items.add(new File([bytes], name, { type }));
      }
      for (const kind of hold ? ['dragover'] : ['dragover', 'drop'])
        document.elementFromPoint(x, y)!.dispatchEvent(
          new DragEvent(kind, {
            dataTransfer: transfer,
            clientX: x,
            clientY: y,
            altKey: alt,
            bubbles: true,
            cancelable: true,
          }),
        );
    },
    { x, y, files: packed(files), alt, hold },
  );

/** Paste files where the keyboard is. */
export const paste = (page: Page, files: Given[]) =>
  page.evaluate((files) => {
    const transfer = new DataTransfer();
    for (const { name, type, data } of files) {
      const bytes = Uint8Array.from(atob(data), (c) => c.charCodeAt(0));
      transfer.items.add(new File([bytes], name, { type }));
    }
    document.activeElement!.dispatchEvent(
      new ClipboardEvent('paste', { clipboardData: transfer, bubbles: true, cancelable: true }),
    );
  }, packed(files));

/** Paste words where the keyboard is, as they come from another app. */
export const pasteWords = (page: Page, words: string) =>
  page.evaluate((words) => {
    const clipboardData = new DataTransfer();
    clipboardData.setData('text/plain', words);
    document.activeElement!.dispatchEvent(
      new ClipboardEvent('paste', { clipboardData, bubbles: true, cancelable: true }),
    );
  }, words);

/** The code of a green square, as an icon site gives it. */
export const DRAWING =
  '<!-- Icon --><svg viewBox="0 0 40 40" width="40" height="40"><path fill="#00ff00" d="M0 0h40v40H0z"/></svg>\n';

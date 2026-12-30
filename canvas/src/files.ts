// Files from the person's computer: what was dropped or pasted, and sending it to the studio. Nothing
// here knows designs, so boards bring in files the same way; where they go is up to the canvas.

/** A file in the assets of a design or a board. */
export interface Asset {
  /** Its path from the folder: `assets/team.jpg`. */
  src: string;
  kind: 'image' | 'video' | 'audio';
  /** In pixels, where that is known. */
  width: number | null;
  height: number | null;
}

/** What came of one file: `got`, or the `problem` in a sentence for the person. */
export type Brought<T> = { name: string; got: T } | { name: string; problem: string };

/** The largest file the studio takes, and the most it is sent at once. */
const MOST_BYTES = 50 * 1024 * 1024;
export const MOST_FILES = 20;

/** Whether files are being dragged, whose names and content only show once they are dropped. */
export const carriesFiles = (transfer: DataTransfer | null): boolean =>
  !!transfer?.types.includes('Files');

/** Whether there are pictures among the files that are dragged, and other files, as far as is known. */
export const carried = (transfer: DataTransfer): { pictures: boolean; others: boolean } => {
  const files = [...transfer.items].filter((item) => item.kind === 'file');
  const picture = (item: DataTransferItem) => item.type.startsWith('image/');
  return { pictures: files.some(picture), others: !files.every(picture) };
};

export const isPicture = (file: File): boolean =>
  file.type ? file.type.startsWith('image/') : /\.(avif|gif|jpe?g|png|svg|webp)$/i.test(file.name);

/** The drawing that copied words are the code of, as drawing apps and icon sites give it. */
export function drawingIn(words: string): File | null {
  const code = words.trim().replace(/^(?:<\?xml[^>]*\?>|<!DOCTYPE[^>]*>|<!--[^]*?-->|\s+)+/i, '');
  if (!/^<svg[\s>]/i.test(code) || !/(?:<\/svg>|\/>)$/i.test(code)) return null;
  // In a page it needs no namespace, and in a file it does.
  const named = /^<svg[^>]*\sxmlns=/i.test(code)
    ? code
    : code.replace(/^<svg/i, '<svg xmlns="http://www.w3.org/2000/svg"');
  const whole =
    named.includes('xlink:') && !named.includes('xmlns:xlink')
      ? named.replace(/^<svg/i, '<svg xmlns:xlink="http://www.w3.org/1999/xlink"')
      : named;
  const read = new DOMParser().parseFromString(whole, 'image/svg+xml');
  if (read.querySelector('parsererror') || read.documentElement.localName !== 'svg') return null;
  return new File([whole], 'Pasted drawing.svg', { type: 'image/svg+xml' });
}

/** The files that were dropped or pasted. A pasted picture gets a name of its own, and so does a drawing
 * whose code was copied. */
export function filesOf(transfer: DataTransfer | null, pasted = false): File[] {
  const drawing = pasted && drawingIn(transfer?.getData('text/plain') ?? '');
  if (drawing) return [drawing];
  return [...(transfer?.files ?? [])].map((file) => {
    const unnamed = pasted && /^image\.\w+$/.test(file.name);
    if (!unnamed) return file;
    return new File([file], file.name.replace('image', 'Pasted picture'), { type: file.type });
  });
}

/** Let the person choose files. */
export function chooseFiles(
  then: (files: File[]) => void,
  /** `one` file, or only those of a `type`. */
  { one, type }: { one?: boolean; type?: string } = {},
) {
  const input = document.createElement('input');
  input.type = 'file';
  input.multiple = !one;
  if (type) input.accept = type;
  input.hidden = true;
  input.onchange = () => {
    input.remove();
    then([...(input.files ?? [])]);
  };
  input.oncancel = () => input.remove();
  // On the page while the person chooses. Otherwise the browser may clear it away, and the files with it.
  document.body.append(input);
  input.click();
}

/** Give the person a file of the studio's to keep. */
export function download(url: string, name: string) {
  const link = document.createElement('a');
  link.href = url;
  link.download = name;
  link.click();
}

/** Send one file to a route of the studio, for the design or board in `folder`. */
export async function upload<T>(route: string, folder: string, file: File): Promise<T> {
  if (file.size > MOST_BYTES) throw new Error('It is larger than 50 MB.');
  const query = new URLSearchParams({ design: folder, name: file.name });
  // Read first: a folder looks like a file until then.
  const bytes = await file.arrayBuffer().catch(() => {
    throw new Error('It could not be read. A folder has to be added a file at a time.');
  });
  const response = await fetch(`/api/design/${route}?${query}`, {
    method: 'POST',
    headers: { 'content-type': 'application/octet-stream' },
    body: bytes,
  }).catch(() => {
    throw new Error('The canvas did not answer.');
  });
  if (response.ok) return (await response.json()) as T;
  const why = (await response.json().catch(() => null)) as { message?: string } | null;
  throw new Error(why?.message ?? 'The canvas could not take it.');
}

/** Put a file into the assets of a design or a board. One that is there already is used again. */
export const addAsset = (folder: string, file: File): Promise<Asset> =>
  upload<Asset>('asset', folder, file);

/** Do `send` for each file, one after another, and say what came of each, in their order. */
export async function bring<T>(
  files: File[],
  send: (file: File) => Promise<T>,
): Promise<Brought<T>[]> {
  const all: Brought<T>[] = [];
  for (const file of files.slice(0, MOST_FILES))
    try {
      all.push({ name: file.name, got: await send(file) });
    } catch (e) {
      all.push({ name: file.name, problem: e instanceof Error ? e.message : String(e) });
    }
  for (const file of files.slice(MOST_FILES))
    all.push({ name: file.name, problem: `Only ${MOST_FILES} files can be added at once.` });
  return all;
}

/** What went wrong, for the person to read. Null when nothing did. */
export function problemsOf(all: Brought<unknown>[]): string | null {
  const bad = all.flatMap((one) => ('problem' in one ? [one] : []));
  if (bad.length === 0) return null;
  const more = bad.length > 1 ? ` ${bad.length - 1} more could not be added either.` : '';
  return `${bad[0]!.name} was not added. ${bad[0]!.problem}${more}`;
}

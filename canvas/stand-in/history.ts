// What the engine reads from git, for the stand-in: each version is a copy of the design's folder.
import { cpSync, existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Direction, Touched, Version, Versions } from '../src/studio.ts';
import { directionIn } from './explorations.ts';

const at = (folder: string, id: string) => join(folder, '.versions', id);

/** What the versions say of themselves, the oldest first. */
function all(folder: string): Omit<Version, 'artboards'>[] {
  const versions = join(folder, '.versions');
  if (!existsSync(versions)) return [];
  const about = (id: string) => JSON.parse(readFileSync(join(versions, id, 'about.json'), 'utf8'));
  return readdirSync(versions)
    .sort()
    .map((id) => about(id) as Omit<Version, 'artboards'>);
}

/** Keep the design as it is on disk as a version, as a commit does. */
export function commit(folder: string, subject: string): string {
  const n = all(folder).length;
  const id = String(n).padStart(40, '0');
  mkdirSync(at(folder, id), { recursive: true });
  for (const part of ['artboards', 'assets', 'canvas.json'])
    if (existsSync(join(folder, part)))
      cpSync(join(folder, part), join(at(folder, id), part), { recursive: true });
  // A minute apart, the newest a minute ago.
  const date = new Date(Date.now() - 60_000).toISOString();
  writeFileSync(
    join(at(folder, id), 'about.json'),
    JSON.stringify({ id, subject, author: 'Ada Osei', date }),
  );
  return id;
}

/** The files each artboard shows, by what is in them. */
function filesIn(from: string): Record<string, string> {
  const assets = join(from, 'assets');
  const names = existsSync(assets) ? readdirSync(assets) : [];
  const shown = directionIn(from).artboards.map(({ board, source }) => {
    const used = names.filter((name) => source.includes(`assets/${name}`));
    return [board.id, used.map((name) => readFileSync(join(assets, name), 'utf8')).join()];
  });
  return Object.fromEntries(shown) as Record<string, string>;
}

type Then = Direction & { files: Record<string, string> };

const thenIn = (from: string): Then => ({ ...directionIn(from), files: filesIn(from) });

function touched(was: Then | null, now: Then): Touched[] {
  const looks = (d: Then | null, id: string) => {
    const whole = d?.artboards.find((w) => w.board.id === id);
    return whole && JSON.stringify([whole.source, { ...whole.board, x: 0, y: 0 }, d!.files[id]]);
  };
  const here = now.artboards.flatMap(({ board: { id, name } }): Touched[] => {
    const before = looks(was, id);
    if (before === looks(now, id)) return [];
    return [{ id, name, change: before ? 'changed' : 'added' }];
  });
  const gone = (was?.artboards ?? []).filter((w) => !looks(now, w.board.id));
  return [
    ...here,
    ...gone.map((w): Touched => ({ id: w.board.id, name: w.board.name, change: 'removed' })),
  ];
}

export function history(folder: string, limit: number): Versions {
  const list = all(folder);
  const read = list.map((v) => thenIn(at(folder, v.id)));
  const versions = list.map((v, i) => ({
    ...v,
    artboards: touched(read[i - 1] ?? null, read[i]!),
  }));
  const now = thenIn(folder);
  return {
    versions: versions.reverse().slice(0, limit),
    more: versions.length > limit,
    shallow: false,
    now: touched(read.at(-1) ?? null, now),
    files: now.files,
  };
}

export const version = (folder: string, id: string): Direction | null =>
  /^\d{40}$/.test(id) && existsSync(at(folder, id)) ? thenIn(at(folder, id)) : null;

export const folderOf = at;

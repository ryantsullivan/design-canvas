// What the engine does with saved directions, for the stand-in: copies of the design's folder.
import { cpSync, existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Artboard } from '../src/design.ts';
import type { Direction, Exploration } from '../src/studio.ts';

interface File {
  title: string;
  kit?: string;
  savedAt?: string;
  artboards: Artboard[];
  flows?: { id: string }[];
  notes?: { id: string }[];
  tweaks?: Record<string, Record<string, unknown>>;
}

const read = (folder: string) =>
  JSON.parse(readFileSync(join(folder, 'canvas.json'), 'utf8')) as File;

export function explorations(folder: string): Exploration[] {
  const all = join(folder, 'explorations');
  if (!existsSync(all)) return [];
  const list = readdirSync(all).map((id): Exploration => {
    const { title, savedAt = '', artboards } = read(join(all, id));
    const path = `designs/approvals/explorations/${id}`;
    return { id, name: title, path, saved_at: savedAt, artboards: artboards.length };
  });
  return list.sort((a, b) => b.saved_at.localeCompare(a.saved_at));
}

/** Save the design in `folder`, or say why not. */
export function saveExploration(folder: string, name: string): string | null {
  if (explorations(folder).some((e) => e.name === name))
    return `There is already a saved direction named “${name}”. Choose another name.`;
  const to = join(folder, 'explorations', name.toLowerCase().replace(/[^a-z0-9]+/g, '-'));
  mkdirSync(to, { recursive: true });
  for (const part of ['artboards', 'assets'])
    if (existsSync(join(folder, part)))
      cpSync(join(folder, part), join(to, part), { recursive: true });
  const file = { ...read(folder), title: name, savedAt: new Date().toISOString() };
  writeFileSync(join(to, 'canvas.json'), JSON.stringify(file));
  return null;
}

export function readExploration(folder: string, id: string): Direction | null {
  const from = join(folder, 'explorations', id);
  return id && existsSync(from) ? directionIn(from) : null;
}

export function directionIn(from: string): Direction {
  const { title, kit = 'starter', artboards, flows = [], notes = [], tweaks = {} } = read(from);
  const wholes = artboards.map((board) => ({
    board,
    source: readFileSync(join(from, 'artboards', `${board.id}.tsx`), 'utf8'),
  }));
  return { name: title, kit, artboards: wholes, flows, notes, tweaks };
}

/** Keep the design as it is, unless a saved direction already has it. */
export function makeWay(folder: string, id: string, artboards: string[] | null) {
  if (artboards) return { kept: null, files_changed: [] };
  const all = join(folder, 'explorations');
  const shows = (from: string) => JSON.stringify({ ...directionIn(from), name: '' });
  const there = explorations(folder);
  const same = there.find((e) => shows(join(all, e.id)) === shows(folder));
  if (same) return { kept: { name: same.name }, files_changed: [] };
  const base = `Before ${read(join(all, id)).title}`;
  let name = base;
  for (let n = 2; there.some((e) => e.name === name); n++) name = `${base} ${n}`;
  saveExploration(folder, name);
  return { kept: { name }, files_changed: [] };
}

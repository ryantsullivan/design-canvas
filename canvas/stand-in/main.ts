// `pnpm stand-in`: the page on a copy of the sample design, at http://127.0.0.1:4420.
import { cpSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { start } from './studio.ts';

const folder = mkdtempSync(join(tmpdir(), 'design-canvas-'));
cpSync(fileURLToPath(new URL('./sample', import.meta.url)), folder, { recursive: true });
const { url } = await start(folder, Number(process.env.PORT ?? 4420));
process.stdout.write(`${url}\nThe design is in ${folder}\n`);

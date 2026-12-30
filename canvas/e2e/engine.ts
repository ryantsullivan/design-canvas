// The real engine for end-to-end tests: started over stdio the way Claude Code starts it, on a copy
// of a design in a fresh project, serving the built page from canvas/dist.
import { execFileSync, spawn } from 'node:child_process';
import { once } from 'node:events';
import {
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  utimesSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { createInterface } from 'node:readline';
import { fileURLToPath } from 'node:url';
import { test as base } from '@playwright/test';
import { Canvas } from './canvas';

const repo = fileURLToPath(new URL('../..', import.meta.url));
export const DESIGN = 'designs/approvals';

export interface Engine {
  /** The project's folder. */
  root: string;
  /** The canvas link Claude gives the person. */
  url: string;
  /** The code of an artboard as it is on disk, however its lines are broken. */
  source(artboard: string): string;
  /** A file of the project. */
  read(path: string): string;
  /** Where a file of the project is. */
  at(path: string): string;
  /** The comment threads that are on disk. */
  threads(): { status: string; comments: { body: string }[] }[];
  /** The design's `canvas.json` as it is on disk. */
  manifest(): Record<string, unknown>;
  /** A file of the project, as it is on disk. */
  file(path: string): string;
  /** Write a file of the project, as another program does. */
  put(path: string, content: string): void;
  /** Say that the files of a design or a board last changed so many hours ago. */
  age(path: string, hours: number): void;
  /** Put a file in the design's folder. */
  add(path: string, content: string | Buffer): void;
  /** Commit the project to git, which it is put in the first time. */
  commit(subject: string): void;
  /** Call one of the engine's tools, as Claude does. */
  call(name: string, args: object): Promise<string>;
  stop(): Promise<void>;
  /** End it with no time to save. The answer starts another in its place. */
  crash(): Promise<() => Promise<Engine>>;
}

/** Start it on a copy of `project`, or on one that holds only the sample design. */
export async function startEngine(project?: string): Promise<Engine> {
  const root = mkdtempSync(join(tmpdir(), 'design-engine-'));
  const sample = fileURLToPath(new URL('../stand-in/sample', import.meta.url));
  cpSync(project ?? sample, project ? root : join(root, DESIGN), { recursive: true });
  return run(root);
}

/** Run it on a project that is there, where the pages of the last run find it with its port. */
async function run(root: string, port = '0'): Promise<Engine> {
  // `cargo build -p design-canvas` builds this binary.
  const binary =
    process.env.DESIGN_CANVAS_ENGINE ?? join(repo, 'target/debug/design-canvas-engine');
  const child = spawn(binary, [], {
    env: {
      ...process.env,
      DESIGN_CANVAS_ROOT: root,
      DESIGN_CANVAS_DATA: join(root, '.data'),
      DESIGN_CANVAS_WEB: join(repo, 'canvas/dist'),
      DESIGN_CANVAS_PORT: port,
    },
    stdio: ['pipe', 'pipe', 'ignore'],
  });
  const waiting = new Map<number, (message: { result?: unknown; error?: unknown }) => void>();
  createInterface({ input: child.stdout }).on('line', (line) => {
    const message = JSON.parse(line) as { id?: number; result?: unknown };
    if (message.id !== undefined) waiting.get(message.id)?.(message);
  });
  // A binary that is missing or stops fails at once instead of hanging the test.
  const stopped = new Promise<never>((_, fail) => {
    child.on('error', (e) => fail(new Error(`The engine could not start: ${e.message}`)));
    child.on('exit', (code, signal) => fail(new Error(`The engine stopped (${signal ?? code}).`)));
  });
  stopped.catch(() => {});
  const send = (message: object) =>
    child.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', ...message })}\n`);
  let next = 0;
  const request = async (method: string, params: object) => {
    const id = ++next;
    const answer = new Promise<{ result?: unknown; error?: unknown }>((done) =>
      waiting.set(id, done),
    );
    send({ id, method, params });
    let timer: NodeJS.Timeout | undefined;
    // A little less than the test may take, so that it says what it waited for.
    const patience = base.info().timeout - 3000;
    const late = new Promise<never>((_, fail) => {
      const what = `${method} ${(params as { name?: string }).name ?? ''}`.trim();
      timer = setTimeout(() => fail(new Error(`The engine did not answer ${what}.`)), patience);
    });
    const { result, error } = await Promise.race([answer, stopped, late]).finally(() =>
      clearTimeout(timer),
    );
    if (error) throw new Error(JSON.stringify(error));
    return JSON.stringify(result);
  };
  const call = async (name: string, args: object) => {
    const answer = await request('tools/call', { name, arguments: { path: DESIGN, ...args } });
    if ((JSON.parse(answer) as { isError?: boolean }).isError) throw new Error(answer);
    return answer;
  };
  await request('initialize', {
    protocolVersion: '2025-06-18',
    capabilities: {},
    clientInfo: { name: 'e2e', version: '0' },
  });
  send({ method: 'notifications/initialized' });
  const url = /http:\/\/[^\s"\\)]+/.exec(await call('open_design', {}))?.[0];
  if (!url) throw new Error('The engine gave no link.');
  const git = (...args: string[]) =>
    execFileSync(
      'git',
      [
        '-c',
        'user.name=Ada',
        '-c',
        'user.email=ada@studio.example',
        '-c',
        'commit.gpgsign=false',
        ...args,
      ],
      { cwd: root, stdio: 'pipe' },
    );
  return {
    root,
    commit(subject) {
      if (!existsSync(join(root, '.git'))) git('init', '-q');
      git('add', DESIGN);
      git('commit', '-q', '-m', subject);
    },
    url,
    call,
    file: (path) => readFileSync(join(root, path), 'utf8'),
    put(path, content) {
      mkdirSync(dirname(join(root, path)), { recursive: true });
      writeFileSync(join(root, path), content);
    },
    age(path, hours) {
      const at = Date.now() / 1000 - hours * 3600;
      const files = readdirSync(join(root, path), { recursive: true, withFileTypes: true });
      for (const file of files)
        if (file.isFile()) utimesSync(join(file.parentPath, file.name), at, at);
    },
    threads() {
      const folder = join(root, DESIGN, 'comments');
      const files = existsSync(folder) ? readdirSync(folder) : [];
      return files.map(
        (file) =>
          JSON.parse(readFileSync(join(folder, file), 'utf8')) as ReturnType<Engine['threads']>[0],
      );
    },
    add: (path, content) => writeFileSync(join(root, DESIGN, path), content),
    at: (path) => join(root, path),
    read: (path) => readFileSync(join(root, path), 'utf8'),
    manifest: () =>
      JSON.parse(readFileSync(join(root, DESIGN, 'canvas.json'), 'utf8')) as Record<
        string,
        unknown
      >,
    source: (artboard) =>
      readFileSync(join(root, DESIGN, `artboards/${artboard}.tsx`), 'utf8').replace(/\s+/g, ' '),
    async crash() {
      const gone = once(child, 'exit');
      child.kill('SIGKILL');
      await gone;
      return () => run(root, new URL(url).port);
    },
    async stop() {
      // A test can stop it before its end.
      if (child.exitCode !== null || child.signalCode !== null) return;
      const gone = once(child, 'exit');
      child.kill();
      await gone;
      rmSync(root, { recursive: true, force: true });
    },
  };
}

/** The page on an engine of its own. */
export const test = base.extend<{ engine: Engine; canvas: Canvas }>({
  // eslint-disable-next-line no-empty-pattern
  engine: async ({}, run) => {
    const engine = await startEngine();
    await run(engine);
    await engine.stop();
  },
  canvas: async ({ page, engine }, run) => {
    const canvas = new Canvas(page, engine);
    await canvas.open();
    await run(canvas);
  },
});

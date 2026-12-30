// A stand-in for the engine's design module: the built page, the live document, the compile and edit
// routes, and the page artboard frames load. It lets the page be worked on and tested
// without the engine. Development only; nothing here ships, and it has none of the engine's security.
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import { existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import type { AddressInfo } from 'node:net';
import { dirname, extname, join, normalize } from 'node:path';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';
import { WebSocketServer, type WebSocket } from 'ws';
import * as Y from 'yjs';
import * as awarenessProtocol from 'y-protocols/awareness';
import * as syncProtocol from 'y-protocols/sync';
import * as decoding from 'lib0/decoding';
import * as encoding from 'lib0/encoding';
import { compile, edit, type Offered } from './tsx.ts';
import { followed } from '../src/follow.ts';
import { explorations, makeWay, readExploration, saveExploration } from './explorations.ts';
import { commit, folderOf, history, version } from './history.ts';
import { merge } from './merge.ts';
import type { Suggestion, Whole } from '../src/design.ts';
import type { Op, TokenChange, TokenValue } from '../src/studio.ts';

const here = dirname(fileURLToPath(import.meta.url));
const dist = join(here, '../dist');
const design = join(here, '../../vendor/canvas-design');

const TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.woff2': 'font/woff2',
};

const REFERENCES: Record<string, string> = {
  '.png': 'picture',
  '.svg': 'picture',
  '.pdf': 'pdf',
  '.docx': 'document',
  '.csv': 'text',
};

/** What an artboard may do: run what the page sends it, and reach nothing. */
const FRAME_POLICY =
  "sandbox allow-scripts; default-src 'none'; script-src 'unsafe-inline' blob:; " +
  "style-src 'unsafe-inline' blob:; img-src data: blob:; font-src data: blob:; media-src data: blob:";

/** Tokens as one rule of CSS variables. */
function tokensToCss(tokens: Record<string, unknown>, selector: string): string {
  const lines = (group: Record<string, unknown>, name: string): string[] =>
    Object.entries(group).flatMap(([key, node]) => {
      if (key.startsWith('$')) return [];
      const { $value: value } = node as { $value?: unknown };
      if (value === undefined) return lines(node as Record<string, unknown>, `${name}-${key}`);
      const list = Array.isArray(value) && value.map((v) => (typeof v === 'number' ? v : `'${v}'`));
      const curve = list && typeof list[0] === 'number';
      const css = curve ? `cubic-bezier(${list.join()})` : list ? list.join() : String(value);
      return [`${name}-${key}:${css};`];
    });
  return `${selector}{${lines(tokens, '-').join('')}}\n`;
}

const json = (path: string) => JSON.parse(readFileSync(path, 'utf8')) as Record<string, unknown>;

function sendFile(res: ServerResponse, root: string, path: string): boolean {
  const file = join(root, normalize(`/${decodeURIComponent(path)}`));
  if (!existsSync(file) || !statSync(file).isFile()) return false;
  res.writeHead(200, { 'content-type': TYPES[extname(file)] ?? 'application/octet-stream' });
  res.end(readFileSync(file));
  return true;
}

const bytesOf = async (req: IncomingMessage) => {
  const parts: Buffer[] = [];
  for await (const part of req) parts.push(part as Buffer);
  return Buffer.concat(parts);
};

const body = async (req: IncomingMessage) => {
  return JSON.parse((await bytesOf(req)).toString('utf8')) as {
    artboard: string;
    /** The code that `source` takes the place of. */
    before: string;
    source: string;
    ops: Op[];
    changes: TokenChange[];
    suggestion: string;
    now: Whole | null;
    name: string;
    exploration: string;
    version?: string;
    artboards: string[] | null;
  };
};

const listen = (server: Server, port: number) =>
  new Promise<number>((done) =>
    server.listen(port, '127.0.0.1', () => done((server.address() as AddressInfo).port)),
  );

interface Entry {
  id: string;
  [key: string]: unknown;
}

export interface StandIn {
  /** Change a token of the kit as Claude would, in its files. */
  setToken(change: {
    theme: 'light' | 'dark' | 'base';
    path: string;
    from: TokenValue;
    to: TokenValue;
  }): void;
  /** Why the kit cannot be changed here, or null. */
  fixed: string | null;
  url: string;
  doc: Y.Doc;
  awareness: awarenessProtocol.Awareness;
  /**
   * Take no word from any page while its connection stays open, or listen again. With `greet`, a page
   * that connects still gets the design.
   */
  stall(on: boolean | 'greet'): void;
  /** Close every page's connection and refuse new ones, or take them again. */
  offline(on: boolean): void;
  save(): void;
  /** Keep the design as it is now as a version, as a commit does. Gives its id. */
  commit(subject: string): string;
  stop(): Promise<void>;
}

/** Serve the design in `folder` on `port`, or any free one. */
export async function start(folder: string, port = 0): Promise<StandIn> {
  const doc = new Y.Doc();
  const {
    artboards,
    flows = [],
    ...rest
  } = json(join(folder, 'canvas.json')) as { artboards: Entry[]; flows?: Entry[] };
  const fileOf = (id: string) => join(folder, 'artboards', `${id}.tsx`);
  doc.transact(() => {
    const order = artboards.map((a) => a.id);
    for (const [field, value] of Object.entries({ ...rest, artboards: order }))
      doc.getMap('canvas').set(field, JSON.stringify(value));
    for (const a of artboards) {
      doc.getMap('artboards').set(a.id, JSON.stringify(a));
      doc.getMap('sources').set(a.id, new Y.Text(readFileSync(fileOf(a.id), 'utf8')));
    }
    for (const f of flows) doc.getMap('flows').set(f.id, JSON.stringify(f));
  });

  const save = () => {
    const all = doc.getMap<string>('artboards');
    const top = Object.fromEntries(
      [...doc.getMap<string>('canvas')].map(([field, value]) => [field, JSON.parse(value)]),
    ) as { artboards: string[] };
    const order = [...new Set([...top.artboards, ...all.keys()])].filter((id) => all.has(id));
    for (const id of order) writeFileSync(fileOf(id), String(doc.getMap('sources').get(id) ?? ''));
    const entries = order.map((id) => JSON.parse(all.get(id)!) as Entry);
    const listed = (name: string) => {
      const all = [...doc.getMap<string>(name).values()].map((v) => JSON.parse(v) as unknown);
      return all.length > 0 ? { [name]: all } : {};
    };
    writeFileSync(
      join(folder, 'canvas.json'),
      `${JSON.stringify({ ...top, artboards: entries, ...listed('notes'), ...listed('flows') }, null, 2)}\n`,
    );
  };
  let saving: NodeJS.Timeout | undefined;
  doc.on('update', () => {
    clearTimeout(saving);
    saving = setTimeout(save, 200);
  });

  const kitCode = ts.transpileModule(readFileSync(join(here, 'kit/kit.tsx'), 'utf8'), {
    compilerOptions: {
      jsx: ts.JsxEmit.ReactJSX,
      module: ts.ModuleKind.ESNext,
      target: ts.ScriptTarget.ES2023,
    },
  }).outputText;
  // The kit's tokens, which the kit panel may change; they live only as long as this studio.
  const tokens = {
    light: json(join(design, 'tokens/color.light.json')),
    dark: json(join(design, 'tokens/color.dark.json')),
    base: json(join(design, 'tokens/base.json')),
  };
  const standIn = { fixed: null } as StandIn;
  let look = 1;
  // Whatever kit the design names is there, and looks the same.
  const kitNow = () => {
    const id = JSON.parse(doc.getMap<string>('canvas').get('kit') ?? '"starter"') as string;
    return { id, name: `${id[0]!.toUpperCase()}${id.slice(1)}` };
  };
  const kitInfo = () => ({
    ...kitNow(),
    look: String(look),
    module: kitCode,
    css: `${readFileSync(join(design, 'src/styles/tokens.css'), 'utf8')}
${tokensToCss(tokens.base, ':root:root')}${tokensToCss(tokens.light, ':root:root')}${tokensToCss(tokens.dark, ":root:root[data-theme='dark']")}`,
    tokens,
    components: json(join(here, 'kit/catalog.json')),
    states: { screen: ['empty', 'loading', 'error'], optional: ['overflow'] },
  });
  const changeTokens = (changes: TokenChange[]) => {
    const were = changes.map(({ theme, path, from, to }) => {
      let node = tokens[theme] as Record<string, unknown>;
      for (const key of path.split('.')) node = node[key] as Record<string, unknown>;
      if (JSON.stringify(node.$value) !== JSON.stringify(from))
        throw new Error(
          `\`${path}\` was changed meanwhile, so it was left as it is. Look at it again.`,
        );
      node.$value = to;
      return from;
    });
    look++;
    return were;
  };
  const api = async (route: string, req: IncomingMessage, res: ServerResponse) => {
    const reply = (value: unknown, status = 200) => {
      res.writeHead(status, { 'content-type': 'application/json' });
      res.end(JSON.stringify(value));
    };
    if (route === 'frame') {
      res.setHeader('content-security-policy', FRAME_POLICY);
      return sendFile(res, dist, 'frame/frame.html');
    }
    const asked = new URL(req.url!, 'http://page').searchParams;
    if (route === 'asset' && req.method === 'GET') {
      const src = asked.get('src') ?? '';
      if (/^(assets|references)\//.test(src) && sendFile(res, folder, src)) return;
    }
    if (route === 'asset' || route === 'reference') {
      const [name, bytes] = [asked.get('name') ?? '', await bytesOf(req)];
      const kind = REFERENCES[extname(name).toLowerCase()];
      if (!kind) return reply({ message: 'Nothing here reads this kind of file.' }, 422);
      const stem = name.slice(0, -extname(name).length);
      const plain = stem.toLowerCase().replace(/[^a-z0-9]+/g, '-');
      const keep = (path: string) => {
        mkdirSync(dirname(join(folder, path)), { recursive: true });
        writeFileSync(join(folder, path), bytes);
      };
      const png = extname(name) === '.png';
      const [width, height] = png ? [bytes.readUInt32BE(16), bytes.readUInt32BE(20)] : [null, null];
      if (route === 'asset') {
        if (kind !== 'picture') return reply({ message: 'Only pictures can be shown.' }, 422);
        const src = `assets/${plain}${extname(name)}`;
        keep(src);
        return reply({ src, kind: 'image', width, height });
      }
      const there = [...doc.getMap<string>('references').values()].map(
        (r) => JSON.parse(r) as Entry,
      );
      const known = there.find((r) => bytes.equals(readFileSync(join(folder, r.file as string))));
      if (known) return reply({ reference: known, known: true });
      const file = `references/${plain}/original${extname(name)}`;
      keep(file);
      const [w, h] = kind === 'picture' ? [width ?? 360, height ?? 360] : [280, 88];
      const reference = { id: plain, name, kind, file, x: 0, y: 0, width: w, height: h };
      return reply({ reference, known: false });
    }
    if (route === 'kit') return reply(kitInfo());
    if (route === 'kit/look') return reply({ look: String(look) });
    if (route === 'kit/about')
      return reply({
        ...kitNow(),
        version: '1.0.0',
        description: 'Calm and plain.',
        fixed: standIn.fixed,
        locked: false,
        kits: [
          { id: 'starter', name: 'Starter' },
          { id: 'plum', name: 'Plum' },
        ],
        errors: [],
        warnings: ['In the light theme, text-faint on canvas reaches 2.9:1; it needs 3:1.'],
        specimen: false,
      });
    if (route === 'kit/tokens') {
      try {
        return reply({ were: changeTokens((await body(req)).changes) });
      } catch (e) {
        return reply({ message: (e as Error).message }, 409);
      }
    }
    // The rules live in the engine; here every design follows them.
    if (route === 'check') return reply({ findings: [], unmeasured: [] });
    if (route === 'kit/specimen') return reply({ path: 'designs/starter-specimen' });
    if (route === 'deleted') return reply([]);
    if (route === 'written') {
      save();
      return reply({ written: true });
    }
    if (route === 'files') {
      save();
      const { title, artboards } = json(join(folder, 'canvas.json')) as {
        title: string;
        artboards: Entry[];
      };
      const changed = Math.round(statSync(join(folder, 'canvas.json')).mtimeMs);
      const path = 'designs/approvals';
      return reply([{ path, kind: 'design', changed, title, size: artboards.length }]);
    }
    if (route === 'me') return reply({ name: 'Ada Osei' });
    if (route === 'asked') return reply({ state: 'waiting' });
    if (route === 'compile') return reply(compile((await body(req)).source));
    if (route === 'edit') {
      const { source, ops } = await body(req);
      const result = edit(source, ops, json(join(here, 'kit/catalog.json')) as Offered);
      return result.ok ? reply(result) : reply({ message: result.message }, 409);
    }
    if (route === 'replace') {
      const { before, source } = await body(req);
      const ids = followed(compile(before).elements, compile(source).elements);
      return reply({ source, ids, gone: [] });
    }
    const { searchParams } = new URL(req.url!, 'http://page');
    if (route === 'explorations' && req.method === 'GET')
      return reply({ saved: explorations(folder), of: null });
    if (route === 'explorations') {
      save();
      const { name } = await body(req);
      const failed = saveExploration(folder, name);
      return failed ? reply({ message: failed }, 409) : reply({});
    }
    if (route === 'exploration') {
      const found = readExploration(folder, searchParams.get('id') ?? '');
      return found ? reply(found) : reply({ message: 'There is no such exploration.' }, 404);
    }
    if (route === 'make-way') {
      save();
      const { exploration, version, artboards } = await body(req);
      if (version) return reply({ kept: null, files_changed: [], files_missing: [] });
      return reply(makeWay(folder, exploration, artboards));
    }
    if (route === 'history') {
      save();
      return reply(history(folder, Number(searchParams.get('limit'))));
    }
    if (route === 'version') {
      const found = version(folder, searchParams.get('id') ?? '');
      return found ? reply(found) : reply({ message: 'There is no such version.' }, 404);
    }
    if (route === 'version/asset') {
      const [id, src] = ['id', 'src'].map((name) => searchParams.get(name) ?? '');
      if (src!.startsWith('assets/') && sendFile(res, folderOf(folder, id!), src!)) return;
    }
    if (route === 'merge') {
      const { suggestion, now } = await body(req);
      const text = doc.getMap<string>('suggestions').get(suggestion);
      if (!text) return reply({ message: 'That suggestion is not open any more.' }, 404);
      const open = [...doc.getMap<string>('suggestions').values()];
      const result = merge(JSON.parse(text) as Suggestion, now, (id) => {
        if (doc.getMap('artboards').has(id)) return 'there';
        const adds = open.some((s) => (JSON.parse(s) as Suggestion).artboard === id);
        return adds ? 'suggested' : 'none';
      });
      return result.ok ? reply(result) : reply({ message: result.message }, 409);
    }
    res.writeHead(404).end();
  };
  const server = createServer((req, res) => {
    const { pathname } = new URL(req.url!, 'http://page');
    res.setHeader(
      'content-security-policy',
      "default-src 'self'; script-src 'self' 'wasm-unsafe-eval'; img-src 'self' data: blob:; " +
        "style-src 'self' 'unsafe-inline'; font-src 'self' data:; connect-src 'self'; " +
        "frame-ancestors 'none'; base-uri 'none'; form-action 'none'",
    );
    if (pathname.startsWith('/api/design/')) {
      void api(pathname.slice('/api/design/'.length), req, res).catch((e: unknown) => {
        res.writeHead(500).end(String(e));
      });
      return;
    }
    if (!sendFile(res, dist, pathname)) sendFile(res, dist, 'index.html');
  });

  // The live document: the y-websocket protocol.
  const awareness = new awarenessProtocol.Awareness(doc);
  awareness.setLocalState(null);
  const sockets = new Set<WebSocket>();
  let closed = false;
  let stalled: boolean | 'greet' = false;
  const send = (to: Iterable<WebSocket>, kind: number, write: (e: encoding.Encoder) => void) => {
    const e = encoding.createEncoder();
    encoding.writeVarUint(e, kind);
    write(e);
    for (const s of to) if (s.readyState === s.OPEN) s.send(encoding.toUint8Array(e));
  };
  doc.on('update', (update: Uint8Array, origin: unknown) =>
    send(
      [...sockets].filter((s) => s !== origin),
      0,
      (e) => syncProtocol.writeUpdate(e, update),
    ),
  );
  const present = (e: encoding.Encoder, ids: number[]) =>
    encoding.writeVarUint8Array(e, awarenessProtocol.encodeAwarenessUpdate(awareness, ids));
  awareness.on('update', (c: { added: number[]; updated: number[]; removed: number[] }) =>
    send(sockets, 1, (e) => present(e, [...c.added, ...c.updated, ...c.removed])),
  );
  const wss = new WebSocketServer({ noServer: true });
  server.on('upgrade', (req, socket, head) => {
    if (closed) return socket.destroy();
    wss.handleUpgrade(req, socket, head, (ws) => {
      sockets.add(ws);
      ws.binaryType = 'arraybuffer';
      ws.on('close', () => sockets.delete(ws));
      let greeted = false;
      ws.on('message', (data: ArrayBuffer) => {
        if (stalled && (stalled !== 'greet' || greeted)) return;
        greeted = true;
        const d = decoding.createDecoder(new Uint8Array(data));
        if (decoding.readVarUint(d) === 0) {
          const e = encoding.createEncoder();
          encoding.writeVarUint(e, 0);
          syncProtocol.readSyncMessage(d, e, doc, ws);
          if (encoding.length(e) > 1) ws.send(encoding.toUint8Array(e));
        } else awarenessProtocol.applyAwarenessUpdate(awareness, decoding.readVarUint8Array(d), ws);
      });
      send([ws], 0, (e) => syncProtocol.writeSyncStep1(e, doc));
      send([ws], 1, (e) => present(e, [...awareness.getStates().keys()]));
    });
  });
  const pagePort = await listen(server, port);
  Object.assign(standIn, {
    url: `http://127.0.0.1:${pagePort}/?doc=design:designs/approvals`,
    doc,
    awareness,
    stall(on) {
      stalled = on;
    },
    offline(on) {
      closed = on;
      if (on) for (const s of sockets) s.terminate();
    },
    setToken: (change) => void changeTokens([change]),
    save,
    commit(subject) {
      save();
      return commit(folder, subject);
    },
    async stop() {
      clearTimeout(saving);
      for (const s of sockets) s.terminate();
      awareness.destroy();
      server.closeAllConnections();
      await new Promise((done) => server.close(done));
    },
  } satisfies Omit<StandIn, 'fixed'>);
  return standIn;
}

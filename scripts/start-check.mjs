#!/usr/bin/env node
// @ts-check
/**
 * Starts Claude Code with an assembled plugin, as a person's session does, and checks that the engine
 * connects, that the start of the session tells of a comment that waits, and that a comment sent later
 * wakes the session. It runs on Linux and on Windows. It needs no account and reaches no model: each
 * turn ends as soon as it would ask one.
 *
 *   node scripts/start-check.mjs <plugin folder> <claude program>
 */
import { spawn } from 'node:child_process';
import { cpSync, mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { createInterface } from 'node:readline';
import { setTimeout as sleep } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';

const [plugin, claude] = process.argv.slice(2);
if (!plugin || !claude) {
  console.error('Usage: node scripts/start-check.mjs <plugin folder> <claude program>');
  process.exit(1);
}

const work = mkdtempSync(join(tmpdir(), 'design canvas '));
const project = join(work, 'project');
const examples = resolve(dirname(fileURLToPath(import.meta.url)), '../examples');
cpSync(join(examples, 'approvals'), join(project, 'designs/approvals'), { recursive: true });
const comment = {
  id: 'c-1',
  author: { kind: 'person', name: 'Dana' },
  body: 'Make the title larger.',
  createdAt: '2026-12-22T09:14:00.000Z',
  toClaude: true,
};
writeFileSync(
  join(project, 'designs/approvals/comments/larger-title.json'),
  JSON.stringify({
    version: 1,
    anchor: { artboard: 'inbox', at: { x: 40, y: 40 } },
    status: 'open',
    comments: [comment],
  }),
);

const run = spawn(
  resolve(claude),
  [
    ...['--plugin-dir', resolve(plugin), '-p', '--input-format', 'stream-json'],
    ...['--output-format', 'stream-json', '--verbose', '--include-hook-events'],
  ],
  {
    cwd: project,
    env: {
      ...process.env,
      CLAUDE_CONFIG_DIR: join(work, 'config'),
      ANTHROPIC_API_KEY: 'none',
      // Nothing listens there.
      ANTHROPIC_BASE_URL: 'http://127.0.0.1:9',
      CLAUDE_CODE_MAX_RETRIES: '0',
      // As the desktop app starts it, where a person is there and the plugin listens for comments. It
      // does not in CI, where nobody comments.
      CLAUDE_CODE_ENTRYPOINT: 'claude-desktop',
      CI: undefined,
      GITHUB_ACTIONS: undefined,
    },
  },
);
const ended = new Promise((done) => run.on('close', done));
/** @type {any[]} */
const events = [];
let output = '';
run.stderr.on('data', (text) => (output += text));
createInterface({ input: run.stdout }).on('line', (line) => {
  output += `${line}\n`;
  try {
    events.push(JSON.parse(line));
  } catch {
    // Not every line is an event.
  }
});

/**
 * What `find` gives once it gives something, or nothing after a while.
 * @template T
 * @param {() => T | undefined} find
 */
async function wait(find) {
  for (let i = 0; i < 300; i += 1) {
    const found = find();
    if (found) return found;
    await sleep(100);
  }
  return undefined;
}

const problems = [];
const message = { role: 'user', content: 'hello' };
run.stdin.write(`${JSON.stringify({ type: 'user', message })}\n`);

const answered = await wait(() => events.find((e) => e.type === 'result'));
if (!answered) problems.push('The session did not get through its first turn.');
const server = events
  .find((e) => e.subtype === 'init')
  ?.mcp_servers?.find((/** @type {any} */ s) => s.name === 'plugin:design-canvas:engine');
if (server?.status !== 'connected') {
  problems.push(`The engine did not connect: ${server?.status ?? 'it is not listed'}.`);
}
const said = events
  .filter((e) => e.subtype === 'hook_response' && e.hook_event === 'SessionStart')
  .map((e) => e.stdout)
  .join('');
if (!said.includes('designs/approvals')) {
  problems.push(`The start of the session does not tell of the comment that waits: ${said}`);
}
if (said.includes('systemMessage'))
  problems.push('The start of the session has a problem to tell.');

// The hook that listens and the engine know each other by the Claude process that started both.
const state = join(project, '.design-canvas');
const listener = await wait(() => {
  try {
    return readdirSync(join(state, 'listeners')).find((name) => name.endsWith('.json'));
  } catch {
    return undefined;
  }
});
if (!listener) problems.push('Nothing listens for comments.');
else if (!listener.startsWith(`${run.pid}-`)) {
  problems.push(`It listens for ${listener} and not for ${run.pid}.`);
} else {
  const turns = events.filter((e) => e.type === 'result').length;
  const request = { key: 'k', path: 'designs/approvals', artboard: 'inbox', thread: 'waiting' };
  // As the engine writes it for a comment from its page. It counts while that process runs.
  mkdirSync(join(state, 'posted'), { recursive: true });
  writeFileSync(
    join(state, 'posted', listener),
    JSON.stringify({ pid: run.pid, requests: [request] }),
  );
  const woken = await wait(() =>
    events.filter((e) => e.type === 'result').length > turns ? true : undefined,
  );
  if (!woken) problems.push('A comment does not wake the session.');
}

run.stdin.end();
await Promise.race([ended, sleep(3000)]);
run.kill();
try {
  // The engine can hold its folder a moment longer on Windows.
  rmSync(work, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
} catch {
  console.error(`Could not remove ${work}.`);
}
if (problems.length > 0) {
  console.error(output);
  for (const problem of problems) console.error(problem);
  process.exit(1);
}
console.log('The engine connected, the waiting comment was told, and a new one woke the session.');
process.exit(0);

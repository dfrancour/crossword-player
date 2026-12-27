// Runs the Worker and its Durable Objects under `wrangler dev`, for the end-to-end tests.
import { spawn } from 'node:child_process';
import { cpSync, mkdtempSync, rmSync } from 'node:fs';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const rootDir = fileURLToPath(new URL('..', import.meta.url));
const wrangler = path.join(rootDir, 'node_modules/.bin/wrangler');

// wrangler dev watches the assets directory, which is the whole repository, and
// restarts the Worker, dropping every WebSocket, when anything in it changes:
// a file saved, or .git written by `git status`. So it runs on a copy of what it
// serves, made once so that a test file sees the same code from start to end.
export const SERVED = ['client', 'core', 'worker', 'wrangler.jsonc', '.assetsignore', 'hashes.mjs'];
// A directory that's deleted as the tests' process ends. No sooner, as a server
// still running may write in one while it's being deleted, which then fails.
const dirs = [];
process.on('exit', () => { for (const dir of dirs) rmSync(dir, { recursive: true, force: true, maxRetries: 5 }); });
export function tempDir(prefix) {
  const dir = mkdtempSync(path.join(tmpdir(), prefix));
  dirs.push(dir);
  return dir;
}
const copy = tempDir('xw-repo-');
for (const f of SERVED) cpSync(path.join(rootDir, f), path.join(copy, f), { recursive: true });

export const puzzle = {
  format: 1, title: 'Test', author: 'Me', copyright: '',
  w: 3, h: 1,
  solution: [['C', 'A', 'T']],
  styles: {}, preRevealed: [],
  words: [{ i: 0, dir: 'across', num: '1', clue: 'Pet', cells: [[0, 0], [1, 0], [2, 0]], linked: [] }],
};

async function freePort() {
  const srv = createServer().listen(0, '127.0.0.1');
  await new Promise((r) => srv.once('listening', r));
  const { port } = srv.address();
  await new Promise((r) => srv.close(r));
  return port;
}

// Starts wrangler dev; storage lives in persistDir so a restart keeps it. Each
// serves a copy of its own, as one starting writes worker/hashes.json, which
// would restart any other on the same files.
// Daily puzzles come from a dead local address unless vars say otherwise, so
// tests never reach GitHub.
// Something else can take a port between freePort and wrangler binding it, so
// a clash tries again on new ports. tree: a copy of another version to run.
export async function start(persistDir, vars = {}, tree = copy, host = null) {
  for (let attempt = 1; ; attempt++) {
    const { server, log } = await tryStart(persistDir, vars, tree, host);
    if (server) return server;
    if (attempt === 4 || !log.includes('Address already in use')) throw new Error(`wrangler dev didn't start:\n${log}`);
  }
}

// { server } once it answers, or { log } if it exits first or never does.
async function tryStart(persistDir, vars, tree, host) {
  const own = tempDir('xw-served-');
  cpSync(tree, own, { recursive: true });
  const port = await freePort();
  const args = ['dev', '--port', String(port), '--ip', '127.0.0.1', '--inspector-port', String(await freePort()),
    '--persist-to', persistDir, '--env-file', '/dev/null', '--show-interactive-dev-session=false'];
  if (host) args.push('--host', host);
  for (const [k, v] of Object.entries({ DAILY_SOURCE: 'http://127.0.0.1:9', ...vars })) args.push('--var', `${k}:${v}`);
  const proc = spawn(wrangler, args, { cwd: own, detached: true, stdio: ['ignore', 'pipe', 'pipe'] });
  let log = '';
  proc.stdout.on('data', (d) => { log += d; });
  proc.stderr.on('data', (d) => { log += d; });
  const base = `http://127.0.0.1:${port}`;
  for (let i = 0; ; i++) {
    try { if ((await fetch(`${base}/healthz`)).ok) break; } catch { /* starting */ }
    const exited = proc.exitCode !== null;
    await new Promise((r) => setTimeout(r, 250)); // after an exit, for the last of its output
    if (exited || i > 120) return { log };
  }
  return {
    server: {
      base,
      // What wrangler has printed so far, the Worker's console included.
      log: () => log,
      // SIGKILL for a crash.
      async stop(signal = 'SIGTERM') {
        const exited = new Promise((r) => proc.once('exit', r));
        process.kill(-proc.pid, signal); // wrangler and its workerd child
        await exited;
      },
    },
  };
}

export const createRoom = (base, body, headers = {}) => fetch(`${base}/api/rooms`, {
  method: 'POST',
  headers: { 'Content-Type': 'application/json', ...headers },
  body: typeof body === 'string' ? body : JSON.stringify(body),
});

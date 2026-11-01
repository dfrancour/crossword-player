// Runs the Worker and its Durable Objects under `wrangler dev`, for the end-to-end tests.
import { spawn } from 'node:child_process';
import { createServer } from 'node:net';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const rootDir = fileURLToPath(new URL('..', import.meta.url));
const wrangler = path.join(rootDir, 'node_modules/.bin/wrangler');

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

// Starts wrangler dev; storage lives in persistDir so a restart keeps it.
export async function start(persistDir, vars = {}) {
  const port = await freePort();
  const args = ['dev', '--port', String(port), '--ip', '127.0.0.1', '--inspector-port', String(await freePort()),
    '--persist-to', persistDir, '--env-file', '/dev/null', '--show-interactive-dev-session=false'];
  for (const [k, v] of Object.entries(vars)) args.push('--var', `${k}:${v}`);
  const proc = spawn(wrangler, args, { cwd: rootDir, detached: true, stdio: ['ignore', 'pipe', 'pipe'] });
  let log = '';
  proc.stdout.on('data', (d) => { log += d; });
  proc.stderr.on('data', (d) => { log += d; });
  const base = `http://127.0.0.1:${port}`;
  for (let i = 0; ; i++) {
    try { if ((await fetch(`${base}/healthz`)).ok) break; } catch { /* starting */ }
    if (i > 120 || proc.exitCode !== null) throw new Error(`wrangler dev didn't start:\n${log}`);
    await new Promise((r) => setTimeout(r, 250));
  }
  return {
    base,
    async stop() {
      const exited = new Promise((r) => proc.once('exit', r));
      process.kill(-proc.pid, 'SIGTERM'); // wrangler and its workerd child
      await exited;
    },
  };
}

export const createRoom = (base, body) => fetch(`${base}/api/rooms`, {
  method: 'POST',
  headers: { 'Content-Type': 'application/json' },
  body: typeof body === 'string' ? body : JSON.stringify(body),
});

// The site at both its addresses, as a browser finds them: over TLS, each by its
// real name, and each a Worker of its own. A proxy takes every name to here, so
// nothing reaches the sites themselves.
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import http from 'node:http';
import https from 'node:https';
import net from 'node:net';
import path from 'node:path';
import { start, tempDir } from './wrangler.mjs';

export const SITE = 'https://palavered.com', OLD = 'https://crossword.dfrancour.dev';

const listening = (server) => new Promise((r) => { server.listen(0, '127.0.0.1', () => r(server.address().port)); });

// { bases, proxy, stop }: proxy is for the browser, with ignoreHTTPSErrors.
export async function twoSites() {
  const dir = tempDir('xw-two-');
  const [key, cert] = ['key.pem', 'cert.pem'].map((f) => path.join(dir, f));
  execFileSync('openssl', ['req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-days', '2', '-subj', '/CN=test', '-keyout', key, '-out', cert], { stdio: 'ignore' });
  const hosts = [SITE, OLD].map((s) => new URL(s).host);
  const sites = await Promise.all(hosts.map((host) => start(tempDir('xw-site-'), {}, undefined, host)));
  const bases = Object.fromEntries(hosts.map((host, i) => [host, sites[i].base]));

  const pass = (req) => {
    const { hostname, port } = new URL(bases[req.headers.host]);
    return http.request({ hostname, port, path: req.url, method: req.method, headers: req.headers });
  };
  const tls = https.createServer({ key: readFileSync(key), cert: readFileSync(cert) }, (req, res) => {
    const on = pass(req);
    on.on('response', (r) => { res.writeHead(r.statusCode, r.headers); r.pipe(res); });
    on.on('error', () => res.destroy());
    req.pipe(on);
  });
  tls.on('upgrade', (req, socket) => {
    const on = pass(req);
    on.on('upgrade', (r, up, head) => {
      socket.write(`HTTP/1.1 101 Switching Protocols\r\n${Object.entries(r.headers).map(([k, v]) => `${k}: ${v}\r\n`).join('')}\r\n`);
      if (head.length) socket.write(head);
      up.pipe(socket).pipe(up);
      for (const s of [up, socket]) s.on('error', () => { up.destroy(); socket.destroy(); });
    });
    on.on('response', () => socket.destroy());
    on.on('error', () => socket.destroy());
    on.end();
  });
  const at = await listening(tls);
  const proxy = http.createServer((req, res) => { res.writeHead(502); res.end(); });
  proxy.on('connect', (req, socket) => {
    if (!hosts.some((h) => req.url === `${h}:443`)) return socket.destroy();
    const on = net.connect(at, '127.0.0.1', () => { socket.write('HTTP/1.1 200 OK\r\n\r\n'); on.pipe(socket).pipe(on); });
    for (const s of [on, socket]) s.on('error', () => { on.destroy(); socket.destroy(); });
  });
  const server = `http://127.0.0.1:${await listening(proxy)}`;
  return {
    bases,
    proxy: { server },
    async stop() {
      for (const s of [tls, proxy]) { s.close(); s.closeAllConnections?.(); }
      await Promise.all(sites.map((s) => s.stop()));
    },
  };
}

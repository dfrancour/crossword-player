// What browsers keep of the client files, and for how long (docs/versioned-files.md).
import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { cp, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { SERVED, start, tempDir } from './wrangler.mjs';

const sha256 = (data, as) => createHash('sha256').update(data).digest(as);

// Their addresses have no hash: the CSS, the pages' preloads and the effects'
// worker all have to name the same one.
test('a font that changes gets a new name, as browsers keep it by its name', async () => {
  const fonts = {
    'schibsted-grotesk.woff2': '4c8b93f431d4',
    'schibsted-grotesk-ext.woff2': 'ee9eeb232cc1',
  };
  for (const [name, hash] of Object.entries(fonts)) {
    const data = await readFile(new URL(`../client/${name}`, import.meta.url));
    assert.equal(sha256(data, 'hex').slice(0, 12), hash, `${name} changed: give it a new name, and its new hash here`);
  }
});

test('pages ask for files by their hashes, and browsers keep those', { timeout: 60_000 }, async (t) => {
  const dir = tempDir('xw-worker-');
  // With a hash for one file that isn't its own, as when Cloudflare gives a new
  // Worker the file of the deploy before.
  const tree = tempDir('xw-tree-'), root = new URL('../', import.meta.url), late = `/static/move.html?v=${'0'.repeat(13)}`;
  await Promise.all(SERVED.map((f) => cp(new URL(f, root), path.join(tree, f), { recursive: true })));
  const makes = await readFile(path.join(tree, 'hashes.mjs'), 'utf8');
  await writeFile(path.join(tree, 'hashes.mjs'), makes.replace('\nwriteFileSync(', `\nfiles['/static/move.html'] = '${'0'.repeat(13)}';\nwriteFileSync(`));
  const w = await start(dir, {}, tree);
  t.after(() => w.stop());
  const get = (at, headers = {}) => fetch(`${w.base}${at}`, { headers });
  const kept = (res) => res.headers.get('cache-control') === 'public, max-age=31536000, immutable';

  for (const page of ['/', '/crosswords', '/acrostics', '/my-puzzles', '/about', `/r/${'A'.repeat(22)}`, '/nope']) {
    const res = await get(page, { 'Sec-Fetch-Site': 'same-origin' });
    const html = await res.text();
    assert.equal(res.headers.get('cache-control'), 'no-cache', page);

    // The import map comes before anything that loads a module, and the policy allows it.
    const map = html.match(/<script type="importmap">(.*?)<\/script>/s);
    assert.ok(map.index < html.search(/<script type="module"|rel="modulepreload"/), page);
    assert.ok(res.headers.get('content-security-policy').includes(`'sha256-${sha256(map[1], 'base64')}'`), page);
    const { imports } = JSON.parse(map[1]);

    // Every script, style and preloaded module has the hash of what's served
    // there; a module has the same address from the page as from an import.
    const asked = [...html.matchAll(/<(?:script type="module" src|link rel="(?:stylesheet|modulepreload)" href)="([^"]+)"/g)].map((m) => m[1]);
    assert.ok(asked.length >= 2, page);
    /** @type {Set<string>} */
    const imported = new Set();
    for (const at of asked) {
      const [plain, hash] = at.split('?v=');
      if (!plain.endsWith('.css')) assert.equal(imports[plain], at);
      const file = await get(at);
      assert.equal(file.status, 200, at);
      assert.ok(kept(file), at);
      assert.match(file.headers.get('content-security-policy'), /default-src 'self'/);
      const data = Buffer.from(await file.arrayBuffer());
      assert.equal(sha256(data, 'hex').slice(0, 13), hash, at);
      if (plain.endsWith('.css')) continue;
      for (const [, to] of data.toString().matchAll(/^(?:import|export)\s(?:[^'";]*\sfrom\s)?\s*'([^']+)'/gm)) imported.add(new URL(to, `${w.base}${plain}`).pathname);
    }
    // It asks for exactly what they import, each once: one left out would be
    // found only once the module that imports it had arrived.
    const preloads = [...html.matchAll(/<link rel="modulepreload" href="([^"?]+)/g)].map((m) => m[1]);
    const scripts = [...html.matchAll(/<script type="module" src="([^"?]+)/g)].map((m) => m[1]);
    assert.deepEqual(preloads.toSorted(), [...imported].filter((at) => !scripts.includes(at)).sort(), page);
    // All the rules of a solve, which only the server runs: what a page needs
    // of them is in core/players.mjs.
    assert.ok(!imported.has('/core/room.mjs'), 'no page loads the room');
    // Scripts are still held for, and what other sites link to has no hash.
    if (page !== '/nope') assert.match(html, /<script[^>]* data-trip[^>]* blocking="render"/, page);
    for (const at of html.matchAll(/<(?:link rel="(?:icon|manifest|apple-touch-icon|preload)"|meta)[^>]*>/g)) assert.ok(!at[0].includes('?v='), at[0]);
  }

  // Asked for with another deploy's hash, or none, it's this one's file, and not kept.
  const now = await (await get('/static/common.mjs')).text();
  for (const at of ['/static/common.mjs', '/static/common.mjs?v=000000000000', '/static/common.mjs?v=', '/static/common.mjs?v=undefined']) {
    const res = await get(at);
    assert.equal(res.status, 200, at);
    assert.equal(res.headers.get('cache-control'), 'no-cache', at);
    assert.equal(await res.text(), now, at);
  }
  const stale = await get(late);
  assert.equal(stale.status, 200);
  assert.ok((await stale.text()).length);
  assert.equal(stale.headers.get('cache-control'), 'no-cache', 'the wrong file is kept');
  for (const at of ['/static/nope.js', '/static/nope.js?v=undefined', '/static/nope.woff2']) {
    const res = await get(at);
    assert.equal(res.status, 404, at);
    assert.equal(res.headers.get('cache-control'), 'no-cache', at);
  }
  assert.ok(kept(await get('/static/schibsted-grotesk.woff2')));
  const { etag } = Object.fromEntries((await get('/static/schibsted-grotesk.woff2')).headers);
  const again = await get('/static/schibsted-grotesk.woff2', { 'If-None-Match': etag });
  assert.equal(again.status, 304);
  assert.ok(kept(again));
  // The installed app takes each file it keeps only if it has its hash, and HTML may not (hashes.mjs).
  assert.doesNotMatch(await (await get('/sw.js')).text(), /\.html"/);
});

// One instance for the whole site: the only thing that talks to the puzzle
// repository (crossbot-puzzles, at DAILY_SOURCE). It keeps the last good copy
// of the index and of each puzzle it has been asked for, so the site works
// while GitHub is down or refusing, and checks each file at most once every
// DAILY_FRESH_SECONDS (5 minutes), however many visitors there are.
//
// Puzzles come out once a day, so an index that already lists today's is
// served at once, and checked after the request when it's due: the home page
// is drawn with it and shouldn't wait on GitHub. One that doesn't, and any
// puzzle file, is checked before it's used, the caller waiting up to WAIT_MS
// for it: on a quiet site, serving the old copy while checking would show
// the morning's first visitor yesterday's puzzle.

import { DurableObject } from 'cloudflare:workers';
import { isDate, puzzlePath, readIndex, today } from '../core/daily.mjs';

const INDEX = 'index.json';
const DEFAULT_FRESH_SECONDS = 300;
const WAIT_MS = 3000;
const RETRY_MS = 60_000;            // after a failure, serve what's saved this long (or less, if fresh is shorter) before asking again
const MAX_BYTES = { index: 1024 * 1024, puzzle: 256 * 1024 };

export class Daily extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    // path -> { body, etag, checkedAt, failedAt, pending }. Bodies are also
    // stored, under their path; when each was checked is only kept here.
    this.files = new Map();
    this.parsedIndex = null; // { body, entries }
  }

  // Every puzzle the index lists, newest first (core/daily.mjs readIndex).
  async list() {
    const f = await this.file(INDEX, 'index', (body) => this.entries(body)[0]?.date >= today());
    return f ? this.entries(f.body) : [];
  }

  entries(body) {
    if (this.parsedIndex?.body !== body) this.parsedIndex = { body, entries: readIndex(JSON.parse(body)) ?? [] };
    return this.parsedIndex.entries;
  }

  // A day's .ipuz text: { text }, { missing } if the index doesn't list the
  // date, or { unavailable } if it can't be had right now.
  async puzzle(date) {
    if (!isDate(date) || !(await this.list()).some((e) => e.date === date)) return { missing: true };
    const f = await this.file(puzzlePath(date), 'puzzle');
    return f ? { text: f.body } : { unavailable: true };
  }

  // ---------- files ----------

  source() {
    return String(this.env.DAILY_SOURCE ?? '').replace(/\/+$/, '');
  }

  freshMs() {
    return (Number(this.env.DAILY_FRESH_SECONDS) || DEFAULT_FRESH_SECONDS) * 1000;
  }

  // The file's last good copy, checked first if it's due; null if there's none.
  // A copy that current(body) says is up to date is checked after instead.
  async file(path, kind, current = () => false) {
    if (!this.source()) return null;
    let f = this.files.get(path);
    if (!f) {
      const saved = await this.ctx.storage.get(path);
      f = { body: saved?.body ?? null, etag: saved?.etag ?? null, checkedAt: -Infinity, failedAt: -Infinity, pending: null };
      this.files.set(path, f);
    }
    const now = Date.now();
    if (now - f.checkedAt < this.freshMs() || now - f.failedAt < Math.min(RETRY_MS, this.freshMs())) return f.body === null ? null : f;
    f.pending ??= this.check(path, kind, f).finally(() => { f.pending = null; });
    if (f.body === null || !current(f.body)) await f.pending;
    return f.body === null ? null : f;
  }

  async check(path, kind, f) {
    try {
      const res = await fetch(`${this.source()}/${path}`, {
        headers: f.etag && f.body !== null ? { 'If-None-Match': f.etag } : {},
        redirect: 'manual',
        signal: AbortSignal.timeout(WAIT_MS),
      });
      if (res.status === 304 && f.body !== null) {
        f.checkedAt = Date.now();
        return;
      }
      if (res.status !== 200) throw new Error(`HTTP ${res.status}`);
      const body = await readText(res, MAX_BYTES[kind]);
      const data = JSON.parse(body);
      if (kind === 'index' && !readIndex(data)) throw new Error('not an index this site reads');
      const etag = res.headers.get('ETag');
      if (body !== f.body || etag !== f.etag) await this.ctx.storage.put(path, { body, etag });
      if (kind === 'index' && f.body !== null && body !== f.body) {
        await this.forgetWithdrawn(readIndex(JSON.parse(f.body)) ?? [], readIndex(data));
      }
      Object.assign(f, { body, etag, checkedAt: Date.now() });
    } catch (e) {
      console.error(`daily: ${path}: ${e.message}`);
      f.failedAt = Date.now();
    }
  }

  // A puzzle the index no longer lists has been withdrawn: drop its copy.
  async forgetWithdrawn(before, after) {
    const listed = new Set(after.map((e) => e.date));
    const gone = before.filter((e) => !listed.has(e.date)).map((e) => puzzlePath(e.date));
    for (const k of gone) this.files.delete(k);
    for (let i = 0; i < gone.length; i += 128) await this.ctx.storage.delete(gone.slice(i, i + 128));
  }
}

// The body as text, refusing more than max bytes.
async function readText(res, max) {
  if (Number(res.headers.get('Content-Length')) > max) throw new Error('too large');
  const reader = res.body.getReader();
  const chunks = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > max) {
      await reader.cancel();
      throw new Error('too large');
    }
    chunks.push(value);
  }
  const all = new Uint8Array(size);
  let at = 0;
  for (const c of chunks) { all.set(c, at); at += c.byteLength; }
  return new TextDecoder().decode(all);
}

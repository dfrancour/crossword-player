// One instance for the whole site: the only thing that talks to the puzzle
// repository (crossbot-puzzles, at DAILY_SOURCE). It keeps the last good copy
// of the index and of each puzzle it has been asked for, so the site works
// while GitHub is down or refusing, and checks each file at most once every
// DAILY_FRESH_SECONDS (5 minutes), however many visitors there are.
//
// Crosswords come out once a day, so an index that already lists today's is
// served at once, and checked after the request when it's due: the home page
// is drawn with it and shouldn't wait on GitHub. One that doesn't, and any
// puzzle file, is checked before it's used, the caller waiting up to WAIT_MS
// for it: on a quiet site, serving the old copy while checking would show
// the morning's first visitor yesterday's puzzle.
//
// The newest puzzle of each kind is fetched as soon as the index lists it, so
// it's here before anyone opens it: GitHub does refuse now and then.
//
// It asks as little of GitHub as it can. What hasn't changed isn't sent again
// (If-None-Match), a file that fails is left alone for longer each time, and if
// GitHub says to slow down, nothing at all is asked for until it's said to be
// all right.

import { DurableObject } from 'cloudflare:workers';
import { KINDS, readIndex, today } from '../core/daily.mjs';
import { readText } from './read-text.mjs';

const INDEX = 'index.json';
const DEFAULT_FRESH_SECONDS = 300;
const WAIT_MS = 3000;
// After a failure, a file isn't asked for again for this long (or
// DAILY_FRESH_SECONDS, if that's shorter), then twice as long, and so on up to
// DAILY_FRESH_SECONDS. With no copy to serve, it starts at a sixth of this and
// stops at this.
const RETRY_MS = 60_000;
const AGAIN_MS = [400, 1200];       // someone's waiting and there's no copy: ask again after these, within WAIT_MS
const AHEAD_TRIES = 12;             // fetching a new puzzle ahead: RETRY_MS apart, then double, up to an hour; 7 hours or so in all
const AHEAD_MAX_MS = 3600_000;
const QUIET_MAX_MS = 86400_000;     // the longest Retry-After believed
// Beside the files in storage, which are under their paths.
const QUIET = '#quiet';             // when GitHub may be asked again, if it has said to slow down
const AHEAD = '#ahead';             // { paths, tries }: the new puzzles being fetched ahead
const MAX_BYTES = { index: 1024 * 1024, puzzle: 256 * 1024 };

/**
 * @import { DailyEntry, DailyKind } from '../core/daily.mjs'
 * @typedef {Env & { DAILY_FRESH_SECONDS?: string }} DailyEnv
 * @typedef {{ body: string | null, etag: string | null, checkedAt: number, failures: number, heldUntil: number }} Saved
 * @typedef {Saved & { pending: Promise<void> | null }} DailyFile
 * @typedef {DailyFile & { body: string }} Copy  one with a copy
 */

/** @extends {DurableObject<DailyEnv>} */
export class Daily extends DurableObject {
  /**
   * @param {DurableObjectState} ctx
   * @param {DailyEnv} env
   */
  constructor(ctx, env) {
    super(ctx, env);
    // path -> { body, etag, checkedAt, failures, heldUntil, pending }. All but
    // pending is also stored, under the path: this object is unloaded whenever
    // the site is quiet, and coming back is no reason to ask GitHub again.
    /** @type {Map<string, DailyFile>} */
    this.files = new Map();
    /** @type {{ body: string, entries: DailyEntry[] } | null} */
    this.parsedIndex = null; // { body, entries }
    this.quietUntil = 0;
    ctx.blockConcurrencyWhile(async () => { this.quietUntil = Number(await ctx.storage.get(QUIET)) || 0; });
  }

  // Every puzzle the index lists, newest first (core/daily.mjs readIndex).
  async list() {
    const f = await this.file(INDEX, 'index', (body) => this.entries(body).some((e) => e.kind === 'crossword' && e.date >= today()));
    return f ? this.entries(f.body) : [];
  }

  /** @param {string} body */
  entries(body) {
    if (this.parsedIndex?.body !== body) this.parsedIndex = { body, entries: readIndex(JSON.parse(body)) ?? [] };
    return this.parsedIndex.entries;
  }

  // The .ipuz text of a day's crossword or acrostic: { text }, { missing } if
  // the index doesn't list it, or { unavailable } if it can't be had right now.
  /**
   * @param {string} date
   * @param {DailyKind} kind
   */
  async puzzle(date, kind) {
    const entry = (await this.list()).find((e) => e.date === date && e.kind === kind);
    if (!entry) return { missing: true };
    const f = await this.file(entry.path, 'puzzle');
    return f ? { text: f.body } : { unavailable: true };
  }

  // The same for several at once, null for any there isn't or that can't be had.
  // A few at a time: the first request for an old month fetches them all.
  /** @param {{ date: string, kind: DailyKind }[]} days */
  async puzzles(days) {
    /** @type {(string | null)[]} */
    const texts = [];
    for (let i = 0; i < days.length; i += 6) {
      texts.push(...await Promise.all(days.slice(i, i + 6).map(async ({ date, kind }) => (await this.puzzle(date, kind)).text ?? null)));
    }
    return texts;
  }

  // ---------- files ----------

  source() {
    return String(this.env.DAILY_SOURCE ?? '').replace(/\/+$/, '');
  }

  freshMs() {
    return (Number(this.env.DAILY_FRESH_SECONDS) || DEFAULT_FRESH_SECONDS) * 1000;
  }

  retryMs() {
    return Math.min(RETRY_MS, this.freshMs());
  }

  /**
   * @param {string} path
   * @returns {Promise<DailyFile>}
   */
  async load(path) {
    let f = this.files.get(path);
    if (!f) {
      /** @type {Partial<Saved> | undefined} */
      const saved = await this.ctx.storage.get(path);
      f = { body: null, etag: null, checkedAt: 0, failures: 0, heldUntil: 0, ...saved, pending: null };
      this.files.set(path, f);
    }
    return f;
  }

  /**
   * @param {string} path
   * @param {DailyFile} f
   */
  async save(path, { pending, ...saved }) {
    await this.ctx.storage.put(path, saved);
  }

  /** @param {DailyFile} f */
  held(f) {
    return Date.now() < Math.max(f.heldUntil, this.quietUntil);
  }

  // The file's last good copy, checked first if it's due; null if there's none.
  // A copy that current(body) says is up to date is checked after instead.
  // ahead: nobody's waiting for it (alarm).
  /**
   * @param {string} path
   * @param {'index' | 'puzzle'} kind
   * @param {(body: string) => boolean} current
   * @param {boolean} ahead
   * @returns {Promise<Copy | null>}
   */
  async file(path, kind, current = () => false, ahead = false) {
    const f = await this.load(path);
    const copy = () => (f.body === null ? null : /** @type {Copy} */ (f));
    if (Date.now() - f.checkedAt < this.freshMs() || this.held(f)) return copy();
    const joined = f.pending !== null;
    f.pending ??= this.check(path, kind, f, ahead).finally(() => { f.pending = null; });
    if (f.body === null || !current(f.body)) await f.pending;
    // What it waited for was a try ahead, which doesn't try as hard.
    if (f.body === null && joined && !ahead && !this.held(f)) return this.file(path, kind, current);
    return copy();
  }

  /**
   * @param {string} path
   * @param {'index' | 'puzzle'} kind
   * @param {DailyFile} f
   * @param {boolean} ahead
   */
  async check(path, kind, f, ahead) {
    try {
      const res = await this.ask(path, f, f.body === null && !ahead ? AGAIN_MS : []);
      if (res.status !== 304) {
        const body = await readText(res, MAX_BYTES[kind]);
        if (body === null) throw new Error('too large');
        const data = JSON.parse(body);
        if (kind === 'index' && !readIndex(data)) throw new Error('not an index this site reads');
        const before = f.body;
        Object.assign(f, { body, etag: res.headers.get('ETag') });
        if (kind === 'index' && before !== null && body !== before) {
          await this.forgetWithdrawn(readIndex(JSON.parse(before)) ?? [], readIndex(data) ?? []);
        }
      }
      Object.assign(f, { checkedAt: Date.now(), failures: 0, heldUntil: 0 });
      await this.save(path, f);
      if (kind === 'index') await this.fetchAhead();
    } catch (/** @type {any} */ e) {
      console.error(`daily: ${path}: ${e.message}`);
      if (ahead) return; // the alarm keeps its own time, and someone opening it can still try
      f.failures++;
      const [first, most] = f.body === null ? [this.retryMs() / 6, this.retryMs()] : [this.retryMs(), this.freshMs()];
      f.heldUntil = Date.now() + Math.min(first * 2 ** (f.failures - 1), most);
      await this.save(path, f);
    }
  }

  // The answer, a 200 or a 304; anything else throws. A passing failure, the
  // server's or the network's, is asked about again after each of the pauses.
  /**
   * @param {string} path
   * @param {DailyFile} f
   * @param {number[]} pauses
   * @returns {Promise<Response>}
   */
  async ask(path, f, pauses) {
    const signal = AbortSignal.timeout(WAIT_MS);
    for (let i = 0; ; i++) {
      /** @type {Response | null} */
      let res = null;
      let error;
      try {
        res = await fetch(`${this.source()}/${path}`, {
          headers: f.etag && f.body !== null ? { 'If-None-Match': f.etag } : {},
          redirect: 'manual',
          signal,
        });
        if (res.status === 200 || (res.status === 304 && f.body !== null)) return res;
        error = new Error(`HTTP ${res.status}`);
        await res.body?.cancel();
      } catch (e) {
        error ??= e;
      }
      if (res && await this.toldToWait(res)) throw error;
      if (i >= pauses.length || signal.aborted || (res && res.status < 500)) throw error;
      await new Promise((r) => setTimeout(r, pauses[i]));
      if (signal.aborted) throw error;
    }
  }

  // Whether a refusal says to slow down. If so, nothing is asked for until then.
  /** @param {Response} res */
  async toldToWait(res) {
    const after = res.headers.get('Retry-After');
    if (after === null && res.status !== 429) return false;
    const ms = after === null ? NaN : /^\d+$/.test(after) ? Number(after) * 1000 : Date.parse(after) - Date.now();
    this.quietUntil = Date.now() + (ms > 0 ? Math.min(ms, QUIET_MAX_MS) : this.freshMs());
    await this.ctx.storage.put(QUIET, this.quietUntil);
    return true;
  }

  // ---------- new puzzles, ahead ----------

  // The newest puzzle of each kind, those with no copy yet.
  async missing() {
    const { body } = await this.load(INDEX);
    const entries = body === null ? [] : this.entries(body);
    const paths = [];
    for (const kind of KINDS) {
      const path = entries.find((e) => e.kind === kind)?.path;
      if (path && (await this.load(path)).body === null) paths.push(path);
    }
    return paths;
  }

  // Sets the alarm to fetch them, unless it's already at it or has given up on them.
  async fetchAhead() {
    const paths = await this.missing();
    if (!paths.length) return;
    /** @type {{ paths: string[], tries: number } | undefined} */
    const ahead = await this.ctx.storage.get(AHEAD);
    if (ahead && paths.every((p) => ahead.paths.includes(p))) return;
    await this.ctx.storage.put(AHEAD, { paths, tries: 0 });
    await this.ctx.storage.setAlarm(Date.now());
  }

  async alarm() {
    for (const path of await this.missing()) await this.file(path, 'puzzle', undefined, true);
    const paths = await this.missing();
    if (!paths.length) {
      await this.ctx.storage.delete(AHEAD);
      return;
    }
    /** @type {{ tries: number } | undefined} */
    const ahead = await this.ctx.storage.get(AHEAD);
    const tries = (ahead?.tries ?? 0) + 1;
    await this.ctx.storage.put(AHEAD, { paths, tries });
    if (tries >= AHEAD_TRIES) return;
    const wait = Math.min(this.retryMs() * 2 ** (tries - 1), AHEAD_MAX_MS);
    await this.ctx.storage.setAlarm(Math.max(Date.now() + wait, this.quietUntil));
  }

  // A puzzle the index no longer lists has been withdrawn: drop its copy.
  /**
   * @param {DailyEntry[]} before
   * @param {DailyEntry[]} after
   */
  async forgetWithdrawn(before, after) {
    const listed = new Set(after.map((e) => e.path));
    const gone = before.map((e) => e.path).filter((path) => !listed.has(path));
    for (const k of gone) this.files.delete(k);
    for (let i = 0; i < gone.length; i += 128) await this.ctx.storage.delete(gone.slice(i, i + 128));
  }
}

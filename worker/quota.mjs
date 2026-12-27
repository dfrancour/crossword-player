// One instance for the whole site: counts the rooms created today (UTC), in
// total and per address. The total keeps rooms created from many addresses
// under a ceiling; the per-address count keeps one address from using up the
// whole day's rooms for everyone else.
//
// An address may be one person, or a service opening rooms for many: which, it
// can't be asked. So each can open a lot while there are plenty left, and once
// half the day's have gone, only what one person would. The second half is
// then there for everyone, however much a few addresses took of the first.
//
// The counts are keyed by address, so they're deleted when the day ends
// rather than kept until the next room is made.

import { DurableObject } from 'cloudflare:workers';

const DAY_MS = 24 * 60 * 60 * 1000;

export class Quota extends DurableObject {
  // Counts one more room for `key` (from limitKey) and returns 'ok', or
  // returns which limit is used up: 'site' or 'address'.
  /**
   * @param {string} key
   * @param {{ perDay: number, perAddress: number, onceBusy?: number }} limits
   *   onceBusy: per address, after half of perDay
   * @returns {Promise<'ok' | 'site' | 'address'>}
   */
  async take(key, { perDay, perAddress, onceBusy = perAddress }) {
    const day = new Date().toISOString().slice(0, 10);
    /** @type {{ day: string, used: number, by?: Record<string, number> } | undefined} */
    const saved = await this.ctx.storage.get('today');
    const today = saved?.day === day ? { by: {}, ...saved } : { day, used: 0, by: {} };
    const mine = today.by[key] ?? 0;
    if (today.used >= perDay) return 'site';
    if (mine >= (today.used < perDay / 2 ? perAddress : Math.min(perAddress, onceBusy))) return 'address';
    today.used++;
    today.by[key] = mine + 1;
    await Promise.all([
      this.ctx.storage.put('today', today),
      this.ctx.storage.setAlarm(Date.parse(`${day}T00:00:00Z`) + DAY_MS),
    ]);
    return 'ok';
  }

  // Midnight UTC. Deletes the alarm too (compatibility date 2026-02-24 and later).
  async alarm() {
    await this.ctx.storage.deleteAll();
  }
}

// One instance for the whole site: counts the rooms created today (UTC), in
// total and per address. The total keeps rooms created from many addresses
// under a ceiling; the per-address count keeps one address from using up the
// whole day's rooms for everyone else.

import { DurableObject } from 'cloudflare:workers';

export class Quota extends DurableObject {
  // Counts one more room for `key` (from limitKey) and returns 'ok', or
  // returns which limit is used up: 'site' or 'address'.
  async take(key, { perDay, perAddress }) {
    const day = new Date().toISOString().slice(0, 10);
    const saved = await this.ctx.storage.get('today');
    const today = saved?.day === day ? { by: {}, ...saved } : { day, used: 0, by: {} };
    const mine = today.by[key] ?? 0;
    if (today.used >= perDay) return 'site';
    if (mine >= perAddress) return 'address';
    today.used++;
    today.by[key] = mine + 1;
    await this.ctx.storage.put('today', today);
    return 'ok';
  }
}

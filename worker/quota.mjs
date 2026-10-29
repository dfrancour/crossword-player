// One instance for the whole site: counts the rooms created today (UTC), so
// creating rooms from many addresses still hits a ceiling.

import { DurableObject } from 'cloudflare:workers';

export class Quota extends DurableObject {
  // True if there was room for one more today, and counts it.
  async take(limit) {
    const day = new Date().toISOString().slice(0, 10);
    const today = await this.ctx.storage.get('today');
    const used = today?.day === day ? today.used : 0;
    if (used >= limit) return false;
    await this.ctx.storage.put('today', { day, used: used + 1 });
    return true;
  }
}

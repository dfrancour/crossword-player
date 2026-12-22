// The relay voice chat goes through, Cloudflare's TURN service
// (docs/voice-chat.md).

/**
 * @import { TurnServers } from '../core/call.mjs'
 * The voice secrets (README), which wrangler.jsonc doesn't list.
 * @typedef {Env & { TURN_KEY_ID?: string, TURN_KEY_API_TOKEN?: string, VOICE_DEV_DIRECT?: string }} VoiceEnv
 */

// Credentials last this long.
export const TURN_TTL_SECONDS = 4 * 60 * 60;
const TURN_API = 'https://rtc.live.cloudflare.com/v1/turn/keys';

// Whether voice is set up here at all: the TURN secrets, or local development.
// The page shows no voice controls otherwise.
/** @param {VoiceEnv} env */
export function voiceConfigured(env) {
  return env.VOICE_DEV_DIRECT === '1' || !!(env.TURN_KEY_ID && env.TURN_KEY_API_TOKEN);
}

// Only TURN URLs: relay-only connections don't use STUN, and browsers block port 53.
/**
 * @param {string} keyId
 * @param {string} token
 * @returns {Promise<TurnServers>}
 */
export async function generateIceServers(keyId, token) {
  const expiresAt = Date.now() + TURN_TTL_SECONDS * 1000;
  const res = await fetch(`${TURN_API}/${encodeURIComponent(keyId)}/credentials/generate-ice-servers`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ ttl: TURN_TTL_SECONDS }),
    signal: AbortSignal.timeout(5000),
  });
  if (!res.ok) throw new Error(`TURN API ${res.status}`);
  const body = await res.json();
  const iceServers = [];
  for (const s of [body.iceServers ?? []].flat()) {
    const urls = [s.urls ?? []].flat().filter((u) => /^turns?:/.test(u) && !/:53(\?|$)/.test(u));
    if (urls.length && s.username && s.credential) iceServers.push({ urls, username: s.username, credential: s.credential });
  }
  if (!iceServers.length) throw new Error('TURN API returned no relay servers');
  return { iceServers, expiresAt };
}

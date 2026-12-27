// Opaque, short-lived proof that a room admitted one player to one call. The
// Call Durable Object stores the binding; the token is only its unguessable
// handle, carried by the browser when it opens or resumes the call.

export const CALL_CAPABILITY_TTL_MS = 15 * 60_000;
export const CALL_CAPABILITY_RE = /^[A-Za-z0-9_-]{32}$/;

export function newCallCapability() {
  const bytes = crypto.getRandomValues(new Uint8Array(24));
  return btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

/**
 * @param {{ capability?: string, room?: string, expiresAt?: number } | undefined} grant
 * @param {string} capability
 * @param {string} room
 * @param {number} [now]
 */
export function matchesCallCapability(grant, capability, room, now = Date.now()) {
  return grant?.capability === capability && grant.room === room
    && Number.isFinite(grant.expiresAt) && /** @type {number} */ (grant.expiresAt) > now;
}

// Room-issued authority for entering a voice call (worker/call-capability.mjs).
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  CALL_CAPABILITY_RE,
  CALL_CAPABILITY_TTL_MS,
  matchesCallCapability,
  newCallCapability,
} from '../worker/call-capability.mjs';

test('call capabilities are unguessable handles bound to a room and expiry', () => {
  const now = 1000;
  const capability = newCallCapability();
  const grant = { capability, room: 'r'.repeat(22), expiresAt: now + CALL_CAPABILITY_TTL_MS };
  assert.match(capability, CALL_CAPABILITY_RE);
  assert.notEqual(newCallCapability(), capability);
  assert.equal(matchesCallCapability(grant, capability, grant.room, now), true);
  const changed = capability.endsWith('A') ? 'B' : 'A';
  assert.equal(matchesCallCapability(grant, `${capability.slice(0, -1)}${changed}`, grant.room, now), false);
  assert.equal(matchesCallCapability(grant, capability, 'x'.repeat(22), now), false);
  assert.equal(matchesCallCapability(grant, capability, grant.room, grant.expiresAt), false);
});

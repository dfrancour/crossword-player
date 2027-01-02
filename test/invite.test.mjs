// Invite (client/invite.mjs), where a browser shares or copies only just after
// a press, and a game on the device has to be made a room first.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createInvite } from '../client/invite.mjs';

// phone: it has a share sheet. made: how the room came about: there already, or
// made in time for the press, or too late for it. says: what's pressed then.
async function press(t, { phone, made, says = true }) {
  const did = [];
  let pressed = true;
  const refuse = () => { if (!pressed) throw new DOMException('', 'NotAllowedError'); };
  const globals = {
    location: { origin: 'https://site' },
    matchMedia: () => ({ matches: phone }),
    navigator: {
      ...(phone && { share: async ({ url }) => { refuse(); did.push(`shared ${url}`); } }),
      clipboard: { writeText: async (url) => { refuse(); did.push(`copied ${url}`); } },
    },
    prompt: () => did.push('prompt'),
  };
  for (const [k, value] of Object.entries(globals)) {
    const was = Object.getOwnPropertyDescriptor(globalThis, k);
    Object.defineProperty(globalThis, k, { value, configurable: true, writable: true });
    t.after(() => (was ? Object.defineProperty(globalThis, k, was) : delete globalThis[k]));
  }
  const invite = createInvite({
    $: () => new EventTarget(), roomId: 'r', notify: () => {},
    confirm: async (_, { yes }) => { did.push(yes); pressed = says; return says; },
    ready: () => made === 'there' || Promise.resolve().then(() => { pressed = made === 'in time'; return made !== 'failed'; }),
  });
  await invite();
  return did;
}

test('a link is shared or copied, with another press if making the room used up the first', async (t) => {
  assert.deepEqual(await press(t, { phone: true, made: 'there' }), ['shared https://site/r/r']);
  assert.deepEqual(await press(t, { phone: true, made: 'in time' }), ['shared https://site/r/r']);
  assert.deepEqual(await press(t, { phone: true, made: 'late' }), ['Share', 'shared https://site/r/r']);
  assert.deepEqual(await press(t, { phone: false, made: 'late' }), ['Copy link', 'copied https://site/r/r']);
  assert.deepEqual(await press(t, { phone: true, made: 'late', says: false }), ['Share'], 'or not');
  assert.deepEqual(await press(t, { phone: true, made: 'failed' }), []);
});

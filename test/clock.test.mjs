// The clock a page shows (client/clock.mjs), while it's in the room, cut off,
// out of view and back.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createClock } from '../client/clock.mjs';

test('cut off, the clock counts only while the page is in view', () => {
  let t = 0;
  const clock = createClock({ now: () => t });
  clock.set({ elapsedMs: 60_000, running: true });
  t += 10_000;
  clock.view(false);
  t += 3_600_000;
  assert.equal(clock.read(true), 70_000);
  assert.equal(clock.read(false), 3_670_000, 'in the room it goes on, as the room’s does');
  clock.view(true);
  clock.view(true);
  t += 5000;
  assert.equal(clock.read(true), 75_000);
  // Hidden as the room speaks, only the time after that is left out.
  clock.view(false);
  t += 1000;
  clock.set({ elapsedMs: 80_000, running: true });
  t += 1000;
  clock.view(true);
  t += 1000;
  assert.deepEqual([clock.read(true), clock.read(false)], [81_000, 82_000]);
});

test('out of view but in the room, the time counts, as it does there', () => {
  let t = 0;
  const clock = createClock({ now: () => t });
  clock.set({ elapsedMs: 300_000, running: true });
  clock.view(false);
  for (let i = 0; i < 30; i++) { t += 20_000; clock.heard(); } // ten minutes of its keep-alives being answered
  clock.view(true);
  assert.equal(clock.read(true), 900_000, 'cut off now, it doesn’t go back');
  t += 1000;
  assert.equal(clock.read(true), 901_000);
  // Cut off while it's out of view: what came before still counts.
  clock.heard();
  clock.view(false);
  t += 3_600_000;
  clock.view(true);
  assert.equal(clock.read(true), 901_000);
  // An answer that waited for the phone to wake says nothing of the hour before it.
  clock.heard();
  assert.equal(clock.read(true), 901_000);
  t += 1000;
  clock.heard();
  assert.equal(clock.read(true), 902_000);
});

test('a stopped clock stands still, as does one another tab has taken over', () => {
  let t = 0;
  const clock = createClock({ now: () => t, inView: false, ms: 4000 });
  t += 1000;
  assert.equal(clock.read(true), 4000, 'what an earlier page left, till the room has said');
  clock.set({ elapsedMs: 5000, running: false });
  t += 9000;
  assert.deepEqual([clock.read(true), clock.read(false)], [5000, 5000]);
  clock.view(true);
  clock.set({ elapsedMs: 6000, running: true });
  t += 1000;
  clock.stop();
  t += 2000;
  assert.deepEqual([clock.read(true), clock.read(false)], [7000, 7000]);
});

test('a computer asleep isn’t playing, though the page is in view', () => {
  let t = 0;
  const clock = createClock({ now: () => t });
  clock.set({ elapsedMs: 0, running: true });
  for (let i = 0; i < 40; i++) { t += 250; clock.read(true); }
  t += 3_600_000;
  assert.equal(clock.read(true), 10_000);
  t += 250;
  assert.equal(clock.read(true), 10_250);
});

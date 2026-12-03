import { test } from 'node:test';
import assert from 'node:assert/strict';
import { summarize, status, LIMITS } from '../admin/summary.mjs';

const now = new Date('2026-12-03T12:00:00Z');
const row = (day, dims, parts) => ({ time: day, day, dims, sum: {}, max: {}, quantiles: {}, ...parts });
const ok = (dataset, rows, fields, days = 30) => ({ dataset, rows, fields, days });

const meter = (s, key) => s.meters.find((m) => m.key === key);

test('counts every Worker on the account toward the daily limit', () => {
  const s = summarize({
    workers: ok('workersInvocationsAdaptive', [
      row('2026-12-03', { scriptName: 'crossword' }, { sum: { requests: 600, errors: 1 }, quantiles: { cpuTimeP99: 4200 } }),
      row('2026-12-03', { scriptName: 'other' }, { sum: { requests: 400, errors: 0 }, quantiles: { cpuTimeP99: 1000 } }),
      row('2026-12-01', { scriptName: 'crossword' }, { sum: { requests: 90_000, errors: 0 }, quantiles: { cpuTimeP99: 11_000 } }),
    ], ['requests', 'errors', 'cpuTimeP99']),
  }, { now, scriptName: 'crossword' });
  const m = meter(s, 'workerRequests');
  assert.equal(m.today, 1000);
  assert.deepEqual(m.peak, { day: '2026-12-01', value: 90_000 });
  assert.equal(m.status, 'serious');
  assert.match(m.note, /crossword: 600 today/);
  assert.equal(m.series.length, 30);
  const cpu = meter(s, 'cpu');
  assert.equal(cpu.today, 4.2);
  assert.equal(cpu.status, 'critical');
  assert.deepEqual(s.scripts.find((g) => g.name === 'crossword').total, { requests: 90_600, errors: 1 });
});

test('Durable Object duration bills wall time at 128 MB, and incoming messages 20:1', () => {
  const s = summarize({
    doInvocations: ok('durableObjectsInvocationsAdaptiveGroups', [
      row('2026-12-03', { namespaceId: 'a', type: 'hibernation' }, { sum: { requests: 2000 } }),
      row('2026-12-03', { namespaceId: 'a', type: 'jsrpc' }, { sum: { requests: 100 } }),
    ], ['requests']),
    doPeriodic: ok('durableObjectsPeriodicGroups', [
      row('2026-12-03', { namespaceId: 'a' }, { sum: { activeTime: 1000e6, rowsRead: 10, rowsWritten: 5 } }),
    ], ['activeTime', 'rowsRead', 'rowsWritten']),
  }, { now, scriptName: 'crossword', namespaces: [{ id: 'a', script: 'crossword', class: 'RoomObject' }] });
  assert.equal(meter(s, 'doDuration').today, 128);
  assert.equal(meter(s, 'doRequests').today, 200);
  assert.match(meter(s, 'doRequests').note, /2,000 today count as 100/);
  const ns = s.namespaces[0];
  assert.equal(ns.name, 'crossword · RoomObject');
  assert.equal(ns.total.requests, 200);
  assert.equal(ns.total.wsMessages, 2000);
});

test('a field the schema lacks reads as unavailable, not zero', () => {
  const s = summarize({
    doPeriodic: ok('durableObjectsPeriodicGroups', [row('2026-12-03', {}, { sum: { activeTime: 1 } })], ['activeTime']),
  }, { now, scriptName: 'crossword' });
  assert.match(meter(s, 'rowsRead').unavailable, /No rowsRead/);
  assert.equal(meter(s, 'rowsRead').status, null);
  assert.equal(meter(s, 'doDuration').unavailable, undefined);
});

test('TURN egress counts the calendar month and projects to its end', () => {
  const s = summarize({
    turn: ok('callsTurnUsageAdaptiveGroups', [
      row('2026-12-02', { keyId: 'k1' }, { time: '2026-12-02T10:00:00Z', sum: { egressBytes: 50e9 } }),
      row('2026-11-30', { keyId: 'k1' }, { time: '2026-11-30T10:00:00Z', sum: { egressBytes: 900e9 } }),
    ], ['egressBytes']),
  }, { now, scriptName: 'crossword', turnKeys: [{ uid: 'k1', name: 'crossword' }] });
  const m = meter(s, 'turnEgress');
  assert.equal(m.today, 50e9);
  assert.equal(m.projected, 50e9 / 2.5 * 31);
  // 5% used so far, but on pace for 62%.
  assert.equal(m.status, 'warning');
  assert.equal(m.note, 'Keys: crossword');
});

test('a failed query shows its error in place of the meter', () => {
  const s = summarize({ workers: { error: 'not authorized' } }, { now, scriptName: 'crossword' });
  assert.equal(meter(s, 'workerRequests').error, 'not authorized');
  assert.equal(s.errors.workers, 'not authorized');
});

test('status thresholds', () => {
  const at = (today) => status({ today, limit: LIMITS.doRowsWrittenPerDay });
  assert.deepEqual([at(10), at(50_000), at(80_000), at(100_000)], ['good', 'warning', 'serious', 'critical']);
});

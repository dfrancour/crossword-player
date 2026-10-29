import test from 'node:test';
import assert from 'node:assert/strict';
import { limitKey } from '../worker/limit-key.mjs';

test('IPv4 addresses count on their own', () => {
  assert.equal(limitKey('203.0.113.7'), '203.0.113.7');
  assert.notEqual(limitKey('203.0.113.7'), limitKey('203.0.113.8'));
});

test('IPv6 addresses count by their /64', () => {
  const key = '2001:db8:aaaa:1::/64';
  assert.equal(limitKey('2001:db8:aaaa:1::1'), key);
  assert.equal(limitKey('2001:db8:aaaa:1:ffff:ffff:ffff:ffff'), key);
  assert.equal(limitKey('2001:0DB8:aaaa:0001:1234::9'), key);
  assert.notEqual(limitKey('2001:db8:aaaa:2::1'), key);
  assert.equal(limitKey('2001:db8::1'), '2001:db8:0:0::/64');
  assert.equal(limitKey('::1'), '0:0:0:0::/64');
});

test('anything else passes through', () => {
  assert.equal(limitKey('local'), 'local');
  assert.equal(limitKey('::ffff:203.0.113.7'), '::ffff:203.0.113.7');
});

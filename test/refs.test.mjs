import test from 'node:test';
import assert from 'node:assert/strict';
import { LETTERED, parseRefs } from '../client/refs.mjs';

// A puzzle with 1, 8 and 14 both ways and 23 across.
const WORDS = ['1 across', '8 across', '14 across', '23 across', '1 down', '8 down', '14 down'];
const find = (num, dir) => {
  const i = WORDS.indexOf(`${num} ${dir}`);
  return i < 0 ? undefined : i;
};
// A message back as one string, with each clue named in brackets.
const read = (text) => parseRefs(text, find).map((p) => (typeof p === 'string' ? p : `[${p.text}=${WORDS[p.word]}]`)).join('');

test('a clue is named by # and what it’s called', () => {
  assert.equal(read('#14A'), '[#14A=14 across]');
  assert.equal(read('#8d'), '[#8D=8 down]');
  assert.equal(read('is #14a “OLIVE”?  I think so'), 'is [#14A=14 across] “OLIVE”?  I think so');
  assert.equal(read('(#1A), #8D/#14d: #23A.'), '([#1A=1 across]), [#8D=8 down]/[#14D=14 down]: [#23A=23 across].');
  assert.equal(read('#8D,#14A’s'), '[#8D=8 down],[#14A=14 across]’s');
  assert.deepEqual(parseRefs('#14A', find), [{ word: 2, text: '#14A' }]);
  assert.deepEqual(parseRefs('no clue', find), ['no clue']);
  assert.deepEqual(parseRefs('', find), []);
});

test('anything else is only text', () => {
  for (const said of ['14A', '14 across', '8-Down', '#23D and #99A', '#14', '#A', '#14 across', '# 14A', '#14Ab', '#14Á', '#1000014A', 'x#14A', '##14A', '&#14A']) {
    assert.equal(read(said), said);
  }
});

test('in an acrostic, by its letter', () => {
  const letters = ['A', 'D', 'I', 'S', 'AB'];
  const read = (text) => parseRefs(text, (num, dir) => (dir === 'down' && letters.includes(num) ? letters.indexOf(num) : undefined), LETTERED)
    .map((p) => (typeof p === 'string' ? p : `[${p.text}]`)).join('');
  assert.equal(read('#D is METERMAIDS'), '[#D] is METERMAIDS');
  assert.equal(read('#d, then #S. And #AB?'), '[#D], then [#S]. And [#AB]?');
  assert.equal(read('#I’s last letter'), '[#I]’s last letter');
  for (const said of ['D', 'clue D', 'try D', '#Z', '#4', '#Dorothy', 'I liked a', '#14A']) assert.equal(read(said), said);
});

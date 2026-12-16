import test from 'node:test';
import assert from 'node:assert/strict';
import { parseRefs } from '../client/refs.mjs';

// A puzzle with 1, 8 and 14 both ways and 23 across.
const WORDS = ['1 across', '8 across', '14 across', '23 across', '1 down', '8 down', '14 down'];
const find = (num, dir) => {
  const i = WORDS.indexOf(`${num} ${dir}`);
  return i < 0 ? undefined : i;
};
// A message back as one string, with each clue named in brackets.
const read = (text) => parseRefs(text, find).map((p) => (typeof p === 'string' ? p : `[${p.text}=${WORDS[p.word]}]`)).join('');

test('a clue’s number and direction, however it’s typed', () => {
  for (const said of ['14A', '14a', '14-A', '14 across', '14 Across', '14-ACROSS', '14across']) {
    assert.equal(read(said), '[14A=14 across]', said);
  }
  for (const said of ['8D', '8d', '8 down', '8-Down']) assert.equal(read(said), '[8D=8 down]', said);
});

test('the rest of the message stays as it was typed', () => {
  assert.equal(read('is 14A “OLIVE”?  I think so'), 'is [14A=14 across] “OLIVE”?  I think so');
  assert.equal(read('(1A), 8D/14d: 23 across.'), '([1A=1 across]), [8D=8 down]/[14D=14 down]: [23A=23 across].');
  assert.equal(read('8D,14A'), '[8D=8 down],[14A=14 across]');
  assert.deepEqual(parseRefs('14A', find), [{ word: 2, text: '14A' }]);
  assert.deepEqual(parseRefs('no clue', find), ['no clue']);
  assert.deepEqual(parseRefs('', find), []);
});

test('a clue the puzzle doesn’t have is only text', () => {
  assert.equal(read('23D and 99A'), '23D and 99A');
});

test('words, times and prices aren’t clues', () => {
  for (const said of ['14 a day', '1 at a time', '8 days', '14 downtown', '14 acrosses', '1st', 'A14A', '1.8D', '8:14a', '3-14A', '$8A', '114A', '8-a-side', '8A-levels', '14Á', '1000014A']) {
    assert.equal(read(said), said);
  }
});

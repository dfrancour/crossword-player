// A small acrostic for the tests: "I think, therefore I am", its five answers
// starting F, A, I, T and H. THEREFORE runs over the end of a row.
import { readFileSync } from 'node:fs';
import { acrosticWords } from '../core/acrostic.mjs';

const GRID = ['I#THINK', '#THEREF', 'ORE#I#A', 'M######'];
const ANSWERS = [
  ['A', 'In favor of', 'FOR', [[6, 1], [0, 2], [1, 2]]],
  ['B', 'Chatbot’s field', 'AI', [[6, 2], [0, 0]]],
  ['C', 'Bury', 'INTER', [[4, 0], [5, 0], [2, 0], [3, 1], [4, 1]]],
  ['D', 'Those people', 'THEM', [[1, 1], [3, 0], [5, 1], [0, 3]]],
  ['E', 'Walk in the hills', 'HIKE', [[2, 1], [4, 2], [6, 0], [2, 2]]],
];

export function acrostic() {
  const solution = GRID.map((row) => [...row].map((c) => (c === '#' ? null : c)));
  return {
    format: 1, kind: 'acrostic', title: 'Test acrostic', author: 'Me', copyright: '',
    w: 7, h: 4, solution, styles: {}, preRevealed: [],
    words: acrosticWords(solution, structuredClone(ANSWERS).map(([num, clue, , cells]) => ({ num, clue, cells }))),
  };
}
// What a word says, by its squares.
export const spelled = (p, word) => word.cells.map(([x, y]) => p.solution[y][x]).join('');
export const answers = ANSWERS.map(([, , answer]) => answer);

// A full-size one, from the sample file: 187 letters, 19 clues.
export function sample() {
  const file = JSON.parse(readFileSync(new URL('acrostic-sample.ipuz', import.meta.url), 'utf8'));
  const solution = file.solution.map((row) => row.map((c) => (c === '#' ? null : c)));
  return {
    format: 1, kind: 'acrostic', title: file.title, author: file.author, copyright: '',
    explanation: `“${file['org.libipuz:quote']}” — ${file['org.libipuz:source']}`,
    w: file.dimensions.width, h: file.dimensions.height, solution, styles: {}, preRevealed: [],
    words: acrosticWords(solution, file.clues.Clues.map(({ label, clue, cells }) => ({ num: label, clue, cells }))),
  };
}

// One as long as they come, made up: 26 clues, 230 letters, and nothing that
// says anything in its answers.
const SAID = 'The river had been rising since the morning and by the time the last of the wagons reached the crossing there was nothing to be seen of the old stone bridge but a line of white water, so we sat down on the bank, lit a small fire, and waited two days for the weather to make up its mind about us.';
const CLUES = [
  'They keep the lighthouse going', 'Where a letter from home might be waiting for you (2)', 'Slowly, to a pianist', 'What’s left in the pan when all the good is gone out of it (3)',
  'Not on the level', 'Kind of road a motorist would rather not meet after dark (2)', 'Uninvited, but there', 'Small change', 'It comes before the fall', 'Like most first drafts',
  'Winter visitor from the north', 'Said twice, it’s a comfort', 'One way to cross a river (2)',
];
// said: something else for it to say. clues: fewer of them, with longer answers.
export function long(w = 19, said = SAID, clues = 26) {
  const text = said.toUpperCase().match(/[A-Z]+/g)?.join(' ') ?? '';
  const line = [...text].map((c) => (c === ' ' ? null : c)), solution = [];
  while (line.length) { const row = line.splice(0, w); while (row.length < w) row.push(null); solution.push(row); }
  const open = solution.flatMap((row, y) => row.flatMap((v, x) => (v ? [[x, y]] : [])));
  // Every 26th square, from each of the first 26 (clues), stirred.
  const cells = Array.from({ length: clues }, (_, k) => open.filter((_, i) => (i * 7 + Math.floor(i / clues)) % clues === k));
  return {
    format: 1, kind: 'acrostic', title: 'Long acrostic', author: 'Me', copyright: '',
    explanation: `“${said}” — Nobody, Nothing in Particular`, w, h: solution.length, solution, styles: {}, preRevealed: [],
    words: acrosticWords(solution, cells.map((c, k) => ({ num: String.fromCharCode(65 + k), clue: CLUES[k % CLUES.length], cells: c }))),
  };
}

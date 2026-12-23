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

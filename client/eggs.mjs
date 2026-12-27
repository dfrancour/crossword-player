// The wordmark's other words, the ones that do more than wash with a color
// (docs/wordmark.md). Each is a file of its own in eggs/, named for it, that
// loads as it's being typed. Here are only their names, and how one is played.

/** @import { Play, Scene } from './eggs/stage.mjs' */

export const WORDS = [
  'CROSSWIND', 'SCRAMBLED', 'BACKWARDS', 'NEWSPAPER', 'THEMELESS',
  'TEAMMATES', 'SPOTLIGHT', 'CLOCKWISE', 'AVALANCHE', 'COUNTDOWN',
  'CONGALINE', 'TICTACTOE', 'WHIRLPOOL', 'SHATTERED', 'BLUEPRINT',
  'HEARTBEAT', 'FIREFLIES', 'WINGDINGS', 'GRIDLINES', 'CHRISTMAS',
  'WOODBLOCK', 'AMBERGRIS', 'CROSSWORD', 'WATERFALL', 'CATAMARAN',
];

// The browser keeps what it has loaded, and asks again for what it couldn't.
/** @param {string} word @returns {Promise<[typeof import('./eggs/stage.mjs'), { play: Play, covers?: boolean }]>} */
const load = (word) => Promise.all([import('./eggs/stage.mjs'), import(`./eggs/${word.toLowerCase()}.mjs`)]);

// Someone has typed this much: what it could be is loaded, once that's one or two.
const ENOUGH = 4;
/** @param {string} typed */
export function expect(typed) {
  if (typed.length < ENOUGH) return;
  for (const word of WORDS) if (word.startsWith(typed)) load(word).catch(() => {});
}

// Plays one, until it's over or the page is left.
/** @param {string} word @param {Omit<Scene, 'stage'>} scene @param {AbortSignal} left */
export async function play(word, scene, left) {
  const [{ createStage }, { play, covers }] = await load(word);
  const stage = createStage(left);
  try {
    if (covers) stage.cover();
    await play({ ...scene, stage });
  } finally {
    stage.strike();
  }
}

// The wordmark's other words, the ones that do more than wash with a color
// (docs/wordmark.md). Each is a file of its own in eggs/, named for it, that
// loads as it's being typed. Here are only their names, clues and emblems, and
// how one is played.

/** @import { Play, Scene } from './eggs/stage.mjs' */

// In the order their clues are given: the first to anyone who clicks in, quick
// ones after it, and those that take the most last. With each clue, the word's
// emblem, in three rows of three: a color for each letter (.emblem, pages.css).
// A clue is on one line, which on a wide screen is about 26 letters.
/** @type {Record<string, [clue: string, emblem: string]>} */
export const EGGS = {
  CROSSWORD: ['Black, white and solved all over', 'y00 000 000'],
  NEWSPAPER: ['It has issues every day', 'kkk www www'],
  BACKWARDS: ['siht ekiL', '111 111 11y'],
  COUNTDOWN: ['Ten to one, December 31', 'nwn nwn 2y2'],
  SCRAMBLED: ['Like some jets and eggs', '135 2y7 406'],
  FIREFLIES: ['Bugs with blinkers?', 'nny nnn ynn'],
  TICTACTOE: ['Game you draw, then draw', '0w2 w02 2w0'],
  CLOCKWISE: ['The way most hands turn', '3y3 3yy 333'],
  TEAMMATES: ['Players on your side', '111 333 222'],
  SPOTLIGHT: ['It follows a star onstage', 'nyn nyn yyy'],
  WATERFALL: ['Drop in the river?', '4s4 4s4 sss'],
  HEARTBEAT: ['Sound beneath Poe’s floor', '1p1 111 p1p'],
  CHRISTMAS: ['The present day?', 'nyn 5r5 555'],
  BLUEPRINT: ['House plan drawn in white', 'bwb www wbw'],
  AVALANCHE: ['Slide down a mountain', 'w44 ww4 www'],
  GRIDLINES: ['Spreadsheet rules?', '012 123 234'],
  WHIRLPOOL: ['Sailor’s fear, spa’s feature', 'sss 3b4 344'],
  SHATTERED: ['Went to pieces, as glass', '00w 0wd wdd'],
  CONGALINE: ['Snake on the dance floor?', '131 ww3 131'],
  CATAMARAN: ['Two hulls, one Tamil name', 'mmm hhh mmm'],
  WINGDINGS: ['Highly symbolic font?', 'kwk wkw kwk'],
  THEMELESS: ['Like a prom with no motif', 'www www www'],
  WOODBLOCK: ['Hokusai’s wave maker?', 'ccr bcc bbc'],
  CROSSWIND: ['Blow to a plane’s side?', '33s s33 33s'],
  AMBERGRIS: ['Whale of a beach find?', 'ooo oao ooo'],
};
export const WORDS = Object.keys(EGGS);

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

# The wordmark's words

The wordmark on the home page can be typed over, like a word on the board. Any nine-letter word washes it with a player's color. A few do something of their own to the whole page. They're the site's easter eggs: what the page lets on about them is in `docs/visual-system.md`.

## The parts

| Where | What |
|---|---|
| `client/wordmark.mjs` | The wordmark as something to type in: the keys, the tile, a phone's keyboard, the words found |
| `client/eggs.mjs` | The words that do more, in the order their clues are given, each with its clue and its emblem's colors; and how one is loaded and played |
| `client/eggs/<word>.mjs` | One word, all of it. Some have a stylesheet beside them, `<word>.css` |
| `client/eggs/stage.mjs` | What a word plays on |

The rest of `client/eggs/` is for words that have something in common, and never has nine letters in its name:

| Where | What |
|---|---|
| `motion.mjs` | Chance, curves and springs |
| `page.mjs` | What's on the page and where: its pieces, its letters, its colors, the lines it's laid out on; and a word's own stylesheet |
| `look.mjs`, `look.css` | The page in another style, printed on and off (NEWSPAPER, BLUEPRINT) |
| `fold.mjs` | The wordmark folded into three by three (TICTACTOE, CROSSWORD) |
| `webgl.mjs` | Shaders (WOODBLOCK, AMBERGRIS, WATERFALL, CATAMARAN) |

A page loads only the first two. A word loads once four of its letters are typed, so it's there by the ninth, and nobody loads one they haven't begun to type. No word knows of another.

## The stage

A word is a function, given the scene: the wordmark (`mark`, its `squares` and the `letters` in them), the `page`, whether the reader wants things `calm`, and the `stage`. It's over when it returns.

```js
export const covers = true; // nothing on the page can be pressed till it's over

/** @type {import('./stage.mjs').Play} */
export async function play({ stage, calm }) {
  const dark = document.createElement('div');
  …
  stage.add(dark);
  stage.follow((x, y) => { … });
  await stage.wait(4500);
}
```

**A word never clears up after itself.** Whatever it does to the page, it does through the stage, which puts it all back, the last thing first, when the word is over. So it does too if the word fails, or if the page is left halfway, as in a voice call, when the next page is put up in the same document (`client/visit.mjs`). Then a wait or a drawing under way ends where it is.

| | |
|---|---|
| `add(els, on)` | Puts elements on the page, or in part of it |
| `dress(els, style)` | Sets styles |
| `clip()` | No scrolling to what's put past the screen's edges |
| `undo(fn)` | For anything else that has to be put back |
| `wait(ms)`, `run(ms, frame)`, `frames(frame)` | Time: a pause, a drawing this long, a drawing till it's over |
| `canvas(how)` | One the size of the screen, with a limit on its pixels |
| `follow(at)` | The pointer, or a finger |
| `linger(…)` | For as long as someone's still looking about |
| `still(els)` | For `calm`: one picture that comes, stays and goes |
| `signal` | For listeners of its own |

What a word sets directly, without the stage, stays on the page. The letters are the exception: PALAVERED is typed over them whatever they say.

## A new word

1. Write `client/eggs/<word>.mjs`, with a comment at its head that says what it does. Nine letters.
2. Add it to `EGGS` in `client/eggs.mjs`, where its clue should come, with the clue and an emblem. `test/wordmark.test.mjs` fails until the list and the files agree.
   - **The clue** has no crossings to help, only nine letters, so check what else fits, and try it on someone who doesn't know the answer. Its style is Crossbot's (`house-style.md` and `clues.md` in that repository's crossword-constructor skill). It's on one line: about 26 letters.
   - **The emblem** is a letter for each square's color, in three rows. It's a picture of what the word does, as far as nine squares go.
3. Do something for `calm` too, without anything moving.
4. Run `npm run eggs HEAD <WORD>`: it pictures it from beginning to end on a wide screen, on a phone and calm, and says if it leaves anything behind.

It needs no test of its own unless it could get in the way of the page. `npm run eggs` isn't part of `npm test` or CI, so a word adds nothing to either.

Its types are checked (`npm run check`). The biggest ones, and `webgl.mjs`, are from before that and are marked `@ts-nocheck`; take the mark off one when you next work on it.

## Changing one

`npm run eggs` plays every word as it is now and as it was in the last commit, side by side: on a clock that moves only when it's told to, with the same luck and the same hand. It says which look different, last a different time or leave something behind, at the end or when the page is left halfway, and saves both pictures from the first moment they part. It takes about a minute and a half; name words to look at only those.

It's for changes that aren't meant to show, to the stage or to what the words share. For ones that are, it shows that nothing else did.

## How they're served

The words aren't in the pages' import map (`docs/versioned-files.md`), as that's in the source of every page and would list them all. So browsers check them before each use.

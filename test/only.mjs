// One test of a browser file by itself:
//
//   ONLY='too big for a phone' node --test test/board.browser.mjs
//
// Node's own --test-name-pattern can't: these are tests within a test, and it
// passes over the outer one, and so the file, saying that it passed. A file
// none of whose tests ran fails here instead, whatever they were picked by.
const { ONLY } = process.env;
let ran = 0;

// t: the outer test, before it has any in it.
export function only(t) {
  t.beforeEach(() => { ran++; });
  if (!ONLY) return;
  const test = t.test.bind(t);
  t.test = (name, fn) => (name.includes(ONLY) ? test(name, fn) : Promise.resolve());
}

// Not for speed.mjs, which isn't a test.
if (process.env.NODE_TEST_CONTEXT) {
  process.on('exit', () => {
    if (ran || process.exitCode) return;
    console.error("No test in this file ran. For one by itself: ONLY='words from its name' node --test test/….browser.mjs");
    process.exitCode = 1;
  });
}

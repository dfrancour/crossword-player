// What a word plays on. It puts things up over the page, changes how parts of
// the page look, listens and draws, all through this, and never clears up after
// itself: once the word is over the stage puts everything back as it was. So it
// does too if a word fails, or if the page is left while one is playing, as in a
// voice call (client/visit.mjs), when a wait or a drawing under way ends there.

/**
 * What a word is given (docs/wordmark.md).
 * @typedef {object} Scene
 * @property {Stage} stage
 * @property {HTMLElement} mark       the wordmark
 * @property {HTMLElement[]} squares  its nine, in order
 * @property {HTMLElement[]} letters  what's in each
 * @property {HTMLElement} page       all of the home page
 * @property {string} word            what it says when nobody has typed in it
 * @property {boolean} calm           they'd rather nothing moved: a word still does something, but in place
 *
 * A word: it does its thing to the page, and is over when it returns. If its
 * module also exports `covers`, true, nothing on the page can be pressed till then.
 * @typedef {(scene: Scene) => Promise<void>} Play
 *
 * @typedef {ReturnType<typeof createStage>} Stage
 */

/** @param {AbortSignal} left  the page has been left */
export function createStage(left) {
  const over = new AbortController(), { signal } = over;
  /** @type {(() => void)[]} */
  const undos = [];
  /** @type {(fn: () => void) => void} */
  const undo = (fn) => { undos.push(fn); };

  // Puts these on the page, or in some part of it, and gives back the first.
  /** @template {Element} E @param {E | E[]} els @param {Element} [on] @returns {E} */
  function add(els, on = document.body) {
    const all = [els].flat();
    signal.throwIfAborted();
    on.append(...all);
    undo(() => all.forEach((el) => el.remove()));
    return /** @type {E} */ (all[0]);
  }

  // How something on the page looks, for as long as this goes on.
  /** @param {HTMLElement | HTMLElement[]} els @param {Partial<CSSStyleDeclaration>} style */
  function dress(els, style) {
    signal.throwIfAborted();
    const all = [els].flat();
    for (const el of all) Object.assign(el.style, style);
    undo(() => { for (const el of all) for (const name of Object.keys(style)) Object.assign(el.style, { [name]: '' }); });
  }

  // No scrolling to what this puts past the screen's edges; or to its sides only.
  const clip = (/** @type {'overflow' | 'overflowX'} */ which = 'overflow') => dress(document.documentElement, { [which]: 'clip' });

  /** @param {number} ms @returns {Promise<void>} */
  const wait = (ms) => new Promise((resolve, reject) => {
    if (signal.aborted) return reject(signal.reason);
    const stop = () => { clearTimeout(timer); reject(signal.reason); };
    const timer = setTimeout(() => { signal.removeEventListener('abort', stop); resolve(); }, ms);
    signal.addEventListener('abort', stop, { once: true });
  });

  // Every frame until it's over, or until `frame` says false.
  /** @param {(now: number) => boolean | void} frame */
  function frames(frame) {
    const step = (/** @type {number} */ now) => { if (!signal.aborted && frame(now) !== false) requestAnimationFrame(step); };
    requestAnimationFrame(step);
  }

  // A frame at a time for this long: `frame` is given how far in it is, up to the
  // end, and the time.
  /** @param {number} ms @param {(t: number, now: number) => void} frame @returns {Promise<void>} */
  const run = (ms, frame) => new Promise((resolve, reject) => {
    if (signal.aborted) return reject(signal.reason);
    const start = performance.now();
    signal.addEventListener('abort', () => reject(signal.reason), { once: true });
    frames((now) => {
      const t = Math.min(ms, Math.max(0, now - start));
      try { frame(t, now); } catch (e) { reject(e); return false; }
      if (t < ms) return true;
      resolve();
      return false;
    });
  });

  // For reduced motion: one picture that comes, stays a while and goes.
  /** @param {HTMLElement | HTMLElement[]} els @param {{ fade?: number, stay?: number, leaving?: () => void }} [how] */
  async function still(els, { fade = 800, stay = 4000, leaving } = {}) {
    const all = [els].flat();
    const to = (/** @type {number} */ on) => Promise.all(all.map((el) => el.animate([{ opacity: 1 - on }, { opacity: on }], { duration: fade, fill: 'both' }).finished.catch(() => {})));
    await to(1);
    await wait(stay);
    leaving?.();
    await to(0);
  }

  // Where the pointer goes, or a finger.
  /** @param {(x: number, y: number) => void} at */
  function follow(at) {
    /** @param {Event} e */
    const heard = (e) => {
      const p = /** @type {TouchEvent} */ (e).touches?.[0] ?? /** @type {PointerEvent} */ (e);
      at(p.clientX, p.clientY);
    };
    for (const name of ['pointermove', 'pointerdown', 'touchmove']) addEventListener(name, heard, { passive: true, signal });
  }

  // For as long as someone's still looking about: until nothing has moved for a
  // while, but no less than the one and no more than the other. Or until Escape,
  // or whatever they were looking for.
  /** @param {number} least @param {number} idle @param {number} most @param {() => boolean} until */
  async function linger(least, idle, most, until) {
    const start = performance.now();
    let last = start, gone = false;
    addEventListener('keydown', (e) => { gone ||= e.key === 'Escape'; }, { signal });
    follow(() => { last = performance.now(); });
    for (;;) {
      await wait(100);
      const now = performance.now();
      if (gone || until() || now - start >= most || (now - start >= least && now - last >= idle)) return;
    }
  }

  // A canvas over the screen, or with a z of -1 under the page's words and
  // pictures, for add() once there's something on it. As fine as the screen is,
  // but no finer than `finest`, nor with more than `most` pixels.
  function canvas({ z = 61, finest = 2, most = Infinity } = {}) {
    const W = document.documentElement.clientWidth, H = innerHeight;
    const dpr = Math.min(finest, devicePixelRatio || 1, Math.sqrt(most / (W * H)));
    const el = Object.assign(document.createElement('canvas'), { width: Math.round(W * dpr), height: Math.round(H * dpr) });
    Object.assign(el.style, { position: 'fixed', left: '0', top: '0', width: `${W}px`, height: `${H}px`, zIndex: String(z), pointerEvents: 'none' });
    return { canvas: el, W, H, dpr };
  }

  // Over the page, so that nothing on it can be pressed, but under a call's bar
  // (player.css), which goes on working.
  function cover() {
    const el = add(document.createElement('div'));
    Object.assign(el.style, { position: 'fixed', inset: '0', zIndex: '39', touchAction: 'none' });
    el.addEventListener('mousedown', (e) => e.preventDefault()); // the keys stay where they are
  }

  // Everything put back, the last first.
  function strike() {
    if (signal.aborted) return;
    over.abort();
    left.removeEventListener('abort', strike);
    while (undos.length) try { undos.pop()?.(); } catch (e) { console.error(e); }
  }
  left.addEventListener('abort', strike);
  if (left.aborted) strike();

  return { signal, add, dress, undo, clip, wait, frames, run, canvas, still, follow, linger, cover, strike };
}

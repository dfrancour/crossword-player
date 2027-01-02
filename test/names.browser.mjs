// Names in a real browser: written in squares, the same way wherever they're
// asked for, and filling in the lobby as their players are ready. Run with
// board.browser.mjs by `npm run test:board`, which needs a browser.
import test from 'node:test';
import assert from 'node:assert/strict';
import { boards, dealt, open, phase, square } from './boards.mjs';
import { createRoom } from './wrangler.mjs';

test('names in a browser', { timeout: 120_000 }, async (t) => {
  const { w, b, pair } = await boards(t);

  // What the squares spell, _ for an empty one, the yellow one in brackets.
  const spelled = (page) => page.evaluate(() => {
    const squares = [...document.querySelectorAll('.plate .name-sq')].map((el) => {
      const r = el.getBoundingClientRect();
      const ch = el.matches('.next') ? '_' : el.matches('.k') ? ' ' : el.lastChild.textContent;
      return { ch: el.matches('.cur') ? `[${ch}]` : ch, x: r.left, y: Math.round(r.top / 8) };
    });
    return squares.sort((a, b) => a.y - b.y || a.x - b.x).map((q) => q.ch).join('');
  });
  // The browser says a moment later that its cursor has moved, and the letters
  // cross on their way to their squares: read once they're there.
  const flying = (page) => page.evaluate(() => document.querySelector('.plate')?.getAnimations({ subtree: true })
    .some((a) => a.playState === 'running' && a.effect.getComputedTiming().endTime !== Infinity));
  const spells = async (page, want) => {
    let got = '';
    for (let i = 0; i < 400 && got !== want; i++) {
      if (i) await page.waitForTimeout(25);
      if (!(await flying(page))) got = await spelled(page);
    }
    assert.equal(got, want);
  };
  const gone = (page) => page.locator('.plate').waitFor({ state: 'detached' });
  const lobbyNames = (page) => page.locator('#seats li').allTextContents();

  await t.test('a name is written in squares, and joins the room', async () => {
    const { roomId } = await (await createRoom(w.base, open(5))).json();
    const page = await (await b.newContext({ reducedMotion: 'reduce', viewport: { width: 320, height: 568 }, hasTouch: true, isMobile: true })).newPage();
    await page.goto(`${w.base}/r/${roomId}`);
    await page.locator('.plate').waitFor();
    await spells(page, '[_]');
    assert.equal(await page.evaluate(() => document.activeElement.id), 'plate-text');
    // In the middle of the page, with nothing written yet.
    const at = await page.locator('.plate .name-sq').first().boundingBox();
    assert.ok(Math.abs(at.x + at.width / 2 - 160) < 2, `the first square is at ${at.x}`);
    const hidden = await page.evaluate(() => ['.board-wrap', '.cluebar', '.clues', '#lobby', '.tools'].every((q) => !document.querySelector(q).checkVisibility({ visibilityProperty: true })));
    assert.ok(hidden, 'something of the room shows');

    // Nothing, or nothing it can use, goes nowhere.
    await page.click('#name-ok');
    await page.keyboard.insertText('🎉');
    assert.equal(await page.inputValue('#plate-text'), '');
    await page.keyboard.press('Enter');
    assert.equal(await page.evaluate(() => document.body.dataset.phase), 'connecting');

    // The yellow square is written over, and moves on.
    await page.keyboard.type('Derfk');
    await spells(page, 'DERFK[_]');
    await page.keyboard.press('ArrowLeft');
    await page.keyboard.press('ArrowLeft');
    await spells(page, 'DER[F]K_');
    await page.keyboard.insertText('🎉');
    assert.equal(await page.inputValue('#plate-text'), 'Derfk', 'a letter went for what a name can’t have');
    await page.keyboard.type('e');
    await spells(page, 'DERE[K]_');
    // Emptied, it stays, until it's filled or left.
    await page.keyboard.press('Backspace');
    await spells(page, 'DERE[_]');
    await page.keyboard.press('Backspace');
    await spells(page, 'DER[_]');
    await page.keyboard.type('ek Fr');
    await spells(page, 'DEREK FR[_]');
    await page.keyboard.press('Home');
    await page.keyboard.press('ArrowRight');
    await page.keyboard.press('Backspace');
    await spells(page, 'D[_]REK FR_');
    await page.keyboard.press('ArrowRight');
    await spells(page, 'D[R]EK FR_');
    // A press goes to the square under it.
    const k = await page.locator('.plate .name-sq', { hasText: 'K' }).boundingBox();
    await page.touchscreen.tap(k.x + k.width * 0.9, k.y + 5);
    await spells(page, 'DRE[K] FR_');
    // All of it picked: the first is where a letter goes.
    await page.keyboard.press('Control+a');
    await spells(page, '[D]REK FR_');
    // As long as a name gets: no empty square is left, and all of it's on screen.
    await page.keyboard.insertText('Bartholomew Featherstonehaugh');
    await spells(page, 'BARTHOLOMEW FEATHERSTON[E]');
    assert.ok(await page.evaluate(() => [...document.querySelectorAll('.plate .name-sq')].every((el) => {
      const r = el.getBoundingClientRect();
      return r.left >= 0 && r.right <= innerWidth && r.width >= 20;
    })));
    await page.keyboard.press('Control+a');
    await page.keyboard.type('Ana’s');
    await page.keyboard.press('Enter');
    await phase(page, 'lobby');
    await gone(page);
    assert.deepEqual(await lobbyNames(page), ["Ana's (you)"]);
    assert.equal(await page.evaluate(() => JSON.parse(localStorage.getItem('xw.name'))), "Ana's");
  });

  await t.test('someone new sees who’s there as they write their name', async () => {
    const { roomId } = await (await createRoom(w.base, open(5))).json();
    const enter = async (name) => {
      const page = await (await b.newContext({ reducedMotion: 'reduce', viewport: { width: 390, height: 780 } })).newPage();
      if (name) await page.addInitScript((n) => localStorage.setItem('xw.name', JSON.stringify(n)), name);
      await page.goto(`${w.base}/r/${roomId}`);
      await (name ? phase(page, 'lobby') : page.locator('.plate').waitFor());
      return page;
    };
    // Their names, whether they're blank, and the color this player writes in.
    const sees = (page) => page.evaluate(() => {
      const squares = [...document.querySelectorAll('#stage .name-sq:not(.open)')];
      const under = document.querySelector('#name-ok').getBoundingClientRect().bottom;
      return {
        names: squares.map((el) => el.lastChild.textContent).join(''),
        blank: squares.every((el) => el.matches('.blank-c.blank-d')),
        apart: squares.every((el) => el.getBoundingClientRect().top >= under && el.getBoundingClientRect().bottom <= innerHeight),
        rest: ['.board-wrap', '.cluebar', '.clues', '.lobby-actions', '.tools', '.my-name'].filter((q) => document.querySelector(q)?.checkVisibility({ visibilityProperty: true })),
        color: getComputedStyle(document.body).getPropertyValue('--me'),
      };
    });
    const sam = await enter('Sam'), waiting = await enter();
    const { color, ...rest } = await sees(waiting);
    assert.deepEqual(rest, { names: 'SAM', blank: true, apart: true, rest: [] });
    await sam.waitForTimeout(450); // a button that has just changed isn't pressed
    await sam.click('#start');
    await phase(sam, 'playing');
    assert.equal((await sees(await enter())).blank, false, 'they’re solving');

    await waiting.keyboard.type('Dana');
    await waiting.keyboard.press('Enter');
    await phase(waiting, 'playing');
    await gone(waiting);
    assert.equal(await waiting.isVisible('#lobby'), false);
    assert.ok(color);
    assert.equal(await waiting.evaluate(() => getComputedStyle(document.body).getPropertyValue('--me')), color, 'their color changed as they came in');
  });

  await t.test('a room whose socket is blocked says so, and lets them in once it isn’t', async () => {
    const { roomId } = await (await createRoom(w.base, open(5))).json();
    const page = await (await b.newContext({ reducedMotion: 'reduce', viewport: { width: 390, height: 780 } })).newPage();
    await page.addInitScript(() => {
      window.blocked = true;
      const Real = WebSocket;
      window.WebSocket = class extends EventTarget {
        static OPEN = 1;
        readyState = 0;
        constructor(url) {
          super();
          if (!window.blocked) return new Real(url);
          setTimeout(() => this.onclose({ code: 1006 }), 20);
        }
        close() {}
      };
    });
    const logged = [];
    page.on('request', (r) => { if (r.url().endsWith('/api/log')) logged.push(r.postDataJSON()); });
    await page.goto(`${w.base}/r/${roomId}`);
    await page.locator('.plate').waitFor();
    await page.keyboard.type('Ana');
    await page.click('#name-ok');
    assert.deepEqual(await page.evaluate(() => { const ok = document.querySelector('#name-ok'); return [ok.textContent, ok.disabled]; }), ['Joining…', true]);
    await page.locator('#trouble-more', { hasText: 'This network may be blocking live connections.' }).waitFor();
    assert.equal(await page.isVisible('#notice'), false, 'it’s still said to be connecting');
    // With nothing getting through, it's not the socket. One report is enough.
    const summary = /\/summary$/;
    await page.route(summary, (r) => r.abort());
    await page.click('#trouble-again');
    // It fails at once, but the press is seen to have done something.
    await page.waitForTimeout(1000);
    assert.equal(await page.textContent('#trouble-again'), 'Trying…');
    await page.locator('#trouble-more', { hasText: 'Check your connection.' }).waitFor();
    await page.locator('#trouble-again:focus', { hasText: 'Try again' }).waitFor();
    assert.deepEqual(logged.map((r) => [r.message, r.phase, r.size]), [['Socket blocked, HTTP fine (1006)', 'connecting', await page.evaluate(() => `${innerWidth}x${innerHeight}`)]]);
    await page.evaluate(() => { window.blocked = false; });
    await page.click('#trouble-again');
    await phase(page, 'lobby');
    await gone(page);
    assert.deepEqual(await page.evaluate(() => ['trouble-modal', 'scrim', 'notice'].map((id) => document.getElementById(id).hidden)), [true, true, true]);
    assert.deepEqual(await lobbyNames(page), ['Ana (you)']);
  });

  await t.test('a room that doesn’t load says so, and does when it’s tried again', async () => {
    const { roomId } = await (await createRoom(w.base, open(5))).json();
    const page = await (await b.newContext({ reducedMotion: 'reduce', viewport: { width: 390, height: 780 } })).newPage();
    await page.addInitScript(() => localStorage.setItem('xw.name', '"Ana"'));
    const logged = [];
    page.on('request', (r) => { if (r.url().endsWith('/api/log')) logged.push(r.postDataJSON().message); });
    const wrong = 'Something went wrong loading this puzzle.', far = 'Can’t reach Palavered. Check your connection.';
    const room = /\/api\/room\/[\w-]+$/, clues = /\/clues\.mjs/;
    const go = () => page.goto(`${w.base}/r/${roomId}`);
    for (const [at, how, says, start] of [
      [clues, (r) => r.abort(), wrong, go],
      // Another version's, without what's imported from it.
      [clues, (r) => r.fulfill({ contentType: 'text/javascript', body: 'export {};' }), wrong],
      [room, (r) => r.fulfill({ status: 500, body: 'no' }), wrong],
      [room, (r) => r.abort(), far],
    ]) {
      await page.route(at, how);
      await (start ? start() : page.reload());
      await page.locator('#error-text', { hasText: says }).waitFor();
      await page.locator('#error-again:focus').waitFor();
      await page.unroute(at);
      await page.click('#error-again');
      await phase(page, 'lobby');
      assert.equal(await page.isVisible('#error-modal'), false);
    }
    assert.equal(logged.filter((m) => m === 'The page’s script didn’t load').length, 2);
  });

  await t.test('the invite is shared on a phone, and copied anywhere else', async () => {
    const { roomId } = await (await createRoom(w.base, open(5))).json();
    // Whether or not this browser can share, one that can or can't.
    const enter = async (how, share) => {
      const page = await (await b.newContext({ viewport: { width: 390, height: 780 }, ...how })).newPage();
      await page.addInitScript((can) => {
        localStorage.setItem('xw.name', '"Fox"');
        window.sent = [];
        window.fails = '';
        delete Navigator.prototype.share;
        if (can) {
          navigator.share = async (what) => {
            window.sent.push({ shared: what });
            if (window.fails) throw new DOMException('', window.fails);
          };
        }
        Object.defineProperty(navigator, 'clipboard', { value: { writeText: async (what) => { window.sent.push({ copied: what }); } } });
      }, share);
      await page.goto(`${w.base}/r/${roomId}`);
      await phase(page, 'lobby');
      return page;
    };
    const url = `${w.base}/r/${roomId}`;
    const labels = (page) => page.evaluate(() => [
      document.getElementById('lobby-invite').textContent, document.getElementById('menu-invite').textContent, document.getElementById('invite-btn').ariaLabel,
    ]);
    const press = async (page, fails = '') => {
      await page.evaluate((f) => { window.sent = []; window.fails = f; }, fails);
      await page.click('#lobby-invite');
      await page.waitForTimeout(50);
      return page.evaluate(() => window.sent);
    };
    const touch = { hasTouch: true, isMobile: true };

    const phone = await enter(touch, true);
    assert.deepEqual(await labels(phone), ['Share', 'Share invite link', 'Share invite link']);
    assert.deepEqual(await press(phone), [{ shared: { url } }]);
    assert.deepEqual(await press(phone, 'AbortError'), [{ shared: { url } }], 'copied after the sheet was closed');
    assert.deepEqual(await press(phone, 'NotAllowedError'), [{ shared: { url } }, { copied: url }]);

    for (const page of [await enter(touch, false), await enter({}, true)]) {
      assert.deepEqual(await labels(page), ['Copy link', 'Copy invite link', 'Copy invite link']);
      assert.deepEqual(await press(page), [{ copied: url }]);
    }
  });

  await t.test('names fill as their players are ready, then the button starts it', async () => {
    const { roomId } = await (await createRoom(w.base, open(5))).json();
    const pages = [];
    const enter = async (name) => {
      const page = await (await b.newContext({ viewport: { width: 390, height: 780 } })).newPage();
      await page.addInitScript((n) => localStorage.setItem('xw.name', JSON.stringify(n)), name);
      await page.goto(`${w.base}/r/${roomId}`);
      await phase(page, 'lobby');
      pages.push(page);
      return page;
    };
    const says = (page, text) => page.locator('#seat-count', { hasText: text }).waitFor();
    const press = async (page, id, label) => {
      const button = page.locator(id, { hasText: label });
      await button.waitFor();
      await page.waitForTimeout(450); // a button that has just changed isn't pressed
      const y = (await button.boundingBox()).y;
      await button.click();
      return y;
    };
    // How many squares of each name are blank, by its first letter.
    const blank = (page) => page.evaluate(() => {
      const out = {};
      for (const t of document.querySelectorAll('.stage .name-sq[data-i="0"]')) {
        const all = [...document.querySelectorAll(`.stage .name-sq[data-peer="${t.dataset.peer}"]`)];
        out[t.lastChild.textContent] = all.filter((s) => s.matches('.blank-c.blank-d')).length;
      }
      return out;
    });
    const fox = await enter('Fox');
    await says(fox, '1 of 8');
    assert.equal(await fox.locator('#start').textContent(), 'Start puzzle');
    assert.deepEqual(await blank(fox), { F: 0 });
    const jay = await enter('Jay');
    await says(fox, '0 of 2 ready');
    assert.deepEqual(await blank(fox), { F: 3, J: 3 });
    const at = await press(fox, '#start', 'I’m ready');
    await says(jay, '1 of 2 ready');
    assert.deepEqual(await blank(jay), { F: 0, J: 3 });
    await says(fox, '1 of 2 ready');
    assert.equal(await fox.locator('#start').textContent(), 'Ready');
    assert.equal((await fox.locator('#start').boundingBox()).y, at, 'the button moved');
    await fox.waitForTimeout(450);
    await fox.locator('#start').press('Enter'); // does nothing
    await says(jay, '1 of 2 ready');
    await press(jay, '#start', 'I’m ready');
    await says(fox, '2 of 2 ready');
    await fox.waitForTimeout(3500);
    await says(fox, '2 of 2 ready'); // still waiting for someone
    await press(fox, '#start', 'Start puzzle');
    await says(jay, 'Starting in');
    await press(jay, '#start', 'Wait');
    await says(fox, '2 of 2 ready');
    await press(jay, '#start', 'Start puzzle');
    await says(fox, 'Starting in 3');
    await says(fox, 'Starting in 1');
    for (const page of pages) await phase(page, 'playing');
  });

  await t.test('a name changes the same way in the lobby and during play', async () => {
    const [me, pal] = await pair(5, { viewport: { width: 1280, height: 800 }, reducedMotion: 'no-preference' }, async (page) => {
      await page.waitForFunction(() => document.querySelectorAll('#seats li').length === 2);
      await page.click('.my-name');
      await spells(page, 'ME[_]');
      await page.keyboard.type('Robin');
      await page.keyboard.press('Escape');
      await gone(page);
      assert.deepEqual((await lobbyNames(page)).sort(), ['Me (you)', 'Pal']);
      await page.click('.my-name');
      await page.keyboard.press('Home');
      await page.keyboard.type('Rob');
      await page.click('#name-ok');
      await gone(page);
      // Its letters are back in the crossword, in sight.
      assert.equal(await page.evaluate(() => [...document.querySelectorAll('.stage .name-sq')].filter((el) => el.checkVisibility({ visibilityProperty: true })).length), 6);
    });
    await pal.waitForFunction(() => document.querySelector('#players').textContent.includes('R'));
    await dealt(me);
    await me.click('#players [data-rename]');
    await spells(me, 'ROB[_]');
    await me.keyboard.press('Control+a');
    await me.keyboard.type('AB');
    await me.keyboard.press('Tab');
    await me.keyboard.press('Tab');
    await me.keyboard.press('Tab');
    assert.equal(await me.evaluate(() => document.activeElement.id), 'plate-text', 'Tab left the squares');
    await me.keyboard.press('Enter');
    await gone(me);
    assert.equal(await me.evaluate(() => [...document.querySelectorAll('.cell .v')].map((v) => v.textContent).join('')), '', 'the grid took the name');
    await me.keyboard.type('A');
    assert.equal(await square(me, 0, 0).locator('.v').textContent(), 'A');
    await pal.waitForFunction(() => document.querySelector('#who').textContent.includes('AB'));
  });
});

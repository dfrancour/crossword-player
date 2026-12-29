// Players' WebSockets, for the end-to-end tests: into a room, or a voice call.

let players = 0;
export function connect(base, room, name, player = `player${++players}xyz`, session = null, at = '/ws?') {
  const qs = new URLSearchParams({ ...(room && { room }), player, name, ...(session && { session }) });
  const ws = new WebSocket(`${base.replace('http', 'ws')}${at}${qs}`, {
    headers: { Origin: base },
  });
  const inbox = [];
  const waiters = [];
  ws.addEventListener('message', (e) => {
    let m;
    try { m = JSON.parse(e.data); } catch { m = e.data; }
    inbox.push(m);
    for (const w of [...waiters]) w();
  });
  const opened = new Promise((resolve, reject) => {
    ws.addEventListener('open', resolve, { once: true });
    ws.addEventListener('error', reject, { once: true });
  });
  const closed = new Promise((r) => ws.addEventListener('close', (e) => r(e.code), { once: true }));
  const until = (pred) => new Promise((resolve) => {
    const check = () => {
      const m = inbox.find(pred);
      if (!m) return;
      waiters.splice(waiters.indexOf(check), 1);
      resolve(m);
    };
    waiters.push(check);
    check();
  });
  return { ws, inbox, opened, closed, until, send: (m) => ws.send(JSON.stringify(m)) };
}

// In the voice call a room authorized, as client/call.mjs joins it.
export const dial = (base, call, name, player, auth) => connect(base, null, name, player, null,
  `/call?call=${call}&room=${auth.room}&capability=${auth.capability}&`);

// Asks whoever is starting a puzzle where sockets are blocked (socket.mjs) if
// they'll play it alone. A dialog of its own, as the pages that puzzles are
// started from have no others.

import { report } from './report.mjs';

/** @returns {Promise<boolean>} */
export function askAlone() {
  // How often this happens, and to which browsers, is in the logs.
  report(() => ({ message: 'Socket blocked, HTTP fine (Play)', stack: '' }));
  const dialog = document.createElement('dialog');
  dialog.className = 'modal';
  dialog.setAttribute('aria-labelledby', 'alone-text');
  dialog.setAttribute('aria-describedby', 'alone-more');
  dialog.innerHTML = `<h2 id="alone-text">WebSocket connection failed. Play alone?</h2>
<p id="alone-more">Friends can’t join without one. Your browser or network may be blocking it.</p>
<form class="actions" method="dialog"><button class="btn">Cancel</button><button class="btn primary" value="alone">Play alone</button></form>`;
  document.body.append(dialog);
  dialog.showModal();
  return new Promise((done) => {
    dialog.addEventListener('close', () => {
      dialog.remove();
      done(dialog.returnValue === 'alone');
    });
  });
}

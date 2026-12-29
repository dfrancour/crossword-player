// fx-paint.mjs, off the page's own thread. The first message brings the board's
// canvas. page brings one over the whole page, and what's over is for that.
import { createPainter } from './fx-paint.mjs';

const painterOn = (canvas) => createPainter(canvas, (w, h) => new OffscreenCanvas(w, h), (f) => requestAnimationFrame(f));
let painter = null, over = null;
onmessage = ({ data }) => {
  if (data.page) over = painterOn(data.page);
  else if (data.over) over?.take(data.over);
  else if (painter) painter.take(data);
  else painter = painterOn(data.canvas);
};
// The page's typeface, which a worker has to load for itself, and before
// anything is drawn: a size first drawn without it stays without it. Then it's
// up, and the page can hand the canvas over.
const font = new FontFace('Schibsted Grotesk', 'url(/static/schibsted-grotesk.woff2)', { weight: '400 900' });
self.fonts.add(font);
const up = () => postMessage('up');
font.load().then(up, up);

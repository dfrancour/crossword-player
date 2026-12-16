// fx-paint.mjs, off the page's own thread. The first message brings the canvas.
import { createPainter } from './fx-paint.mjs';

let painter = null;
onmessage = (e) => {
  if (painter) return painter.take(e.data);
  painter = createPainter(e.data.canvas, (w, h) => new OffscreenCanvas(w, h), (f) => requestAnimationFrame(f));
};
// The page's typeface, which a worker has to load for itself, and before
// anything is drawn: a size first drawn without it stays without it. Then it's
// up, and the page can hand the canvas over.
const font = new FontFace('Schibsted Grotesk', 'url(/static/schibsted-grotesk.woff2)', { weight: '400 900' });
self.fonts.add(font);
const up = () => postMessage('up');
font.load().then(up, up);

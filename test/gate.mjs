// What's between a page and wrangler.mjs's server in a test that cuts the page
// off: a browser set offline by Playwright can still have sockets, in WebKit.
import net from 'node:net';

export async function gate(to) {
  const { hostname, port } = new URL(to);
  const open = new Set();
  let shut = false;
  const srv = net.createServer((near) => {
    if (shut) return near.destroy();
    const far = net.connect(Number(port), hostname);
    for (const [s, other] of [[near, far], [far, near]]) {
      open.add(s);
      s.on('error', () => {});
      s.on('close', () => { open.delete(s); other.destroy(); });
      s.pipe(other);
    }
  });
  await new Promise((r) => srv.listen(0, '127.0.0.1', r));
  const shutNow = (yes) => { shut = yes; if (yes) for (const s of open) s.destroy(); };
  return {
    base: `http://127.0.0.1:${srv.address().port}`,
    // Cuts a browser context off, which its pages hear of, or lets it back.
    async offline(context, yes) {
      if (!yes) shutNow(false); // before its pages hear, and try at once
      await context.setOffline(yes);
      if (yes) shutNow(true);
    },
    close: () => new Promise((r) => { srv.close(r); shutNow(true); }),
  };
}

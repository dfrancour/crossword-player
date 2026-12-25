// A body as text, or null if it's more than max bytes. It's read a piece at a
// time and left where it goes over: a sender needn't say how long it is, and
// can say less than it sends.
/**
 * @param {Request | Response} from
 * @param {number} max
 * @returns {Promise<string | null>}
 */
export async function readText(from, max) {
  const all = await readBytes(from, max);
  return all && new TextDecoder().decode(all);
}

// The same, as it came.
/**
 * @param {Request | Response} from
 * @param {number} max
 * @returns {Promise<Uint8Array | null>}
 */
export async function readBytes(from, max) {
  if (Number(from.headers.get('Content-Length')) > max) return null;
  if (!from.body) return new Uint8Array();
  const reader = /** @type {ReadableStream<Uint8Array>} */ (from.body).getReader();
  const chunks = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > max) {
      await reader.cancel();
      return null;
    }
    chunks.push(value);
  }
  const all = new Uint8Array(size);
  let at = 0;
  for (const c of chunks) { all.set(c, at); at += c.byteLength; }
  return all;
}

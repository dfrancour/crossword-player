// What the per-address limits count by. An IPv6 user usually holds a whole /64
// and can pick any address in it, so count the /64. Some hold a /48, which is
// 65,536 of those: the day's rooms are counted by that (index.mjs).
/** @param {string} ip @param {64 | 48} size */
export function limitKey(ip, size = 64) {
  if (!ip.includes(':') || ip.includes('.')) return ip;
  const [head, tail] = ip.toLowerCase().split('::');
  const groups = head ? head.split(':') : [];
  if (tail !== undefined) {
    const rest = tail ? tail.split(':') : [];
    groups.push(...Array(Math.max(0, 8 - groups.length - rest.length)).fill('0'), ...rest);
  }
  return `${groups.slice(0, size / 16).map((g) => g.replace(/^0+(?=.)/, '')).join(':')}::/${size}`;
}

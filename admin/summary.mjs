// Turns the rows the analytics queries return (admin/usage.mjs) into what the
// dashboard shows: usage against the Workers Free plan's limits. Pure, so the
// tests can feed it rows.

// Free plan limits. Daily ones reset at 00:00 UTC and apply to the whole
// account, not one Worker. GB here is 10^9 bytes, as Cloudflare bills.
export const LIMITS = {
  workerRequestsPerDay: 100_000,
  workerCpuMsPerInvocation: 10,
  doRequestsPerDay: 100_000,
  doGbSecondsPerDay: 13_000,
  doRowsReadPerDay: 5_000_000,
  doRowsWrittenPerDay: 100_000,
  doStoredBytes: 5e9,
  // Realtime (TURN and SFU together), per month; $0.05/GB past it.
  turnEgressBytesPerMonth: 1000e9,
};

// Billed duration is wall time at a fixed 128 MB.
const GB_PER_DO = 0.128;
// Incoming WebSocket messages bill as one request per 20.
const WS_MESSAGES_PER_REQUEST = 20;

export function utcDay(d) {
  return d.toISOString().slice(0, 10);
}

export function dayRange(lastDay, n) {
  const end = Date.parse(`${lastDay}T00:00:00Z`);
  return Array.from({ length: n }, (_, i) => utcDay(new Date(end - (n - 1 - i) * 86_400_000)));
}

// raw: { [dataset]: { rows: [{ day, dims, sum, max, quantiles }], days, error } }
// as fetchUsage returns. ctx: { now, scriptName, namespaces: [{ id, script, class }], turnKeys }
export function summarize(raw, ctx) {
  const now = ctx.now ?? new Date();
  const today = utcDay(now);
  const month = today.slice(0, 7);
  const label = namespaceLabeler(ctx.namespaces ?? []);
  const errors = Object.fromEntries(Object.entries(raw).filter(([, r]) => r?.error).map(([k, r]) => [k, r.error]));
  const rows = (k) => raw[k]?.rows ?? [];
  const has = (k) => !!raw[k] && !raw[k].error;
  const windowDays = Math.max(1, ...Object.values(raw).filter((r) => r?.days).map((r) => r.days));
  const days = dayRange(today, windowDays);

  // Workers: every script on the account counts toward the limit.
  const workerRequests = byDay(rows('workers'), (r) => r.sum.requests);
  const ourRequests = byDay(rows('workers').filter((r) => r.dims.scriptName === ctx.scriptName), (r) => r.sum.requests);
  const workerErrors = byDay(rows('workers'), (r) => r.sum.errors);
  // CPU: the slowest request each day, and the requests stopped for going
  // over a limit (status exceededResources: CPU or memory), which is what a
  // visitor would notice. A daily p99 of a few hundred requests is just the
  // slowest one or two, so it isn't shown.
  const slowestMs = byDay(rows('workers'), (r) => (r.max.cpuTime ?? 0) / 1000, Math.max);
  const limitHits = byDay(rows('workers'), (r) => (isLimitHit(r) ? r.sum.requests : 0));
  const hits = sumWhere(limitHits, () => true);

  // Durable Objects. Under WebSocket Hibernation each incoming message is an
  // invocation of type 'hibernation', billed at 20:1; without the type
  // dimension every message counts in full, an upper bound.
  const split = rows('doInvocations').some((r) => 'type' in r.dims);
  const doBilled = byDay(rows('doInvocations'), billed);
  const wsMessages = byDay(rows('doInvocations').filter(isMessage), (r) => r.sum.requests);
  const gbSeconds = byDay(rows('doPeriodic'), (r) => (r.sum.activeTime ?? 0) / 1e6 * GB_PER_DO);
  const rowsRead = byDay(rows('doPeriodic'), (r) => r.sum.rowsRead);
  const rowsWritten = byDay(rows('doPeriodic'), (r) => r.sum.rowsWritten);
  const stored = byDay(rows('doStorage'), (r) => r.max.storedBytes);
  const storedDay = [...stored.keys()].sort().at(-1);

  // TURN egress, by calendar month.
  const turnRows = [...rows('turn'), ...rows('turnMonth')];
  const turnByDay = byDay(dedupe(turnRows), (r) => r.sum.egressBytes);
  const mtd = sumWhere(turnByDay, (d) => d.startsWith(month));
  const daysInMonth = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1, 0)).getUTCDate();
  const monthStart = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1);
  const elapsedDays = Math.max((now - monthStart) / 86_400_000, 1 / 24);

  const series = (m) => days.map((d) => ({ day: d, value: m.get(d) ?? 0 }));
  const daily = (key, label, m, limit, unit, extra = {}) => has(extra.source ?? key) ? {
    key, label, unit, limit, period: 'day',
    today: m.get(today) ?? 0,
    peak: peakOf(m, days),
    series: series(m),
    ...extra,
  } : missing(key, label, extra.source ?? key, errors);

  const meters = [
    daily('workerRequests', 'Worker requests', workerRequests, LIMITS.workerRequestsPerDay, 'count', {
      source: 'workers',
      note: `${ctx.scriptName}: ${fmtCount(ourRequests.get(today) ?? 0)} today`,
      parts: series(ourRequests),
    }),
    daily('doRequests', 'Durable Object requests', doBilled, LIMITS.doRequestsPerDay, 'count', {
      source: 'doInvocations',
      note: split
        ? `Incoming WebSocket messages bill 20:1: ${fmtCount(wsMessages.get(today) ?? 0)} today count as ${fmtCount((wsMessages.get(today) ?? 0) / WS_MESSAGES_PER_REQUEST)}`
        : 'Counts every WebSocket message as a request: an upper bound on what’s billed (20:1)',
    }),
    daily('doDuration', 'Durable Object duration', gbSeconds, LIMITS.doGbSecondsPerDay, 'gbs', { source: 'doPeriodic', field: 'activeTime' }),
    daily('rowsRead', 'SQLite rows read', rowsRead, LIMITS.doRowsReadPerDay, 'count', { source: 'doPeriodic', field: 'rowsRead' }),
    daily('rowsWritten', 'SQLite rows written', rowsWritten, LIMITS.doRowsWrittenPerDay, 'count', { source: 'doPeriodic', field: 'rowsWritten' }),
    has('turn') ? {
      key: 'turnEgress', label: 'TURN egress', unit: 'bytes', limit: LIMITS.turnEgressBytesPerMonth, period: 'month',
      today: mtd,
      projected: mtd / elapsedDays * daysInMonth,
      series: series(turnByDay),
      note: turnKeyNote(rows('turn'), ctx.turnKeys),
    } : missing('turnEgress', 'TURN egress', 'turn', errors),
    has('doStorage') ? {
      key: 'storage', label: 'Durable Object storage', unit: 'bytes', limit: LIMITS.doStoredBytes, period: 'total',
      today: storedDay ? stored.get(storedDay) : 0,
      series: series(stored),
    } : missing('storage', 'Durable Object storage', 'doStorage', errors),
    has('workers') ? {
      key: 'cpu', label: 'Worker CPU, slowest request', unit: 'ms', limit: LIMITS.workerCpuMsPerInvocation, period: 'invocation',
      source: 'workers', field: 'cpuTime',
      today: slowestMs.get(today) ?? 0,
      peak: peakOf(slowestMs, days),
      series: series(slowestMs),
      status: hits ? 'warning' : 'good',
      statusLabel: hits ? `${fmtCount(hits)} stopped at a limit in ${windowDays} days` : `None stopped at a limit in ${windowDays} days`,
      note: `${fmtCount(sumWhere(workerErrors, () => true))} errors over ${windowDays} days`,
    } : missing('cpu', 'Worker CPU, slowest request', 'workers', errors),
  ];
  // A metric the schema doesn't have comes back as no rows with a value of
  // undefined; flag it rather than show a confident zero.
  for (const m of meters) if (m.field && !raw[m.source]?.fields?.includes(m.field)) Object.assign(m, { unavailable: `No ${m.field} in ${raw[m.source]?.dataset ?? m.source}` });

  return {
    generatedAt: now.toISOString(),
    today, month, windowDays,
    meters: meters.map((m) => ({ ...m, status: m.unavailable || m.error ? null : m.status ?? status(m) })),
    scripts: group(rows('workers'), (r) => r.dims.scriptName ?? '(unknown)', today, { requests: (r) => r.sum.requests, errors: (r) => r.sum.errors }),
    namespaces: mergeGroups(
      group(rows('doInvocations'), (r) => label(r.dims.namespaceId), today, {
        requests: billed,
        wsMessages: (r) => (isMessage(r) ? r.sum.requests : 0),
      }),
      group(rows('doPeriodic'), (r) => label(r.dims.namespaceId), today, {
        gbSeconds: (r) => (r.sum.activeTime ?? 0) / 1e6 * GB_PER_DO,
        rowsRead: (r) => r.sum.rowsRead,
        rowsWritten: (r) => r.sum.rowsWritten,
      }),
    ),
    errors,
  };
}

// Share of the limit, at its worst: the peak day for daily limits, the
// projection for the month.
export function status(m) {
  const worst = Math.max(m.today ?? 0, m.peak?.value ?? 0, m.projected ?? 0);
  const share = worst / m.limit;
  return share >= 1 ? 'critical' : share >= 0.8 ? 'serious' : share >= 0.5 ? 'warning' : 'good';
}

function isLimitHit(r) {
  return /^exceeded/i.test(r.dims.status ?? '');
}

function isMessage(r) {
  return r.dims.type === 'hibernation';
}

function billed(r) {
  return isMessage(r) ? r.sum.requests / WS_MESSAGES_PER_REQUEST : r.sum.requests;
}

function missing(key, label, source, errors) {
  return { key, label, error: errors[source] ?? 'No data' };
}

function byDay(rows, value, combine = (a, b) => a + b) {
  const m = new Map();
  for (const r of rows) {
    const v = Number(value(r));
    if (!Number.isFinite(v)) continue;
    m.set(r.day, m.has(r.day) ? combine(m.get(r.day), v) : v);
  }
  return m;
}

function peakOf(m, days) {
  let best = null;
  for (const d of days) if (m.has(d) && (!best || m.get(d) > best.value)) best = { day: d, value: m.get(d) };
  return best;
}

function sumWhere(m, keep) {
  let t = 0;
  for (const [d, v] of m) if (keep(d)) t += v;
  return t;
}

// The month query overlaps the 30-day one; keep one row per group.
function dedupe(rows) {
  const seen = new Set();
  return rows.filter((r) => {
    const k = JSON.stringify([r.time, r.dims]);
    if (seen.has(k)) return false;
    seen.add(k);
    return true;
  });
}

function group(rows, keyOf, today, fields) {
  const out = new Map();
  for (const r of rows) {
    const k = keyOf(r);
    const g = out.get(k) ?? { name: k, total: {}, today: {} };
    for (const [f, get] of Object.entries(fields)) {
      const v = Number(get(r));
      if (!Number.isFinite(v)) continue;
      g.total[f] = (g.total[f] ?? 0) + v;
      if (r.day === today) g.today[f] = (g.today[f] ?? 0) + v;
    }
    out.set(k, g);
  }
  return [...out.values()];
}

function mergeGroups(...lists) {
  const out = new Map();
  for (const g of lists.flat()) {
    const m = out.get(g.name) ?? { name: g.name, total: {}, today: {} };
    Object.assign(m.total, g.total);
    Object.assign(m.today, g.today);
    out.set(g.name, m);
  }
  return [...out.values()].sort((a, b) => (b.total.requests ?? 0) - (a.total.requests ?? 0));
}

function namespaceLabeler(namespaces) {
  const byId = new Map(namespaces.map((n) => [n.id, `${n.script ?? '?'} · ${n.class ?? n.name ?? n.id}`]));
  return (id) => byId.get(id) ?? id ?? '(unknown)';
}

function turnKeyNote(rows, keys = []) {
  const ids = [...new Set(rows.map((r) => r.dims.keyId).filter(Boolean))];
  if (!ids.length) return 'No relayed traffic in this window';
  const names = new Map(keys.map((k) => [k.uid, k.name]));
  return `Keys: ${ids.map((id) => names.get(id) ?? id.slice(0, 8)).join(', ')}`;
}

function fmtCount(n) {
  return Math.round(n).toLocaleString('en-US');
}

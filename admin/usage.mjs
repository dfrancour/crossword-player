#!/usr/bin/env node
// Local dashboard of the Cloudflare account's usage against the Free plan's
// limits: `npm run usage`, then open the address it prints. Never deployed
// (.assetsignore uploads only client/ and core/).
//
// Auth: CLOUDFLARE_API_TOKEN if set (it needs Account Analytics: Read, plus
// Workers Scripts: Read for the Durable Object names), otherwise whatever
// `wrangler login` saved. The account is wrangler.jsonc's account_id, or
// CLOUDFLARE_ACCOUNT_ID.

import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { fileURLToPath } from 'node:url';
import { summarize, utcDay } from './summary.mjs';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const API = 'https://api.cloudflare.com/client/v4';
const PORT = Number(process.env.PORT) || 8790;
const CACHE_MS = 60_000;
const WANT_DAYS = 30;

// What to ask each dataset for. Fields the schema doesn't have are left out
// (the dashboard says so), so a renamed field costs one number, not the page.
const DATASETS = {
  workers: {
    dataset: 'workersInvocationsAdaptive',
    sum: ['requests', 'errors', 'subrequests'],
    max: ['cpuTime'],
    // exceededResources: stopped for going over the CPU or memory limit.
    dims: ['scriptName', 'status'],
  },
  doInvocations: {
    dataset: 'durableObjectsInvocationsAdaptiveGroups',
    sum: ['requests', 'errors', 'wallTime'],
    // 'hibernation' invocations are incoming WebSocket messages.
    dims: ['namespaceId', 'type'],
  },
  doPeriodic: {
    dataset: 'durableObjectsPeriodicGroups',
    sum: ['activeTime', 'cpuTime', 'rowsRead', 'rowsWritten', 'subrequests', 'exceededCpuErrors', 'exceededMemoryErrors'],
    dims: ['namespaceId'],
  },
  doStorage: {
    // SQLite-backed objects, the only kind on the Free plan.
    dataset: 'durableObjectsSqlStorageGroups',
    max: ['storedBytes'],
    dims: ['namespaceId'],
  },
  turn: {
    dataset: 'callsTurnUsageAdaptiveGroups',
    sum: ['egressBytes', 'ingressBytes'],
    dims: ['keyId'],
  },
};
const TIME_DIMS = ['date', 'datetimeHour', 'datetime'];

const run = promisify(execFile);

async function main() {
  const config = await readFile(new URL('../wrangler.jsonc', import.meta.url), 'utf8');
  const account = process.env.CLOUDFLARE_ACCOUNT_ID || config.match(/"account_id"\s*:\s*"([0-9a-f]+)"/)?.[1];
  const scriptName = config.match(/"name"\s*:\s*"([^"]+)"/)?.[1];
  if (!account) throw new Error('No account_id in wrangler.jsonc; set CLOUDFLARE_ACCOUNT_ID.');
  await credentials(); // fail now, not on the first page load

  const page = await readFile(new URL('./usage.html', import.meta.url));
  const cf = new Cloudflare(account);
  let cached = null;

  const server = createServer(async (req, res) => {
    const url = new URL(req.url, 'http://localhost');
    if (url.pathname === '/') {
      res.writeHead(200, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' });
      return res.end(page);
    }
    if (url.pathname === '/api/usage') {
      try {
        if (!cached || url.searchParams.has('refresh') || Date.now() - cached.at > CACHE_MS) {
          const at = Date.now();
          cached = { at, body: JSON.stringify({ account, scriptName, ...(await cf.usage(scriptName)) }) };
        }
        res.writeHead(200, { 'content-type': 'application/json', 'cache-control': 'no-store' });
        return res.end(cached.body);
      } catch (e) {
        res.writeHead(502, { 'content-type': 'application/json' });
        return res.end(JSON.stringify({ error: e.message }));
      }
    }
    res.writeHead(404).end();
  });
  // Only this machine: the page shows account data.
  server.listen(PORT, '127.0.0.1', () => console.log(`Usage dashboard: http://localhost:${PORT}`));
}

// { headers } for the API: an API token from the environment, or wrangler's
// (which refreshes its OAuth token as needed).
let creds = null;
async function credentials() {
  if (process.env.CLOUDFLARE_API_TOKEN) return { Authorization: `Bearer ${process.env.CLOUDFLARE_API_TOKEN}` };
  if (creds && Date.now() - creds.at < 5 * 60_000) return creds.headers;
  let out;
  try {
    ({ stdout: out } = await run(`${ROOT}node_modules/.bin/wrangler`, ['auth', 'token', '--json'], {
      cwd: ROOT, env: { ...process.env, WRANGLER_SEND_METRICS: 'false' },
    }));
  } catch (e) {
    throw new Error(`Not signed in to Cloudflare. Run \`npx wrangler login\`, or set CLOUDFLARE_API_TOKEN.\n${e.stderr ?? e.message}`);
  }
  const t = JSON.parse(out.slice(out.indexOf('{')));
  const headers = t.token
    ? { Authorization: `Bearer ${t.token}` }
    : t.key && t.email ? { 'X-Auth-Key': t.key, 'X-Auth-Email': t.email } : null;
  if (!headers) throw new Error(`Unexpected \`wrangler auth token\` output: ${Object.keys(t).join(', ')}`);
  creds = { at: Date.now(), headers };
  return headers;
}

class Cloudflare {
  constructor(account) {
    this.account = account;
    this.schema = null;
  }

  async rest(path) {
    const res = await fetch(`${API}${path}`, { headers: await credentials() });
    const body = await res.json().catch(() => null);
    if (!body?.success) throw new Error(body?.errors?.map((e) => e.message).join('; ') || `HTTP ${res.status}`);
    return body.result;
  }

  async gql(query) {
    const res = await fetch(`${API}/graphql`, {
      method: 'POST',
      headers: { ...(await credentials()), 'content-type': 'application/json' },
      body: JSON.stringify({ query }),
    });
    const body = await res.json().catch(() => null);
    if (!body) throw new Error(`GraphQL: HTTP ${res.status}`);
    if (body.errors?.length) throw new Error(body.errors.map((e) => e.message).join('; '));
    if (!body.data) throw new Error(`GraphQL: HTTP ${res.status}, no data`);
    return body.data;
  }

  // Several types at once: { name: { fields: [...], inputFields: [...] } }.
  async types(names) {
    const ref = 'name kind ofType { name kind ofType { name kind ofType { name kind } } }';
    const q = names.map((n, i) => `t${i}: __type(name: ${JSON.stringify(n)}) { fields { name description args { name type { ${ref} } } type { ${ref} } } inputFields { name } }`);
    const data = await this.gql(`{ ${q.join(' ')} }`);
    return Object.fromEntries(names.map((n, i) => [n, data[`t${i}`]]));
  }

  // Per dataset: which sum/max/quantiles/dimensions fields and filters exist.
  async loadSchema() {
    if (this.schema) return this.schema;
    const named = (t) => { while (t && !t.name) t = t.ofType; return t?.name; };
    const field = (type, name) => type?.fields?.find((f) => f.name === name);
    const root = (await this.gql('{ __schema { queryType { name } } }')).__schema.queryType.name;
    const viewer = named(field((await this.types([root]))[root], 'viewer')?.type);
    const accountType = named(field((await this.types([viewer]))[viewer], 'accounts')?.type);
    const accountT = (await this.types([accountType]))[accountType];

    const found = {};
    for (const [key, d] of Object.entries(DATASETS)) {
      const f = field(accountT, d.dataset);
      if (f) found[key] = { group: named(f.type), filter: named(f.args.find((a) => a.name === 'filter')?.type) };
    }
    const settingsType = named(field(accountT, 'settings')?.type);
    const level1 = await this.types([...Object.values(found).flatMap((f) => [f.group, f.filter]), ...(settingsType ? [settingsType] : [])].filter(Boolean));
    const parts = {};
    for (const [key, f] of Object.entries(found)) {
      for (const part of ['sum', 'max', 'quantiles', 'dimensions']) {
        const t = named(field(level1[f.group], part)?.type);
        if (t) parts[`${key}.${part}`] = t;
      }
    }
    const level2 = await this.types([...new Set(Object.values(parts))]);

    const schema = { datasets: {}, settings: new Set(level1[settingsType]?.fields?.map((f) => f.name) ?? []), describe: {} };
    for (const [key, f] of Object.entries(found)) {
      const s = { filters: new Set(level1[f.filter]?.inputFields?.map((x) => x.name) ?? []) };
      for (const part of ['sum', 'max', 'quantiles', 'dimensions']) {
        const fields = level2[parts[`${key}.${part}`]]?.fields ?? [];
        s[part] = new Set(fields.map((x) => x.name));
        for (const x of fields) if (x.description) schema.describe[`${DATASETS[key].dataset}.${part}.${x.name}`] = x.description;
      }
      schema.datasets[key] = s;
    }
    return (this.schema = schema);
  }

  // How many days back each dataset allows, from the account's settings node.
  async windows(schema) {
    const keys = Object.keys(schema.datasets).filter((k) => schema.settings.has(DATASETS[k].dataset));
    if (!keys.length) return {};
    const q = keys.map((k) => `${k}: ${DATASETS[k].dataset} { enabled maxDuration notOlderThan maxPageSize }`).join(' ');
    try {
      const data = await this.gql(`{ viewer { accounts(filter: { accountTag: ${JSON.stringify(this.account)} }) { settings { ${q} } } } }`);
      return data.viewer.accounts[0]?.settings ?? {};
    } catch {
      return {};
    }
  }

  async usage(scriptName) {
    const schema = await this.loadSchema();
    const [windows, namespaces, turnKeys] = await Promise.all([
      this.windows(schema),
      this.rest(`/accounts/${this.account}/workers/durable_objects/namespaces?per_page=1000`).catch(() => []),
      this.rest(`/accounts/${this.account}/calls/turn_keys`).catch(() => []),
    ]);
    const now = new Date();
    const raw = {};
    await Promise.all(Object.keys(DATASETS).map(async (key) => {
      const s = schema.datasets[key];
      if (!s) return void (raw[key] = { error: `No ${DATASETS[key].dataset} dataset on this account` });
      if (windows[key]?.enabled === false) return void (raw[key] = { error: `${DATASETS[key].dataset} isn't enabled for this account` });
      const days = Math.min(WANT_DAYS, ...['maxDuration', 'notOlderThan'].map((f) => windows[key]?.[f]).filter(Boolean).map((sec) => Math.floor(sec / 86_400)).filter((d) => d >= 1));
      raw[key] = await this.dataset(key, s, now, days, windows[key]?.maxPageSize);
    }));
    // TURN is limited per calendar month, which can start before the window.
    const monthStart = `${utcDay(now).slice(0, 8)}01`;
    if (raw.turn?.rows && raw.turn.from > monthStart) {
      raw.turnMonth = await this.dataset('turn', schema.datasets.turn, now, null, null, monthStart, raw.turn.from);
    }
    return {
      ...summarize(raw, { now, scriptName, namespaces, turnKeys }),
      windows: Object.fromEntries(Object.entries(raw).map(([k, r]) => [k, r.days ?? null])),
      fields: schema.describe,
    };
  }

  // Rows for one dataset, grouped by day (or hour) and its dims. Falls back
  // to shorter windows if the account can't look back that far.
  async dataset(key, s, now, days, pageSize, fromDay, beforeDay) {
    const d = DATASETS[key];
    const pick = (part) => (d[part] ?? []).filter((f) => s[part].has(f));
    const timeDim = TIME_DIMS.find((t) => s.dimensions.has(t));
    if (!timeDim) return { error: `${d.dataset} has no date dimension` };
    const sel = ['sum', 'max', 'quantiles'].map((p) => pick(p).length ? `${p} { ${pick(p).join(' ')} }` : '').join(' ');
    const fields = [...pick('sum'), ...pick('max'), ...pick('quantiles')];
    if (!fields.length) return { error: `None of the expected fields are in ${d.dataset}` };
    const dims = [timeDim, ...d.dims.filter((x) => s.dimensions.has(x))];
    const tries = days ? [days, 7, 3, 1].filter((n, i, a) => n <= days && a.indexOf(n) === i) : [null];
    let lastError;
    for (const n of tries) {
      const from = fromDay ?? utcDay(new Date(now - (n - 1) * 86_400_000));
      const filter = s.filters.has('date_geq') && (timeDim === 'date' || !s.filters.has('datetime_geq'))
        ? { date_geq: from, ...(beforeDay ? { date_lt: beforeDay } : { date_leq: utcDay(now) }) }
        : { datetime_geq: `${from}T00:00:00Z`, ...(beforeDay ? { datetime_lt: `${beforeDay}T00:00:00Z` } : { datetime_leq: now.toISOString() }) };
      const q = `{ viewer { accounts(filter: { accountTag: ${JSON.stringify(this.account)} }) {
        rows: ${d.dataset}(limit: ${Math.min(pageSize || 10_000, 10_000)}, filter: ${literal(filter)}) { ${sel} dimensions { ${dims.join(' ')} } }
      } } }`;
      try {
        const data = await this.gql(q);
        const rows = (data.viewer.accounts[0]?.rows ?? []).map((r) => ({
          time: r.dimensions[timeDim],
          day: String(r.dimensions[timeDim]).slice(0, 10),
          dims: r.dimensions,
          sum: r.sum ?? {}, max: r.max ?? {}, quantiles: r.quantiles ?? {},
        }));
        return { dataset: d.dataset, rows, days: n, from, fields };
      } catch (e) {
        lastError = e;
      }
    }
    return { dataset: d.dataset, error: lastError.message };
  }
}

// A GraphQL input object from a plain one of strings.
function literal(o) {
  return `{ ${Object.entries(o).map(([k, v]) => `${k}: ${JSON.stringify(v)}`).join(', ')} }`;
}

main().catch((e) => {
  console.error(e.message);
  process.exit(1);
});

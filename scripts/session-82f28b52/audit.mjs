// Offline characterization only. Never contacts a network or uses real credentials.
import crypto from 'node:crypto';
import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';
const require = createRequire(import.meta.url);
const handler = require('../../api/demo-exec.js');

export async function audit() {
  const names = ['KALSHI_DEMO_KEY_ID','KALSHI_DEMO_PRIVATE_KEY','KALSHI_KEY_ID','KALSHI_PRIVATE_KEY','DESK_ACCESS_TOKEN','ALLOW_DEMO_TRADES','KALSHI_BASE_URL'];
  const saved = Object.fromEntries(names.map(n => [n, process.env[n]]));
  const oldFetch = globalThis.fetch;
  const calls = [];
  const invoke = async (query, headers = {}) => {
    const out = { status: null, body: null };
    const res = { setHeader() {}, status(s) { out.status = s; return this; }, json(b) { out.body = b; return this; }, end() { return this; } };
    await handler({ method: 'GET', query, headers }, res);
    return out;
  };
  try {
    for (const n of names) delete process.env[n];
    globalThis.fetch = async (url, opts = {}) => {
      calls.push({ url: String(url), method: opts.method || 'GET', body: opts.body });
      return { ok: false, status: 503, text: async () => '{"error":"simulated failure"}' };
    };
    const locked = await invoke({ action: 'trade', execute: '1' });
    const pair = crypto.generateKeyPairSync('ed25519');
    process.env.KALSHI_DEMO_KEY_ID = 'offline-fixture';
    process.env.KALSHI_DEMO_PRIVATE_KEY = pair.privateKey.export({ type: 'pkcs8', format: 'pem' });
    process.env.DESK_ACCESS_TOKEN = 'offline-fixture-token';
    process.env.ALLOW_DEMO_TRADES = 'true';
    process.env.KALSHI_BASE_URL = 'https://example.invalid';
    const q = { action: 'trade', execute: '1', ticker: 'TEST', side: 'yes', price: '0.25', count: '1', strategy: 'fixture' };
    const first = await invoke(q, { 'x-desk-token': 'offline-fixture-token' });
    const second = await invoke(q, { 'x-desk-token': 'offline-fixture-token' });
    const posts = calls.filter(c => c.method === 'POST');
    const ids = posts.map(c => JSON.parse(c.body).client_order_id);
    return {
      locked_without_token: locked.status === 403,
      non_demo_base_reached: posts.some(c => c.url.startsWith('https://example.invalid/')),
      repeated_get_submitted_twice: posts.length === 2,
      repeated_get_new_order_ids: ids.length === 2 && ids[0] !== ids[1],
      upstream_failure_reported_outer_ok: first.body?.ok === true && first.body?.submitted?.accepted === false,
      second_response_status: second.status,
      network_calls: 0,
    };
  } finally {
    globalThis.fetch = oldFetch;
    for (const n of names) { if (saved[n] === undefined) delete process.env[n]; else process.env[n] = saved[n]; }
  }
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) console.log(JSON.stringify(await audit(), null, 2));

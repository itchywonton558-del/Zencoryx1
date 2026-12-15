#!/usr/bin/env node
// Session 6820540e — unauthenticated probe of the F-45-01 closure on the Supabase Edge Functions.
// Runs on a GitHub runner (has internet egress); the build sandbox does not.
// GET only. No credentials, no tokens, no orders. Records HTTP status + a small, redacted excerpt
// for each probe and scans every response body for signed-account identifiers.
//
// Usage:
//   node scripts/session-6820540e/edge-closure-probe.mjs [--write data/session-6820540e/edge-closure.json]
import fs from 'node:fs';
import path from 'node:path';

const PROJECT = 'https://feaxzaenefobyfiuyyur.supabase.co/functions/v1';
const SENSITIVE = ['user_id', 'balance_dollars', 'order_id', 'client_order_id', 'fill_id', 'trade_id', 'subaccount_number', 'positions_payload', 'orders_payload'];

const probes = [
  {
    id: 'kalshi-health',
    url: `${PROJECT}/kalshi/health`,
    expect: 200,
    kind: 'public-health',
    check: (j) => j && j.privateRoutesLocked === true && j.signingKeyImported === true,
    note: 'Health stays public; privateRoutesLocked must now be true (gate deployed, no DESK_ACCESS_TOKEN secret).',
  },
  {
    id: 'kalshi-portfolio',
    url: `${PROJECT}/kalshi/portfolio`,
    expect: 403,
    kind: 'signed-account',
    check: (j) => j && j.error === 'private_routes_locked',
    note: 'Previously 200 with raw signed demo-account data (user_id, order_id, balance) and no token. Must now be 403.',
  },
  {
    id: 'kalshi-order-get',
    url: `${PROJECT}/kalshi/order`,
    expect: 404,
    kind: 'order-write',
    check: (j) => j && j.error === 'unknown_endpoint',
    note: 'Order route is POST-only; an unauthenticated GET must not reach order validation (previously reached validation when orders were enabled).',
  },
  {
    id: 'kalshi-markets-public',
    url: `${PROJECT}/kalshi/markets?status=open&limit=3`,
    expect: 200,
    kind: 'public-market-data',
    check: (j) => Array.isArray(j?.markets) && j.markets.length > 0,
    note: 'Public market-data routes must stay unaffected by the gate (no auth needed per official docs).',
  },
  {
    id: 'desk-api-health',
    url: `${PROJECT}/desk-api/health`,
    expect: 200,
    kind: 'public-health',
    check: (j) => j && j.private_routes_locked === true && typeof j.demo_trading_enabled === 'boolean',
    note: 'Must now report private_routes_locked:true. demo_trading_enabled reflects the DESK_DEMO_TRADING_ENABLED function secret (changed to false by a concurrent session at 18:33:41Z).',
  },
  {
    id: 'desk-api-selftest',
    url: `${PROJECT}/desk-api/selftest`,
    expect: 403,
    kind: 'signed-account',
    check: (j) => j && j.error && j.error.code === 'private_routes_locked',
    note: 'Previously 200 with balance_dollars 2567.3326 unauthenticated. Must now be 403 private_routes_locked.',
  },
  {
    id: 'desk-api-snapshot',
    url: `${PROJECT}/desk-api/snapshot?topic=crypto`,
    expect: 200,
    kind: 'snapshot',
    check: (j) => j && j.meta && j.meta.private_routes_locked === true && j.account && j.account.locked === true && j.account.connected === false,
    note: 'Snapshot stays public for market data, but the account block must be locked and the account_gated flag false for unauthenticated callers.',
    scanBody: true,
    maxBodyBytes: 400000,
  },
  {
    id: 'engine-account',
    url: `${PROJECT}/engine/account`,
    expect: 410,
    kind: 'signed-account',
    check: (j) => j && j.code === 'engine_function_retired',
    note: 'Orphan prototype returned the full raw signed account here (user_id, order_id, client_order_id, fills). Must now be 410 Gone.',
  },
  {
    id: 'engine-root',
    url: `${PROJECT}/engine`,
    expect: 410,
    kind: 'signed-account',
    check: (j) => j && j.code === 'engine_function_retired',
    note: 'Every route of the retired prototype answers 410 with no upstream call.',
  },
  {
    id: 'engine-query-account',
    url: `${PROJECT}/engine?route=account`,
    expect: 410,
    kind: 'signed-account',
    check: (j) => j && j.code === 'engine_function_retired',
    note: 'Query-string route selector must also be retired.',
  },
  {
    id: 'kalshi-public-proxy-public',
    url: `${PROJECT}/kalshi-public-proxy?path=%2Fmarkets%3Fstatus%3Dopen%26limit%3D2`,
    expect: 200,
    kind: 'public-market-data',
    check: (j) => Array.isArray(j?.markets) && j.markets.length > 0,
    note: 'Public read-only proxy stays available for allowlisted public market paths (/markets, /events, /series).',
  },
  {
    id: 'kalshi-public-proxy-private-path',
    url: `${PROJECT}/kalshi-public-proxy?path=%2Fportfolio%2Fbalance`,
    expect: 400,
    kind: 'signed-account',
    check: (j, status) => status !== 200 && (!j || (j.balance_dollars === undefined && j.balance === undefined)),
    note: 'A public proxy must not serve a signed private portfolio route (allowlist rejects it with 400 path not allowed). Any 200 with balance fields is a FAIL.',
  },
];

async function probe(p) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 25000);
  const out = { id: p.id, url: p.url, kind: p.kind, expected: p.expect, note: p.note };
  try {
    const res = await fetch(p.url, { method: 'GET', headers: { Accept: 'application/json' }, signal: controller.signal, redirect: 'manual' });
    const text = await res.text();
    out.status = res.status;
    let body = null;
    try { body = JSON.parse(text); } catch { body = null; }
    out.json = body !== null;
    let matched = false;
    try { matched = Boolean(p.check(body, res.status)); } catch { matched = false; }
    out.matched = matched;
    out.pass = (p.expect === null || res.status === p.expect) && matched;
    if (p.scanBody) {
      const hay = text.slice(0, p.maxBodyBytes || 200000);
      out.sensitiveKeysFound = SENSITIVE.filter((k) => hay.includes(`"${k}"`));
    }
    // Redacted excerpt: keys only for objects, never raw account values.
    if (body && typeof body === 'object') {
      out.keys = Object.keys(body).slice(0, 14);
      if (typeof body.error === 'string') out.error = body.error;
      if (body.error && typeof body.error === 'object') out.error = body.error.code || body.error.message || 'error';
      if (body.code) out.code = String(body.code).slice(0, 60);
      if (typeof body.privateRoutesLocked === 'boolean') out.privateRoutesLocked = body.privateRoutesLocked;
      if (typeof body.private_routes_locked === 'boolean') out.private_routes_locked = body.private_routes_locked;
      if (body.meta && typeof body.meta === 'object') {
        if (typeof body.meta.private_routes_locked === 'boolean') out.meta_private_routes_locked = body.meta.private_routes_locked;
        if (typeof body.meta.account_gated === 'boolean') out.meta_account_gated = body.meta.account_gated;
      }
      if (body.account && typeof body.account === 'object') {
        out.account = { connected: body.account.connected ?? null, locked: body.account.locked ?? null };
      }
      if (typeof body.demo_trading_enabled === 'boolean') out.demo_trading_enabled = body.demo_trading_enabled;
      if (Array.isArray(body.markets)) out.market_count = body.markets.length;
    } else {
      out.excerpt = text.slice(0, 120);
    }
    out.bytes = text.length;
  } catch (e) {
    out.status = 0;
    out.pass = false;
    out.error = String(e.name === 'AbortError' ? 'timeout' : e.message).slice(0, 200);
  } finally {
    clearTimeout(timer);
  }
  return out;
}

const results = [];
for (const p of probes) results.push(await probe(p));

const report = {
  schema: 'zencoryx.session-6820540e.edge-closure/1',
  session: '6820540e',
  checkedAt: new Date().toISOString(),
  project: 'feaxzaenefobyfiuyyur',
  method: 'Unauthenticated GET from a GitHub Actions runner. No token, no key, no order. Response bodies scanned for signed-account identifiers.',
  rollout: {
    kalshi: 'v14 launcher -> gated bundle supabase/functions/kalshi/bundle.js @ a1a2919434b71a942614ba931fa01f17013bea45',
    desk_api: 'v20 launcher -> gated bundle supabase/functions/desk-api/bundle.js @ cf3dff06f691c5adebe0359f7563412c1365e21d (SHA-256 7586e517…, includes z7_events.market_count fix)',
    engine: 'v21 retirement stub (HTTP 410 on every route; no upstream call; tables untouched)',
    secrets_note: 'No DESK_ACCESS_TOKEN function secret exists, so the gated private routes fail closed (403 private_routes_locked).',
  },
  summary: {
    probes: results.length,
    passed: results.filter((r) => r.pass).length,
    failed: results.filter((r) => !r.pass).map((r) => r.id),
  },
  results,
};

const args = process.argv.slice(2);
const writeIdx = args.indexOf('--write');
if (writeIdx >= 0 && args[writeIdx + 1]) {
  const dest = path.resolve(process.cwd(), args[writeIdx + 1]);
  fs.mkdirSync(path.dirname(dest), { recursive: true });
  fs.writeFileSync(dest, JSON.stringify(report, null, 2) + '\n');
  console.log(`wrote ${args[writeIdx + 1]}`);
}
console.log(JSON.stringify(report.summary, null, 2));
for (const r of results) {
  console.log(`${r.pass ? 'PASS' : 'FAIL'} ${r.id.padEnd(34)} HTTP ${String(r.status).padStart(3)} expect ${r.expected ?? 'n/a'} ${r.error ? '· ' + r.error : ''}`);
}
process.exit(report.summary.failed.length ? 1 : 0);

#!/usr/bin/env node
/**
 * One-shot browser-CORS probe for the Kalshi DEMO public REST API.
 * Runs on a GitHub runner (open internet) and records the RAW response headers
 * for a GET sent with an Origin header, so the claim "the static site can poll
 * the demo API directly from the browser" is backed by evidence instead of assumption.
 *
 * Official docs do not state CORS behaviour for the Trade API; this measures it.
 * Writes docs/kalshi-live/data/cors-probe.json.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const BASE = (process.env.KALSHI_API_BASE || 'https://external-api.demo.kalshi.co/trade-api/v2').replace(/\/+$/, '');
const ORIGINS = [
  'https://itchywonton558-del.github.io',
  'https://zencoryx-kalshi-demo.vercel.app',
];
const PATHS = ['/exchange/status', '/markets?status=open&limit=1', '/events?status=open&limit=1'];

async function probe(origin, p) {
  try {
    const res = await fetch(BASE + p, {
      headers: { Origin: origin, Accept: 'application/json', 'User-Agent': 'zencoryx1-cors-probe/1.0' },
      signal: AbortSignal.timeout(15000),
    });
    const headers = {};
    for (const k of ['access-control-allow-origin', 'access-control-allow-credentials', 'access-control-allow-headers', 'access-control-expose-headers', 'vary', 'content-type', 'cache-control']) {
      headers[k] = res.headers.get(k);
    }
    await res.arrayBuffer();
    return { origin, path: p, status: res.status, headers };
  } catch (e) {
    return { origin, path: p, status: 0, error: String(e && e.message || e) };
  }
}

async function preflight(origin) {
  // Simulates the browser preflight for a signed request. The static site never signs,
  // but this documents whether authenticated calls from a browser are even possible.
  try {
    const res = await fetch(BASE + '/portfolio/balance', {
      method: 'OPTIONS',
      headers: {
        Origin: origin,
        'Access-Control-Request-Method': 'GET',
        'Access-Control-Request-Headers': 'kalshi-access-key,kalshi-access-signature,kalshi-access-timestamp',
      },
      signal: AbortSignal.timeout(15000),
    });
    const headers = {};
    for (const k of ['access-control-allow-origin', 'access-control-allow-headers', 'access-control-allow-methods', 'access-control-allow-credentials']) headers[k] = res.headers.get(k);
    await res.arrayBuffer();
    return { origin, method: 'OPTIONS', path: '/portfolio/balance', status: res.status, headers };
  } catch (e) {
    return { origin, method: 'OPTIONS', path: '/portfolio/balance', status: 0, error: String(e && e.message || e) };
  }
}

const readProbes = [];
for (const origin of ORIGINS) for (const p of PATHS) readProbes.push(await probe(origin, p));
const preflights = [];
for (const origin of ORIGINS) preflights.push(await preflight(origin));

const okReads = readProbes.filter((r) => r.status === 200 && r.headers && r.headers['access-control-allow-origin']);
const out = {
  generatedAt: new Date().toISOString(),
  apiBase: BASE,
  method: 'GET with Origin header from a GitHub Actions runner (open internet); raw headers recorded verbatim.',
  originsTested: ORIGINS,
  browserReadable: okReads.length > 0,
  summary: {
    reads: `${okReads.length}/${readProbes.length} returned HTTP 200 with an access-control-allow-origin header`,
    allowOriginValue: okReads.length ? okReads[0].headers['access-control-allow-origin'] : null,
    preflightSigned: preflights.map((p) => `${p.status} allow-headers=${p.headers && p.headers['access-control-allow-headers']}`),
  },
  readProbes,
  preflights,
  docs: 'https://docs.kalshi.com/getting_started/api_environments',
};
const dest = path.join(ROOT, 'docs/kalshi-live/data/cors-probe.json');
fs.mkdirSync(path.dirname(dest), { recursive: true });
fs.writeFileSync(dest, JSON.stringify(out, null, 2));
fs.writeFileSync(path.join(ROOT, 'data/live/cors-probe.json'), JSON.stringify(out, null, 2));
console.log(JSON.stringify(out.summary, null, 2));

#!/usr/bin/env node
/**
 * Zencoryx1 — demo-account reconciliation checker (session 1e572744).
 *
 * PURPOSE: prove, without ever exposing a key, whether the server-side
 * signer is configured to read the Kalshi DEMO account (balance / positions /
 * orders) and how its fills would reconcile against the paper portfolio.
 *
 * SAFETY (read this before running):
 *   - DEFAULT IS DRY-RUN: no network call is made unless BOTH --live AND
 *     KALSHI_API_KEY_ID + KALSHI_PRIVATE_KEY_PEM (a ROTATED key) are set.
 *   - The Ed25519 key pasted in the original brief is treated as compromised
 *     (F-01). Never use it. Rotate it in the Kalshi demo web UI first:
 *     https://docs.kalshi.com/getting_started/api_keys
 *   - This script NEVER prints the private key, key ID, or signature.
 *   - Order placement is NEVER performed by this script. Read-only GETs only.
 *   - Signing per official docs (timestamp + METHOD + path, no query string):
 *     https://docs.kalshi.com/getting_started/quick_start_authenticated_requests
 *
 * Usage:
 *   node scripts/kalshi/demo-reconcile.mjs            # dry-run: config audit only
 *   node scripts/kalshi/demo-reconcile.mjs --check    # also validate PEM parses
 *   node scripts/kalshi/demo-reconcile.mjs --live     # ONLY with rotated key in env:
 *                                                     # GET /portfolio/balance (signed)
 * Env (server-side only, never committed):
 *   KALSHI_API_KEY_ID, KALSHI_PRIVATE_KEY_PEM (or KALSHI_PRIVATE_KEY_FILE),
 *   KALSHI_API_BASE (default https://external-api.demo.kalshi.co/trade-api/v2),
 *   ALLOW_DEMO_TRADES (must NOT be 'true' for this checker; warns if it is)
 */
import crypto from 'node:crypto';
import fs from 'node:fs';

const args = process.argv.slice(2);
const CHECK = args.includes('--check');
const LIVE = args.includes('--live');

const BASE = (process.env.KALSHI_API_BASE || 'https://external-api.demo.kalshi.co/trade-api/v2').replace(/\/+$/, '');
const KEY_ID = process.env.KALSHI_API_KEY_ID || process.env.KALSHI_KEY_ID || '';
let PEM = process.env.KALSHI_PRIVATE_KEY_PEM || process.env.KALSHI_PRIVATE_KEY || '';
if (!PEM && process.env.KALSHI_PRIVATE_KEY_FILE) {
  try { PEM = fs.readFileSync(process.env.KALSHI_PRIVATE_KEY_FILE, 'utf8'); } catch { PEM = ''; }
}
if (PEM.includes('\\n')) PEM = PEM.replace(/\\n/g, '\n');
const ALLOW_TRADES = process.env.ALLOW_DEMO_TRADES === 'true';
const configured = Boolean(KEY_ID && PEM);
// Never send authentication headers to a URL merely containing a demo hostname.
// Only the two documented HTTPS demo endpoints, at the exact API path, qualify.
function isAllowedDemoBase(base) {
  try {
    const url = new URL(base);
    return url.protocol === 'https:' &&
      ['external-api.demo.kalshi.co', 'demo-api.kalshi.co'].includes(url.hostname) &&
      !url.port && !url.username && !url.password && !url.search && !url.hash &&
      url.pathname === '/trade-api/v2';
  } catch {
    return false;
  }
}
const isDemoBase = isAllowedDemoBase(BASE);

function sign(method, path) {
  const ts = String(Date.now());
  const rel = String(path || '').startsWith('/') ? path : '/' + path;
  const signPath = rel.startsWith('/trade-api/') ? rel.split('?')[0] : new URL(BASE + rel).pathname;
  const key = crypto.createPrivateKey(PEM);
  const msg = Buffer.from(ts + method.toUpperCase() + signPath, 'utf8');
  const sig = (key.asymmetricKeyType === 'ed25519'
    ? crypto.sign(null, msg, key)
    : crypto.sign('sha256', msg, { key, padding: crypto.constants.RSA_PKCS1_PSS_PADDING, saltLength: crypto.constants.RSA_PSS_SALTLEN_DIGEST })
  ).toString('base64');
  return { 'KALSHI-ACCESS-KEY': KEY_ID, 'KALSHI-ACCESS-SIGNATURE': sig, 'KALSHI-ACCESS-TIMESTAMP': ts };
}

async function main() {
  console.log('demo-reconcile (session 1e572744) — dry-run unless --live with rotated key');
  console.log(`  base: ${BASE}`);
  console.log(`  base_is_demo: ${isDemoBase} (must be true; production base is refused)`);
  console.log(`  key_id_present: ${Boolean(KEY_ID)} (value never printed)`);
  console.log(`  private_key_present: ${Boolean(PEM)} (value never printed)`);
  console.log(`  configured: ${configured}`);
  console.log(`  ALLOW_DEMO_TRADES: ${ALLOW_TRADES} (this checker is read-only; 'true' warns)`);
  if (ALLOW_TRADES) console.log('  WARNING: ALLOW_DEMO_TRADES=true is set. This script still places no orders, but review server env before any other signer runs.');

  if (!isDemoBase) {
    console.log('  REFUSED: base is not the demo environment. Set KALSHI_API_BASE to the demo URL.');
    process.exit(0);
  }
  if (!configured) {
    console.log('  status: NOT CONFIGURED — no network call made. To enable: rotate the exposed key, then set KALSHI_API_KEY_ID + KALSHI_PRIVATE_KEY_PEM in server env only (see https://docs.kalshi.com/getting_started/api_keys).');
    process.exit(0);
  }
  if (CHECK) {
    try {
      const key = crypto.createPrivateKey(PEM);
      console.log(`  pem_parses: true (type=${key.asymmetricKeyType})`);
      // Prove signing works offline without any network call.
      const h = sign('GET', '/portfolio/balance');
      console.log(`  offline_sign_ok: ${Boolean(h['KALSHI-ACCESS-SIGNATURE'])} (signature not printed)`);
    } catch (e) {
      console.log(`  pem_parses: false (${String(e.message || e).slice(0, 120)})`);
    }
  }
  if (!LIVE) {
    console.log('  status: DRY-RUN complete — no network call made. Pass --live to attempt one signed GET /portfolio/balance.');
    process.exit(0);
  }
  // Live path: exactly one read-only signed GET. No orders, ever.
  try {
    const headers = Object.assign({ Accept: 'application/json' }, sign('GET', '/portfolio/balance'));
    const res = await fetch(BASE + '/portfolio/balance', { headers, redirect: 'error', signal: AbortSignal.timeout(15000) });
    const text = await res.text();
    let json = null;
    try { json = JSON.parse(text); } catch { json = null; }
    console.log(`  live_balance_status: ${res.status}`);
    if (json) {
      // Print only balance-shaped fields; never echo the full body blindly.
      const b = json.balance || json;
      console.log(`  balance_fields: ${Object.keys(b).slice(0, 12).join(', ')}`);
    } else {
      console.log(`  live_balance_body: ${text.slice(0, 300)}`);
    }
    console.log('  reconciliation note: compare demo balance/positions against data/live/portfolio.json (paper). They are separate systems until a rotated key is configured; paper P&L is never presented as demo-account P&L.');
  } catch (e) {
    console.log(`  live_balance_failed: ${String(e.message || e).slice(0, 200)}`);
  }
}

main();

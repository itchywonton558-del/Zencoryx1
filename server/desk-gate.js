/**
 * Fail-closed gate for signed / private Kalshi DEMO account routes.
 *
 * Why: the signing credentials (KALSHI_KEY_ID + private key) live in server env on the
 * deployed proxies. Any signed route that is reachable without a caller check therefore
 * exposes the demo account (balance, positions, orders, fills) to anyone who knows the URL.
 * Verified live 2026-12-15 (finding F-45-01 in COORDINATION.md / tools/connected-tools.html).
 *
 * Rule: signed routes answer only when the server env has DESK_ACCESS_TOKEN set AND the
 * caller presents it as `x-desk-token: <token>` or `Authorization: Bearer <token>`.
 * With no token configured the routes are LOCKED (403) — never open by default.
 * Public market-data routes are unaffected (Kalshi serves them without auth:
 * https://docs.kalshi.com/getting_started/quick_start_market_data).
 *
 * Zero dependencies; CommonJS so both server/index.js (Express) and the plain
 * (req, res) handlers in api/*.js can require it.
 */
'use strict';
const crypto = require('crypto');

function tokenFromRequest(req) {
  const h = (req && req.headers) || {};
  const direct = h['x-desk-token'];
  if (direct) return String(Array.isArray(direct) ? direct[0] : direct).trim();
  const auth = h['authorization'] || h['Authorization'] || '';
  const m = /^Bearer\s+(.+)$/i.exec(String(auth));
  return m ? m[1].trim() : '';
}

function tokenConfigured() {
  return Boolean(process.env.DESK_ACCESS_TOKEN && String(process.env.DESK_ACCESS_TOKEN).trim());
}

function tokenValid(req) {
  const expected = String(process.env.DESK_ACCESS_TOKEN || '').trim();
  if (!expected) return false;
  const got = tokenFromRequest(req);
  if (!got) return false;
  const a = Buffer.from(got);
  const b = Buffer.from(expected);
  if (a.length !== b.length) return false;
  try { return crypto.timingSafeEqual(a, b); } catch { return false; }
}

/**
 * Decide whether a signed/private route may run for this request.
 * Returns { status: 0, body: null } when allowed, otherwise { status, body } to send.
 */
function privateRouteDecision(req) {
  if (!tokenConfigured()) {
    return {
      status: 403,
      body: {
        error: 'private_routes_locked',
        detail: 'Signed demo-account routes are disabled until DESK_ACCESS_TOKEN is set on the server. Public market-data endpoints remain available.',
        source: 'https://docs.kalshi.com/getting_started/api_keys'
      }
    };
  }
  if (!tokenValid(req)) {
    return {
      status: 401,
      body: {
        error: 'invalid_desk_token',
        detail: 'Send the server-side DESK_ACCESS_TOKEN as the x-desk-token header or Authorization: Bearer <token>.'
      }
    };
  }
  return { status: 0, body: null };
}

module.exports = { privateRouteDecision, tokenConfigured, tokenValid, tokenFromRequest };

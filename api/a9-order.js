// Explicitly gated demo-order template. No order was submitted by this session.
// Set KALSHI_ALLOW_DEMO_ORDERS=1 only after key rotation, risk-limit review, and audit testing.
// Official docs: https://docs.kalshi.com/api-reference/orders/create-order-v2
const crypto = require('crypto');
const { signingConfig, signedFetch } = require('./a9-signing');
const { privateRouteDecision } = require('../server/desk-gate.js');

function buildV2OrderPayload(b) {
  const ticker = String((b && b.ticker) || '');
  const side = String((b && b.side) || '').toLowerCase();
  const count = Number((b && b.count) || 0);
  const price = Number((b && b.price) || 0);
  // Official Create Order (V2) requires single-book side "bid" or "ask" (quoted from YES side).
  // https://docs.kalshi.com/api-reference/orders/create-order-v2
  if (!/^[A-Za-z0-9._~-]+$/.test(ticker) || !['bid', 'ask'].includes(side) || !Number.isInteger(count) || count < 1 || count > 10 || !(price > 0 && price < 1)) {
    return null;
  }
  return {
    ticker,
    side,
    count: count.toFixed(2),
    price: price.toFixed(4),
    time_in_force: 'good_till_canceled',
    self_trade_prevention_type: 'taker_at_cross',
    client_order_id: crypto.randomUUID()
  };
}

const handler = async (req, res) => {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'content-type, authorization, x-desk-token');
  if (req.method === 'OPTIONS') { res.status(204).end(); return; }
  if (req.method !== 'POST') { res.status(405).json({ error: 'POST only' }); return; }
  if (process.env.KALSHI_ALLOW_DEMO_ORDERS !== '1' || !signingConfig().configured) {
    res.status(503).json({ executionEnabled: false, error: 'demo order execution disabled; rotated key and kill-switch review required', source: 'https://docs.kalshi.com/api-reference/orders/create-order-v2' });
    return;
  }
  // F-45-01 (2026-12-15): order placement requires the caller DESK_ACCESS_TOKEN as well.
  const gate = privateRouteDecision(req);
  if (gate.status) { res.status(gate.status).json(gate.body); return; }
  const payload = buildV2OrderPayload(req.body || {});
  if (!payload) {
    res.status(400).json({ error: 'invalid demo order parameters: V2 requires ticker, side (bid|ask), integer count 1-10, price 0<p<1' });
    return;
  }
  try {
    const r = await signedFetch('POST', '/portfolio/events/orders', payload);
    res.status(r.status).setHeader('Content-Type', 'application/json').send(r.body);
  } catch (e) {
    res.status(502).json({ error: 'upstream_unavailable', detail: String(e) });
  }
};
handler.buildV2OrderPayload = buildV2OrderPayload;
module.exports = handler;

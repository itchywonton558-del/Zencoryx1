// Explicitly gated demo-order template. No order was submitted by this session.
// Set KALSHI_ALLOW_DEMO_ORDERS=1 only after key rotation, risk-limit review, and audit testing.
// Official docs: https://docs.kalshi.com/getting_started/quick_start_create_order
const crypto = require('crypto');
const { signingConfig, signedFetch } = require('./a9-signing');

module.exports = async (req, res) => {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'content-type');
  if (req.method === 'OPTIONS') { res.status(204).end(); return; }
  if (req.method !== 'POST') { res.status(405).json({ error: 'POST only' }); return; }
  if (process.env.KALSHI_ALLOW_DEMO_ORDERS !== '1' || !signingConfig().configured) {
    res.status(503).json({ executionEnabled: false, error: 'demo order execution disabled; rotated key and kill-switch review required', source: 'https://docs.kalshi.com/getting_started/quick_start_create_order' });
    return;
  }
  const b = req.body || {};
  const ticker = String(b.ticker || '');
  const side = String(b.side || '');
  const count = Number(b.count || 0);
  const price = Number(b.price || 0);
  // Official Create Order (V2) requires single-book side "bid" or "ask" (quoted from YES side).
  // https://docs.kalshi.com/api-reference/orders/create-order-v2
  if (!/^[A-Za-z0-9._~-]+$/.test(ticker) || !['bid', 'ask'].includes(side) || !Number.isInteger(count) || count < 1 || count > 10 || !(price > 0 && price < 1)) {
    res.status(400).json({ error: 'invalid demo order parameters: V2 requires ticker, side (bid|ask), integer count 1-10, price 0<p<1' });
    return;
  }
  const payload = {
    ticker,
    side,
    count: String(count),
    price: price.toFixed(4),
    time_in_force: 'good_till_canceled',
    self_trade_prevention_type: 'taker_at_cross',
    client_order_id: crypto.randomUUID()
  };
  try {
    const r = await signedFetch('POST', '/portfolio/events/orders', payload);
    res.status(r.status).setHeader('Content-Type', 'application/json').send(r.body);
  } catch (e) {
    res.status(502).json({ error: 'upstream_unavailable', detail: String(e) });
  }
};

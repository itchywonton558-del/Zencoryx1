// Vercel / Node read-only proxy for Kalshi public demo market data.
// No credentials, portfolio paths, or order paths are accepted.
const BASE = 'https://external-api.demo.kalshi.co/trade-api/v2';
const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, OPTIONS',
  'Access-Control-Allow-Headers': 'content-type'
};

module.exports = async (req, res) => {
  Object.entries(CORS).forEach(([k, v]) => res.setHeader(k, v));
  if (req.method === 'OPTIONS') { res.status(204).end(); return; }
  if (req.method !== 'GET') { res.status(405).json({ error: 'GET only' }); return; }
  const raw = String(req.query.path || '/markets?limit=100&status=open&mve_filter=exclude');
  const safe = /^\/(markets|events|series)(\/[A-Za-z0-9._~-]+)*(\/orderbook|\/candlesticks|\/trades)?(\?[A-Za-z0-9._~&=%,+-]*)?$/.test(raw);
  if (!safe || raw.includes('..') || raw.includes('portfolio')) {
    res.status(400).json({ error: 'path not allowed' });
    return;
  }
  try {
    const upstream = BASE + raw;
    const r = await fetch(upstream, { headers: { Accept: 'application/json' } });
    const text = await r.text();
    res.status(r.status)
      .setHeader('Content-Type', 'application/json')
      .setHeader('Cache-Control', 'public, max-age=5')
      .setHeader('X-Data-Source', upstream)
      .setHeader('X-Auth-Used', 'none')
      .send(text);
  } catch (e) {
    res.status(502).json({ error: 'upstream_unavailable', detail: String(e) });
  }
};

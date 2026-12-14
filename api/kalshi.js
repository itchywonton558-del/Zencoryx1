// Vercel serverless proxy for PUBLIC Kalshi demo market data (no key required).
// Why: browsers on some hosts/networks cannot call *.kalshi.co directly (CORS/TLS).
// This forwards only an allowlist of read-only public paths from the official docs:
//   GET /markets, /markets/{ticker}, /markets/{ticker}/orderbook,
//   /events, /series/{ticker}, /series/{s}/markets/{t}/candlesticks
// Docs: https://docs.kalshi.com/getting_started/demo_env
// On GitHub Pages this folder is ignored (static hosting) — harmless.
const BASE = (process.env.KALSHI_API_BASE || 'https://external-api.demo.kalshi.co/trade-api/v2').replace(/\/+$/, '');
const ALLOW = [
  /^\/markets(\?.*)?$/,
  /^\/markets\/[A-Za-z0-9._-]+\/?(\?.*)?$/,
  /^\/markets\/[A-Za-z0-9._-]+\/orderbook(\?.*)?$/,
  /^\/events(\?.*)?$/,
  /^\/series\/[A-Za-z0-9._-]+(\?.*)?$/,
  /^\/series\/[A-Za-z0-9._-]+\/markets\/[A-Za-z0-9._-]+\/candlesticks(\?.*)?$/,
];
export default async function handler(req, res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, OPTIONS');
  if (req.method === 'OPTIONS') return res.status(204).end();
  if (req.method !== 'GET') return res.status(405).json({ error: 'GET only' });
  let path = (req.query && req.query.path) || '';
  try { path = decodeURIComponent(String(path)); } catch (e) { return res.status(400).json({ error: 'bad path encoding' }); }
  if (!path.startsWith('/') || path.includes('..') || path.includes('//') || path.includes('\\')) {
    return res.status(400).json({ error: 'path must start with / and contain no traversal' });
  }
  if (!ALLOW.some((r) => r.test(path))) return res.status(403).json({ error: 'path not allowlisted', path });
  try {
    const upstream = await fetch(BASE + path, { headers: { Accept: 'application/json', 'User-Agent': 'zencoryx-kalshi-demo-proxy/1.0' } });
    const text = await upstream.text();
    res.setHeader('Content-Type', 'application/json');
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('X-Kalshi-Upstream', BASE);
    return res.status(upstream.status).send(text);
  } catch (e) {
    return res.status(502).json({ error: 'upstream fetch failed', detail: String(e && e.message || e) });
  }
}

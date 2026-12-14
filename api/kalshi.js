const BASE = 'https://external-api.demo.kalshi.co';
const ALLOWED_PATH = /^\/trade-api\/v2\/(markets|events|series)(\/|$)/;

module.exports = async (req, res) => {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, OPTIONS');
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  if (req.method === 'OPTIONS') { res.status(204).end(); return; }
  if (req.method !== 'GET') { res.status(405).send(JSON.stringify({ error: 'GET only' })); return; }

  const raw = String(req.query.path || '/trade-api/v2/markets?limit=200');
  let target;
  try { target = new URL(raw, BASE); } catch { res.status(400).send(JSON.stringify({ error: 'Invalid path' })); return; }
  if (target.origin !== BASE || !ALLOWED_PATH.test(target.pathname)) {
    res.status(400).send(JSON.stringify({ error: 'Only public Kalshi demo market, event, and series reads are allowed.' }));
    return;
  }

  try {
    const upstream = await fetch(target.toString(), {
      headers: { Accept: 'application/json' },
      signal: AbortSignal.timeout(10000)
    });
    res.status(upstream.status).send(await upstream.text());
  } catch (error) {
    res.status(502).send(JSON.stringify({ error: 'Kalshi demo read failed', detail: error.message }));
  }
};

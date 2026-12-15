// Vercel serverless bridge: browser -> Supabase inserts using a SERVER-ONLY service key.
// Required env (set in Vercel project settings, never in repo/browser):
//   SUPABASE_URL=https://<ref>.supabase.co
//   SUPABASE_SERVICE_ROLE_KEY=<secret>
// Until set, returns 503 honestly; the dashboard keeps data in localStorage + CSV.
// Allowlist tables match the provisioned schema (project zencoryx-kalshi-demo).
import gate from '../server/desk-gate.js';
const TABLES = new Set(['kalshi_markets','kalshi_price_ticks','kalshi_alerts','kalshi_simulated_trades','kalshi_resolutions','kalshi_portfolio_snapshots']);
export default async function handler(req, res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization, x-desk-token');
  if (req.method === 'OPTIONS') return res.status(204).end();
  if (req.method !== 'POST') return res.status(405).json({ error: 'POST only' });
  const url = process.env.SUPABASE_URL, key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) return res.status(503).json({ error: 'sync not configured: set SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY in server env (never in browser)' });
  // F-641-01: fail-closed gate prevents unauthenticated Supabase writes when service key is configured.
  const decided = gate.privateRouteDecision(req);
  if (decided.status) return res.status(decided.status).json(decided.body);
  const body = req.body && typeof req.body === 'object' ? req.body : {};
  const table = String(body.table || '');
  const row = body.row;
  if (!TABLES.has(table)) return res.status(403).json({ error: 'table not allowlisted', table });
  if (!row || typeof row !== 'object' || Array.isArray(row)) return res.status(400).json({ error: 'row object required' });
  try {
    const r = await fetch(url.replace(/\/+$/, '') + '/rest/v1/' + table, {
      method: 'POST',
      headers: { apikey: key, Authorization: 'Bearer ' + key, 'Content-Type': 'application/json', Prefer: 'return=minimal' },
      body: JSON.stringify(row),
    });
    const text = await r.text();
    return res.status(r.ok ? 201 : 502).json(r.ok ? { ok: true, table } : { ok: false, table, status: r.status, detail: text.slice(0, 300) });
  } catch (e) {
    return res.status(502).json({ error: 'supabase fetch failed', detail: String(e && e.message || e) });
  }
}

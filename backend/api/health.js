import { kalshiRequest, loadPrivateKey } from '../lib/kalshi.mjs';
import { applyCors, requireMethod, sendError, sendJson, withMeta } from '../lib/http.mjs';

export default async function handler(req, res) {
  try {
    applyCors(req, res);
    if (req.method === 'OPTIONS') return sendJson(res, 204, {});
    requireMethod(req, ['GET']);
    let privateKey = null;
    let keyValid = true;
    try { privateKey = loadPrivateKey(); } catch { keyValid = false; }
    const payload = {
      ok: keyValid,
      service: 'zencoryx-kalshi-demo-api',
      version: 1,
      demo_only: true,
      auth_configured: Boolean(process.env.KALSHI_KEY_ID && privateKey),
      persistence_configured: Boolean(process.env.SUPABASE_URL && process.env.SUPABASE_SERVICE_ROLE_KEY),
      orders_enabled: process.env.DESK_DEMO_TRADING_ENABLED === 'true',
      server_time: new Date().toISOString(),
    };
    if (req.query?.probe === '1') {
      const upstream = await kalshiRequest('/markets?limit=1&status=open');
      return sendJson(res, 200, { ...payload, upstream: withMeta(upstream, { count: upstream.data.markets?.length ?? null }) });
    }
    return sendJson(res, 200, payload);
  } catch (error) {
    return sendError(res, error);
  }
}

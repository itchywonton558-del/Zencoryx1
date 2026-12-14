import { cached, kalshiRequest, pickQuery } from '../lib/kalshi.mjs';
import { applyCors, requireMethod, sendError, sendJson, withMeta } from '../lib/http.mjs';

export default async function handler(req, res) {
  try {
    applyCors(req, res);
    if (req.method === 'OPTIONS') return sendJson(res, 204, {});
    requireMethod(req, ['GET']);
    const params = pickQuery(req.query, ['limit', 'cursor', 'status', 'series_ticker', 'with_nested_markets']);
    if (!params.has('limit')) params.set('limit', '200');
    if (!params.has('with_nested_markets')) params.set('with_nested_markets', 'true');
    const route = `/events?${params}`;
    const result = await cached(route, 4_000, () => kalshiRequest(route));
    return sendJson(res, 200, withMeta(result));
  } catch (error) {
    return sendError(res, error);
  }
}

import { ApiError, assertTicker, cached, kalshiRequest } from '../lib/kalshi.mjs';
import { applyCors, requireMethod, sendError, sendJson, withMeta } from '../lib/http.mjs';

export default async function handler(req, res) {
  try {
    applyCors(req, res);
    if (req.method === 'OPTIONS') return sendJson(res, 204, {});
    requireMethod(req, ['GET']);
    const ticker = assertTicker(req.query?.ticker);
    const depth = String(req.query?.depth ?? '25');
    if (!/^(0|[1-9]\d?|100)$/.test(depth)) throw new ApiError(400, 'invalid_depth', 'Depth must be 0 or an integer from 1 to 100.');
    const route = `/markets/${encodeURIComponent(ticker)}/orderbook?depth=${depth}`;
    const result = await cached(route, 2_000, () => kalshiRequest(route));
    return sendJson(res, 200, withMeta(result, { ticker }));
  } catch (error) {
    return sendError(res, error);
  }
}

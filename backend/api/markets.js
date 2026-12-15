import { cached, kalshiRequest, pickQuery } from '../lib/kalshi.mjs';
import { applyCors, requireMethod, sendError, sendJson, withMeta } from '../lib/http.mjs';

export default async function handler(req, res) {
  try {
    applyCors(req, res);
    if (req.method === 'OPTIONS') return sendJson(res, 204, {});
    requireMethod(req, ['GET']);
    const params = pickQuery(req.query, [
      'limit', 'cursor', 'status', 'event_ticker', 'tickers', 'series_ticker',
      'min_close_ts', 'max_close_ts', 'min_settled_ts', 'max_settled_ts', 'mve_filter',
    ]);
    if (!params.has('limit')) params.set('limit', '100');
    if (params.has('tickers') && params.get('tickers').length > 8_000) {
      return sendJson(res, 400, { error: { code: 'too_many_tickers', message: 'Ticker list is too large.' } });
    }
    const route = `/markets?${params}`;
    const result = await cached(route, 3_000, () => kalshiRequest(route));
    return sendJson(res, 200, withMeta(result));
  } catch (error) {
    return sendError(res, error);
  }
}

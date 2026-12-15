import { ApiError, assertTicker, cached, kalshiRequest } from '../lib/kalshi.mjs';
import { applyCors, requireMethod, sendError, sendJson, withMeta } from '../lib/http.mjs';

export default async function handler(req, res) {
  try {
    applyCors(req, res);
    if (req.method === 'OPTIONS') return sendJson(res, 204, {});
    requireMethod(req, ['GET']);
    const ticker = assertTicker(req.query?.ticker);
    const series = assertTicker(req.query?.series_ticker, 'series_ticker');
    const now = Math.floor(Date.now() / 1000);
    const end = Number(req.query?.end_ts || now);
    const start = Number(req.query?.start_ts || end - 3600);
    const period = Number(req.query?.period_interval || 1);
    if (![1, 60, 1440].includes(period)) throw new ApiError(400, 'invalid_period', 'period_interval must be 1, 60, or 1440 minutes.');
    if (!Number.isSafeInteger(start) || !Number.isSafeInteger(end) || start < 0 || end <= start || end - start > period * 60 * 5000) {
      throw new ApiError(400, 'invalid_time_range', 'Candlestick range must use Unix seconds and span at most 5,000 periods.');
    }
    const route = `/series/${encodeURIComponent(series)}/markets/${encodeURIComponent(ticker)}/candlesticks?start_ts=${start}&end_ts=${end}&period_interval=${period}`;
    const result = await cached(route, 5_000, () => kalshiRequest(route));
    return sendJson(res, 200, withMeta(result, { ticker, series_ticker: series }));
  } catch (error) {
    return sendError(res, error);
  }
}

import { API, TOPICS, bookUrl, candleUrl, marketUrl, number, seriesOf } from './strategy.mjs';
import { request } from './account.mjs';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
export async function publicGet(path, fetcher = fetch) { const r = await request(path, { base: API, fetcher }); if (!r.ok) throw new Error(`Kalshi public HTTP ${r.status}`); return r.data; }
export function cleanMarket(raw, previous = {}) {
  if (!raw?.ticker) return null;
  const val = (field) => number(raw[field]);
  const volume = val('volume_fp'), last = val('last_price_dollars'), notional = val('notional_value_dollars');
  return { ticker: raw.ticker, event_ticker: raw.event_ticker, event_title: previous.event_title || null, topic: previous.topic || null, title: raw.title || previous.title || null, yes_sub_title: raw.yes_sub_title || previous.yes_sub_title || null, status: raw.status || null, result: raw.result || null, close_time: raw.close_time || null, updated_time: raw.updated_time || null, last, yes_bid: val('yes_bid_dollars'), yes_ask: val('yes_ask_dollars'), no_bid: val('no_bid_dollars'), no_ask: val('no_ask_dollars'), volume, volume24h: val('volume_24h_fp'), open_interest: val('open_interest_fp'), notional, volume_notional: volume !== null && notional !== null ? Math.round(volume * notional * 100) / 100 : null, est_traded_dollars: volume !== null && last !== null ? Math.round(volume * last * 100) / 100 : null, oi_notional: val('open_interest_fp') !== null && notional !== null ? Math.round(val('open_interest_fp') * notional * 100) / 100 : null, exchange_index: val('exchange_index'), kalshi_url: previous.kalshi_url || (raw.event_ticker ? `https://kalshi.com/events/${encodeURIComponent(raw.event_ticker)}` : null), api_url: marketUrl(raw.ticker), series_ticker: previous.series_ticker || seriesOf(raw), rules_primary: raw.rules_primary || previous.rules_primary || null };
}
export function selectMarkets(markets, perTopic = 8) { const out = []; for (const topic of TOPICS) { const rows = markets.filter((m) => m.topic === topic).sort((a, b) => (b.est_traded_dollars ?? -1) - (a.est_traded_dollars ?? -1) || (b.volume_notional ?? -1) - (a.volume_notional ?? -1) || a.ticker.localeCompare(b.ticker)); const seen = new Set(); for (const m of rows) { if (seen.has(m.event_ticker)) continue; seen.add(m.event_ticker); out.push(m); if (seen.size >= perTopic) break; } } return out; }
export async function collectPublic(markets, { fetcher = fetch, now = Math.floor(Date.now() / 1000), candleCount = 2 } = {}) {
  const selected = selectMarkets(markets); const warnings = []; const fresh = [], orderbooks = {}, candles = {};
  for (const topic of TOPICS) {
    const group = selected.filter((m) => m.topic === topic); if (!group.length) continue;
    try { const r = await publicGet(`/markets?tickers=${encodeURIComponent(group.map((m) => m.ticker).join(','))}`, fetcher); const by = new Map((r.markets || []).map((m) => [m.ticker, m])); for (const m of group) { const raw = by.get(m.ticker); if (raw) fresh.push(cleanMarket(raw, m)); else warnings.push({ ticker: m.ticker, reason: 'market absent from bulk response' }); } }
    catch (e) { warnings.push({ topic, reason: String(e.message).slice(0, 160) }); }
    await sleep(120);
  }
  const bookTargets = [...selected.filter((m, i, all) => all.findIndex((n) => n.topic === m.topic) === i)];
  for (const m of bookTargets) { try { const raw = await publicGet(`/markets/${encodeURIComponent(m.ticker)}/orderbook?depth=10`, fetcher); orderbooks[m.ticker] = { ...raw, fetchedAt: now, source_url: bookUrl(m.ticker) }; } catch (e) { warnings.push({ ticker: m.ticker, reason: `orderbook: ${String(e.message).slice(0, 120)}` }); } await sleep(120); }
  for (const topic of TOPICS) for (const m of selected.filter((x) => x.topic === topic).slice(0, candleCount)) {
    const series = seriesOf(m); if (!series) continue; const start = now - 7 * 86400; const url = candleUrl(series, m.ticker, start, now); if (!url) continue;
    try { const r = await publicGet(url.replace(API, ''), fetcher); const pts = (r.candlesticks || []).flatMap((c) => { const t = number(c.end_period_ts), last = number(c.price?.close_dollars); if (t === null || last === null) return []; return [{ t, last, bid: number(c.yes_bid?.close_dollars), ask: number(c.yes_ask?.close_dollars), source: 'official-candle', url }]; }); candles[m.ticker] = { fetchedAt: now, source_url: url, points: pts }; }
    catch (e) { warnings.push({ ticker: m.ticker, reason: `candles: ${String(e.message).slice(0, 120)}` }); }
    await sleep(140);
  }
  return { generatedAt: now, markets: fresh.length ? fresh : null, orderbooks, candles, warnings };
}

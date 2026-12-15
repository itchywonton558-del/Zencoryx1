import { API, TOPICS, bookUrl, candleUrl, marketUrl, number, seriesOf } from './strategy.mjs';
import { request } from './account.mjs';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const finite = number;
const dollars = (volume, notional) => volume === null || notional === null ? null : Math.round(volume * notional * 100) / 100;
export async function publicGet(path, fetcher = fetch) { for (let attempt=0; attempt<3; attempt++) { const r = await request(path, { base: API, fetcher }); if (r.ok) return r.data; if (![429,500,502,503,504].includes(r.status) || attempt===2) throw new Error(`Kalshi public HTTP ${r.status}`); const retry = Number(r.retryAfter); await sleep(Number.isFinite(retry) ? Math.min(3000,Math.max(200,retry*1000)) : 300*(attempt+1)); } }

export function scopeTopic(m) {
  const ticker = String(m?.series_ticker || m?.event_ticker || m?.ticker || '').toUpperCase();
  const title = `${m?.event_title || ''} ${m?.title || ''}`;
  if (/^(?:KX)?(?:AAAGAS|DIESEL|GASOLINE|GASPRICE|PETROL)/i.test(ticker) || (/gasoline|diesel|\bgas prices?\b|pump prices?/i.test(title) && !/natural gas|gas stove|gas ban/i.test(title))) return 'gas';
  if (/^(?:KX)?(?:BTC|ETH|SOL|XRP|DOGE|CRYPTO|BITCOIN|ETHEREUM|SATOSHI)(?:$|[0-9_-]|PRICE|MAX|MIN|[DMWHQY](?:$|[0-9_-]))/i.test(ticker) || /\b(bitcoin|ethereum|solana|ripple|dogecoin|crypto|blockchain|stablecoin)\b/i.test(title)) return 'crypto';
  if (/^(?:KX)?(?:PGA|LPGA|GOLF|RYDER|LIV(?:COMPETE|OCCUR))/i.test(ticker) || /\bgolf\b|\bPGA\b|\bLPGA\b|\bLIV golf\b|masters tournament|ryder cup|open championship/i.test(title)) return 'golf';
  if (/^(?:KX)?(?:CITRINI|HORMUZNORM|USOPENAI)/i.test(ticker)) return null;
  if (/election|electoral|nominee|nomination|governorship|gubernatorial|mayoral|mayor|senate|congressional|parliament|midterms?|referendum|ballot|voter|popular vote|presidential|primary election/i.test(title) || /^(?:KX)?(?:PRESNOM|VPRESNOM|GOV|MAYOR|SENATE|CONGRESS|ELECTION|PERUPRES|FRENCHPRES|GREECEPARLI|PARAGUAYSENATE)/i.test(ticker) || /^RSENATESEATS/i.test(ticker)) return 'elections';
  if (/oscar|academy award|grammy|emmy|tony award|rotten tomatoes|box office|movie|film|album|billboard|song|celebrity|taylor swift|nobel.*prize|coachella|eurovision|netflix|streaming|tv series|season|award show|festival|pop culture|GTA|grand theft auto|SNL|simpsons|jumanji|avengers|werwulf|stranger things|super bowl.*(?:halftime|headline)|actors?/i.test(title) || /^(?:KX)?(?:RT|OSCAR|GRAMMY|EMMY|GTA|TVSEASON|SHOWENDS|MEDIARELEASE|ARTISTCOLLAB|NOBEL)/i.test(ticker)) return 'culture';
  return null;
}

export function cleanMarket(raw, previous = {}) {
  if (!raw?.ticker) return null;
  const val = (field) => finite(raw[field]);
  const volume = val('volume_fp'), last = val('last_price_dollars'), notional = val('notional_value_dollars'), volume24h = val('volume_24h_fp'), open = val('open_interest_fp');
  const topic = scopeTopic({ ...previous, ...raw }) || previous.topic || null;
  return { ticker: raw.ticker, event_ticker: raw.event_ticker || previous.event_ticker || null, event_title: previous.event_title || null, topic, title: raw.title || previous.title || null, yes_sub_title: raw.yes_sub_title || previous.yes_sub_title || null, status: raw.status || previous.status || null, result: raw.result || null, close_time: raw.close_time || previous.close_time || null, updated_time: raw.updated_time || previous.updated_time || null, last, yes_bid: val('yes_bid_dollars'), yes_ask: val('yes_ask_dollars'), no_bid: val('no_bid_dollars'), no_ask: val('no_ask_dollars'), volume, volume24h, open_interest: open, notional, volume_notional: dollars(volume, notional), dollar_volume_24h: dollars(volume24h, notional), est_traded_dollars: volume !== null && last !== null ? Math.round(volume * last * 100) / 100 : null, oi_notional: dollars(open, notional), exchange_index: val('exchange_index'), kalshi_url: previous.kalshi_url || (raw.event_ticker ? `https://kalshi.com/events/${encodeURIComponent(raw.event_ticker)}` : null), api_url: marketUrl(raw.ticker), series_ticker: raw.series_ticker || previous.series_ticker || seriesOf(raw), rules_primary: raw.rules_primary || previous.rules_primary || null };
}

const activity = (m) => finite(m?.dollar_volume_24h) ?? finite(m?.volume24h) ?? finite(m?.volume_24h_fp) ?? -1;
const lifetime = (m) => finite(m?.lifetime_dollar_volume) ?? finite(m?.volume_notional) ?? finite(m?.volume) ?? finite(m?.volume_fp) ?? -1;
const compareMarkets = (a, b) => (Number(b.status === 'active') - Number(a.status === 'active')) || (activity(b) - activity(a)) || (lifetime(b) - lifetime(a)) || String(a.ticker).localeCompare(String(b.ticker));

export function terminalMarkets(snapshot, contracts = {}) {
  if (!snapshot?.meta?.complete_scan || !Array.isArray(snapshot.events)) return [];
  const list = [];
  for (const e of snapshot.events) {
    if (!e?.event_ticker || !TOPICS.includes(e.topic)) continue;
    const all = (contracts[e.event_ticker] || []).filter((m) => m?.ticker && m.status === 'active');
    const fromSnapshot = (snapshot.markets || []).filter((m) => m.event_ticker === e.event_ticker && m.status === 'active');
    const index = new Map([...fromSnapshot, ...all].map((m) => [m.ticker, m]));
    const candidates = [...index.values()].sort(compareMarkets);
    const leader = candidates[0]; if (!leader) continue;
    const context = { topic: e.topic, event_title: e.title, event_ticker: e.event_ticker, series_ticker: e.series_ticker, kalshi_url: e.website_url || null };
    const row = cleanMarket(leader, context); if (!row) continue;
    row.topic = e.topic; row.ranking = 'complete-scan-event-24h-notional'; row.event_source = e.source_url || `${API}/events/${encodeURIComponent(e.event_ticker)}?with_nested_markets=true`; row.event_dollar_volume_24h = finite(e.dollar_volume_24h); row.event_lifetime_dollar_volume = finite(e.lifetime_dollar_volume); row.event_estimated_turnover_24h = finite(e.estimated_turnover_24h); row.event_market_count = finite(e.market_count); row.event_rank = finite(e.topic_rank); row.ranking_generated_iso = snapshot.meta.generated_at || null; row.settlement_sources = Array.isArray(e.settlement_sources) ? e.settlement_sources.filter((s) => /^https:\/\//i.test(s?.url || '')).slice(0, 5) : [];
    row.contracts = candidates.slice(0, 8).map((m) => ({ ticker: m.ticker, title: m.title || m.ticker, last: finite(m.last_price_dollars), volume24h: finite(m.volume_24h_fp), dollar_volume_24h: finite(m.dollar_volume_24h), source: marketUrl(m.ticker) }));
    list.push(row);
  }
  return list;
}

export function selectMarkets(markets, perTopic = 5) {
  const out = [];
  for (const topic of TOPICS) {
    const rows = markets.filter((m) => m.topic === topic && (!m.status || m.status === 'active'));
    const ranked = rows.filter((m) => m.ranking === 'complete-scan-event-24h-notional').sort((a, b) => (finite(a.event_rank) ?? 999) - (finite(b.event_rank) ?? 999) || String(a.ticker).localeCompare(String(b.ticker)));
    const fallback = rows.filter((m) => m.ranking !== 'complete-scan-event-24h-notional').sort((a, b) => activity(b) - activity(a) || lifetime(b) - lifetime(a) || (finite(b.est_traded_dollars) ?? -1) - (finite(a.est_traded_dollars) ?? -1) || String(a.ticker).localeCompare(String(b.ticker)));
    const seen = new Set(); for (const m of [...ranked, ...fallback]) { const event = m.event_ticker || m.ticker; if (seen.has(event)) continue; seen.add(event); out.push(m); if (seen.size >= perTopic) break; }
  }
  return out;
}

export async function collectPublic(markets, { fetcher = fetch, now = Math.floor(Date.now() / 1000), candleCount = 2, extraBooks = [], extraMarkets = [] } = {}) {
  const selected = selectMarkets(markets); const warnings = []; const fresh = [], orderbooks = {}, candles = {};
  for (const topic of TOPICS) {
    const group = selected.filter((m) => m.topic === topic); if (!group.length) continue;
    try { const r = await publicGet(`/markets?tickers=${encodeURIComponent(group.map((m) => m.ticker).join(','))}`, fetcher); const by = new Map((r.markets || []).map((m) => [m.ticker, m])); for (const m of group) { const raw = by.get(m.ticker); if (raw) { const row = cleanMarket(raw, m); if (row) fresh.push({ ...m, ...row, topic: m.topic || row.topic }); } else warnings.push({ ticker: m.ticker, reason: 'market absent from bulk response' }); } }
    catch (e) { warnings.push({ topic, reason: String(e.message).slice(0, 160) }); }
    await sleep(120);
  }
  const additional = extraMarkets.filter((m) => m?.ticker && !selected.some((s) => s.ticker === m.ticker)).slice(0, 4);
  if (additional.length) { try { const r = await publicGet(`/markets?tickers=${encodeURIComponent(additional.map((m) => m.ticker).join(','))}`, fetcher); const by = new Map((r.markets || []).map((m) => [m.ticker, m])); for (const m of additional) { const raw = by.get(m.ticker); if (raw) { const row = cleanMarket(raw, m); if (row) fresh.push({ ...m, ...row, topic: m.topic || row.topic }); } } } catch (e) { warnings.push({ topic: 'pending', reason: String(e.message).slice(0, 160) }); } await sleep(120); }
  const bookTargets = [...new Map([...selected.filter((m, i, all) => all.findIndex((n) => n.topic === m.topic) === i), ...extraBooks.filter((m) => m?.ticker).slice(0,4)].map((m) => [m.ticker, m])).values()];
  for (const m of bookTargets) { try { const raw = await publicGet(`/markets/${encodeURIComponent(m.ticker)}/orderbook?depth=10`, fetcher); orderbooks[m.ticker] = { ...raw, fetchedAt: now, fetchedIso: new Date(now * 1000).toISOString(), source_url: bookUrl(m.ticker) }; } catch (e) { warnings.push({ ticker: m.ticker, reason: `orderbook: ${String(e.message).slice(0, 120)}` }); } await sleep(120); }
  for (const topic of TOPICS) for (const m of selected.filter((x) => x.topic === topic).slice(0, candleCount)) {
    const series = seriesOf(m); if (!series) continue; const start = now - 7 * 86400; const url = candleUrl(series, m.ticker, start, now); if (!url) continue;
    try { const r = await publicGet(url.replace(API, ''), fetcher); const pts = (r.candlesticks || []).flatMap((c) => { const t = finite(c.end_period_ts), last = finite(c.price?.close_dollars); if (t === null || last === null) return []; return [{ t, last, bid: finite(c.yes_bid?.close_dollars), ask: finite(c.yes_ask?.close_dollars), source: 'official-candle', url }]; }); candles[m.ticker] = { fetchedAt: now, source_url: url, points: pts }; }
    catch (e) { warnings.push({ ticker: m.ticker, reason: `candles: ${String(e.message).slice(0, 120)}` }); }
    await sleep(140);
  }
  return { generatedAt: now, markets: fresh.length ? fresh : null, orderbooks, candles, warnings };
}

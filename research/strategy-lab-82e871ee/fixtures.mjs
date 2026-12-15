import { TOPICS, SOURCES, normalizeMarket, newState, applySnapshot, makeReport } from './engine.mjs';

export const FIXTURE_START = 1797292800;
const definitions = [
  { topic: 'gas', ticker: 'FIX-GAS-A', event: 'FIX-GAS-E', prices: [0.50, 0.65, 0.60, 0.55], result: 'no' },
  { topic: 'elections', ticker: 'FIX-ELECTION-A', event: 'FIX-ELECTION-E', prices: [0.50, 0.35, 0.40, 0.45], result: 'yes' },
  { topic: 'culture', ticker: 'FIX-CULTURE-A', event: 'FIX-CULTURE-E', prices: [0.50, 0.75, 0.70, 0.74], result: 'yes' },
  { topic: 'crypto', ticker: 'FIX-CRYPTO-A', event: 'FIX-CRYPTO-E', prices: [0.50, 0.35, 0.40, 0.36], result: 'no' },
  { topic: 'golf', ticker: 'FIX-GOLF-A', event: 'FIX-GOLF-E', prices: [0.50, 0.65, 0.60, 0.56], result: 'no' },
];
function raw(d, price, status = 'active') {
  const bid = Number((price - 0.01).toFixed(4)), ask = Number((price + 0.01).toFixed(4));
  return { ticker: d.ticker, event_ticker: d.event, title: `Synthetic ${d.topic} contract`, event_title: `Synthetic ${d.topic} event`, series_ticker: `FIX-${d.topic.toUpperCase()}`, status, result: status === 'finalized' ? d.result : '', last_price_dollars: price.toFixed(4), yes_bid_dollars: bid.toFixed(4), yes_ask_dollars: ask.toFixed(4), no_bid_dollars: (1 - ask).toFixed(4), no_ask_dollars: (1 - bid).toFixed(4), volume_fp: '100.00', notional_value_dollars: '1.0000', updated_time: new Date(FIXTURE_START * 1000).toISOString() };
}
function book(price) { return { orderbook_fp: { yes_dollars: [[(price - 0.01).toFixed(4), '10.00']], no_dollars: [[(1 - price - 0.01).toFixed(4), '10.00']] } }; }
export function fixtureSnapshots() {
  return [0, 1, 2, 3, 4].map((step) => ({ t: FIXTURE_START + step * 60, markets: definitions.map((d) => { const price = d.prices[Math.min(step, 3)]; const m = normalizeMarket(raw(d, price, step === 4 ? 'finalized' : 'active'), d.topic, FIXTURE_START + step * 60, book(price)); m.sourceUrl = SOURCES.markets; m.orderbookUrl = SOURCES.orderbook; m.eventUrl = null; return m; }) }));
}
export function fixtureRun() { let state = newState(); for (const snap of fixtureSnapshots()) state = applySnapshot(state, snap.markets, snap.t).state; return { state, report: makeReport(state, { mode: 'fixture', status: 'synthetic', generatedAt: FIXTURE_START + 240, discovery: { note: 'Deterministic synthetic fixtures; not Kalshi observations or account activity.', topics: TOPICS } }) }; }

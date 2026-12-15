#!/usr/bin/env node
/**
 * Offline self-test for scripts/kalshi/lib.mjs + engine.mjs (no network, no clock).
 * Run: node scripts/kalshi/selftest.mjs
 */
import assert from 'node:assert/strict';
import {
  classifyTopic, parseMarket, eventDollars, detectSwings, modelScore,
  settleTrade, markPosition, parseRssItems, newsSearchUrl, STRATEGY_IDS, round,
  estimateTakerFee, estimateMakerFee,
} from './lib.mjs';
import { newState, applySnapshot, portfolioSummary, tradeBreakdown, CONFIG } from './engine.mjs';

let passed = 0;
function test(name, fn) { fn(); passed++; console.log(`  ok - ${name}`); }

// ---------- classification ----------
test('classifyTopic: official categories map to topics', () => {
  assert.equal(classifyTopic({ category: 'Elections', title: 'Who wins?' }), 'elections');
  assert.equal(classifyTopic({ category: 'Crypto', title: 'BTC above 100k?' }), 'crypto');
  assert.equal(classifyTopic({ category: 'Golf', title: 'Masters winner' }), 'golf');
  assert.equal(classifyTopic({ category: 'Entertainment', title: 'Awards' }), 'culture');
  assert.equal(classifyTopic({ category: 'Social', title: 'Trend' }), 'culture');
  assert.equal(classifyTopic({ category: 'Boilermakers', title: 'Anything' }), null);
});
test('classifyTopic: keyword fallback and tickers', () => {
  assert.equal(classifyTopic({ title: 'National average gas price above $4?', seriesTicker: 'KXGAS' }), 'gas');
  assert.equal(classifyTopic({ title: 'How low will US diesel prices get?', seriesTicker: 'KXDIESELMINY' }), 'gas');
  assert.equal(classifyTopic({ title: 'Will Las Vegas host event?', seriesTicker: 'KXVEGAS' }), null);
  assert.equal(classifyTopic({ title: 'Will Bitcoin hit $150k?', eventTicker: 'KXBTC-26' }), 'crypto');
  assert.equal(classifyTopic({ title: 'The Masters winner', seriesTicker: 'KXMASTERS' }), 'golf');
  assert.equal(classifyTopic({ title: 'Best Picture at the Oscars' }), 'culture');
  assert.equal(classifyTopic({ title: 'Senate control after the midterms' }), 'elections');
});
test('classifyTopic: unrelated events return null (never force a topic)', () => {
  assert.equal(classifyTopic({ category: 'Science and Technology', title: 'Will a supervolcano erupt before 2050?' }), null);
  assert.equal(classifyTopic({ category: 'World', title: 'Will Elon Musk visit Mars in his lifetime?' }), null);
});
test('classifyTopic: ticker false positives rejected and verified series accepted', () => {
  assert.equal(classifyTopic({ title: 'Ethiopia inflation rate above 20%?', seriesTicker: 'KXETHIOPIA' }), null);
  assert.equal(classifyTopic({ title: 'Ethics committee inquiry?', seriesTicker: 'KXETHICS' }), null);
  assert.equal(classifyTopic({ title: 'Solo traveler record?', seriesTicker: 'KXSOLO' }), null);
  assert.equal(classifyTopic({ title: 'Las Vegas Raiders win?', seriesTicker: 'KXNFLVEGAS' }), null);
  assert.equal(classifyTopic({ title: 'Texas gas low?', seriesTicker: 'KXAAAGASMINTX' }), 'gas');
  assert.equal(classifyTopic({ title: 'US diesel low?', seriesTicker: 'KXDIESELMINY' }), 'gas');
  assert.equal(classifyTopic({ title: 'BTC 40k vs 50k?', seriesTicker: 'KXBTC40VS50' }), 'crypto');
  assert.equal(classifyTopic({ title: 'BTC price?', seriesTicker: 'KXBTCPRICE' }), 'crypto');
  assert.equal(classifyTopic({ title: 'ETH daily?', seriesTicker: 'KXETHD' }), 'crypto');
  assert.equal(classifyTopic({ title: 'PGA Round 1 Leader?', seriesTicker: 'KXPGAR1LEAD' }), 'golf');
});

// ---------- market parsing / dollars ----------
const mk = (over = {}) => ({ ...{
  ticker: 'KXTEST-1', event_ticker: 'KXTEST', title: 'Test market', yes_sub_title: 'Yes', no_sub_title: 'No',
  status: 'active', result: '', close_time: '2026-12-31T00:00:00Z', updated_time: '2026-12-14T00:00:00Z',
  last_price_dollars: '0.4200', yes_bid_dollars: '0.4100', yes_ask_dollars: '0.4300', no_bid_dollars: '0.5700', no_ask_dollars: '0.5900',
  volume_fp: '100.00', volume_24h_fp: '10.00', open_interest_fp: '50.00', notional_value_dollars: '1.0000',
  rules_primary: 'Rules', exchange_index: 0,
}, ...over });
test('parseMarket: numeric fields + dollar metrics from official field names', () => {
  const p = parseMarket(mk());
  assert.equal(p.last, 0.42); assert.equal(p.yes_bid, 0.41); assert.equal(p.yes_ask, 0.43);
  assert.equal(p.volume, 100); assert.equal(p.open_interest, 50);
  assert.equal(p.volume_notional, 100); assert.equal(p.est_traded_dollars, 42); assert.equal(p.oi_notional, 50);
  assert.equal(p.api_url, 'https://external-api.demo.kalshi.co/trade-api/v2/markets/KXTEST-1');
});
test('eventDollars: sums across markets', () => {
  const a = parseMarket(mk()); const b = parseMarket(mk({ ticker: 'KXTEST-2', volume_fp: '20.00', last_price_dollars: '0.5000' }));
  const d = eventDollars([a, b]);
  assert.equal(d.volume, 120); assert.equal(d.volume_notional, 120); assert.equal(d.est_traded_dollars, 52);
});

// ---------- swing detection (≥ $0.10 either direction) ----------
test('detectSwings: last_price move of exactly $0.10 fires (up)', () => {
  const s = detectSwings({ last: 0.40, bid: 0.39, yesAsk: 0.41 }, { last: 0.50, bid: 0.49, yesAsk: 0.51 });
  const last = s.find((x) => x.basis === 'last_price');
  assert.deepEqual(last, { basis: 'last_price', from: 0.4, to: 0.5, delta: 0.1, direction: 'up' });
});
test('detectSwings: down move of $0.11 fires; $0.09 does not', () => {
  assert.equal(detectSwings({ last: 0.5, bid: 0.49, yesAsk: 0.51 }, { last: 0.39, bid: 0.38, yesAsk: 0.40 }).find((x) => x.basis === 'last_price').direction, 'down');
  assert.equal(detectSwings({ last: 0.5, bid: 0.49, yesAsk: 0.51 }, { last: 0.41, bid: 0.40, yesAsk: 0.42 }).some((x) => x.basis === 'last_price'), false);
});
test('detectSwings: quote_mid fires only when both observations are two-sided', () => {
  const two = detectSwings({ last: 0, bid: 0.30, yesAsk: 0.34 }, { last: 0, bid: 0.50, yesAsk: 0.52 });
  assert.deepEqual(two.map((x) => x.basis), ['quote_mid']);
  assert.ok(Math.abs(two[0].delta - 0.19) < 1e-9);
  // one-sided (yesAsk = 1.00) never fires quote_mid
  const one = detectSwings({ last: 0, bid: 0.30, yesAsk: 1.0 }, { last: 0, bid: 0.50, yesAsk: 0.52 });
  assert.equal(one.length, 0);
});

// ---------- heuristic model ----------
test('modelScore: upswing favours NO; edge/roi math matches the documented formula', () => {
  const m = modelScore(0.70, 0.10); // to=0.70, delta=+0.10, retrace 0.35 → fairYes = 0.665
  assert.equal(m.side, 'no');
  assert.equal(m.modelProb, 0.665);
  assert.equal(m.price, 0.3); // 1 - to
  assert.equal(m.edge, 0.035);
  assert.equal(m.roi, 0.1167);
  assert.equal(m.highRoi, false);
});
test('modelScore: high-ROI requires edge ≥ 0.05 AND roi ≥ 0.25', () => {
  const hi = modelScore(0.85, 0.10); // fairYes=0.815; no price=0.15; edge=0.035 → not high (edge too small? 0.815? wait)
  // edge = (1-fairYes) - (1-to) = to - fairYes = retrace*delta = 0.035 always for retrace .35, delta .10
  assert.equal(hi.edge, 0.035);
  assert.equal(hi.highRoi, false);
  const hi2 = modelScore(0.40, 0.30); // retrace .35*0.30=0.105 → fairYes=0.295; no price .60; edge .105; roi .175
  assert.equal(hi2.side, 'no');
  assert.equal(hi2.edge, 0.105);
  assert.equal(hi2.highRoi, false); // roi 0.175 < 0.25
  const hi3 = modelScore(0.20, -0.22); // downswing (from .42 → .20): side yes; fairYes = 0.20 + 0.35*0.22 = 0.277; price .20; edge .077; roi .385
  assert.equal(hi3.side, 'yes');
  assert.ok(Math.abs(hi3.edge - 0.077) < 1e-9);
  assert.ok(Math.abs(hi3.roi - 0.385) < 1e-9);
  assert.equal(hi3.highRoi, true);
});
test('modelScore: boundary prices produce no side (never trades 0 or 1)', () => {
  assert.equal(modelScore(0, 0.1).side, null);
  assert.equal(modelScore(1, -0.1).side, null);
  assert.equal(modelScore(0.1, 0).side, null);
});

// ---------- trade math ----------
test('settleTrade: YES/NO payouts equal 1/0 at resolution', () => {
  const win = settleTrade({ side: 'yes', contracts: 10, cost: 4.3 }, 1);
  assert.deepEqual({ e: win.exitPrice, p: win.payout, pnl: win.pnl, r: win.resolution }, { e: 1, p: 10, pnl: 5.7, r: 'yes' });
  const lose = settleTrade({ side: 'no', contracts: 10, cost: 5.9 }, 1);
  assert.equal(lose.pnl, -5.9);
  const winNo = settleTrade({ side: 'no', contracts: 10, cost: 5.9 }, 0);
  assert.equal(winNo.pnl, 4.1);
});
test('markPosition: marks a NO position at 1 - last(Yes)', () => {
  const mk = markPosition({ side: 'no', contracts: 10, cost: 5.9, entryPrice: 0.59 }, 0.30);
  assert.equal(mk.markSide, 0.7); assert.equal(mk.value, 7); assert.equal(mk.unrealized, 1.1);
});

// ---------- RSS ----------
test('parseRssItems: extracts title + link, decodes entities', () => {
  const xml = `<rss><channel><item><title>Gas &amp; oil prices jump</title><link>https://example.com/a</link><pubDate>Mon, 14 Dec 2026 20:00:00 GMT</pubDate><source>Reuters</source></item></channel></rss>`;
  const items = parseRssItems(xml, 3);
  assert.equal(items.length, 1);
  assert.equal(items[0].title, 'Gas & oil prices jump');
  assert.equal(items[0].url, 'https://example.com/a');
});
test('newsSearchUrl encodes the query', () => {
  assert.ok(newsSearchUrl('Will BTC hit 100k?').includes('Will%20BTC%20hit%20100k'));
});

// ---------- engine end-to-end ----------
function snapFor(rows) {
  const markets = {};
  const ev = { event_ticker: 'KXTEST', title: 'Test event', series_ticker: 'KXTEST', markets: [] };
  for (const r of rows) {
    const p = parseMarket(mk(r.over));
    p.topic = r.topic; p.event_title = 'Test event'; p.kalshi_url = 'https://kalshi.com/events/KXTEST';
    markets[p.ticker] = p;
    ev.markets.push(p);
  }
  const topics = { gas: { events: [] }, elections: { events: [] }, culture: { events: [] }, crypto: { events: [] }, golf: { events: [] } };
  for (const r of rows) {
    const p = markets[r.over.ticker];
    if (!topics[r.topic].events.find((e) => e.event_ticker === 'KXTEST')) {
      topics[r.topic].events.push({ event_ticker: 'KXTEST', title: 'Test event', series_ticker: 'KXTEST', kalshi_url: 'https://kalshi.com/events/KXTEST', markets: [] });
    }
    topics[r.topic].events.find((e) => e.event_ticker === 'KXTEST').markets.push(p);
  }
  return { markets, topics };
}

test('engine: alert fires on ≥ $0.10 swing, strategies open, resolution settles P&L', () => {
  const s0 = newState(1000);
  const gasRow = { ticker: 'KXGAS-1', topic: 'gas' };
  const base = { ticker: 'KXGAS-1', last_price_dollars: '0.4000', yes_bid_dollars: '0.3900', yes_ask_dollars: '0.4100', no_bid_dollars: '0.5900', no_ask_dollars: '0.6100' };
  const up = { ...base, last_price_dollars: '0.5200', yes_bid_dollars: '0.5100', yes_ask_dollars: '0.5300', no_bid_dollars: '0.4700', no_ask_dollars: '0.4900' };
  let r = applySnapshot(s0, snapFor([{ ...gasRow, over: base }]), 1000);
  assert.equal(r.stats.newAlerts, 0);
  assert.equal(r.state.tracked['KXGAS-1'].topic, 'gas');
  r = applySnapshot(r.state, snapFor([{ ...gasRow, over: up }]), 1010);
  // Δ last = +0.12 → alert; also quote_mid moved (0.40 → 0.50 = +0.10) → 2 alerts
  assert.equal(r.stats.newAlerts, 2);
  const lastAlert = r.newAlerts.find((a) => a.basis === 'last_price');
  assert.equal(lastAlert.delta, 0.12);
  assert.equal(lastAlert.direction, 'up');
  assert.equal(lastAlert.model.side, 'no');
  // Strategies: swing-reversion opens NO, momentum opens YES, model-high-roi opens only if highRoi
  const st = r.state.sim.strategies;
  assert.equal(st['swing-reversion'].positions.length, 1);
  assert.equal(st['swing-reversion'].positions[0].side, 'no');
  assert.equal(st['momentum'].positions.length, 1);
  assert.equal(st['momentum'].positions[0].side, 'yes');
  assert.equal(st['swing-reversion'].positions[0].entryPrice, 0.49); // no_ask
  // settle: market resolves YES
  const resolved = { ...up, ticker: 'KXGAS-1', status: 'finalized', result: 'yes', settlement_value_dollars: '1.0000', settlement_ts: '2026-12-15T00:00:00Z' };
  r = applySnapshot(r.state, snapFor([{ ...gasRow, over: resolved }]), 1020);
  assert.equal(r.stats.newResolutions, 1);
  const sr = r.state.sim.strategies['swing-reversion'];
  assert.equal(sr.positions.length, 0);
  assert.equal(sr.closed.length, 1);
  assert.equal(sr.closed[0].resolution, 'yes');
  assert.equal(sr.closed[0].pnl, round(10 * 0 - 4.9, 4)); // NO side lost its 4.90 cost
  const mom = r.state.sim.strategies['momentum'];
  assert.equal(mom.closed[0].pnl, round(10 - 5.3, 4)); // YES bought at 0.53, pays 10
  const totals = portfolioSummary(r.state);
  assert.equal(totals.openPositions, 0);
  const bd = tradeBreakdown(r.state);
  assert.ok(bd.some((g) => g.kind === 'strategy' && g.key === 'momentum' && g.trades === 1));
});

test('engine: dedupe — no repeat alert when price does not move ≥ $0.10 again', () => {
  const s0 = newState(1000);
  const rows = { ticker: 'KXGAS-1', topic: 'gas' };
  const b1 = { ticker: 'KXGAS-1', last_price_dollars: '0.4000', yes_bid_dollars: '0.3900', yes_ask_dollars: '0.4100' };
  const b2 = { ticker: 'KXGAS-1', last_price_dollars: '0.3000', yes_bid_dollars: '0.2900', yes_ask_dollars: '0.3100' };
  const b3 = { ticker: 'KXGAS-1', last_price_dollars: '0.3100', yes_bid_dollars: '0.3000', yes_ask_dollars: '0.3200' };
  let r = applySnapshot(s0, snapFor([{ ...rows, over: b1 }]), 1000);
  r = applySnapshot(r.state, snapFor([{ ...rows, over: b2 }]), 1010);
  assert.ok(r.stats.newAlerts >= 1);
  r = applySnapshot(r.state, snapFor([{ ...rows, over: b3 }]), 1020);
  assert.equal(r.stats.newAlerts, 0);
});

test('engine: high-ROI strategy only trades model-selected alerts', () => {
  const s0 = newState(1000);
  const rows = { ticker: 'KXBTC-1', topic: 'crypto' };
  const base = { ticker: 'KXBTC-1', last_price_dollars: '0.4200', yes_bid_dollars: '0.4100', yes_ask_dollars: '0.4300', no_bid_dollars: '0.5700', no_ask_dollars: '0.5900' };
  const drop = { ticker: 'KXBTC-1', last_price_dollars: '0.2000', yes_bid_dollars: '0.1900', yes_ask_dollars: '0.2100', no_bid_dollars: '0.7900', no_ask_dollars: '0.8100' };
  let r = applySnapshot(s0, snapFor([{ ...rows, over: base }]), 1000);
  r = applySnapshot(r.state, snapFor([{ ...rows, over: drop }]), 1010);
  const a = r.newAlerts.find((x) => x.basis === 'last_price');
  assert.equal(a.model.side, 'yes');
  assert.equal(a.model.highRoi, true); // edge 0.077, roi 0.385
  assert.equal(r.state.sim.strategies['model-high-roi'].positions.length, 1);
  assert.equal(r.state.sim.strategies['model-high-roi'].positions[0].side, 'yes');
});

test('engine: resolution-hold buys favourites ≥ 0.70 closing within 7 days', () => {
  const s0 = newState(Date.parse('2026-12-14T00:00:00Z') / 1000);
  const now = Date.parse('2026-12-14T12:00:00Z') / 1000;
  const row = { ticker: 'KXGOLF-1', topic: 'golf' };
  const m = { ticker: 'KXGOLF-1', last_price_dollars: '0.8000', yes_bid_dollars: '0.7900', yes_ask_dollars: '0.8100', no_bid_dollars: '0.1900', no_ask_dollars: '0.2100', close_time: '2026-12-16T00:00:00Z' };
  // first snapshot only registers; hold triggers on first sight in the same run
  let r = applySnapshot(s0, snapFor([{ ...row, over: m }]), now);
  assert.equal(r.state.sim.strategies['resolution-hold'].positions.length, 1);
  assert.equal(r.state.sim.strategies['resolution-hold'].positions[0].entryPrice, 0.81);
  // second run does not re-enter the same market
  r = applySnapshot(r.state, snapFor([{ ...row, over: m }]), now + 60);
  assert.equal(r.state.sim.strategies['resolution-hold'].positions.length, 1);
});

test('all four strategies are declared and initialised', () => {
  assert.deepEqual(STRATEGY_IDS, ['swing-reversion', 'model-high-roi', 'momentum', 'resolution-hold']);
  const s = newState(0);
  assert.equal(Object.keys(s.sim.strategies).length, 4);
  assert.equal(s.sim.strategies['swing-reversion'].cash, CONFIG.startCash);
});

// ---------- fee estimates (Kalshi fee schedule, standard M=1 taker / M=0 maker) ----------
test('estimateTakerFee and estimateMakerFee match published quadratic fee curve', () => {
  // 100 contracts, standard M=1 taker: 5c=$0.34, 10c=$0.63, 25c=$1.32, 50c=$1.75, 90c=$0.63, 95c=$0.34
  assert.equal(estimateTakerFee(100, 0.05), 0.34);
  assert.equal(estimateTakerFee(100, 0.10), 0.63);
  assert.equal(estimateTakerFee(100, 0.25), 1.32);
  assert.equal(estimateTakerFee(100, 0.50), 1.75);
  assert.equal(estimateTakerFee(100, 0.75), 1.32);
  assert.equal(estimateTakerFee(100, 0.90), 0.63);
  assert.equal(estimateTakerFee(100, 0.95), 0.34);
  // 10 contracts at 17c -> 0.07*10*0.17*0.83 = 0.09877 -> $0.10
  assert.equal(estimateTakerFee(10, 0.17), 0.10);
  // Standard maker defaults to M=0 ($0); non-standard maker M=1 at 50c/100 = $0.44
  assert.equal(estimateMakerFee(100, 0.50), 0);
  assert.equal(estimateMakerFee(100, 0.50, 1), 0.44);
  // Boundary / zero inputs
  assert.equal(estimateTakerFee(10, 0), 0);
  assert.equal(estimateTakerFee(10, 1), 0);
  assert.equal(estimateTakerFee(10, 0.5, 0), 0);
});

console.log(`\nselftest: ${passed} checks passed`);

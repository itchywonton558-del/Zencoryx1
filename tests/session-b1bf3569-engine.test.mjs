// Session b1bf3569 — offline tests for the frozen-rule simulator (no network, no secrets).
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { assertDemoUrl, normalizeBook, walkBook, qtyForNotional, rng, siteCategories, isEligibleMarket, usableQuote } from '../scripts/session-b1bf3569/lib/core.mjs';
import { buildSeries, simulate, tradeNet, dayNet, tradeNetWithSide } from '../scripts/session-b1bf3569/lib/engine.mjs';
import { blockBootstrapMean, holm } from '../scripts/session-b1bf3569/lib/stats.mjs';

const REG = JSON.parse(readFileSync(new URL('../scripts/session-b1bf3569/hypotheses.json', import.meta.url), 'utf8'));
const P = Object.fromEntries(REG.hypotheses.map((h) => [h.id, h.params]));
const H = 3600; const T0 = 1790000000 - (1790000000 % 86400); // midnight UTC

const meta = (ticker, asset_class = 'Crypto') => ({ ticker, asset_class, status: 'active', fractional_trading_enabled: true, minimum_quantity: '0.01', categories: ['perps'], underlying_ticker: 'X' });
/** bars from an array of mids; half-spread hs (fraction). Open quote of bar i = close quote of bar i-1. */
function mkBars(mids, hs = 0.0005, start = T0) {
  return mids.map((m, i) => {
    const prev = i ? mids[i - 1] : m;
    const r = (x) => Math.round(x * 1e4) / 1e4;
    return [start + (i + 1) * H, r(prev * (1 - hs)), r(prev * (1 + hs)), r(m * (1 - hs)), r(m * (1 + hs)), r(m), 1000];
  });
}
function noisy(n, seed, vol = 0.002, p0 = 10) {
  const rand = rng(seed); const out = []; let p = p0;
  for (let i = 0; i < n; i += 1) { p *= 1 + (rand() - 0.5) * 2 * vol; out.push(p); }
  return out;
}
const dataset = (bars, funding = {}, impact = {}) => ({
  bars, funding, impact: Object.fromEntries(Object.keys(bars).map((t) => [t, impact[t] || { ok: true, impact_bps: 2 }])),
  markets: Object.fromEntries(Object.keys(bars).map((t) => [t, meta(t)])),
});

test('core: DEMO allowlist refuses production, http and foreign hosts', () => {
  assert.ok(assertDemoUrl('https://external-api.demo.kalshi.co/trade-api/v2/margin/markets'));
  assert.ok(assertDemoUrl('https://demo-api.kalshi.co/trade-api/v2/margin/markets'));
  for (const bad of [
    'https://external-api.kalshi.com/trade-api/v2/margin/orders',
    'https://api.elections.kalshi.com/trade-api/v2/portfolio/balance',
    'http://external-api.demo.kalshi.co/trade-api/v2/margin/markets',
    'https://external-api.demo.kalshi.co.evil.example/trade-api/v2/x',
    'https://user:pw@external-api.demo.kalshi.co/trade-api/v2/x',
    'https://external-api.demo.kalshi.co/other/path',
  ]) assert.throws(() => assertDemoUrl(bad), /refused/);
});

test('core: order book is re-sorted (API returns the best level last) and walked with a slip bound', () => {
  const b = normalizeBook({ asks: [['10.50', '5'], ['10.02', '3'], ['10.01', '1']], bids: [['9.00', '9'], ['9.98', '4'], ['9.99', '2']] });
  assert.deepEqual(b.asks[0], [10.01, 1]); assert.deepEqual(b.bids[0], [9.99, 2]);
  const buy = walkBook(b, 'buy', 3, 0.01);
  assert.equal(buy.filled, 3); assert.ok(Math.abs(buy.avgPrice - (10.01 + 2 * 10.02) / 3) < 1e-6); assert.ok(buy.slipBps > 0);
  const capped = walkBook(b, 'buy', 8, 0.01); // 10.50 is beyond +1%
  assert.equal(capped.filled, 4);
  const sell = walkBook(b, 'sell', 5, 0.01);
  assert.equal(sell.filled, 5); assert.ok(sell.avgPrice < 9.99);
  assert.equal(walkBook({ asks: [], bids: [] }, 'buy', 1).filled, 0);
});

test('core: universe filter, categories and quantity grid', () => {
  assert.equal(isEligibleMarket({ ticker: 'KXMOCKPERP-X', asset_class: 'Equities', status: 'active', underlying_ticker: 'MOCK' }), false);
  assert.equal(isEligibleMarket({ ticker: 'KXBTC1M-D-1', asset_class: 'EventContracts', status: 'active' }), false);
  assert.equal(isEligibleMarket({ ticker: 'KXAAPLPERP2', asset_class: 'Equities', status: 'finalized' }), false);
  assert.equal(isEligibleMarket({ ticker: 'KXAAPLPERP1', asset_class: 'Equities', status: 'active', underlying_ticker: 'AAPL' }), true);
  assert.deepEqual(siteCategories({ ticker: 'KXWTIFUTURE1', asset_class: 'Energy' }), ['perps', 'commodities', 'futures']);
  assert.deepEqual(siteCategories({ ticker: 'KXUS500PERP1', asset_class: 'Indices' }), ['perps', 'stocks']);
  assert.deepEqual(siteCategories({ ticker: 'KXH100PERP1', asset_class: 'GPU' }), ['perps', 'other']);
  assert.equal(qtyForNotional({ fractional_trading_enabled: true, minimum_quantity: '0.01' }, 100, 4.5), 22.22);
  assert.equal(qtyForNotional({ fractional_trading_enabled: false, minimum_quantity: '1.00' }, 100, 2.55), 39);
  assert.equal(qtyForNotional({ fractional_trading_enabled: false, minimum_quantity: '1.00' }, 100, 250), 0);
  assert.equal(usableQuote(0, 1), false); assert.equal(usableQuote(1, 1), false); assert.equal(usableQuote(1, 1.05), false); assert.equal(usableQuote(1, 1.001), true);
});

test('XA-H4: enters at the next bar open after an outsized drop and exits exactly 4 bars later', () => {
  const mids = noisy(80, 7, 0.001);
  const k = 60; mids[k] = mids[k - 1] * 0.97; // -3% hourly move at bar index k
  for (let i = k + 1; i < mids.length; i += 1) mids[i] = mids[k] * (1 + 0.001 * (i - k)); // slow recovery
  const ds = dataset({ AAA: mkBars(mids) });
  const S = buildSeries(ds, { minBars: 10 });
  const sim = simulate('XA-H4', S, P['XA-H4'], { delay: 0 });
  const tr = sim.trades.filter((t) => t.code_in === 'ENTRY_REVERSAL_LONG_AFTER_DROP');
  assert.equal(tr.length, 1);
  const t = tr[0]; const bars = ds.bars.AAA;
  assert.equal(t.decision_ts, bars[k][0]);                 // decided at the close of the drop bar
  assert.equal(t.entry_ts, bars[k][0]);                    // filled at the open of the next bar
  assert.equal(t.entry_px, bars[k + 1][2]);                // ... at its ASK open
  assert.equal(t.exit_ts, bars[k][0] + 4 * H);             // 4 bars after the entry fill
  assert.equal(t.exit_px, bars[k + 5][1]);                 // ... at the BID open of the bar after that
  assert.equal(t.side, 1);
  assert.ok(Math.abs(t.price_pnl - t.qty * (t.exit_px - t.entry_px)) < 1e-6);
  assert.ok(Math.abs(t.fee_notional - t.qty * (t.entry_px + t.exit_px)) < 1e-3);
});

test('causality: bars after a decision cannot change any earlier entry or exit', () => {
  const bars = {}; for (let i = 0; i < 6; i += 1) { const m = noisy(400, 100 + i, 0.006); for (let j = 60; j < 400; j += 37) m[j] *= (j % 2 ? 1.03 : 0.97); bars[`M${i}`] = mkBars(m); }
  const funding = {}; for (const t of Object.keys(bars)) { funding[t] = []; const rand = rng(t.charCodeAt(1)); for (let h = 8; h < 400; h += 8) funding[t].push([T0 + h * H, (rand() - 0.4) * 0.004, 10]); }
  const full = dataset(bars, funding);
  const cut = 250; const cutT = T0 + cut * H;
  const trunc = dataset(Object.fromEntries(Object.entries(bars).map(([t, b]) => [t, b.filter((x) => x[0] <= cutT)])), Object.fromEntries(Object.entries(funding).map(([t, f]) => [t, f.filter((x) => x[0] <= cutT)])));
  for (const id of ['XA-H1', 'XA-H3', 'XA-H4']) {
    const a = simulate(id, buildSeries(full, { minBars: 10 }), P[id]).trades;
    const b = simulate(id, buildSeries(trunc, { minBars: 10 }), P[id]).trades;
    const key = (t) => `${t.ticker}|${t.decision_ts}|${t.side}|${t.entry_px}|${t.qty}`;
    const early = (list) => list.filter((t) => t.entry_ts < cutT - H).map(key).sort();
    assert.deepEqual(early(a), early(b), `${id}: entries before the cut must match`);
    const exits = (list) => list.filter((t) => !t.open && t.exit_ts < cutT - H).map((t) => `${key(t)}|${t.exit_ts}|${t.exit_px}|${t.funding_pnl}`).sort();
    assert.deepEqual(exits(a), exits(b), `${id}: exits before the cut must match`);
    assert.ok(a.length > 0, `${id}: synthetic data should produce trades`);
  }
});

test('XA-H1: funding is booked with the assumed sign; boundary prints are cost-only', () => {
  const n = 120; const mids = new Array(n).fill(10);
  const prints = []; for (let h = 8; h <= 112; h += 8) prints.push([T0 + h * H, h <= 64 ? 0.002 : 0.0, 10]);
  const ds = dataset({ AAA: mkBars(mids, 0.0005) }, { AAA: prints });
  const S = buildSeries(ds, { minBars: 10 });
  const sim = simulate('XA-H1', S, P['XA-H1']);
  assert.equal(sim.trades.length, 1);
  const t = sim.trades[0];
  assert.equal(t.side, -1, 'positive funding → short (receives)');
  assert.equal(t.decision_ts, T0 + 24 * H, 'needs 3 prints: 8h, 16h, 24h');
  assert.equal(t.entry_ts, T0 + 24 * H);
  // mean of the last 3 prints falls to <= 0.0005 only when all three are 0 → print at 88h (72h, 80h, 88h)
  assert.equal(t.exit_ts, T0 + 88 * H);
  // received: prints strictly inside (24h, 88h) with rate 0.002: 32,40,48,56,64 → 5 prints. The 24h print is a gain at the entry second → ignored.
  const expected = 5 * t.qty * 10 * 0.002;
  assert.ok(Math.abs(t.funding_pnl - expected) < 1e-6, `${t.funding_pnl} vs ${expected}`);
  assert.equal(t.funding_prints, 5 + 2, '72h and 80h zero-rate prints are counted but pay nothing; 88h is at the exit second');
  // flat prices: price P&L is exactly minus one full spread
  assert.ok(Math.abs(t.price_pnl + t.qty * (10 * 0.001)) < 1e-3);
  // a long through the same prints PAYS, including a print at its entry second
  const flipped = tradeNetWithSide(t, 1, 0, 0);
  assert.ok(flipped < 0);
});

test('accounting identity: daily series sums to the trade ledger for every cost setting', () => {
  const bars = {}; for (let i = 0; i < 8; i += 1) { const m = noisy(500, 900 + i, 0.008); for (let j = 70; j < 500; j += 41) m[j] *= (j % 2 ? 1.035 : 0.965); bars[`M${i}`] = mkBars(m); }
  const funding = {}; for (const t of Object.keys(bars)) { funding[t] = []; const rand = rng(50 + t.charCodeAt(1)); for (let h = 8; h < 500; h += 8) funding[t].push([T0 + h * H, (rand() - 0.3) * 0.006, 10]); }
  const ds = dataset(bars, funding);
  for (const id of ['XA-H1', 'XA-H2', 'XA-H3', 'XA-H4']) {
    const params = id === 'XA-H2' ? { ...P[id], min_markets: 6, legs_each_side: 2 } : P[id];
    for (const delay of [0, 1]) {
      const sim = simulate(id, buildSeries(ds, { minBars: 10 }), params, { delay });
      assert.ok(sim.trades.length > 0, `${id} delay ${delay} should trade on synthetic data`);
      for (const [fee, mult] of [[0, 0], [0.0012, 1], [0.0024, 2]]) {
        const a = sim.trades.reduce((s, t) => s + tradeNet(t, fee, mult), 0);
        const b = sim.daily.reduce((s, d) => s + dayNet(d, fee, mult), 0);
        assert.ok(Math.abs(a - b) < 1e-3, `${id} delay ${delay} fee ${fee}: ledger ${a} vs daily ${b}`);
      }
      const tickers = sim.trades.filter((t) => t.open).map((t) => t.ticker);
      assert.equal(new Set(tickers).size, tickers.length, 'one open position per market');
    }
  }
});

test('XA-H5: a pair opens both legs or neither, in opposite directions, and closes on reversion', () => {
  const n = 300; const a = noisy(n, 5, 0.0015, 10); const b = a.map((x) => x * 0.5);
  for (let i = 150; i < 160; i += 1) a[i] *= 1.02; // A rich for 10 hours, then back
  const ds = { ...dataset({ KXUS500PERP1: mkBars(a), KXSPYPERP1: mkBars(b) }) };
  const S = buildSeries(ds, { minBars: 10 });
  const sim = simulate('XA-H5', S, P['XA-H5']);
  const legs = sim.trades.filter((t) => t.group === 'pair:KXUS500PERP1|KXSPYPERP1');
  assert.ok(legs.length >= 2 && legs.length % 2 === 0);
  const first = legs.filter((t) => t.decision_ts === legs[0].decision_ts);
  assert.equal(first.length, 2);
  const A = first.find((t) => t.ticker === 'KXUS500PERP1'); const B = first.find((t) => t.ticker === 'KXSPYPERP1');
  assert.equal(A.side, -1); assert.equal(B.side, 1);
  assert.equal(A.entry_ts, B.entry_ts);
  assert.ok(['EXIT_PAIR_REVERTED', 'EXIT_PAIR_STOP', 'EXIT_PAIR_TIME_STOP'].includes(A.code_out));
});

test('stats: Holm adjustment and bootstrap determinism', () => {
  const adj = holm([0.01, 0.04, 0.03, 0.5, null]);
  assert.deepEqual(adj.map((x) => (x === null ? null : Math.round(x * 1e6) / 1e6)), [0.04, 0.09, 0.09, 0.5, null]);
  const s = Array.from({ length: 40 }, (_, i) => Math.sin(i) + 0.3);
  const a = blockBootstrapMean(s, { block: 3, resamples: 2000, seed: 9 });
  const b = blockBootstrapMean(s, { block: 3, resamples: 2000, seed: 9 });
  assert.deepEqual(a, b);
  assert.ok(a.p_le_zero >= 0 && a.p_le_zero <= 1);
  assert.ok(blockBootstrapMean(s.map((x) => x + 5), { seed: 1, resamples: 500 }).p_le_zero === 0);
  assert.ok(blockBootstrapMean(s.map((x) => x - 5), { seed: 1, resamples: 500 }).p_le_zero === 1);
});

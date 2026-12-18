import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { takerFee } from '../scripts/strategy-lab/fees.mjs';
import { runH678 } from '../scripts/session-678fb3c7/run-h678.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const dataset = JSON.parse(readFileSync(resolve(ROOT, 'docs/strategy-lab/data/history-dataset.json'), 'utf8'));

test('fee spot checks match the official printed table (C=1,P=0.01 -> $0.01; C=100,P=0.05 -> $0.34; C=100,P=0.35 -> $1.60)', () => {
  assert.equal(takerFee(0.01, 1, { rounding: 'cent' }), 0.01);
  assert.equal(takerFee(0.05, 100, { rounding: 'cent' }), 0.34);
  assert.equal(takerFee(0.35, 100, { rounding: 'cent' }), 1.6);
});

test('runH678 is deterministic (two runs deep-equal)', () => {
  const a = runH678(dataset);
  const b = runH678(dataset);
  assert.deepEqual(a, b);
});

test('universe accounting: tradeable n recomputed independently matches result', () => {
  const res = runH678(dataset);
  const H72 = 72 * 3600;
  let n = 0;
  for (const m of dataset.markets) {
    if (m.result !== 'yes' && m.result !== 'no') continue;
    const bars = (m.bars || []).filter((b) => b && b.c !== null && b.c !== undefined);
    if (bars.length < 5 || !m.close_ts) continue;
    const obs = bars.filter((b) => b.t <= m.close_ts - H72);
    if (!obs.length) continue;
    const c = obs[obs.length - 1].c;
    if ((c >= 0.8 && c <= 0.99) || (c >= 0.01 && c <= 0.2)) n += 1;
  }
  assert.equal(res.h678a.n, n);
  assert.equal(res.h678a.n + res.universe.excl_gray_zone, res.universe.eligible72h);
});

function synthMarket({ i, c, result, interior }) {
  const t = 1_700_000_000 + i * 86_400;
  return {
    ticker: `SYNTH-${i}`,
    event_ticker: `SYNH-${i}`,
    series_ticker: 'SYNSERIES',
    topic: i % 2 ? 'gas' : 'culture',
    category: 'Test',
    title: `Synthetic market ${i}`,
    open_ts: t - 1_000_000,
    close_ts: t + 72 * 3600 + 3600,
    settlement_ts: t + 73 * 3600,
    settlement_iso: '1970-01-01T00:00:00Z',
    result,
    settlement_value: result === 'yes' ? 1 : 0,
    volume: 100,
    open_interest: 10,
    period_interval: 60,
    api_url: 'https://external-api.demo.kalshi.co/trade-api/v2/markets/SYNTH-0',
    candle_url: 'https://external-api.demo.kalshi.co/trade-api/v2/markets/SYNTH-0/candlesticks',
    kalshi_url: 'https://kalshi.com/events/SYNH-0',
    bars: Array.from({ length: 8 }, (_, k) => ({
      t: t - (7 - k) * 3600,
      c,
      v: 10,
      bid: interior ? +(c - 0.01).toFixed(2) : 0,
      ask: interior ? +(c + 0.01).toFixed(2) : 1,
    })),
  };
}

function synthDataset(markets) {
  return {
    version: 1,
    environment: 'demo',
    apiBase: 'https://external-api.demo.kalshi.co/trade-api/v2',
    authUsed: false,
    collectedAt: '2026-12-18T00:00:00.000Z',
    stats: {},
    seriesStats: [],
    warnings: [],
    markets,
  };
}

test('verdict map: all-losers (n=32) -> REJECTED', () => {
  const markets = Array.from({ length: 32 }, (_, i) =>
    synthMarket({ i, c: 0.85, result: 'no', interior: true })); // YES-favorite always loses
  const res = runH678(synthDataset(markets));
  assert.equal(res.h678a.n, 32);
  assert.equal(res.h678a.verdict, 'REJECTED');
});

test('verdict map: all-winners (n=32) -> ROBUST with all gates passing', () => {
  const markets = Array.from({ length: 32 }, (_, i) =>
    synthMarket({ i, c: 0.85, result: 'yes', interior: true })); // YES-favorite always wins
  const res = runH678(synthDataset(markets));
  assert.equal(res.h678a.n, 32);
  assert.equal(res.h678a.verdict, 'ROBUST');
  assert.ok(res.h678a.gates.g2_permutation.pass);
  assert.ok(res.h678a.gates.g3_bootstrap.pass);
  assert.ok(res.h678a.gates.g4_walkforward.pass);
  assert.ok(res.h678a.gates.g5_slippage.pass);
  assert.ok(res.h678a.gates.g6_fee_stress.pass);
});

test('verdict map: n < 30 -> INSUFFICIENT_SAMPLE', () => {
  const markets = Array.from({ length: 10 }, (_, i) =>
    synthMarket({ i, c: 0.85, result: 'yes', interior: true }));
  const res = runH678(synthDataset(markets));
  assert.equal(res.h678a.n, 10);
  assert.equal(res.h678a.verdict, 'INSUFFICIENT_SAMPLE');
});

test('H-678-B interior flag: one-sided bars -> n_interior = 0 -> LOW_N', () => {
  const markets = Array.from({ length: 32 }, (_, i) =>
    synthMarket({ i, c: 0.1, result: 'yes', interior: false })); // NO-favorite, one-sided quotes
  const res = runH678(synthDataset(markets));
  assert.equal(res.h678b.n, 0);
  assert.equal(res.h678b.verdict, 'LOW_N');
});

test('NO-favorite side: c=0.10 -> side=no, price=0.90; payoff 0 on yes settlement, 1 on no settlement', () => {
  const res = runH678(synthDataset([
    synthMarket({ i: 0, c: 0.1, result: 'yes', interior: true }),
    synthMarket({ i: 1, c: 0.1, result: 'no', interior: true }),
  ]));
  const tYes = res.trades.find((t) => t.ticker === 'SYNTH-0');
  const tNo = res.trades.find((t) => t.ticker === 'SYNTH-1');
  assert.equal(tYes.side, 'no');
  assert.equal(tYes.price, 0.9);
  assert.equal(tYes.payoff, 0); // NO bet loses when market settles YES
  assert.equal(tNo.side, 'no');
  assert.equal(tNo.payoff, 1); // NO bet wins when market settles NO
});

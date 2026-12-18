import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { buildMapping, ROLLOUTS, SOURCES } from '../scripts/session-dbcae2ad/mapping.mjs';
import {
  HYPOTHESIS,
  simulateStrategy,
  summarizeTrades,
  dailyBlockBootstrap,
  pairedDirectionPermutation,
  chronologicalFolds,
  buildLabReport,
  buildFromSnapshot,
} from '../scripts/session-dbcae2ad/lab.mjs';

const ROOT = new URL('../', import.meta.url);
const reportSeed = JSON.parse(fs.readFileSync(new URL('../data/session-dbcae2ad/current.json', import.meta.url), 'utf8'));

function makeSeries({ ticker = 'KXBTCPERP', assetClass = 'crypto', tickSize = 0.05, start = Date.UTC(2026, 0, 1) / 1000, closes = [100, 100, 100, 100, 100.6, 101, 101.1, 101.3, 102] } = {}) {
  return {
    ticker,
    assetClass,
    tickSize,
    sourceUrl: `https://external-api.demo.kalshi.co/trade-api/v2/margin/markets/${ticker}/candlesticks?period_interval=60`,
    candlesticks: closes.map((close, index) => ({
      end_period_ts: start + (index + 1) * 3600,
      price: { close: String(close) },
      bid: { open: String(close - 0.03), close: String(close - 0.02) },
      ask: { open: String(close + 0.03), close: String(close + 0.02) },
    })),
  };
}

function trade({ ticker = 'KXBTCPERP', entryTs, exitTs, pnl = 1, stress = 0.8 } = {}) {
  return {
    ticker,
    assetClass: 'crypto',
    entryTs,
    exitTs,
    pnlAfterSpreadBeforeFeesFunding: pnl,
    pnlOneTickPerSideBeforeFeesFunding: stress,
  };
}

test('official rollout map contains unique tickers, exact categories and blank unverified live status', () => {
  const mapping = buildMapping({ generatedAt: '2026-12-18T00:00:00.000Z' });
  assert.equal(mapping.coverage.officialRolloutTickerCount, 134);
  assert.equal(mapping.markets.length, 134);
  assert.equal(new Set(mapping.markets.map((row) => row.ticker)).size, 134);
  assert.deepEqual(mapping.coverage.categories.map((row) => [row.officialCategory, row.tickerCount]), [
    ['Initial SSPs Launch', 9],
    ['Primary Equities Rollout', 58],
    ['Trailing Equities Rollout', 36],
    ['Metals', 6],
    ['Energy', 3],
    ['Indices', 3],
    ['Crypto', 19],
  ]);
  assert.ok(mapping.markets.every((row) => row.currentDemoStatus === '' && row.currentDemoStatusCode === 'unverified'));
  assert.ok(mapping.markets.every((row) => row.docsSourceUrl === SOURCES.rollouts && row.liveCheckUrl.startsWith('https://external-api.demo.kalshi.co/')));
  assert.equal(ROLLOUTS.reduce((sum, group) => sum + group.tickers.trim().split(/\s+/).length, 0), 134);
});

test('frozen replay uses next-bar side price, four-period opposing quote, and an explicit one-tick stress', () => {
  const result = simulateStrategy(makeSeries());
  assert.equal(result.trades.length, 1);
  const [row] = result.trades;
  assert.equal(row.side, 'long');
  assert.equal(row.entryPrice, 101.03);
  assert.equal(row.exitPrice, 101.98);
  assert.equal(row.entryTs, row.entryBarEndTs - 3600);
  assert.equal(row.exitTs - row.entryBarEndTs, 3 * 3600);
  assert.ok(Math.abs(row.pnlAfterSpreadBeforeFeesFunding - 0.95) < 1e-8);
  assert.ok(Math.abs(row.pnlOneTickPerSideBeforeFeesFunding - 0.85) < 1e-8);
  assert.equal(row.feeIncluded, false);
  assert.equal(row.fundingIncluded, false);
  assert.match(row.reason, /next-bar ask\.open/);
  assert.equal(row.sourceUrl.startsWith('https://external-api.demo.kalshi.co/'), true);
  assert.equal(summarizeTrades([row]).n, 1);
});

test('replay rejects a timestamp gap and missing top-of-book instead of imputing prices', () => {
  const gap = makeSeries();
  gap.candlesticks[4].end_period_ts += 1800;
  const gapResult = simulateStrategy(gap);
  assert.equal(gapResult.trades.length, 0);
  assert.ok(gapResult.skipped.timeGap > 0);

  const missing = makeSeries();
  delete missing.candlesticks[8].bid;
  const missingResult = simulateStrategy(missing);
  assert.equal(missingResult.trades.length, 0);
  assert.ok(missingResult.skipped.missingTopOfBook > 0);
});

test('UTC-day bootstrap includes zero-trade dates within the observed interval and is reproducible', () => {
  const day = 86400;
  const start = Date.UTC(2026, 0, 1) / 1000;
  const rows = [trade({ entryTs: start, exitTs: start + 3600, stress: 1 }), trade({ entryTs: start + 2 * day, exitTs: start + 2 * day + 3600, stress: 2 })];
  const first = dailyBlockBootstrap(rows, { iterations: 250, seed: 17 });
  const second = dailyBlockBootstrap(rows, { iterations: 250, seed: 17 });
  assert.deepEqual(first, second);
  assert.equal(first.blockUnit, 'UTC day');
  assert.equal(first.blocks, 3, 'the UTC date with no trade is retained as a zero-P&L bootstrap block');
  assert.equal(first.meanDailyPnl, 1);
});

test('paired direction placebo groups paired differences by UTC entry day', () => {
  const day = 86400;
  const base = Date.UTC(2026, 0, 1) / 1000;
  const primary = [trade({ entryTs: base, exitTs: base + 3600, pnl: 2 }), trade({ entryTs: base + 2 * day, exitTs: base + 2 * day + 3600, pnl: 3 })];
  const reversed = primary.map((row) => ({ ...row, pnlAfterSpreadBeforeFeesFunding: -row.pnlAfterSpreadBeforeFeesFunding }));
  const result = pairedDirectionPermutation(primary, reversed, { iterations: 500, seed: 23 });
  assert.equal(result.pairs, 2);
  assert.equal(result.dayBlocks, 2);
  assert.equal(result.blockUnit, 'UTC day');
  assert.equal(result.pValueOneSided, pairedDirectionPermutation(primary, reversed, { iterations: 500, seed: 23 }).pValueOneSided);
  assert.ok(result.pValueOneSided > 0 && result.pValueOneSided <= 1);
});

test('walk-forward creates four chronological folds with no overlapping sample slices', () => {
  const base = Date.UTC(2026, 0, 1) / 1000;
  const rows = Array.from({ length: 12 }, (_, index) => trade({
    entryTs: base + index * 3600,
    exitTs: base + (index + 1) * 3600,
    stress: index < 8 ? 1 : -1,
  }));
  const folds = chronologicalFolds(rows);
  assert.equal(folds.length, 4);
  assert.deepEqual(folds.map((row) => row.n), [3, 3, 3, 3]);
  assert.ok(folds.every((row, index) => !index || Date.parse(row.from) >= Date.parse(folds[index - 1].through)));
});

test('empty and undersized snapshots remain NOT TESTABLE, never a performance rejection or promotion', () => {
  const empty = buildFromSnapshot(reportSeed);
  assert.equal(empty.verdict, 'NOT TESTABLE — no candle history');
  assert.equal(empty.primary.summary.n, 0);
  assert.equal(empty.sensitivityGrid.length, 9);
  assert.ok(empty.sensitivityGrid.every((row) => row.selectedForPromotion === false));
  assert.equal(empty.falsificationGates.find((row) => row.id === 'G1').status, 'not-met');
  for (const id of ['G2', 'G3', 'G4', 'G5', 'G6', 'G7', 'G8', 'G9']) {
    assert.equal(empty.falsificationGates.find((row) => row.id === id).status, 'not-testable', `${id} must not convert missing observations into a negative performance result`);
  }

  const short = buildLabReport({ marketSeries: [makeSeries({ closes: [100, 100, 100, 100, 100.6, 101, 101.1, 101.3, 102] })] });
  assert.equal(short.primary.summary.n, 1);
  assert.equal(short.verdict, 'NOT TESTABLE — sample below pre-registered minimum');
  assert.ok(!short.verdict.includes('NOT SUPPORTED'));
  assert.equal(short.costCoverage.complete, false);
  assert.equal(short.noProfitClaim, true);
});

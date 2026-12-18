import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  BOT_CONFIG,
  DEMO_BASE,
  emptyState,
  selectUniverse,
  normalizeMarket,
  evaluateSignal,
  advancePaperState,
  runBot,
} from '../scripts/session-dbcae2ad/bot.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const TICKER = 'KXBTCPERP';
const baseHour = Date.parse('2026-01-01T10:00:00Z') / 1000;

function rawMarket(overrides = {}) {
  return {
    ticker: TICKER,
    title: 'Bitcoin Perps (fixture only)',
    asset_class: 'crypto',
    underlying_ticker: 'BTC',
    status: 'active',
    market_version: 1,
    tick_size: '0.01',
    volume_24h_notional_value_dollars: '100000',
    bid: '100.60',
    ask: '100.70',
    bid_size_fp: '2.00',
    ask_size_fp: '2.00',
    schedule: { is_open: true },
    ...overrides,
  };
}

function candles(throughHourOffset = 0) {
  const rows = [];
  const firstClose = [100, 100, 100, 100, 100];
  for (let i = 0; i <= throughHourOffset + 4; i++) {
    const offset = i - 4;
    const close = offset < 0 ? firstClose[i] : offset === 1 ? 100.6 : offset > 1 ? 100.6 : 100;
    rows.push({
      end_period_ts: baseHour + offset * 3600,
      price: { close: String(close) },
      bid: { open: String(close - 0.05), close: String(close - 0.04) },
      ask: { open: String(close + 0.05), close: String(close + 0.06) },
    });
  }
  return rows;
}

function response(body, status = 200) {
  return {
    ok: status >= 200 && status < 300,
    status,
    async text() { return JSON.stringify(body); },
  };
}

function tempRoot() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'dbcae2ad-bot-'));
  fs.mkdirSync(path.join(root, 'data/session-dbcae2ad'), { recursive: true });
  fs.mkdirSync(path.join(root, 'docs/session-dbcae2ad/data'), { recursive: true });
  return root;
}

function stubFetch({ candleRows, corporateActions = [], market = rawMarket(), failStatus = 0, failCorporateActions = false, calls = [] } = {}) {
  return async (input, init = {}) => {
    const url = String(input);
    calls.push({ url, method: init.method || 'GET' });
    assert.ok(url.startsWith(`${DEMO_BASE}/`), `unexpected external host: ${url}`);
    if (init.method && init.method !== 'GET') throw new Error(`unexpected non-GET request: ${init.method}`);
    if (failStatus && url.endsWith('/margin/exchange/status')) return response({ error: 'fixture failure' }, failStatus);
    if (url.endsWith('/margin/exchange/status')) return response({ exchange_active: true, trading_active: true });
    if (url.endsWith('/margin/markets')) return response({ markets: [market] });
    if (url.includes('/margin/markets/') && url.includes('/candlesticks')) return response({ ticker: market.ticker, candlesticks: candleRows || [] });
    if (failCorporateActions && url.endsWith('/margin/corporate_actions')) return response({ error: 'corporate action fixture failure' }, 404);
    if (url.endsWith('/margin/corporate_actions')) return response({ corporate_actions: corporateActions });
    throw new Error(`unexpected route: ${url}`);
  };
}

function snapshotInput({ candles: rows, nowSeconds = baseHour + 1800 } = {}) {
  const market = normalizeMarket(rawMarket());
  return {
    markets: [market],
    watchlist: [market],
    candlesByTicker: { [TICKER]: { candlesticks: rows || candles(0), sourceUrl: `${DEMO_BASE}/margin/markets/${TICKER}/candlesticks?period_interval=60` } },
    exchangeStatus: { exchange_active: true, trading_active: true },
    nowMs: nowSeconds * 1000,
  };
}

test('universe selection ranks reported numeric notional within active, explicitly classified groups', () => {
  const rows = [
    rawMarket({ ticker: 'LOW', volume_24h_notional_value_dollars: '10' }),
    rawMarket({ ticker: 'HIGH', volume_24h_notional_value_dollars: '90' }),
    rawMarket({ ticker: 'MISSING', volume_24h_notional_value_dollars: '' }),
    rawMarket({ ticker: 'CLOSED', status: 'closed', volume_24h_notional_value_dollars: '500' }),
    rawMarket({ ticker: 'NO_CLASS', asset_class: '', volume_24h_notional_value_dollars: '400' }),
    rawMarket({ ticker: 'SECOND_CLASS', asset_class: 'equities', volume_24h_notional_value_dollars: '20' }),
  ];
  const result = selectUniverse(rows, { perClass: 1 });
  assert.deepEqual(result.selected.map((row) => row.ticker).sort(), ['HIGH', 'SECOND_CLASS']);
  assert.deepEqual(result.assetClasses, ['crypto', 'equities']);
  assert.equal(result.excluded, 3);
  assert.match(result.rankedBy, /reported API field/);
});

test('normalization preserves explicit blanks rather than inventing market status, quote or availability', () => {
  const market = normalizeMarket({ ticker: TICKER, status: 'active' });
  assert.equal(market.assetClass, '');
  assert.equal(market.bid, '');
  assert.equal(market.ask, '');
  assert.equal(market.scheduleOpen, null);
  assert.equal(market.marketPageUrl, '');
  assert.equal(market.sourceUrl, `${DEMO_BASE}/margin/markets?tickers=${TICKER}`);
});

test('signal uses only completed hourly candles and refuses gaps', () => {
  const full = candles(1);
  const nowSeconds = baseHour + 3600 + 1800;
  const result = evaluateSignal(full, { nowSeconds });
  assert.equal(result.status, 'signal');
  assert.equal(result.signal.side, 'long');
  assert.equal(result.signal.signalBarEndTs, baseHour + 3600);
  assert.ok(result.candles.every((row) => row.endTs <= baseHour + 3600), 'the partial future candle is excluded');

  const gap = candles(1);
  gap[3].end_period_ts += 3600;
  const gapResult = evaluateSignal(gap, { nowSeconds });
  assert.equal(gapResult.status, 'hourly-gap');
  assert.equal(gapResult.signal, null);
});

test('paper state baselines first observation and opens only on a new signal with verified quote and open status', () => {
  const series0 = snapshotInput({ candles: candles(0) });
  const baseline = advancePaperState(emptyState(), series0);
  assert.equal(baseline.state.positions.length, 0, 'historical signal is not replayed into the forward ledger');
  assert.equal(baseline.state.decisions[0].result, 'baseline-initialized');

  const series1 = snapshotInput({ candles: candles(1), nowSeconds: baseHour + 3600 + 600 });
  series1.watchlist = [normalizeMarket(rawMarket())];
  series1.candlesByTicker[TICKER].candlesticks = candles(1);
  const opened = advancePaperState(baseline.state, series1);
  assert.equal(opened.state.positions.length, 1);
  assert.equal(opened.state.positions[0].status, 'open');
  assert.equal(opened.state.positions[0].side, 'long');
  assert.equal(opened.state.positions[0].entryPrice, 100.7);
  assert.equal(opened.state.trades.length, 1);
  assert.equal(opened.state.trades[0].status, 'open');
  assert.equal(opened.state.positions[0].accountTrade, false);
  assert.equal(opened.state.positions[0].feesIncluded, false);
  assert.equal(opened.state.positions[0].fundingIncluded, false);
  assert.ok(opened.state.decisions.some((row) => row.result === 'opened-paper-position'));
});

test('paper entries fail closed when exchange, schedule, quote or displayed size is missing', () => {
  const baseState = emptyState();
  baseState.initialized = true;
  baseState.lastProcessedBarByTicker[TICKER] = baseHour;
  const input = snapshotInput({ candles: candles(1), nowSeconds: baseHour + 3600 + 600 });
  input.candlesByTicker[TICKER].candlesticks = candles(1);
  const variants = [
    { exchangeStatus: { exchange_active: false, trading_active: true } },
    { markets: [normalizeMarket(rawMarket({ schedule: { is_open: false } }))] },
    { markets: [normalizeMarket(rawMarket({ bid: '', ask: '' }))] },
    { markets: [normalizeMarket(rawMarket({ bid_size_fp: '0', ask_size_fp: '2' }))] },
  ];
  for (const change of variants) {
    const result = advancePaperState(baseState, { ...input, ...change });
    assert.equal(result.state.positions.length, 0);
    assert.ok(result.state.decisions.some((row) => String(row.result).startsWith('skipped:')));
  }
});

test('offline run persists baseline, paper entry, reasoning, close, and a last-good snapshot; requests stay GET-only', async () => {
  const root = tempRoot();
  const runtimeStatePath = path.join(root, 'runtime/state.json');
  const durableStatePath = path.join(root, 'data/session-dbcae2ad/state.json');
  const calls = [];
  const action = {
    id: 'CA-FIXTURE-1',
    market_ticker: TICKER,
    type: 'stock-split',
    status: 'announced',
    execution_time: new Date((baseHour + 3600 + 60) * 1000).toISOString(),
    updated_ts: new Date(baseHour * 1000).toISOString(),
  };

  const first = await runBot({
    root,
    runtimeStatePath,
    durableStatePath,
    nowMs: (baseHour + 600) * 1000,
    fetchImpl: stubFetch({ candleRows: candles(0), calls }),
  });
  assert.equal(first.run.status, 'success');
  assert.equal(first.run.commitRecommended, true);
  assert.equal(first.state.positions.length, 0);
  assert.equal(first.state.decisions[0].result, 'baseline-initialized');

  const second = await runBot({
    root,
    runtimeStatePath,
    durableStatePath,
    nowMs: (baseHour + 3600 + 600) * 1000,
    fetchImpl: stubFetch({ candleRows: candles(1), corporateActions: [action], calls }),
  });
  assert.equal(second.run.status, 'success');
  assert.equal(second.snapshot.corporateActionsStatus, 'fresh');
  assert.equal(second.state.positions.length, 1);
  assert.equal(second.state.trades[0].status, 'open');
  assert.equal(second.state.trades[0].reasoning.corporateActionContext.length, 1);
  assert.equal(second.state.trades[0].reasoning.corporateActionFeedStatus, 'fresh');
  assert.equal(second.state.trades[0].reasoning.corporateActionContext[0].feedStatus, 'fresh');
  assert.match(second.state.trades[0].reasoning.catalystStatement, /successful current read.*time context only/);
  assert.ok(second.run.commitReasons.includes('paper-trade-changed'));
  assert.ok(second.run.commitReasons.includes('reasoning-ledger-changed'));
  const publicCurrentAfterEntry = JSON.parse(fs.readFileSync(path.join(root, 'docs/session-dbcae2ad/data/current.json'), 'utf8'));
  assert.equal(publicCurrentAfterEntry.authUsed, false);
  assert.equal(publicCurrentAfterEntry.realOrdersPlaced, 0);
  assert.equal(publicCurrentAfterEntry.corporateActions[0].id, 'CA-FIXTURE-1');

  const duplicate = await runBot({
    root,
    runtimeStatePath,
    durableStatePath,
    nowMs: (baseHour + 3600 + 600) * 1000,
    fetchImpl: stubFetch({ candleRows: candles(1), corporateActions: [action], calls }),
  });
  assert.equal(duplicate.state.trades.length, 1, 'same completed bar cannot open a duplicate paper position');
  assert.equal(duplicate.run.commitRecommended, false, 'unchanged bar, state, and heartbeat do not create a commit');

  const staleNotice = await runBot({
    root,
    runtimeStatePath,
    durableStatePath,
    nowMs: (baseHour + 3600 + 600) * 1000,
    fetchImpl: stubFetch({ candleRows: candles(1), failCorporateActions: true, calls }),
  });
  assert.equal(staleNotice.run.status, 'success', 'a notice-only read failure does not invalidate successful market reads');
  assert.equal(staleNotice.snapshot.corporateActionsStatus, 'stale-from-last-good');
  assert.ok(staleNotice.snapshot.corporateActionsError);
  assert.ok(staleNotice.run.commitRecommended, 'stale-feed status changes are persisted promptly');
  assert.equal(staleNotice.snapshot.corporateActions[0].id, 'CA-FIXTURE-1', 'prior notices remain explicitly stale context');

  const staleSignal = await runBot({
    root,
    runtimeStatePath,
    durableStatePath,
    nowMs: (baseHour + 2 * 3600 + 600) * 1000,
    fetchImpl: stubFetch({ candleRows: candles(2), failCorporateActions: true, calls }),
  });
  const staleDecision = staleSignal.state.decisions.at(-1);
  assert.equal(staleDecision.result, 'skipped:position-already-open-or-closed-this-run');
  assert.equal(staleDecision.corporateActionFeedStatus, 'stale-from-last-good');
  assert.equal(staleDecision.corporateActionContext[0].feedStatus, 'stale-from-last-good');
  assert.match(staleDecision.corporateActionContext[0].proximity, /stale.*no timing claim/);
  assert.match(staleDecision.catalystStatement, /stale context only.*No current notice/);

  const lastCandles = candles(5);
  const closed = await runBot({
    root,
    runtimeStatePath,
    durableStatePath,
    nowMs: (baseHour + 5 * 3600 + 600) * 1000,
    fetchImpl: stubFetch({ candleRows: lastCandles, market: rawMarket({ bid: '100.30', ask: '100.40' }), calls }),
  });
  assert.equal(closed.state.positions.length, 0);
  assert.equal(closed.state.trades[0].status, 'closed');
  assert.equal(closed.state.trades[0].exitPrice, 100.3);
  assert.equal(closed.ledger.trades[0].status, 'closed');
  assert.equal(closed.portfolio.closedTradeCount, 1);
  assert.equal(closed.portfolio.realizedPnlBeforeFeesFundingUsd, -0.4);
  assert.equal(closed.portfolio.accountBalanceUsd, null);
  assert.equal(closed.portfolio.accountConnected, false);

  const goodSnapshot = JSON.parse(fs.readFileSync(path.join(root, 'data/session-dbcae2ad/current.json'), 'utf8'));
  const failed = await runBot({
    root,
    runtimeStatePath,
    durableStatePath,
    nowMs: (baseHour + 6 * 3600 + 600) * 1000,
    fetchImpl: stubFetch({ failStatus: 404, calls }),
  });
  assert.equal(failed.run.status, 'error');
  assert.equal(failed.run.retainedLastGoodSnapshotAt, goodSnapshot.generatedAt);
  assert.deepEqual(JSON.parse(fs.readFileSync(path.join(root, 'data/session-dbcae2ad/current.json'), 'utf8')), goodSnapshot);
  assert.equal(JSON.parse(fs.readFileSync(path.join(root, 'docs/session-dbcae2ad/data/run.json'), 'utf8')).status, 'error');
  assert.equal(fs.existsSync(path.join(root, 'docs/session-dbcae2ad/data/state.json')), false, 'private runtime state is not copied to Pages');
  assert.ok(calls.every((call) => call.method === 'GET'));
  assert.ok(calls.every((call) => call.url.startsWith(`${DEMO_BASE}/`)));
  assert.ok(!calls.some((call) => /\/orders(?:\?|$)/.test(new URL(call.url).pathname)));
  fs.rmSync(root, { recursive: true, force: true });
});

test('paper caps are explicit experiment controls and no authenticated production behavior is configured', () => {
  assert.equal(BOT_CONFIG.maxMarketsPerAssetClass, 2);
  assert.equal(BOT_CONFIG.maxOpenPositions, 12);
  assert.equal(BOT_CONFIG.maxOpenPositionsPerAssetClass, 3);
  assert.equal(BOT_CONFIG.contractsPerPosition, 1);
  assert.equal(DEMO_BASE, 'https://external-api.demo.kalshi.co/trade-api/v2');
  assert.equal(BOT_CONFIG.signalThresholdPct, 0.005);
});

test('workflow schedules public observation, tests offline fixtures, and carries no API key/order path', () => {
  const workflow = fs.readFileSync(path.join(ROOT, '.github/workflows/session-dbcae2ad-bot.yml'), 'utf8');
  assert.match(workflow, /cron:\s*["']?\*\/15 \* \* \* \*["']?/);
  assert.match(workflow, /node --test tests\/session-dbcae2ad-\*\.test\.mjs/);
  assert.match(workflow, /contents:\s*write/);
  assert.doesNotMatch(workflow, /KALSHI_DEMO_PRIVATE_KEY|KALSHI_DEMO_KEY_ID|KALSHI_ACCESS_KEY|place_orders\s*[:=]\s*true/i);
  assert.doesNotMatch(workflow, /POST \/(?:margin\/)?orders/i);
});

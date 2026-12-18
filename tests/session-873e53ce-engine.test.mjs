import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import {
  RULES, normalizeMarginMarket, normalizeCandle, advancePaperState,
  runPaperBacktest, scanSignals, summarizeTrades, robustnessBattery, verdictFor,
} from '../scripts/session-873e53ce/lib.mjs';
import { collectPublic } from '../scripts/session-873e53ce/collect.mjs';
import { runOnce } from '../scripts/session-873e53ce/paper-run.mjs';
import { reconcile, signHeaders, signedGet } from '../scripts/session-873e53ce/account-sync.mjs';

const T0 = 1797494400;
const hour = 3600;
function rawMarket(overrides = {}) {
  return normalizeMarginMarket({
    ticker: 'KXBTCPERP1', title: '.0001 BTC', asset_class: 'Crypto', status: 'active',
    minimum_quantity: '0.01', fractional_trading_enabled: true, tick_size: '0.0001',
    bid: '99.9990', ask: '100.0010', bid_size_fp: '10', ask_size_fp: '10',
    price: '100', volume_24h: '100', ...overrides,
  });
}
function bar(t, mid, spread = 0.002) {
  const bid = mid - spread / 2, ask = mid + spread / 2;
  const side = (value) => ({ open: String(value), high: String(value + 0.01), low: String(value - 0.01), close: String(value) });
  return {
    end_period_ts: t, bid: side(bid), ask: side(ask),
    price: { open: String(mid), high: String(mid + 0.01), low: String(mid - 0.01), close: String(mid), mean: String(mid) },
    volume: '10',
  };
}
function trendBars(count = 10, start = 100, step = 3) {
  return Array.from({ length: count }, (_, i) => bar(T0 + i * hour, start + i * step));
}

test('margin classification preserves product and asset-class uncertainty', () => {
  const stock = rawMarket({ ticker: 'KXAAPLPERP1', asset_class: 'Equities', title: 'AAPLPERP' });
  assert.equal(stock.family, 'stocks');
  assert.equal(stock.product, 'perpetual-future');
  const future = rawMarket({ ticker: 'KXWTIFUTURE1', asset_class: 'Energy', title: 'WTI Crude Oil 1M Future', expiration_ts: undefined });
  assert.equal(future.family, 'commodities');
  assert.equal(future.product, 'future-name-expiration-unverified');
  assert.ok(future.flags.includes('future-name-without-expiration-field'));
  const unknown = rawMarket({ asset_class: undefined });
  assert.equal(unknown.family, 'unclassified');
  const dated = rawMarket({ ticker: 'KXWTIFUTURE1', title: 'WTI Future', expiration_ts: '2027-01-15T00:00:00Z' });
  assert.equal(dated.product, 'dated-future');
  const maintenance = rawMarket({ product_metadata: { important_info: { markdown: 'Scheduled maintenance: tick size will change and resting orders will be canceled.' } } });
  assert.ok(maintenance.flags.includes('scheduled-market-maintenance'));
  assert.match(maintenance.importantInfo, /resting orders/);
});

test('missing numeric fields stay null rather than becoming zero', () => {
  const market = rawMarket({ bid: undefined, ask: undefined, bid_size_fp: undefined, volume_24h: undefined });
  assert.equal(market.bid, null);
  assert.equal(market.ask, null);
  assert.equal(market.volume24h, null);
  const candle = normalizeCandle({ end_period_ts: T0, bid: { open: '1' }, ask: null });
  assert.equal(candle.mid, null);
  assert.equal(candle.ask, null);
});

test('momentum enters at next open using only prior bars and exits at a later executable close', () => {
  const bars = trendBars();
  // A future close must not affect the entry decision or entry price.
  bars[2].price.close = '9999';
  bars[2].bid.close = '9999';
  bars[2].ask.close = '9999';
  const run = runPaperBacktest(rawMarket(), bars, RULES.momentum);
  assert.equal(run.closed.length, 1);
  const trade = run.closed[0];
  assert.equal(trade.signalT, T0 + hour);
  assert.equal(trade.entryT, T0 + 2 * hour);
  assert.equal(trade.exitT, T0 + 6 * hour);
  assert.equal(trade.direction, 'long');
  assert.equal(trade.entryPrice, Number(bars[2].ask.open));
  assert.equal(trade.exitPrice, Number(bars[6].bid.close));
  assert.equal(trade.netPnl, null);
  assert.equal(trade.costsIncluded, false);
  const contractScaled = runPaperBacktest(rawMarket({ contract_size: '0.000100', underlying_multiplier: '1.000000' }), trendBars(), RULES.momentum).closed[0];
  assert.ok(Math.abs(contractScaled.grossPnl - contractScaled.quantity * (contractScaled.exitPrice - contractScaled.entryPrice)) < 1e-8);
  assert.ok(Math.abs(contractScaled.grossPnl - contractScaled.quantity * (contractScaled.exitPrice - contractScaled.entryPrice) * 0.0001) > 1e-8);
});

test('fade uses the opposite direction and short P&L sign', () => {
  const run = runPaperBacktest(rawMarket(), trendBars(), RULES.fade);
  assert.equal(run.closed.length, 1);
  const trade = run.closed[0];
  assert.equal(trade.direction, 'short');
  assert.equal(trade.entryPrice, Number(trendBars()[2].bid.open));
  assert.ok(trade.grossPnl < 0);
  assert.equal(trade.netPnl, null);
});

test('gapped candles and missing quantity cannot create entries', () => {
  const bars = trendBars(4);
  bars[2].end_period_ts += hour;
  const gapped = runPaperBacktest(rawMarket(), bars, RULES.momentum);
  assert.equal(gapped.trades.length, 0);
  const noQuantity = runPaperBacktest(rawMarket({ minimum_quantity: undefined }), trendBars(), RULES.momentum);
  assert.equal(noQuantity.trades.length, 0);
  const unknownFractional = runPaperBacktest(rawMarket({ fractional_trading_enabled: undefined }), trendBars(), RULES.momentum);
  assert.equal(unknownFractional.trades.length, 0);
});

test('signal audit distinguishes qualifying moves from a flat sample', () => {
  const flat = trendBars(8, 100, 0.1);
  assert.equal(scanSignals(rawMarket(), flat, RULES.momentum).signals.length, 0);
  const moving = scanSignals(rawMarket(), trendBars(), RULES.momentum);
  assert.ok(moving.signals.length > 0);
  assert.equal(moving.eligible, moving.signals.length);
});

test('a rule never overlaps positions and replaying old bars is idempotent', () => {
  const market = rawMarket();
  let state = { markets: {}, ledger: [] };
  const bars = trendBars(16);
  const first = advancePaperState(state, market, bars, RULES.momentum);
  state = first.state;
  const count = state.ledger.length;
  assert.ok(count > 0);
  for (const key of Object.keys(state.markets)) {
    const positions = state.markets[key].positions;
    assert.ok(positions.length <= 1);
  }
  const second = advancePaperState(state, market, bars, RULES.momentum);
  assert.equal(second.state.ledger.length, count);
  assert.equal(second.opened.length, 0);
});

test('empty robustness output is null and capped at insufficient sample', () => {
  const summary = summarizeTrades([]);
  const battery = robustnessBattery([], RULES.momentum, 20);
  assert.equal(summary.n, 0);
  assert.equal(summary.netPnl, null);
  assert.equal(battery.permutation.p, null);
  assert.deepEqual(battery.bootstrap.ci95, [null, null]);
  assert.equal(verdictFor(summary, battery, rawMarket(), RULES.momentum), 'INSUFFICIENT_SAMPLE');
});

test('public collector uses GET only and never sends credential headers', async () => {
  const requests = [];
  const fetcher = async (url, options) => {
    requests.push({ url, options });
    const parsed = new URL(url);
    const body = parsed.pathname.endsWith('/candlesticks')
      ? { candlesticks: [bar(T0, 100)] }
      : { markets: [{ ticker: 'KXBTCPERP1', asset_class: 'Crypto', minimum_quantity: '0.01', fractional_trading_enabled: true, tick_size: '0.0001' }] };
    return { ok: true, status: 200, headers: { get: () => null }, text: async () => JSON.stringify(body) };
  };
  const output = mkdtempSync(path.join(tmpdir(), 'zen-873-collect-'));
  const result = await collectPublic({ tickers: ['KXBTCPERP1'], now: T0, fetcher, outputDir: output });
  assert.equal(result.markets.length, 1);
  assert.ok(requests.length >= 2);
  for (const request of requests) {
    assert.equal(request.options.method, 'GET');
    assert.equal(request.options.headers['KALSHI-ACCESS-KEY'], undefined);
    assert.equal(request.options.headers['KALSHI-ACCESS-SIGNATURE'], undefined);
  }
  assert.ok(JSON.parse(readFileSync(path.join(output, 'markets.json'), 'utf8')).markets.length === 1);
});

test('failed public refresh preserves an existing evidence snapshot', async () => {
  const output = mkdtempSync(path.join(tmpdir(), 'zen-873-preserve-'));
  const { writeFileSync } = await import('node:fs');
  writeFileSync(path.join(output, 'markets.json'), JSON.stringify({ markets: [{ ticker: 'KEEP-1' }], warnings: [] }));
  await collectPublic({
    tickers: ['KXBTCPERP1'], includeCandles: false,
    fetcher: async () => { throw new Error('network unavailable'); }, outputDir: output,
  });
  const saved = JSON.parse(readFileSync(path.join(output, 'markets.json'), 'utf8'));
  assert.equal(saved.markets[0].ticker, 'KEEP-1');
  assert.ok(saved.warnings.length > 0);
});

test('offline paper loop is simulated-only and does not duplicate on a second run', async () => {
  const output = mkdtempSync(path.join(tmpdir(), 'zen-873-paper-'));
  const market = rawMarket();
  const bars = trendBars(10).map(normalizeCandle);
  const { writeFileSync, mkdirSync } = await import('node:fs');
  mkdirSync(output, { recursive: true });
  writeFileSync(path.join(output, 'markets.json'), JSON.stringify({ markets: [market], warnings: [] }));
  writeFileSync(path.join(output, 'candles.json'), JSON.stringify({ candles: { [market.ticker]: { ticker: market.ticker, candles: bars } }, warnings: [] }));
  const first = await runOnce({ offline: true, now: T0 + 20 * hour, outputDir: output });
  const count = first.ledgerDocument.trades.length;
  assert.ok(count > 0);
  assert.equal(first.ledgerDocument.ordersSubmitted, 0);
  assert.equal(first.ledgerDocument.fillsVerified, false);
  assert.deepEqual(first.ledgerDocument.accountFills, []);
  const second = await runOnce({ offline: true, now: T0 + 20 * hour, outputDir: output });
  assert.equal(second.ledgerDocument.trades.length, count);
});

test('account adapter fails closed without rotated credentials', async () => {
  let calls = 0;
  const result = await reconcile({ credentials: { status: 'not_configured', note: 'test gate' }, fetcher: async () => { calls++; throw new Error('must not fetch'); } });
  assert.equal(calls, 0);
  assert.equal(result.eventContracts.balance, null);
  assert.equal(result.perps.positions, null);
  assert.equal(result.ordersSubmitted, 0);
});

test('mocked signed reads reconcile and sanitize both account surfaces', async () => {
  const { privateKey } = crypto.generateKeyPairSync('ed25519');
  const pem = privateKey.export({ type: 'pkcs8', format: 'pem' });
  const requests = [];
  const fetcher = async (url, options) => {
    requests.push({ url, options });
    const pathname = new URL(url).pathname;
    const bodies = {
      '/trade-api/v2/portfolio/balance': { balance: 12345, portfolio_value: 23456 },
      '/trade-api/v2/portfolio/positions': { market_positions: [{ ticker: 'EVENT-1', position_fp: '1.00', market_exposure_dollars: '0.45', realized_pnl_dollars: '0.1', fees_paid_dollars: '0.01' }] },
      '/trade-api/v2/portfolio/fills': { fills: [{ ticker: 'EVENT-1', outcome_side: 'yes', action: 'trade', count_fp: '1.00', yes_price_dollars: '0.45', no_price_dollars: '0.55', fee_cost: '0.01', is_taker: true, created_time: '2026-01-01T00:00:00Z' }] },
      '/trade-api/v2/portfolio/orders': { orders: [{ ticker: 'EVENT-1', outcome_side: 'yes', status: 'executed', fill_count_fp: '1.00', remaining_count_fp: '0.00' }] },
      '/trade-api/v2/margin/balance': { settled_funds: '100.25', subaccount_balances: [{ position_value: '10', account_equity: '110', maintenance_margin: '5', initial_margin: '10', resting_orders_margin: '0', available_balance: '90' }] },
      '/trade-api/v2/margin/positions': { positions: [{ market_ticker: 'KXBTCPERP1', position: '0.01', entry_price: '4.5', unrealized_pnl: '0.02', fees: '0.01', margin_used: '5' }] },
      '/trade-api/v2/margin/fills': { fills: [{ ticker: 'KXBTCPERP1', side: 'buy', count: '0.01', price: '4.5', entry_price: '4.4', fees: '0.01', realized_pnl: '0.02', is_taker: false, created_time: '2026-01-01T00:00:00Z' }] },
      '/trade-api/v2/margin/orders': { orders: [{ ticker: 'KXBTCPERP1', side: 'buy', price: '4.5', fill_count: '0.01', remaining_count: '0' }] },
    };
    return { ok: true, status: 200, text: async () => JSON.stringify(bodies[pathname] || {}) };
  };
  const result = await reconcile({ credentials: { status: 'configured', keyId: 'fixture-key', privateKey: pem }, fetcher, nowMs: 1234 });
  assert.equal(result.eventContracts.status, 'verified');
  assert.equal(result.eventContracts.balance, 123.45);
  assert.equal(result.eventContracts.portfolioValue, 234.56);
  assert.equal(result.perps.status, 'verified');
  assert.equal(result.perps.settledFunds, 100.25);
  assert.equal(result.perps.positions[0].ticker, 'KXBTCPERP1');
  assert.equal(result.perps.performance.realizedPnl, 0.02);
  assert.equal(result.ordersSubmitted, 0);
  assert.ok(requests.length >= 8);
  for (const request of requests) {
    assert.equal(request.options.method, 'GET');
    assert.equal(new URL(request.url).origin, 'https://external-api.demo.kalshi.co');
  }
  const published = JSON.stringify(result);
  assert.ok(!published.includes('fixture-key'));
  assert.ok(!published.includes('PRIVATE KEY'));
  assert.ok(!published.includes('subaccount_balances'));
});

test('signed GET uses the Demo origin and full path exactly once', async () => {
  const { privateKey } = crypto.generateKeyPairSync('ed25519');
  const pem = privateKey.export({ type: 'pkcs8', format: 'pem' });
  let seen;
  const result = await signedGet('/trade-api/v2/margin/fills', {
    keyId: 'fixture', privateKey: pem, nowMs: 1234,
    query: { limit: 100 },
    fetcher: async (url, options) => {
      seen = { url, options };
      return { ok: true, status: 200, text: async () => JSON.stringify({ fills: [] }) };
    },
  });
  assert.equal(result.ok, true);
  assert.equal(seen.url, 'https://external-api.demo.kalshi.co/trade-api/v2/margin/fills?limit=100');
  assert.equal(seen.options.method, 'GET');
  assert.equal(seen.options.headers['KALSHI-ACCESS-KEY'], 'fixture');
});

test('signing rejects writes and unapproved paths; query is excluded from signature path', () => {
  const { privateKey } = crypto.generateKeyPairSync('ed25519');
  const pem = privateKey.export({ type: 'pkcs8', format: 'pem' });
  assert.throws(() => signHeaders({ keyId: 'test', privateKey: pem, method: 'POST', pathname: '/trade-api/v2/margin/orders' }), /GET reads only/);
  assert.throws(() => signHeaders({ keyId: 'test', privateKey: pem, pathname: '/trade-api/v2/margin/orders/abc' }), /Unapproved/);
  const headers = signHeaders({ keyId: 'test', privateKey: pem, pathname: '/trade-api/v2/margin/fills', nowMs: 1234 });
  const message = Buffer.from(`1234GET/trade-api/v2/margin/fills`);
  assert.equal(crypto.verify(null, message, privateKey, Buffer.from(headers['KALSHI-ACCESS-SIGNATURE'], 'base64')), true);
});

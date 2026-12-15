import test from 'node:test';
import assert from 'node:assert/strict';
import { runBacktest } from '../../lib/desk-backtest.mjs';

const markets = { T: { ticker: 'T', topic: 'crypto', event_ticker: 'E', close_time: '2026-12-16T00:00:00Z', fee_multiplier: 2 } };
const tick = (m, last, bid, ask, extra = {}) => ({ ticker: 'T', observed_at: `2026-12-15T00:0${m}:00Z`, last_price_dollars: String(last), yes_bid_dollars: String(bid), yes_ask_dollars: String(ask), no_bid_dollars: String(1-ask), no_ask_dollars: String(1-bid), ...extra });

test('audit: signal tick also supplies entry quote, not a subsequent observation', () => {
  const result = runBacktest({ strategy: 'swing_momentum', markets, ticks: [tick(0,.20,.19,.21), tick(1,.31,.30,.32)] });
  assert.equal(result.trade_count, 1);
  assert.equal(result.open_trade_count, 1);
});

test('audit: observed resolution is ignored and remains open without liquidation quote', () => {
  const result = runBacktest({ strategy: 'swing_momentum', markets, ticks: [tick(0,.20,.19,.21), tick(1,.31,.30,.32), { ticker: 'T', observed_at:'2026-12-15T00:02:00Z', result:'yes', settlement_ts:'2026-12-15T00:02:00Z' }] });
  assert.equal(result.closed_trade_count, 0);
  assert.equal(result.open_trade_count, 1);
});

test('audit: fee multiplier applies to entry but not target exit', () => {
  const result = runBacktest({ strategy: 'swing_momentum', markets, ticks: [tick(0,.20,.19,.21),tick(1,.31,.30,.32),tick(2,.46,.45,.47)] });
  assert.equal(result.closed_trade_count, 1);
  const trade = result.closed_trades[0];
  const expectedExitFee = Math.ceil(.07 * 2 * trade.quantity * .45 * .55 * 100 - 1e-10) / 100;
  assert.ok(trade.fee < expectedExitFee);
});

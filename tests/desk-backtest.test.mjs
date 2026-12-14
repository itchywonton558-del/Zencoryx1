import test from 'node:test';
import assert from 'node:assert/strict';
import { runBacktest } from '../lib/desk-backtest.mjs';

const meta = {
  T: {
    ticker: 'T', event_ticker: 'E', series_ticker: 'S', topic: 'crypto', title: 'Fixture',
    volume_24h_fp: '10000', volume_fp: '20000', notional_value_dollars: '1',
    yes_bid_size_fp: '500', yes_ask_size_fp: '500',
    close_time: '2026-12-15T01:00:00Z', result: 'yes',
  },
};

function tick(time, last, bid, ask) {
  return {
    ticker: 'T', observed_at: `2026-12-14T23:${String(time).padStart(2, '0')}:00Z`,
    last_price_dollars: last.toFixed(4), yes_bid_dollars: bid.toFixed(4), yes_ask_dollars: ask.toFixed(4),
    no_bid_dollars: (1 - ask).toFixed(4), no_ask_dollars: (1 - bid).toFixed(4),
  };
}

test('causal replay opens only after an observed swing and does not look ahead to final result', () => {
  const result = runBacktest({
    strategy: 'swing_momentum', markets: meta,
    ticks: [tick(0, .20, .19, .21), tick(1, .31, .30, .32), tick(2, .45, .44, .46)],
  });
  assert.equal(result.trade_count, 1);
  assert.equal(result.closed_trade_count, 1);
  assert.equal(result.closed_trades[0].reason, 'target');
  assert.equal(result.closed_trades[0].side, 'yes');
  assert.ok(result.ending_equity > result.starting_equity);
  assert.equal(result.assumptions.no_retroactive_resolution, true);
});

test('empty or single-baseline history produces null win rate, never invented performance', () => {
  const result = runBacktest({ strategy: 'swing_fade', markets: meta, ticks: [tick(0, .5, .49, .51)] });
  assert.equal(result.trade_count, 0);
  assert.equal(result.win_rate, null);
  assert.equal(result.realized_pnl, 0);
});

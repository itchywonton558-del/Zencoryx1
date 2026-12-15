import test from 'node:test';
import assert from 'node:assert/strict';
import {
  candlePoints,
  classifySeries,
  compareEventActivity,
  evaluatePaperExit,
  eventActivity,
  executableEntry,
  liquidationPrice,
  marketActivity,
  normalizeOrderbook,
  paperPnl,
  quoteOf,
  scoreSwingCandidate,
  strategyOrdersForSwing,
  swingBetween,
  takerFee,
} from '../lib/desk-core.mjs';

test('series-first classification excludes lookalike gas and non-scope products', () => {
  assert.equal(classifySeries({ ticker: 'KXAAAGASM', title: 'US gas price', category: 'Economics' }).topic, 'gas');
  assert.equal(classifySeries({ ticker: 'KXGASBAN', title: 'Gas stove ban', category: 'Politics' }), null);
  assert.equal(classifySeries({ ticker: 'KXNGASMAX', title: 'Natural gas price peak', category: 'Economics' }), null);
  assert.equal(classifySeries({ ticker: 'KXBTC15M', category: 'Financials', categories: ['Crypto'] }).topic, 'crypto');
  assert.equal(classifySeries({ ticker: 'KXPGACHAMP', title: 'PGA Golf Championship', category: 'Sports' }).topic, 'golf');
  assert.equal(classifySeries({ ticker: 'KXNFL', title: 'Football', category: 'Sports' }), null);
  assert.equal(classifySeries({ ticker: 'KXOSCAR', category: 'Entertainment' }).topic, 'culture');
  assert.equal(classifySeries({ ticker: 'KXSENATE', category: 'Politics', categories: ['Elections'] }).topic, 'elections');
});

test('activity uses actual volume times per-contract notional and never inflates $1 notional', () => {
  const zero = marketActivity({ volume_24h_fp: '0.00', volume_fp: '0.00', notional_value_dollars: '1.0000', last_price_dollars: '0.0000' });
  assert.equal(zero.dollar_volume_24h, 0);
  assert.equal(zero.estimated_turnover_24h, null);
  const active = marketActivity({ volume_24h_fp: '1000.00', volume_fp: '5000.00', open_interest_fp: '200.00', notional_value_dollars: '1.0000', last_price_dollars: '0.4000' });
  assert.equal(active.dollar_volume_24h, 1000);
  assert.equal(active.lifetime_dollar_volume, 5000);
  assert.equal(active.estimated_turnover_24h, 400);
  const grouped = eventActivity([
    { volume_24h_fp: '10', volume_fp: '20', notional_value_dollars: '1', last_price_dollars: '.5' },
    { volume_24h_fp: '30', volume_fp: '40', notional_value_dollars: '1', last_price_dollars: '.25' },
  ]);
  assert.equal(grouped.dollar_volume_24h, 40);
  assert.equal(grouped.estimated_turnover_24h, 12.5);
  const ranked = [{ event_ticker: 'A', dollar_volume_24h: 10 }, { event_ticker: 'B', dollar_volume_24h: 50 }].sort(compareEventActivity);
  assert.equal(ranked[0].event_ticker, 'B');
});

test('orderbook converts NO bids to YES asks with exact $1 complement', () => {
  const book = normalizeOrderbook({ orderbook_fp: {
    yes_dollars: [['0.3500', '100.00'], ['0.4000', '25.00']],
    no_dollars: [['0.5500', '50.00'], ['0.6000', '10.00']],
  } });
  assert.deepEqual(book.bids.map((x) => x.price), [0.4, 0.35]);
  assert.deepEqual(book.asks.map((x) => x.price), [0.4, 0.45]);
  assert.equal(book.asks[0].quantity, 10);
  assert.equal(book.asks[0].derived_from, 'no_bid_complement');
  assert.equal(liquidationPrice({ yes_ask_dollars: '0.6000' }, 'no'), 0.4);
  assert.equal(liquidationPrice({ no_ask_dollars: '0.7000' }, 'yes'), 0.3);
  assert.equal(executableEntry({ no_bid_dollars: '0.6000' }, 'yes'), 0.4);
});

test('swing threshold includes exactly ten cents in either direction and rejects basis mixing', () => {
  assert.equal(swingBetween('0.4000', '0.5000').delta, 0.1);
  assert.equal(swingBetween('0.5000', '0.4000').direction, 'down');
  assert.equal(swingBetween('0.4000', '0.4999'), null);
  assert.equal(swingBetween('0.0000', '0.5000'), null);
  assert.equal(quoteOf({ last_price_dollars: '0.0000', yes_bid_dollars: '0.0000', yes_ask_dollars: '1.0000' }).swing_price, null);
});

test('selective model is explicit about payoff versus unknown expected ROI', () => {
  const market = {
    yes_bid_dollars: '0.3000', yes_ask_dollars: '0.3200', no_ask_dollars: '0.7000',
    yes_bid_size_fp: '1000', yes_ask_size_fp: '1000', volume_24h_fp: '10000', volume_fp: '20000',
    notional_value_dollars: '1', close_time: new Date(Date.now() + 3600_000).toISOString(),
  };
  const model = scoreSwingCandidate(market, swingBetween('.2', '.31'));
  assert.equal(model.model_liked, true);
  assert.equal(model.expected_roi, null);
  assert.ok(model.gross_payoff_roi > 2);
});

test('paper strategies use executable prices, official fee estimate, and resolution payout', () => {
  assert.equal(takerFee('.50', 100), 1.75);
  assert.equal(takerFee('.01', 1), 0.01);
  const market = {
    yes_bid_dollars: '.30', yes_ask_dollars: '.32', no_bid_dollars: '.68', no_ask_dollars: '.70',
    volume_24h_fp: '1000', volume_fp: '2000', notional_value_dollars: '1', yes_bid_size_fp: '500', yes_ask_size_fp: '500',
    close_time: new Date(Date.now() + 3600_000).toISOString(),
  };
  const swing = swingBetween('.20', '.31');
  const model = scoreSwingCandidate(market, swing);
  const orders = strategyOrdersForSwing(market, swing, model, new Date().toISOString());
  assert.ok(orders.length >= 2);
  const momentum = orders.find((order) => order.strategy === 'swing_momentum');
  assert.equal(executableEntry(market, momentum.side), momentum.entry_price);
  const settled = evaluatePaperExit(momentum, { ...market, result: 'yes', settlement_ts: new Date().toISOString() });
  assert.equal(settled.exit_price, 1);
  assert.equal(settled.reason, 'resolved_yes');
  assert.equal(paperPnl(momentum, 1, 0), momentum.quantity * (1 - momentum.entry_price) - momentum.entry_fee_estimate);
});

test('candlestick adapter reads fixed-point dollars and Unix seconds', () => {
  assert.deepEqual(candlePoints({ candlesticks: [
    { end_period_ts: 200, price: { close_dollars: '0.5500' } },
    { end_period_ts: 100, price: { close_dollars: '0.4500' } },
  ] }), [
    { t: 100000, p: 0.45, source: 'candlestick' },
    { t: 200000, p: 0.55, source: 'candlestick' },
  ]);
});

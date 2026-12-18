import test from 'node:test';
import assert from 'node:assert/strict';
import { quoteEventBuy, quotePerpsOrder, QuoteError } from '../scripts/session-f3a8adaa/orderbook.mjs';

const OBSERVED = '2026-12-18T00:00:01.000Z';
const NOW = '2026-12-18T00:00:02.000Z';
const throwsCode = (fn, code) => assert.throws(fn, (error) => {
  assert.equal(typeof error.code, 'string');
  assert.equal(error.code, code);
  return true;
});

function eventMarket() {
  return {
    ticker: 'KXFIXTURE',
    market_type: 'binary',
    status: 'active',
    settlement_bounds_type: 'default',
    notional_value_dollars: '1.000000',
    fractional_trading_enabled: true,
    price_ranges: [{ start: '0.00', end: '1.00', step: '0.01' }],
  };
}

function eventBook() {
  return {
    orderbook_fp: {
      yes_dollars: [['0.10', '5.00'], ['0.40', '2.00'], ['0.42', '3.00']],
      no_dollars: [['0.20', '4.00'], ['0.50', '1.00'], ['0.56', '2.00']],
    },
  };
}

function eventOptions(overrides = {}) {
  return {
    ticker: 'KXFIXTURE', market: eventMarket(), outcomeSide: 'yes', quantity: '1.00',
    observedAt: OBSERVED, now: NOW, maxAgeMs: 1500, ...overrides,
  };
}

function perpsMarket() {
  return {
    ticker: 'KXFIXTUREPERP', status: 'active', fractional_trading_enabled: true,
    minimum_quantity: '0.01', market_version: 3, schedule: null, halt_sources: [],
    contract_size: '0.0001', underlying_multiplier: '1.000000', tick_size: '0.0001',
    asset_class: 'Crypto',
  };
}

function perpsBook() {
  return {
    orderbook: {
      bids: [['100.0000', '2.00'], ['99.0000', '1.00']],
      asks: [['101.0000', '1.00'], ['102.0000', '2.00'], ['103.0000', '4.00']],
    },
  };
}

function perpsOptions(overrides = {}) {
  return {
    ticker: 'KXFIXTUREPERP', market: perpsMarket(), side: 'buy', quantity: '1.00',
    observedAt: OBSERVED, now: NOW, maxAgeMs: 1500, ...overrides,
  };
}

test('event YES buy walks NO bids from best to worst and preserves YES-leg order prices', () => {
  const quote = quoteEventBuy(eventBook(), eventOptions({ quantity: '3.00' }));
  assert.equal(quote.fills.length, 2);
  assert.deepEqual(quote.fills.map((fill) => [fill.sourcePriceDollars, fill.priceDollars, fill.orderPriceDollars, fill.quantity]), [
    ['0.560000', '0.440000', '0.440000', '2.00'],
    ['0.500000', '0.500000', '0.500000', '1.00'],
  ]);
  assert.equal(quote.principalDollars, '1.380000');
  assert.equal(quote.signedPrincipalDollars, '-1.380000');
  assert.equal(quote.vwapDollars, '0.460000');
  assert.equal(quote.limitPriceDollars, '0.500000');
  assert.equal(quote.bookSide, 'bid');
  assert.equal(quote.orderRepresentation.price, '0.500000');
  assert.equal(quote.orderRepresentation.submitted, false);
  assert.equal(quote.simulationOnly, true);
  assert.equal(quote.orderWriteAuthorized, false);
  assert.equal(quote.executionReceipt, false);
});

test('event NO buy uses YES bids, NO-leg cash price, and YES-leg ask limit', () => {
  const quote = quoteEventBuy(eventBook(), eventOptions({ outcomeSide: 'no', quantity: '5.00' }));
  assert.equal(quote.bookSide, 'ask');
  assert.equal(quote.fills.length, 2);
  assert.deepEqual(quote.fills.map((fill) => [fill.sourceBook, fill.sourcePriceDollars, fill.priceDollars, fill.orderPriceDollars]), [
    ['yes_bid', '0.420000', '0.580000', '0.420000'],
    ['yes_bid', '0.400000', '0.600000', '0.400000'],
  ]);
  assert.equal(quote.principalDollars, '2.940000');
  assert.equal(quote.vwapDollars, '0.588000');
  assert.equal(quote.limitPriceDollars, '0.400000');
  assert.equal(quote.orderRepresentation.side, 'ask');
  assert.equal(quote.orderRepresentation.price, '0.400000');
});

test('event partial fills are explicit and insufficient full size fails closed', () => {
  throwsCode(() => quoteEventBuy(eventBook(), eventOptions({ quantity: '10.00' })), 'INSUFFICIENT_LIQUIDITY');
  const quote = quoteEventBuy(eventBook(), eventOptions({ quantity: '10.00', allowPartial: true }));
  assert.equal(quote.partial, true);
  assert.equal(quote.filledQuantity, '7.00');
  assert.equal(quote.unfilledQuantity, '3.00');
  assert.equal(quote.principalDollars, '4.580000');
  assert.equal(quote.vwapDollars, null);
  assert.equal(quote.vwapExact, false);
  throwsCode(() => quoteEventBuy(eventBook(), eventOptions({ allowPartial: 'false' })), 'INVALID_PARTIAL_POLICY');
});

test('event empty, stale, future, crossed, locked, and malformed books are rejected', () => {
  const empty = eventBook();
  empty.orderbook_fp.no_dollars = [];
  throwsCode(() => quoteEventBuy(empty, eventOptions()), 'EMPTY_ORDERBOOK');
  throwsCode(() => quoteEventBuy(eventBook(), eventOptions({ observedAt: '2026-12-18T00:00:00.000Z' })), 'STALE_ORDERBOOK');
  throwsCode(() => quoteEventBuy(eventBook(), eventOptions({ observedAt: '2026-12-18T00:00:03.000Z' })), 'FUTURE_TIMESTAMP');
  throwsCode(() => quoteEventBuy(eventBook(), eventOptions({ observedAt: 'not-a-date' })), 'INVALID_TIMESTAMP');
  const crossed = eventBook();
  crossed.orderbook_fp.no_dollars.push(['0.59', '1.00']);
  throwsCode(() => quoteEventBuy(crossed, eventOptions()), 'CROSSED_OR_LOCKED_BOOK');
  const locked = eventBook();
  locked.orderbook_fp.no_dollars.push(['0.58', '1.00']);
  throwsCode(() => quoteEventBuy(locked, eventOptions()), 'CROSSED_OR_LOCKED_BOOK');
  const malformed = eventBook();
  malformed.orderbook_fp.yes_dollars = [['0.42', '1.00'], ['0.40', '1.00']];
  throwsCode(() => quoteEventBuy(malformed, eventOptions()), 'INVALID_LEVEL_ORDER');
  const zero = eventBook();
  zero.orderbook_fp.no_dollars[0][1] = '0.00';
  throwsCode(() => quoteEventBuy(zero, eventOptions()), 'INVALID_LEVEL');
});

test('event metadata, grid, settlement, and fractional policies fail closed', () => {
  throwsCode(() => quoteEventBuy(eventBook(), eventOptions({ market: null })), 'MARKET_METADATA_REQUIRED');
  throwsCode(() => quoteEventBuy(eventBook(), eventOptions({ market: { ...eventMarket(), market_type: 'scalar' } })), 'UNSUPPORTED_MARKET_TYPE');
  throwsCode(() => quoteEventBuy(eventBook(), eventOptions({ market: { ...eventMarket(), status: 'closed' } })), 'MARKET_NOT_ACTIVE');
  throwsCode(() => quoteEventBuy(eventBook(), eventOptions({ market: { ...eventMarket(), settlement_bounds_type: 'floor' } })), 'UNSUPPORTED_SETTLEMENT_BOUNDS');
  throwsCode(() => quoteEventBuy(eventBook(), eventOptions({ market: { ...eventMarket(), notional_value_dollars: '2.00' } })), 'UNSUPPORTED_NOTIONAL');
  throwsCode(() => quoteEventBuy(eventBook(), eventOptions({ market: { ...eventMarket(), price_ranges: [] } })), 'PRICE_GRID_MISSING');
  throwsCode(() => quoteEventBuy(eventBook(), eventOptions({ quantity: '1.50', market: { ...eventMarket(), fractional_trading_enabled: false } })), 'FRACTIONAL_POLICY_UNVERIFIED');
  const offGridBook = { orderbook_fp: { yes_dollars: [], no_dollars: [['0.5550', '1.00']] } };
  throwsCode(() => quoteEventBuy(offGridBook, eventOptions()), 'OFF_GRID_PRICE');
});

test('exchange timestamp evidence is labelled without claiming a continuous feed', () => {
  const quote = quoteEventBuy(eventBook(), eventOptions({ timestampBasis: 'exchange-websocket', sequence: 42 }));
  assert.equal(quote.freshness.exchangeTimestampProvided, true);
  assert.equal(quote.freshness.sequence, 42);
  assert.equal(quote.freshness.continuousFeedVerified, false);
  throwsCode(() => quoteEventBuy(eventBook(), eventOptions({ timestampBasis: 'exchange-websocket' })), 'SEQUENCE_REQUIRED');
});

test('Perps buy walks asks best first and sell walks bids best first', () => {
  const buy = quotePerpsOrder(perpsBook(), perpsOptions({ quantity: '2.00' }));
  assert.equal(buy.bookSide, 'bid');
  assert.deepEqual(buy.fills.map((fill) => [fill.sourceBook, fill.priceDollars, fill.quantity]), [
    ['ask', '101.000000', '1.00'], ['ask', '102.000000', '1.00'],
  ]);
  assert.equal(buy.principalDollars, '203.000000');
  assert.equal(buy.signedPrincipalDollars, '-203.000000');
  assert.equal(buy.vwapDollars, '101.500000');
  assert.equal(buy.limitPriceDollars, '102.000000');
  assert.equal(buy.marketVersion, 3);
  const sell = quotePerpsOrder(perpsBook(), perpsOptions({ side: 'sell', quantity: '1.50' }));
  assert.equal(sell.bookSide, 'ask');
  assert.equal(sell.fills[0].sourceBook, 'bid');
  assert.equal(sell.principalDollars, '150.000000');
  assert.equal(sell.signedPrincipalDollars, '150.000000');
  assert.equal(sell.limitPriceDollars, '100.000000');
  assert.equal(sell.orderWriteAuthorized, false);
});

test('Perps empty, crossed, partial, and minimum-size cases are explicit', () => {
  const empty = perpsBook();
  empty.orderbook.asks = [];
  throwsCode(() => quotePerpsOrder(empty, perpsOptions()), 'EMPTY_ORDERBOOK');
  const crossed = perpsBook();
  crossed.orderbook.asks[0][0] = '100.0000';
  throwsCode(() => quotePerpsOrder(crossed, perpsOptions()), 'CROSSED_OR_LOCKED_BOOK');
  throwsCode(() => quotePerpsOrder(perpsBook(), perpsOptions({ quantity: '10.00' })), 'INSUFFICIENT_LIQUIDITY');
  const partial = quotePerpsOrder(perpsBook(), perpsOptions({ quantity: '10.00', allowPartial: true }));
  assert.equal(partial.filledQuantity, '7.00');
  assert.equal(partial.unfilledQuantity, '3.00');
  throwsCode(() => quotePerpsOrder(perpsBook(), perpsOptions({ quantity: '1.00', market: { ...perpsMarket(), minimum_quantity: '2.00' } })), 'BELOW_MINIMUM_QUANTITY');
});

test('Perps session, halt, version, and fractional metadata are enforced', () => {
  throwsCode(() => quotePerpsOrder(perpsBook(), perpsOptions({ market: { ...perpsMarket(), schedule: { is_open: false, is_pre_open: false } } })), 'MARKET_NOT_OPEN');
  throwsCode(() => quotePerpsOrder(perpsBook(), perpsOptions({ market: { ...perpsMarket(), schedule: { is_open: false, is_pre_open: true } } })), 'MARKET_NOT_OPEN');
  throwsCode(() => quotePerpsOrder(perpsBook(), perpsOptions({ market: { ...perpsMarket(), halt_sources: ['corporate_action'] } })), 'MARKET_HALTED');
  const noSchedule = perpsMarket();
  delete noSchedule.schedule;
  throwsCode(() => quotePerpsOrder(perpsBook(), perpsOptions({ market: noSchedule })), 'TRADING_SESSION_UNVERIFIED');
  const noVersion = perpsMarket();
  delete noVersion.market_version;
  throwsCode(() => quotePerpsOrder(perpsBook(), perpsOptions({ market: noVersion })), 'MARKET_VERSION_REQUIRED');
  throwsCode(() => quotePerpsOrder(perpsBook(), perpsOptions({ quantity: '0.50', market: { ...perpsMarket(), fractional_trading_enabled: false } })), 'FRACTIONAL_POLICY_UNVERIFIED');
  const fractionalBook = perpsBook();
  fractionalBook.orderbook.asks = [['101.0000', '0.50'], ['102.0000', '1.00']];
  throwsCode(() => quotePerpsOrder(fractionalBook, perpsOptions({ quantity: '1.00', market: { ...perpsMarket(), fractional_trading_enabled: false } })), 'INVALID_BOOK_QUANTITY');
});

test('Perps inexact VWAP remains blank rather than being rounded', () => {
  const book = { orderbook: { bids: [], asks: [['0.0001', '0.01'], ['0.0002', '0.01'], ['0.0004', '0.01']] } };
  const quote = quotePerpsOrder(book, perpsOptions({ quantity: '0.03' }));
  assert.equal(quote.principalDollars, '0.000007');
  assert.equal(quote.filledQuantity, '0.03');
  assert.equal(quote.vwapDollars, null);
  assert.equal(quote.vwapExact, false);
  assert.match(quote.gridVerification, /tick_size alone is not treated as a complete grid/);
});

test('quote module exposes no execution receipt even when every local check passes', () => {
  for (const quote of [quoteEventBuy(eventBook(), eventOptions()), quotePerpsOrder(perpsBook(), perpsOptions())]) {
    assert.equal(quote.simulationOnly, true);
    assert.equal(quote.orderWriteAuthorized, false);
    assert.equal(quote.executionReceipt, false);
    assert.equal(quote.orderRepresentation.submitted, false);
    assert.equal(quote.freshness.continuousFeedVerified, false);
    assert.equal(quote instanceof QuoteError, false);
  }
});

import {
  FACTOR,
  FixedPointError,
  assertPriceOnGrid,
  divideMicro,
  formatMoney,
  formatQuantity,
  multiplyMicro,
  parseFixed,
  parseMoney,
  parseQuantity,
} from './fixed-point.mjs';

export class QuoteError extends Error {
  constructor(code, message, field = 'orderbook') {
    super(`${field}: ${message}`);
    this.name = 'QuoteError';
    this.code = code;
    this.field = field;
  }
}

function timestampMs(value, field) {
  if (Number.isSafeInteger(value) && value >= 0) return value;
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:\d{2})$/.test(value)) {
    throw new QuoteError('INVALID_TIMESTAMP', 'expected epoch milliseconds or RFC3339 timestamp', field);
  }
  const parsed = Date.parse(value);
  if (!Number.isFinite(parsed) || parsed < 0) throw new QuoteError('INVALID_TIMESTAMP', 'invalid RFC3339 timestamp', field);
  return parsed;
}

function iso(ms, field) {
  try {
    return new Date(ms).toISOString();
  } catch {
    throw new QuoteError('INVALID_TIMESTAMP', 'timestamp is outside the supported date range', field);
  }
}

function checkFreshness({ observedAt, now, maxAgeMs, timestampBasis = 'local-receipt', sequence = null, clockSkewMs = 0 }) {
  if (!Number.isSafeInteger(maxAgeMs) || maxAgeMs < 0 || !Number.isSafeInteger(clockSkewMs) || clockSkewMs < 0) {
    throw new QuoteError('INVALID_FRESHNESS_POLICY', 'maxAgeMs and clockSkewMs must be non-negative safe integers', 'freshness');
  }
  if (!['local-receipt', 'exchange-websocket'].includes(timestampBasis)) {
    throw new QuoteError('INVALID_TIMESTAMP_BASIS', 'timestampBasis must be local-receipt or exchange-websocket', 'freshness');
  }
  if (timestampBasis === 'exchange-websocket' && (!Number.isSafeInteger(sequence) || sequence < 0)) {
    throw new QuoteError('SEQUENCE_REQUIRED', 'exchange-websocket evidence requires a non-negative sequence', 'freshness');
  }
  const observed = timestampMs(observedAt, 'observedAt');
  const current = timestampMs(now, 'now');
  const rawAgeMs = current - observed;
  if (rawAgeMs < -clockSkewMs) throw new QuoteError('FUTURE_TIMESTAMP', 'orderbook timestamp is in the future beyond clock skew', 'observedAt');
  if (rawAgeMs > maxAgeMs) throw new QuoteError('STALE_ORDERBOOK', `orderbook age ${rawAgeMs}ms exceeds ${maxAgeMs}ms`, 'observedAt');
  return {
    observedAt: iso(observed, 'observedAt'),
    evaluatedAt: iso(current, 'now'),
    ageMs: Math.max(0, rawAgeMs),
    maxAgeMs,
    clockSkewMs,
    timestampBasis,
    sequence,
    exchangeTimestampProvided: timestampBasis === 'exchange-websocket',
    continuousFeedVerified: false,
    stale: false,
  };
}

function parseLevels(levels, ordering, field) {
  if (!Array.isArray(levels)) throw new QuoteError('INVALID_BOOK', 'expected an array of [price, quantity] levels', field);
  let previous = null;
  return levels.map((level, index) => {
    if (!Array.isArray(level) || level.length !== 2) throw new QuoteError('INVALID_LEVEL', 'expected [price, quantity]', `${field}[${index}]`);
    let price;
    let quantity;
    try {
      price = parseFixed(level[0], { field: `${field}[${index}].price`, scale: 6, maxDecimals: 6, allowNegative: false });
      quantity = parseQuantity(level[1], `${field}[${index}].quantity`);
    } catch (error) {
      if (error instanceof FixedPointError) throw new QuoteError(error.code, error.message, error.field);
      throw error;
    }
    if (price <= 0n || quantity <= 0n) throw new QuoteError('INVALID_LEVEL', 'price and quantity must be positive', `${field}[${index}]`);
    if (previous !== null) {
      const ordered = ordering === 'ascending' ? price > previous : ordering === 'descending' ? price < previous : true;
      if (!ordered) throw new QuoteError('INVALID_LEVEL_ORDER', `levels must be strictly ${ordering}`, `${field}[${index}]`);
    }
    previous = price;
    return { priceMicro: price, quantityMicro: quantity, price: level[0], quantity: level[1] };
  });
}

function validateQuantityPolicy(quantityMicro, market, fills = []) {
  if (quantityMicro <= 0n) throw new QuoteError('INVALID_QUANTITY', 'requested quantity must be positive', 'quantity');
  const fractional = quantityMicro % FACTOR !== 0n;
  if (fractional && market.fractional_trading_enabled !== true) {
    throw new QuoteError('FRACTIONAL_POLICY_UNVERIFIED', 'fractional quantity requires fractional_trading_enabled=true', 'quantity');
  }
  if (market.fractional_trading_enabled === false) {
    for (const fill of fills) {
      if (fill.quantityMicro % FACTOR !== 0n) throw new QuoteError('INVALID_BOOK_QUANTITY', 'whole-contract market returned a fractional level', 'quantity');
    }
  }
}

function walkLevels({ levels, requestedQuantity, transform, allowPartial, field }) {
  const requested = parseQuantity(requestedQuantity, 'quantity');
  if (requested <= 0n) throw new QuoteError('INVALID_QUANTITY', 'requested quantity must be positive', 'quantity');
  let remaining = requested;
  let principalMicro = 0n;
  const fills = [];
  for (const level of levels) {
    if (remaining === 0n) break;
    const quantityMicro = level.quantityMicro < remaining ? level.quantityMicro : remaining;
    const prices = transform(level);
    const levelPrincipal = multiplyMicro(prices.outcomePriceMicro, quantityMicro, 'level principal');
    principalMicro += levelPrincipal;
    fills.push({
      sourceBook: prices.sourceBook,
      sourcePriceDollars: formatMoney(level.priceMicro),
      priceDollars: formatMoney(prices.outcomePriceMicro),
      orderPriceDollars: formatMoney(prices.orderPriceMicro),
      quantity: formatQuantity(quantityMicro),
      principalDollars: formatMoney(levelPrincipal),
      quantityMicro,
      outcomePriceMicro: prices.outcomePriceMicro,
      orderPriceMicro: prices.orderPriceMicro,
    });
    remaining -= quantityMicro;
  }
  const filled = requested - remaining;
  if (filled === 0n) throw new QuoteError('EMPTY_ORDERBOOK', 'no executable liquidity on the requested side', field);
  if (remaining > 0n && !allowPartial) {
    throw new QuoteError('INSUFFICIENT_LIQUIDITY', `requested ${formatQuantity(requested)}, available ${formatQuantity(filled)}`, field);
  }
  let vwapMicro = null;
  try {
    vwapMicro = divideMicro(principalMicro, filled, 'vwap');
  } catch (error) {
    if (!(error instanceof FixedPointError && error.code === 'PRECISION_EXCEEDED')) throw error;
  }
  return { requested, filled, remaining, principalMicro, fills, vwapMicro };
}

function publicQuote({
  instrument,
  ticker,
  side,
  outcomeSide,
  bookSide,
  market,
  walk,
  freshness,
  priceBasis,
  gridVerification,
  warnings,
}) {
  const orderPrices = walk.fills.map((fill) => fill.orderPriceMicro);
  const limitPriceMicro = bookSide === 'bid'
    ? orderPrices.reduce((a, b) => (a > b ? a : b))
    : orderPrices.reduce((a, b) => (a < b ? a : b));
  const signedPrincipalMicro = side === 'sell' ? walk.principalMicro : -walk.principalMicro;
  return {
    instrument,
    simulationOnly: true,
    orderWriteAuthorized: false,
    executionReceipt: false,
    ticker,
    side,
    outcomeSide,
    bookSide,
    requestedQuantity: formatQuantity(walk.requested),
    filledQuantity: formatQuantity(walk.filled),
    unfilledQuantity: formatQuantity(walk.remaining),
    partial: walk.remaining > 0n,
    fills: walk.fills.map(({ quantityMicro, outcomePriceMicro, orderPriceMicro, ...fill }) => fill),
    principalDollars: formatMoney(walk.principalMicro),
    signedPrincipalDollars: formatMoney(signedPrincipalMicro),
    vwapDollars: walk.vwapMicro === null ? null : formatMoney(walk.vwapMicro),
    vwapExact: walk.vwapMicro !== null,
    limitPriceDollars: formatMoney(limitPriceMicro),
    priceBasis,
    gridVerification,
    marketVersion: Number.isSafeInteger(market.market_version) ? market.market_version : null,
    orderRepresentation: {
      side: bookSide,
      count: formatQuantity(walk.filled),
      price: formatMoney(limitPriceMicro),
      submitted: false,
    },
    freshness,
    warnings: [...new Set([
      'SIMULATED_QUOTE_NOT_AN_EXECUTION_RECEIPT',
      'ACCOUNT_ENABLEMENT_POSITION_AND_RISK_CHECKS_NOT_VERIFIED',
      ...warnings,
    ])],
  };
}

function eventMarket(market, ticker) {
  if (!market || typeof market !== 'object' || market.ticker !== ticker) {
    throw new QuoteError('MARKET_METADATA_REQUIRED', 'matching Get Market metadata is required; an orderbook alone cannot identify an unknown ticker', 'market');
  }
  if (market.market_type !== 'binary') throw new QuoteError('UNSUPPORTED_MARKET_TYPE', 'only plain binary event markets are supported', 'market.market_type');
  if (market.status !== 'active') throw new QuoteError('MARKET_NOT_ACTIVE', `market status is ${market.status}`, 'market.status');
  if (market.settlement_bounds_type !== 'default') throw new QuoteError('UNSUPPORTED_SETTLEMENT_BOUNDS', 'bounded or unverified settlement is outside this quote module', 'market.settlement_bounds_type');
  if (parseMoney(market.notional_value_dollars, 'market.notional_value_dollars') !== FACTOR) {
    throw new QuoteError('UNSUPPORTED_NOTIONAL', 'this reciprocal-book module requires a $1 binary settlement notional', 'market.notional_value_dollars');
  }
  if (!Array.isArray(market.price_ranges) || market.price_ranges.length === 0) {
    throw new QuoteError('PRICE_GRID_MISSING', 'event price_ranges are required', 'market.price_ranges');
  }
  return market;
}

/** Derive a simulated buy from YES/NO bids; REST asks are not invented. */
export function quoteEventBuy(payload, options) {
  const {
    ticker, market: rawMarket, outcomeSide, quantity, observedAt, now, maxAgeMs,
    allowPartial = false, timestampBasis = 'local-receipt', sequence = null, clockSkewMs = 0,
  } = options || {};
  if (!['yes', 'no'].includes(outcomeSide)) throw new QuoteError('INVALID_OUTCOME_SIDE', 'outcomeSide must be yes or no', 'outcomeSide');
  if (typeof allowPartial !== 'boolean') throw new QuoteError('INVALID_PARTIAL_POLICY', 'allowPartial must be boolean', 'allowPartial');
  const market = eventMarket(rawMarket, ticker);
  const freshness = checkFreshness({ observedAt, now, maxAgeMs, timestampBasis, sequence, clockSkewMs });
  const book = payload?.orderbook_fp;
  if (!book || typeof book !== 'object') throw new QuoteError('INVALID_BOOK', 'orderbook_fp is required', 'orderbook_fp');
  const yes = parseLevels(book.yes_dollars, 'ascending', 'yes_dollars');
  const no = parseLevels(book.no_dollars, 'ascending', 'no_dollars');
  for (const level of [...yes, ...no]) {
    if (level.priceMicro >= FACTOR) throw new QuoteError('INVALID_LEVEL', 'binary bid price must be below $1', 'orderbook');
  }
  if (yes.length && no.length && yes[yes.length - 1].priceMicro + no[no.length - 1].priceMicro >= FACTOR) {
    throw new QuoteError('CROSSED_OR_LOCKED_BOOK', 'best YES bid plus best NO bid must be below $1', 'orderbook');
  }
  const source = outcomeSide === 'yes' ? no : yes;
  if (!source.length) throw new QuoteError('EMPTY_ORDERBOOK', `no ${outcomeSide === 'yes' ? 'NO' : 'YES'} bids from which to derive the requested ask`, 'orderbook');
  const bestFirst = [...source].reverse();
  const walk = walkLevels({
    levels: bestFirst,
    requestedQuantity: quantity,
    allowPartial,
    field: 'orderbook',
    transform: (level) => {
      const outcomePriceMicro = FACTOR - level.priceMicro;
      const orderPriceMicro = outcomeSide === 'yes' ? outcomePriceMicro : level.priceMicro;
      if (outcomePriceMicro <= 0n || outcomePriceMicro >= FACTOR) throw new QuoteError('INVALID_DERIVED_PRICE', 'derived outcome price must be between $0 and $1', 'orderbook');
      return {
        sourceBook: outcomeSide === 'yes' ? 'no_bid' : 'yes_bid',
        outcomePriceMicro,
        // Create Order V2 uses a YES-leg price for both bid and ask.
        orderPriceMicro,
      };
    },
  });
  validateQuantityPolicy(walk.requested, market, walk.fills);
  for (const fill of walk.fills) {
    try {
      assertPriceOnGrid(formatMoney(fill.orderPriceMicro), market.price_ranges);
    } catch (error) {
      if (error instanceof FixedPointError) throw new QuoteError(error.code, error.message, error.field);
      throw error;
    }
  }
  const bookSide = outcomeSide === 'yes' ? 'bid' : 'ask';
  return publicQuote({
    instrument: 'event-contract',
    ticker,
    side: 'buy',
    outcomeSide,
    bookSide,
    market,
    walk,
    freshness,
    priceBasis: 'order price is YES-leg; fill price is the purchased outcome leg',
    gridVerification: 'each derived YES-leg order price checked against market.price_ranges',
    warnings: ['REST_MARKET_STATUS_MAY_BE_CACHED', 'NO_ORDER_OR_FILL_HAS_BEEN_SUBMITTED'],
  });
}

function perpsMarket(market, ticker) {
  if (!market || typeof market !== 'object' || market.ticker !== ticker) {
    throw new QuoteError('MARKET_METADATA_REQUIRED', 'matching margin Get Market metadata is required', 'market');
  }
  if (market.status !== 'active') throw new QuoteError('MARKET_NOT_ACTIVE', `market status is ${market.status}`, 'market.status');
  if (typeof market.fractional_trading_enabled !== 'boolean') throw new QuoteError('FRACTIONAL_POLICY_UNVERIFIED', 'fractional_trading_enabled is required', 'market.fractional_trading_enabled');
  const minimum = parseQuantity(market.minimum_quantity, 'market.minimum_quantity');
  if (minimum <= 0n) throw new QuoteError('INVALID_MINIMUM_QUANTITY', 'minimum_quantity must be positive', 'market.minimum_quantity');
  if (!Number.isSafeInteger(market.market_version) || market.market_version < 1) throw new QuoteError('MARKET_VERSION_REQUIRED', 'positive market_version is required', 'market.market_version');
  if (!Object.hasOwn(market, 'schedule')) throw new QuoteError('TRADING_SESSION_UNVERIFIED', 'schedule field is required (null is a documented value)', 'market.schedule');
  if (market.schedule !== null && (market.schedule?.is_open !== true || market.schedule?.is_pre_open !== false)) {
    throw new QuoteError('MARKET_NOT_OPEN', 'schedule must explicitly show open and not pre-open', 'market.schedule');
  }
  if (!Array.isArray(market.halt_sources)) throw new QuoteError('HALT_STATUS_UNVERIFIED', 'halt_sources array is required', 'market.halt_sources');
  if (market.halt_sources.length) throw new QuoteError('MARKET_HALTED', `halt sources: ${market.halt_sources.join(', ')}`, 'market.halt_sources');
  for (const field of ['contract_size', 'underlying_multiplier', 'tick_size']) {
    const value = parseFixed(market[field], { field: `market.${field}`, scale: 6, maxDecimals: 6, allowNegative: false });
    if (value <= 0n) throw new QuoteError('INVALID_MARKET_METADATA', `${field} must be positive`, `market.${field}`);
  }
  return { market, minimum };
}

/** Walk unaggregated Perps asks for buys or bids for sells, best level first. */
export function quotePerpsOrder(payload, options) {
  const {
    ticker, market: rawMarket, side, quantity, observedAt, now, maxAgeMs,
    allowPartial = false, timestampBasis = 'local-receipt', sequence = null, clockSkewMs = 0,
  } = options || {};
  if (!['buy', 'sell'].includes(side)) throw new QuoteError('INVALID_SIDE', 'side must be buy or sell', 'side');
  if (typeof allowPartial !== 'boolean') throw new QuoteError('INVALID_PARTIAL_POLICY', 'allowPartial must be boolean', 'allowPartial');
  const { market, minimum } = perpsMarket(rawMarket, ticker);
  const requested = parseQuantity(quantity, 'quantity');
  if (requested < minimum) throw new QuoteError('BELOW_MINIMUM_QUANTITY', `minimum is ${formatQuantity(minimum)}`, 'quantity');
  const freshness = checkFreshness({ observedAt, now, maxAgeMs, timestampBasis, sequence, clockSkewMs });
  const book = payload?.orderbook;
  if (!book || typeof book !== 'object') throw new QuoteError('INVALID_BOOK', 'orderbook is required', 'orderbook');
  const bids = parseLevels(book.bids, 'descending', 'bids');
  const asks = parseLevels(book.asks, 'ascending', 'asks');
  if (bids.length && asks.length && bids[0].priceMicro >= asks[0].priceMicro) {
    throw new QuoteError('CROSSED_OR_LOCKED_BOOK', 'best bid must be below best ask', 'orderbook');
  }
  const source = side === 'buy' ? asks : bids;
  if (!source.length) throw new QuoteError('EMPTY_ORDERBOOK', `no ${side === 'buy' ? 'asks' : 'bids'} for requested order`, 'orderbook');
  const walk = walkLevels({
    levels: source,
    requestedQuantity: quantity,
    allowPartial,
    field: 'orderbook',
    transform: (level) => ({
      sourceBook: side === 'buy' ? 'ask' : 'bid',
      outcomePriceMicro: level.priceMicro,
      orderPriceMicro: level.priceMicro,
    }),
  });
  validateQuantityPolicy(walk.requested, market, walk.fills);
  const bookSide = side === 'buy' ? 'bid' : 'ask';
  return publicQuote({
    instrument: 'perpetual-future',
    ticker,
    side,
    outcomeSide: null,
    bookSide,
    market,
    walk,
    freshness,
    priceBasis: 'dollars per contract, not per underlying unit',
    gridVerification: 'unaggregated exchange orderbook level; tick_size alone is not treated as a complete grid',
    warnings: [
      market.schedule === null ? 'NULL_SCHEDULE_AND_EMPTY_HALT_SOURCES_ARE_NOT_INDEPENDENT_PROOF_OF_LIVELINESS' : 'REST_SCHEDULE_MAY_BE_CACHED',
      'POSITION_REDUCE_ONLY_AND_MARKET_VERSION_CHECKS_NOT_VERIFIED',
      'NO_ORDER_OR_FILL_HAS_BEEN_SUBMITTED',
    ],
  });
}

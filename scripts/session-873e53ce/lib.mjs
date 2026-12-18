/**
 * Session 873e53ce — public Kalshi Demo perps research primitives.
 *
 * This module is deliberately pure: network, credentials, account data and wall
 * clocks live in the command-line adapters. Prices are dollars PER CONTRACT for
 * margin markets, not the $0–$1 probabilities of binary event contracts.
 */

export const DEMO_BASE = 'https://external-api.demo.kalshi.co/trade-api/v2';
export const MARGIN_BASE = `${DEMO_BASE}/margin`;
export const OFFICIAL = Object.freeze({
  demo: 'https://docs.kalshi.com/getting_started/demo_env',
  environments: 'https://docs.kalshi.com/getting_started/api_environments',
  margin: 'https://docs.kalshi.com/margin',
  marginMarkets: 'https://docs.kalshi.com/margin-rest/market/get-markets',
  marginOrderbook: 'https://docs.kalshi.com/margin-rest/market/get-market-orderbook',
  marginCandles: 'https://docs.kalshi.com/margin-rest/market/get-market-candlesticks',
  marginBalance: 'https://docs.kalshi.com/margin-rest/portfolio/get-balance',
  marginPositions: 'https://docs.kalshi.com/margin-rest/portfolio/get-positions',
  marginFills: 'https://docs.kalshi.com/margin-rest/portfolio/get-fills',
  marginOrders: 'https://docs.kalshi.com/margin-rest/orders/get-orders',
  binaryMarkets: 'https://docs.kalshi.com/api-reference/market/get-markets',
  binaryOrderbook: 'https://docs.kalshi.com/api-reference/market/get-market-orderbook',
  binaryBalance: 'https://docs.kalshi.com/api-reference/portfolio/get-balance',
  binaryPositions: 'https://docs.kalshi.com/api-reference/portfolio/get-positions',
  binaryFills: 'https://docs.kalshi.com/api-reference/portfolio/get-fills',
  binaryOrders: 'https://docs.kalshi.com/api-reference/orders/get-orders',
  pages: 'https://docs.github.com/en/pages/getting-started-with-github-pages/configuring-a-publishing-source-for-your-github-pages-site',
});

// These values are frozen in HYPOTHESIS.md before the first replay.
export const RULES = Object.freeze({
  momentum: Object.freeze({
    id: 'H-873-MOMENTUM', strategy: 'perp-momentum', tradeType: 'momentum',
    thresholdPct: 2, holdBars: 4, maxSpreadPct: 1, intervalMinutes: 60,
    direction: 'same', minimumSample: 30, seed: 873001,
  }),
  fade: Object.freeze({
    id: 'H-873-FADE', strategy: 'perp-fade', tradeType: 'mean-reversion',
    thresholdPct: 2, holdBars: 4, maxSpreadPct: 1, intervalMinutes: 60,
    direction: 'opposite', minimumSample: 30, seed: 873002,
  }),
});

export const DEFAULT_TICKERS = Object.freeze([
  'KXAAPLPERP1', 'KXMSFTPERP1', 'KXNVDAPERP1', 'KXBTCPERP1',
  'KXETHPERP1', 'KXSOLPERP1', 'KXGOLDPERP1', 'KXSILVERPERP1',
  'KXCOPPERPERP1', 'KXALUMINUMPERP1', 'KXWTIFUTURE1', 'KXBRENTFUTURE1',
]);

export function finite(value) {
  if (value === null || value === undefined || value === '') return null;
  const n = Number(value);
  return Number.isFinite(n) ? n : null;
}

export function round(value, digits = 6) {
  const n = finite(value);
  if (n === null) return null;
  const factor = 10 ** digits;
  return Math.round((n + Number.EPSILON) * factor) / factor;
}

export function isoFromSeconds(value) {
  const n = finite(value);
  return n === null ? null : new Date(n * 1000).toISOString();
}

export function marketSourceUrl(ticker) {
  return `${MARGIN_BASE}/markets/${encodeURIComponent(ticker)}`;
}

export function candleSourceUrl(ticker, start, end, interval = 60) {
  const q = new URLSearchParams({
    start_ts: String(Math.floor(finite(start) ?? 0)),
    end_ts: String(Math.floor(finite(end) ?? 0)),
    period_interval: String(interval),
  });
  return `${MARGIN_BASE}/markets/${encodeURIComponent(ticker)}/candlesticks?${q}`;
}

function expirationTimestamp(value) {
  const numeric = finite(value);
  if (numeric !== null) return numeric > 0 ? numeric : null;
  if (typeof value !== 'string' || !value.trim()) return null;
  // Official margin responses may use an ISO-8601 expiration timestamp.
  if (!/^\d{4}-\d{2}-\d{2}T/.test(value)) return null;
  const milliseconds = Date.parse(value);
  return Number.isFinite(milliseconds) ? milliseconds / 1000 : null;
}

/** Classify only from official response fields; never infer cash-stock ownership. */
export function classifyMarginMarket(raw = {}) {
  const assetClass = typeof raw.asset_class === 'string' && raw.asset_class ? raw.asset_class : null;
  const ticker = String(raw.ticker || '');
  const title = String(raw.title || '');
  const perpName = /PERP/i.test(ticker) || /perp/i.test(title);
  const futureName = /FUTURE/i.test(ticker) || /future/i.test(title);
  const hasExpiration = expirationTimestamp(raw.expiration_ts) !== null;
  let family = 'unclassified';
  if (assetClass === 'Equities') family = 'stocks';
  else if (assetClass === 'Crypto') family = 'crypto';
  else if (assetClass === 'Metals' || assetClass === 'Energy') family = 'commodities';
  else if (/index|indices|fx|currency/i.test(assetClass || '')) family = 'indices';
  let product = 'unclassified';
  if (perpName) product = 'perpetual-future';
  else if (hasExpiration) product = 'dated-future';
  else if (futureName) product = 'future-name-expiration-unverified';
  const flags = [];
  if (!assetClass) flags.push('asset-class-missing');
  if (futureName && !hasExpiration) flags.push('future-name-without-expiration-field');
  if (/test/i.test(title)) flags.push('demo-title-contains-test');
  const importantInfo = typeof raw.product_metadata?.important_info?.markdown === 'string' ? raw.product_metadata.important_info.markdown : null;
  if (importantInfo && /maintenance|tick size|resting orders/i.test(importantInfo)) flags.push('scheduled-market-maintenance');
  return { assetClass, family, product, perpName, futureName, hasExpiration, importantInfo, flags };
}

function side(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const out = {};
  for (const key of ['open', 'high', 'low', 'close']) out[key] = finite(raw[key]);
  return Object.values(out).some((v) => v !== null) ? out : null;
}

/** Keep missing values null. A midpoint is only derived when both sides exist. */
export function normalizeCandle(raw = {}) {
  const t = finite(raw.end_period_ts ?? raw.t);
  if (t === null) return null;
  const bid = side(raw.bid);
  const ask = side(raw.ask);
  const price = raw.price && typeof raw.price === 'object' ? {
    open: finite(raw.price.open), high: finite(raw.price.high),
    low: finite(raw.price.low), close: finite(raw.price.close),
    mean: finite(raw.price.mean), previous: finite(raw.price.previous),
  } : null;
  const mid = finite(raw.mid) ?? price?.mean ?? (bid?.close !== null && ask?.close !== null && bid && ask
    ? round((bid.close + ask.close) / 2, 8) : null);
  return {
    t, bid, ask, price, mid,
    volume: finite(raw.volume), volumeNotional: finite(raw.volume_notional_value_dollars),
    openInterest: finite(raw.open_interest),
    qualityFlags: Array.isArray(raw.qualityFlags) ? raw.qualityFlags.filter((f) => typeof f === 'string') : [],
    source: 'official-margin-candlestick',
  };
}

export function normalizeMarginMarket(raw, sourceUrl = null) {
  if (!raw?.ticker) return null;
  const classification = classifyMarginMarket(raw);
  const bidSize = finite(raw.bid_size_fp);
  const askSize = finite(raw.ask_size_fp);
  const bid = finite(raw.bid);
  const ask = finite(raw.ask);
  const schedule = raw.schedule && typeof raw.schedule === 'object' ? {
    isOpen: typeof raw.schedule.is_open === 'boolean' ? raw.schedule.is_open : null,
    isPreOpen: typeof raw.schedule.is_pre_open === 'boolean' ? raw.schedule.is_pre_open : null,
    nextClose: finite(raw.schedule.next_close_ts),
    nextOpen: finite(raw.schedule.next_open_ts),
  } : null;
  const flags = [...classification.flags];
  if (bidSize === 0 || askSize === 0) flags.push('one-sided-or-empty-quote');
  if (bid !== null && ask !== null && bid > 0 && ask > 0 && ask < bid) flags.push('crossed-quote');
  return {
    ticker: raw.ticker,
    title: typeof raw.title === 'string' ? raw.title : null,
    underlyingTicker: typeof raw.underlying_ticker === 'string' ? raw.underlying_ticker : null,
    assetClass: classification.assetClass,
    family: classification.family,
    product: classification.product,
    status: typeof raw.status === 'string' ? raw.status : null,
    price: finite(raw.price), bid, ask, bidSize, askSize,
    spread: bid !== null && ask !== null ? round(ask - bid, 8) : null,
    tickSize: finite(raw.tick_size), minimumQuantity: finite(raw.minimum_quantity),
    fractionalTradingEnabled: typeof raw.fractional_trading_enabled === 'boolean' ? raw.fractional_trading_enabled : null,
    contractSize: finite(raw.contract_size), reportingContractSize: finite(raw.reporting_contract_size),
    underlyingMultiplier: finite(raw.underlying_multiplier),
    volume24h: finite(raw.volume_24h), volume24hNotional: finite(raw.volume_24h_notional_value_dollars),
    openInterest: finite(raw.open_interest), openInterestNotional: finite(raw.open_interest_notional_value_dollars),
    referencePrice: finite(raw.reference_price?.price), referenceTsMs: finite(raw.reference_price?.ts_ms),
    settlementMarkPrice: finite(raw.settlement_mark_price?.price),
    liquidationMarkPrice: finite(raw.liquidation_mark_price?.price),
    fundingCap: finite(raw.funding_cap), fundingDeadband: finite(raw.funding_deadband),
    fundingLimitUnit: typeof raw.funding_limit_unit === 'string' ? raw.funding_limit_unit : null,
    importantInfo: classification.importantInfo,
    leverageEstimate: finite(raw.leverage_estimate), schedule,
    expirationTs: raw.expiration_ts || null,
    sourceUrl: sourceUrl || marketSourceUrl(raw.ticker),
    flags,
  };
}

export function normalizeMarkets(rawMarkets, sourceUrl = null) {
  if (!Array.isArray(rawMarkets)) return [];
  const seen = new Set();
  const out = [];
  for (const raw of rawMarkets) {
    const market = normalizeMarginMarket(raw, sourceUrl);
    if (!market || seen.has(market.ticker)) continue;
    seen.add(market.ticker);
    out.push(market);
  }
  return out.sort((a, b) => a.ticker.localeCompare(b.ticker));
}

function midOf(candle) {
  return candle?.mid ?? null;
}

function validSidePrice(value) {
  const n = finite(value);
  return n !== null && n > 0 ? n : null;
}

function quantityFor(market) {
  const minimum = finite(market.minimumQuantity ?? market.minimum_quantity);
  if (minimum === null || minimum <= 0) return null;
  const fractional = market.fractionalTradingEnabled ?? market.fractional_trading_enabled;
  // If the official fractional/whole-contract flag is absent, sizing is unknown.
  if (typeof fractional !== 'boolean') return null;
  return fractional ? Math.max(0.01, minimum) : Math.max(1, minimum);
}

function signalDirection(rule, returnPct) {
  if (Math.abs(returnPct) < rule.thresholdPct - 1e-9) return null;
  const moved = returnPct > 0 ? 1 : -1;
  return rule.direction === 'same' ? moved : -moved;
}

/**
 * Advance a causal paper ledger by newly observed bars.
 *
 * At bar N open, the signal uses only bars N-2 and N-1. The entry is the
 * executable side of bar N open. At bar N close, a position reaches its
 * pre-registered time stop and exits at the executable side of bar N close.
 * Thus no bar's future close is used to choose its own entry. Gapped bars do
 * not generate entries. A position is never overlapped within a rule/market.
 */
export function advancePaperState(state, market, incomingBars, rule = RULES.momentum) {
  const key = `${rule.id}|${market.ticker}`;
  const previousState = state?.markets?.[key] || { lastBarT: null, bars: [], positions: [] };
  const nextState = {
    ...state,
    markets: { ...(state?.markets || {}), [key]: {
      lastBarT: previousState.lastBarT ?? null,
      bars: [...(previousState.bars || [])],
      positions: [...(previousState.positions || [])],
    } },
    ledger: [...(state?.ledger || [])],
  };
  const ms = nextState.markets[key];
  const known = new Set(ms.bars.map((b) => b.t));
  const history = [...ms.bars].sort((a, b) => a.t - b.t);
  const incomingSeen = new Set();
  const incoming = (Array.isArray(incomingBars) ? incomingBars : [])
    .map(normalizeCandle).filter(Boolean)
    .filter((b) => !known.has(b.t) && !incomingSeen.has(b.t) && (ms.lastBarT === null || b.t > ms.lastBarT))
    .sort((a, b) => a.t - b.t)
    .filter((b) => { incomingSeen.add(b.t); return true; });
  const opened = [];
  const closed = [];
  const interval = rule.intervalMinutes * 60;

  for (const current of incoming) {
    const previous = history.at(-1) || null;
    const previousPrevious = history.at(-2) || null;
    let position = ms.positions[0] || null;

    // Entry at the current bar's open uses only the two prior completed bars.
    if (!position && previous && previousPrevious) {
      const contiguous = current.t - previous.t === interval && previous.t - previousPrevious.t === interval;
      const from = midOf(previousPrevious);
      const to = midOf(previous);
      if (contiguous && from !== null && to !== null && from > 0) {
        const returnPct = ((to - from) / from) * 100;
        const direction = signalDirection(rule, returnPct);
        if (direction) {
          const entryPrice = direction === 1 ? validSidePrice(current.ask?.open) : validSidePrice(current.bid?.open);
          const otherPrice = direction === 1 ? validSidePrice(current.bid?.open) : validSidePrice(current.ask?.open);
          const currentMid = current.mid ?? (entryPrice !== null && otherPrice !== null ? (entryPrice + otherPrice) / 2 : null);
          const quantity = quantityFor(market);
          if (entryPrice !== null && otherPrice !== null && currentMid > 0 && quantity !== null) {
            const spreadPct = ((entryPrice - otherPrice) / currentMid) * 100;
            // For a short, entryPrice is the bid and otherPrice is the ask; use
            // the actual ask-bid spread, not the direction-dependent difference.
            const actualSpread = validSidePrice(current.ask?.open) !== null && validSidePrice(current.bid?.open) !== null
              ? validSidePrice(current.ask.open) - validSidePrice(current.bid.open) : null;
            const spreadOkay = actualSpread !== null && actualSpread >= 0 && currentMid > 0 && (actualSpread / currentMid) * 100 <= rule.maxSpreadPct + 1e-9;
            if (spreadOkay) {
              const id = `${rule.id}|${market.ticker}|${current.t}`;
              position = {
                id, ruleId: rule.id, strategy: rule.strategy, tradeType: rule.tradeType,
                ticker: market.ticker, title: market.title, family: market.family,
                assetClass: market.assetClass, product: market.product,
                direction: direction === 1 ? 'long' : 'short', quantity,
                signalT: previous.t, signalIso: isoFromSeconds(previous.t),
                signalReturnPct: round(returnPct, 6), entryT: current.t,
                entryIso: isoFromSeconds(current.t), entryPrice,
                entryNotional: round(quantity * entryPrice, 6), tickSize: finite(market.tickSize),
                status: 'open', exitT: null, exitPrice: null,
                grossPnl: null, grossReturnPct: null, netPnl: null,
                fee: null, funding: null, liquidation: null, costsIncluded: false,
                reason: 'next-open-entry', sourceUrl: market.sourceUrl,
                candleSourceUrl: candleSourceUrl(market.ticker, previousPrevious.t, current.t, rule.intervalMinutes),
              };
              ms.positions = [position];
              nextState.ledger.push(position);
              opened.push(position);
            }
          }
        }
      }
    }

    // Exit at the current bar's close after the frozen holding period.
    position = ms.positions[0] || null;
    if (position && current.t - position.entryT >= rule.holdBars * interval) {
      const exitPrice = position.direction === 'long' ? validSidePrice(current.bid?.close) : validSidePrice(current.ask?.close);
      if (exitPrice !== null) {
        // Margin prices are already dollars PER CONTRACT. Do not multiply by
        // contract_size/underlying_multiplier again or use a $0–$1 payout.
        const grossPnl = (position.direction === 'long' ? 1 : -1) * position.quantity * (exitPrice - position.entryPrice);
        const grossReturnPct = (position.direction === 'long' ? 1 : -1) * ((exitPrice - position.entryPrice) / position.entryPrice) * 100;
        const finished = {
          ...position, status: 'closed', exitT: current.t, exitIso: isoFromSeconds(current.t),
          exitPrice, exitReason: 'time-stop', grossPnl: round(grossPnl, 8),
          grossReturnPct: round(grossReturnPct, 6), netPnl: null,
          costsIncluded: false,
        };
        ms.positions = [];
        const index = nextState.ledger.findIndex((t) => t.id === position.id);
        if (index >= 0) nextState.ledger[index] = finished;
        else nextState.ledger.push(finished);
        closed.push(finished);
      }
    }

    history.push(current);
    if (history.length > 128) history.splice(0, history.length - 128);
    ms.bars = history;
    ms.lastBarT = current.t;
  }

  nextState.markets[key] = ms;
  return { state: nextState, opened, closed };
}

/** Audit the frozen signal without using any bar's future close for its entry. */
export function scanSignals(market, rawBars, rule = RULES.momentum) {
  const bars = (Array.isArray(rawBars) ? rawBars : [])
    .map(normalizeCandle).filter(Boolean)
    .sort((a, b) => a.t - b.t)
    .filter((b, i, all) => i === 0 || b.t !== all[i - 1].t);
  const interval = rule.intervalMinutes * 60;
  const signals = [], skipped = [];
  for (let i = 2; i < bars.length; i++) {
    const current = bars[i], previous = bars[i - 1], previousPrevious = bars[i - 2];
    const contiguous = current.t - previous.t === interval && previous.t - previousPrevious.t === interval;
    const from = midOf(previousPrevious), to = midOf(previous);
    const base = { signalT: previous.t, entryT: current.t };
    if (!contiguous) {
      skipped.push({ ...base, reason: 'non-contiguous-bars' });
      continue;
    }
    if (from === null || to === null || from <= 0) {
      skipped.push({ ...base, reason: 'missing-signal-mid' });
      continue;
    }
    const returnPct = ((to - from) / from) * 100;
    const direction = signalDirection(rule, returnPct);
    if (!direction) continue;
    const signal = { ...base, returnPct: round(returnPct, 6), direction: direction === 1 ? 'long' : 'short' };
    signals.push(signal);
    const entryPrice = direction === 1 ? validSidePrice(current.ask?.open) : validSidePrice(current.bid?.open);
    const otherPrice = direction === 1 ? validSidePrice(current.bid?.open) : validSidePrice(current.ask?.open);
    const currentMid = current.mid ?? (entryPrice !== null && otherPrice !== null ? (entryPrice + otherPrice) / 2 : null);
    const quantity = quantityFor(market);
    const actualSpread = validSidePrice(current.ask?.open) !== null && validSidePrice(current.bid?.open) !== null
      ? validSidePrice(current.ask.open) - validSidePrice(current.bid.open) : null;
    if (entryPrice === null || otherPrice === null || !(currentMid > 0)) {
      skipped.push({ ...signal, reason: 'entry-quote-invalid' });
    } else if (actualSpread === null || actualSpread < 0 || (actualSpread / currentMid) * 100 > rule.maxSpreadPct + 1e-9) {
      skipped.push({ ...signal, reason: 'spread-invalid' });
    } else if (quantity === null) {
      skipped.push({ ...signal, reason: 'quantity-invalid' });
    } else signal.eligible = true;
  }
  return {
    bars: bars.length, signals, eligible: signals.filter((s) => s.eligible === true).length,
    skipped, qualityFlags: bars.flatMap((b) => b.qualityFlags.map((flag) => ({ t: b.t, flag }))),
  };
}

export function runPaperBacktest(market, rawBars, rule = RULES.momentum) {
  let state = { markets: {}, ledger: [] };
  const bars = (Array.isArray(rawBars) ? rawBars : []).map(normalizeCandle).filter(Boolean);
  const result = advancePaperState(state, market, bars, rule);
  return {
    rule, market, state: result.state,
    trades: result.state.ledger,
    closed: result.state.ledger.filter((t) => t.status === 'closed'),
    open: result.state.ledger.filter((t) => t.status === 'open'),
  };
}

export function summarizeTrades(trades) {
  const closed = (trades || []).filter((t) => t.status === 'closed');
  const n = closed.length;
  const returns = closed.map((t) => finite(t.grossReturnPct)).filter((v) => v !== null);
  const pnl = closed.map((t) => finite(t.grossPnl)).filter((v) => v !== null);
  const mean = (xs) => xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null;
  const totalEntryNotional = closed.reduce((sum, t) => sum + (finite(t.entryNotional) || 0), 0);
  const totalGrossPnl = pnl.length ? pnl.reduce((a, b) => a + b, 0) : null;
  return {
    n, open: (trades || []).filter((t) => t.status === 'open').length,
    wins: pnl.filter((v) => v > 0).length, losses: pnl.filter((v) => v < 0).length,
    flat: pnl.filter((v) => v === 0).length,
    winRate: n ? round(pnl.filter((v) => v > 0).length / n, 6) : null,
    totalGrossPnl: totalGrossPnl === null ? null : round(totalGrossPnl, 8),
    meanGrossReturnPct: mean(returns) === null ? null : round(mean(returns), 6),
    grossRoiOnEntryNotional: totalEntryNotional > 0 && totalGrossPnl !== null ? round((totalGrossPnl / totalEntryNotional) * 100, 6) : null,
    netPnl: null, costsIncluded: false,
    note: 'Gross simulation only. Perps fees, funding, slippage and liquidation are not observed; no net profitability claim.',
  };
}

function rng(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function quantile(sorted, q) {
  if (!sorted.length) return null;
  const index = (sorted.length - 1) * q;
  const lo = Math.floor(index), hi = Math.ceil(index);
  return sorted[lo] + (sorted[hi] - sorted[lo]) * (index - lo);
}

export function robustnessBattery(trades, rule = RULES.momentum, reps = 1000) {
  const closed = (trades || []).filter((t) => t.status === 'closed' && finite(t.grossReturnPct) !== null);
  const values = closed.map((t) => finite(t.grossReturnPct));
  const mean = values.length ? values.reduce((a, b) => a + b, 0) / values.length : null;
  const random = rng(rule.seed);
  const boot = [];
  if (values.length) {
    for (let r = 0; r < reps; r++) {
      let sum = 0;
      for (let i = 0; i < values.length; i++) sum += values[Math.floor(random() * values.length)];
      boot.push(sum / values.length);
    }
    boot.sort((a, b) => a - b);
  }
  const actual = mean;
  let extreme = 0;
  const nullMeans = [];
  if (values.length) {
    for (let r = 0; r < reps; r++) {
      let sum = 0;
      for (const value of values) sum += random() < 0.5 ? value : -value;
      const nullMean = sum / values.length;
      nullMeans.push(nullMean);
      if (Math.abs(nullMean) >= Math.abs(actual) - 1e-12) extreme++;
    }
  }
  nullMeans.sort((a, b) => a - b);
  const sortedTrades = [...closed].sort((a, b) => a.entryT - b.entryT);
  const cut = Math.floor(sortedTrades.length / 2);
  const train = sortedTrades.slice(0, cut), test = sortedTrades.slice(cut);
  const testMean = test.length ? test.reduce((s, t) => s + t.grossReturnPct, 0) / test.length : null;
  return {
    n: values.length,
    meanGrossReturnPct: mean === null ? null : round(mean, 6),
    bootstrap: {
      reps, seed: rule.seed,
      ci95: boot.length ? [round(quantile(boot, 0.025), 6), round(quantile(boot, 0.975), 6)] : [null, null],
    },
    permutation: {
      reps, seed: rule.seed, alternative: 'two-sided sign flip',
      p: values.length ? round(extreme / reps, 6) : null,
      nullMean: nullMeans.length ? round(nullMeans.reduce((a, b) => a + b, 0) / nullMeans.length, 6) : null,
      nullP95: nullMeans.length ? round(quantile(nullMeans, 0.95), 6) : null,
    },
    walkForward: {
      trainN: train.length, testN: test.length,
      trainMeanGrossReturnPct: train.length ? round(train.reduce((s, t) => s + t.grossReturnPct, 0) / train.length, 6) : null,
      testMeanGrossReturnPct: testMean === null ? null : round(testMean, 6),
      testPositive: testMean !== null && testMean > 0,
    },
    costs: { fees: null, funding: null, slippage: null, liquidation: null, tickSize: null },
    note: 'Resampling is descriptive and gross-only; it does not repair missing costs or a short, correlated sample.',
  };
}

export function stressedReturns(trades, tickSize = null, ticks = 1) {
  if (!Number.isFinite(ticks)) return null;
  const out = [];
  for (const t of trades || []) {
    const slip = finite(t.tickSize) ?? finite(tickSize);
    if (slip === null || slip <= 0 || t.status !== 'closed' || finite(t.entryPrice) === null || finite(t.exitPrice) === null) continue;
    const direction = t.direction === 'long' ? 1 : -1;
    // Adverse entry and exit slippage: long pays more/buys less; short is mirrored.
    const entry = t.entryPrice + direction * slip * ticks;
    const exit = t.exitPrice - direction * slip * ticks;
    if (entry <= 0 || exit <= 0) continue;
    out.push(round(direction * ((exit - entry) / entry) * 100, 6));
  }
  return out.length ? { n: out.length, meanGrossReturnPct: round(out.reduce((a, b) => a + b, 0) / out.length, 6) } : { n: 0, meanGrossReturnPct: null };
}

export function verdictFor(summary, battery, market, rule = RULES.momentum) {
  if (summary.n < rule.minimumSample) return 'INSUFFICIENT_SAMPLE';
  if (summary.meanGrossReturnPct === null || summary.meanGrossReturnPct <= 0) return 'REJECTED_GROSS';
  if (battery.permutation.p === null || battery.permutation.p >= 0.05) return 'INCONCLUSIVE';
  if (battery.bootstrap.ci95[0] === null || battery.bootstrap.ci95[0] <= 0) return 'INCONCLUSIVE';
  if (!battery.walkForward.testPositive) return 'INCONCLUSIVE';
  const tick = finite(market.tickSize);
  const one = stressedReturns(battery.closedTrades || [], tick, 1);
  const two = stressedReturns(battery.closedTrades || [], tick, 2);
  if (!one || !two || one.n === 0 || two.n === 0 || one.meanGrossReturnPct === null || two.meanGrossReturnPct === null || one.meanGrossReturnPct <= 0 || two.meanGrossReturnPct <= 0) return 'INCONCLUSIVE';
  // No ROBUST verdict is possible while execution costs are unobserved.
  return 'GROSS_ONLY_NOT_EXECUTABLE';
}

export function evaluateRule(market, rawBars, rule = RULES.momentum, reps = 1000) {
  const run = runPaperBacktest(market, rawBars, rule);
  const signalScan = scanSignals(market, rawBars, rule);
  const summary = summarizeTrades(run.trades);
  const battery = robustnessBattery(run.closed, rule, reps);
  battery.closedTrades = run.closed;
  const verdict = verdictFor(summary, battery, market, rule);
  return { ...run, signalScan, summary, battery, verdict };
}

export function categoryCounts(markets) {
  const counts = {};
  for (const market of markets || []) {
    const key = `${market.family}|${market.product}`;
    counts[key] = (counts[key] || 0) + 1;
  }
  return counts;
}

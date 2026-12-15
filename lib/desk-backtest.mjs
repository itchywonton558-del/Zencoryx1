import {
  STRATEGIES,
  evaluatePaperExit,
  liquidationPrice,
  paperPnl,
  priceTicks,
  quoteOf,
  scoreSwingCandidate,
  strategyOrdersForSwing,
  swingBetween,
  takerFee,
} from './desk-core.mjs';

/**
 * Causal replay over recorded observations. It never applies a market's final
 * result retroactively; resolution events must carry their own timestamps.
 * End-of-sample open positions are marked at liquidation bid (or observed mark
 * when no bid exists) and are not counted as closed wins/losses.
 */
export function runBacktest({ strategy, ticks, markets, startingEquity = 10_000, maxOpen = 20 }) {
  if (!STRATEGIES[strategy]) throw new Error(`Unknown strategy: ${strategy}`);
  const ordered = [...ticks].sort((a, b) => Date.parse(a.observed_at) - Date.parse(b.observed_at));
  const states = new Map();
  const latest = new Map();
  const open = new Map();
  const closed = [];
  const anchors = new Map();
  let cash = startingEquity;
  let peak = startingEquity;
  let maxDrawdown = 0;
  let tradeCount = 0;

  for (const tick of ordered) {
    const meta = markets[tick.ticker];
    if (!meta) continue;
    const market = { ...meta, ...tick, result: '', settlement_ts: null };
    latest.set(tick.ticker, market);
    const at = tick.observed_at;

    const existing = open.get(tick.ticker);
    let exitedOnThisObservation = false;
    if (existing) {
      const exit = evaluatePaperExit(existing, market, at);
      if (exit && !exit.resolved) {
        cash += Number(existing.quantity) * Number(exit.exit_price) - Number(exit.fee || 0);
        closed.push({ ...existing, ...exit, realized_pnl: paperPnl(existing, exit.exit_price, exit.fee) });
        open.delete(tick.ticker);
        exitedOnThisObservation = true;
      }
    }

    const lastTicks = exitedOnThisObservation ? null : priceTicks(tick.last_price_dollars);
    if (lastTicks !== null && lastTicks > 0 && lastTicks < 10_000) {
      let anchor = anchors.get(tick.ticker);
      if (!anchor) {
        anchor = { price: lastTicks, at, lastSeen: lastTicks };
        anchors.set(tick.ticker, anchor);
      } else if (anchor.lastSeen !== lastTicks) {
        if (Date.parse(at) - Date.parse(anchor.at) > 300_000) {
          anchor = { price: anchor.lastSeen, at, lastSeen: anchor.lastSeen };
        }
        const swing = swingBetween(anchor.price / 10_000, lastTicks / 10_000);
        const previousSeen = anchor.lastSeen;
        if (swing) {
          const model = scoreSwingCandidate(market, swing, Date.parse(at));
          const candidate = strategyOrdersForSwing(market, swing, model, at).find((order) => order.strategy === strategy);
          if (candidate && !open.has(tick.ticker) && open.size < maxOpen) {
            const fee = takerFee(candidate.entry_price, candidate.quantity, meta.fee_multiplier || 1) || 0;
            const debit = candidate.quantity * candidate.entry_price + fee;
            if (debit <= cash) {
              cash -= debit;
              const trade = {
                ...candidate,
                entry_fee_estimate: fee,
                ticker: tick.ticker,
                topic: meta.topic,
                event_ticker: meta.event_ticker,
              };
              open.set(tick.ticker, trade);
              tradeCount += 1;
            }
          }
          anchors.set(tick.ticker, { price: lastTicks, at, lastSeen: lastTicks });
        } else {
          anchors.set(tick.ticker, { ...anchor, price: anchor.price, lastSeen: lastTicks });
        }
        states.set(tick.ticker, previousSeen);
      }
    }

    let marked = cash;
    for (const [ticker, trade] of open) {
      const current = latest.get(ticker);
      const liquidation = liquidationPrice(current, trade.side);
      const fallback = quoteOf(current).mark;
      const value = liquidation ?? fallback ?? Number(trade.entry_price);
      marked += Number(trade.quantity) * value;
    }
    peak = Math.max(peak, marked);
    maxDrawdown = Math.max(maxDrawdown, peak - marked);
  }

  let endingEquity = cash;
  for (const [ticker, trade] of open) {
    const current = latest.get(ticker);
    const value = liquidationPrice(current, trade.side) ?? quoteOf(current).mark ?? Number(trade.entry_price);
    endingEquity += Number(trade.quantity) * value;
  }
  const wins = closed.filter((trade) => trade.realized_pnl > 0).length;
  const realizedPnl = closed.reduce((sum, trade) => sum + trade.realized_pnl, 0);
  const timestamps = ordered.map((tick) => Date.parse(tick.observed_at)).filter(Number.isFinite);
  return {
    strategy,
    data_start: timestamps.length ? new Date(Math.min(...timestamps)).toISOString() : null,
    data_end: timestamps.length ? new Date(Math.max(...timestamps)).toISOString() : null,
    tick_count: ordered.length,
    trade_count: tradeCount,
    closed_trade_count: closed.length,
    open_trade_count: open.size,
    win_count: closed.length ? wins : null,
    win_rate: closed.length ? wins / closed.length : null,
    starting_equity: startingEquity,
    ending_equity: endingEquity,
    realized_pnl: realizedPnl,
    max_drawdown: maxDrawdown,
    closed_trades: closed,
    assumptions: {
      causal: true,
      no_retroactive_resolution: true,
      entry: 'displayed outcome ask at first recorded observation after signal',
      exit: 'liquidation bid, strategy time stop, or end-of-sample mark',
      fees: 'Kalshi general taker formula with series multiplier; series-specific terms govern',
      open_trade_count: open.size,
      source_limitation: 'Recorded REST observations only; not an exchange-complete trade tape',
    },
  };
}

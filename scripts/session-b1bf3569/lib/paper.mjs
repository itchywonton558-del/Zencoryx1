// Session b1bf3569 — live PAPER engine. Pure state transitions (no network, no secrets):
// bot.mjs fetches public data and passes it in. Nothing here is an exchange order or fill.
import { normalizeBook, num, qtyForNotional, round, usableQuote, walkBook } from './core.mjs';
import { STRATEGIES } from './engine.mjs';
import { categoryOf, evidenceFor, reasonText } from './reasons.mjs';

export const PAPER_SCHEMA = 1;

export function newState(nowIso, hypIds) {
  const sleeves = {};
  for (const id of hypIds) sleeves[id] = { positions: {}, realized: { price: 0, funding: 0, fees: 0 }, seq: 0, closed: 0, wins: 0, day: { date: null, start_equity: 0 }, first_trade_ts: null };
  return { schema: PAPER_SCHEMA, session: 'b1bf3569', created_at: nowIso, cycle: 0, last_cycle_ts: null, last_decided_hour: 0, last_funding_ts: 0, sleeves };
}

export function positionValue(p) { return p.side * p.qty * ((p.last_mid ?? p.entry_px) - p.entry_px) + p.funding - p.entry_fee; }
export function sleeveEquity(sl) {
  let eq = sl.realized.price + sl.realized.funding - sl.realized.fees;
  for (const p of Object.values(sl.positions)) eq += positionValue(p);
  return eq;
}

export function rollDay(state, today) {
  for (const sl of Object.values(state.sleeves)) if (sl.day.date !== today) sl.day = { date: today, start_equity: sleeveEquity(sl) };
}

export function isMarketOpen(m) {
  if (!m || m.status !== 'active') return { open: false, code: 'SKIP_MARKET_CLOSED', inputs: {} };
  if (Array.isArray(m.halt_sources) && m.halt_sources.length) return { open: false, code: 'SKIP_MARKET_HALTED', inputs: { halt_sources: m.halt_sources } };
  if (m.schedule && m.schedule.is_open === false) return { open: false, code: 'SKIP_MARKET_CLOSED', inputs: { next_open_ts: m.schedule.next_open_ts ?? null } };
  return { open: true };
}

function mkEvent(ctx, code, hyp, m, extra = {}) {
  const inputs = extra.inputs || {};
  return {
    ts: ctx.nowIso, cycle: ctx.cycle, category: categoryOf(code), code, hyp,
    ticker: m?.ticker ?? extra.ticker ?? null, asset_class: m?.asset_class ?? null, categories: m ? ctx.categoriesOf(m) : null,
    side: extra.side ?? null, qty: extra.qty ?? null, price: extra.price ?? null, touch: extra.touch ?? null, slip_bps: extra.slip_bps ?? null,
    notional: extra.notional ?? null, fee: extra.fee ?? null, trade_id: extra.trade_id ?? null, pnl: extra.pnl ?? null,
    text: reasonText(code, inputs), inputs, evidence: m ? evidenceFor(m.ticker, code) : [],
  };
}

/** Mark open positions at the snapshot mid (only when the quote is usable). */
export function markToMarket(state, marketsByTicker, maxSpread) {
  for (const sl of Object.values(state.sleeves)) for (const p of Object.values(sl.positions)) {
    const m = marketsByTicker[p.ticker]; if (!m) continue;
    const b = num(m.bid); const a = num(m.ask);
    if (usableQuote(b, a, maxSpread)) p.last_mid = round((a + b) / 2, 6);
  }
}

/** Book funding prints newer than state.last_funding_ts on positions that were open at the print. */
export function applyFunding(state, prints, ctx, marketsByTicker) {
  const events = []; let newest = state.last_funding_ts;
  const fresh = prints.filter((p) => p.t > state.last_funding_ts).sort((a, b) => a.t - b.t);
  for (const [hyp, sl] of Object.entries(state.sleeves)) {
    let cash = 0; let nPrints = 0; const touched = new Set(); const detail = [];
    for (const pr of fresh) {
      const pos = sl.positions[pr.ticker];
      if (!pos || !(pos.entry_ts < pr.t) || !(pr.mark > 0)) continue;
      const c = -pos.side * pos.qty * pr.mark * pr.rate;
      pos.funding = round(pos.funding + c, 8); pos.funding_prints += 1;
      cash += c; nPrints += 1; touched.add(pr.ticker);
      if (detail.length < 12) detail.push({ ticker: pr.ticker, funding_time: pr.t, rate: pr.rate, mark: pr.mark, cash: round(c, 6) });
    }
    if (nPrints) events.push(mkEvent(ctx, 'FUNDING_APPLIED', hyp, null, { inputs: { prints: nPrints, positions: touched.size, cash: round(cash, 6), detail } }));
  }
  for (const pr of fresh) if (pr.t > newest) newest = pr.t;
  state.last_funding_ts = newest;
  return events;
}

const viewOf = (sl) => ({
  target(t) { const p = sl.positions[t]; return p && !p.exiting ? p.side : 0; },
  pos(t) { const p = sl.positions[t]; return p ? { ...p, decisionT: p.decision_ts } : null; },
});

/** Run the frozen bar rules for the completed hour at grid index g. */
export function decideHourly(state, S, g, hypotheses, only = null) {
  const orders = [];
  for (const h of hypotheses) {
    if (!h.retrospective || !STRATEGIES[h.id] || !state.sleeves[h.id]) continue;
    if (only && !only.includes(h.id)) continue;
    for (const o of STRATEGIES[h.id](S, g, viewOf(state.sleeves[h.id]), h.params)) orders.push({ ...o, hyp: h.id, decision_ts: S.grid[g] });
  }
  return orders;
}

/** XA-H6 (forward only): premium of the quoted mid to the reference index from one snapshot. */
export function decideBasis(state, markets, nowSec, p, maxSpread) {
  const sl = state.sleeves['XA-H6']; if (!sl) return [];
  const orders = [];
  for (const m of markets) {
    const pos = sl.positions[m.ticker];
    const bid = num(m.bid); const ask = num(m.ask); const ref = num(m.reference_price?.price);
    const refAge = m.reference_price?.ts_ms ? nowSec - m.reference_price.ts_ms / 1000 : Infinity;
    const ok = usableQuote(bid, ask, maxSpread) && ref > 0 && refAge <= p.max_reference_age_seconds;
    const premium = ok ? (bid + ask) / 2 / ref - 1 : null;
    if (pos) {
      if (pos.exiting) continue;
      if (premium !== null && Math.abs(premium) <= p.exit_abs_premium) orders.push({ hyp: 'XA-H6', ticker: m.ticker, target: 0, code: 'EXIT_BASIS_CONVERGED', inputs: { premium: round(premium, 6), exit_abs_premium: p.exit_abs_premium }, decision_ts: nowSec });
      else if (nowSec >= pos.entry_ts + p.max_hold_hours * 3600) orders.push({ hyp: 'XA-H6', ticker: m.ticker, target: 0, code: 'EXIT_BASIS_TIME_STOP', inputs: { max_hold_hours: p.max_hold_hours, premium: premium === null ? null : round(premium, 6) }, decision_ts: nowSec });
    } else if (premium !== null && Math.abs(premium) >= p.enter_abs_premium) {
      const short = premium > 0;
      orders.push({ hyp: 'XA-H6', ticker: m.ticker, target: short ? -1 : 1, code: short ? 'ENTRY_BASIS_SHORT_PREMIUM' : 'ENTRY_BASIS_LONG_DISCOUNT', inputs: { premium: round(premium, 6), enter_abs_premium: p.enter_abs_premium, reference_price: ref, reference_age_s: round(refAge, 1) }, decision_ts: nowSec });
    }
  }
  return orders;
}

/** Exits that could not fill earlier are retried every cycle. */
export function retryDeferred(state, nowSec) {
  const orders = [];
  for (const [hyp, sl] of Object.entries(state.sleeves)) for (const p of Object.values(sl.positions)) {
    if (p.deferred) orders.push({ hyp, ticker: p.ticker, target: 0, code: p.exit_code, inputs: p.exit_inputs, decision_ts: p.exit_decision_ts ?? nowSec, retry: true });
  }
  return orders;
}

/**
 * Execute paper orders against live public order books.
 * cfg: { fee, notional, maxOpen, maxSpread, entrySlip, exitSlip, dailyLossStop }
 * Returns { events, closed } and mutates state.
 */
export function executePaper(state, orders, books, marketsByTicker, ctx, cfg) {
  const events = []; const closed = [];
  const nowSec = ctx.nowSec;
  const byHyp = new Map();
  for (const o of orders) (byHyp.get(o.hyp) || byHyp.set(o.hyp, []).get(o.hyp)).push(o);

  for (const [hyp, list] of byHyp) {
    const sl = state.sleeves[hyp]; if (!sl) continue;
    const quote = (ticker) => {
      const m = marketsByTicker[ticker];
      const st = isMarketOpen(m);
      if (!st.open) return { ok: false, code: st.code, inputs: st.inputs, m };
      const book = normalizeBook(books[ticker]);
      const bid = book.bids[0]?.[0] ?? null; const ask = book.asks[0]?.[0] ?? null;
      if (!usableQuote(bid, ask, cfg.maxSpread)) return { ok: false, code: 'SKIP_NO_USABLE_QUOTE', inputs: { bid, ask, max_spread: cfg.maxSpread }, m };
      return { ok: true, m, book, bid, ask };
    };

    // 1) exits (including the closing half of a flip)
    for (const o of list) {
      const pos = sl.positions[o.ticker];
      if (!pos || o.target === pos.side) continue;
      const q = quote(o.ticker);
      let fill = null; let why = null;
      if (!q.ok) why = q.code;
      else {
        fill = walkBook(q.book, pos.side > 0 ? 'sell' : 'buy', pos.qty, cfg.exitSlip);
        if (fill.filled < pos.qty - 1e-9) { why = 'SKIP_INSUFFICIENT_DEPTH'; fill = null; }
      }
      if (!fill) {
        if (!pos.deferred) events.push(mkEvent(ctx, 'EXIT_DEFERRED', hyp, q.m || { ticker: o.ticker }, { inputs: { why, exit_code: o.code }, trade_id: pos.id }));
        pos.deferred = true; pos.exiting = true; pos.exit_code = o.code; pos.exit_inputs = o.inputs; pos.exit_decision_ts = o.decision_ts;
        continue;
      }
      const px = fill.avgPrice; const exitFee = cfg.fee * pos.qty * px;
      const pricePnl = pos.side * pos.qty * (px - pos.entry_px);
      const fees = pos.entry_fee + exitFee; const net = pricePnl + pos.funding - fees;
      sl.realized.price = round(sl.realized.price + pricePnl, 8); sl.realized.funding = round(sl.realized.funding + pos.funding, 8); sl.realized.fees = round(sl.realized.fees + fees, 8);
      sl.closed += 1; if (net > 0) sl.wins += 1;
      const pnl = { price: round(pricePnl, 6), funding: round(pos.funding, 6), fees: round(fees, 6), net: round(net, 6) };
      events.push(mkEvent(ctx, o.code, hyp, q.m, { inputs: o.inputs, side: pos.side > 0 ? 'long' : 'short', qty: pos.qty, price: px, touch: fill.touch, slip_bps: fill.slipBps, notional: round(pos.qty * px, 4), fee: round(exitFee, 6), trade_id: pos.id, pnl }));
      closed.push({
        id: pos.id, hyp, ticker: pos.ticker, asset_class: q.m.asset_class, categories: ctx.categoriesOf(q.m), group: pos.group ?? null,
        side: pos.side, qty: pos.qty, entry_ts: pos.entry_ts, entry_px: pos.entry_px, exit_ts: nowSec, exit_px: px,
        entry_slip_bps: pos.entry_slip_bps, exit_slip_bps: fill.slipBps, funding_prints: pos.funding_prints,
        price_pnl: pnl.price, funding_pnl: pnl.funding, fees: pnl.fees, net: pnl.net, hold_hours: round((nowSec - pos.entry_ts) / 3600, 2),
        code_in: pos.code_in, text_in: reasonText(pos.code_in, pos.inputs_in), inputs_in: pos.inputs_in,
        code_out: o.code, text_out: reasonText(o.code, o.inputs), inputs_out: o.inputs ?? null,
      });
      delete sl.positions[o.ticker];
    }

    // 2) entries
    const entries = list.filter((o) => o.target !== 0 && !o.retry);
    if (!entries.length) continue;
    const dayPnl = sleeveEquity(sl) - sl.day.start_equity;
    if (dayPnl <= -cfg.dailyLossStop) {
      events.push(mkEvent(ctx, 'RISK_DAILY_LOSS_STOP', hyp, null, { inputs: { day_pnl: round(dayPnl, 4), limit: cfg.dailyLossStop, entries_blocked: entries.length } }));
      continue;
    }
    // prepare every entry, then enforce all-or-nothing for atomic groups
    const prepared = entries.map((o) => {
      const m = marketsByTicker[o.ticker];
      if (sl.positions[o.ticker]) return { o, m, fail: 'SKIP_POSITION_STILL_OPEN', inputs: {} };
      const q = quote(o.ticker);
      if (!q.ok) return { o, m: q.m, fail: q.code, inputs: q.inputs };
      const touch = o.target > 0 ? q.ask : q.bid;
      const qty = qtyForNotional(q.m, cfg.notional, touch);
      if (!(qty > 0)) return { o, m: q.m, fail: 'SKIP_QTY_BELOW_MINIMUM', inputs: { notional: cfg.notional, price: touch } };
      const fill = walkBook(q.book, o.target > 0 ? 'buy' : 'sell', qty, cfg.entrySlip);
      if (fill.filled < qty - 1e-9) return { o, m: q.m, fail: 'SKIP_INSUFFICIENT_DEPTH', inputs: { qty, fillable: fill.filled, max_slip: cfg.entrySlip } };
      return { o, m: q.m, qty, fill };
    });
    const blocked = new Set(prepared.filter((x) => x.fail && x.o.atomic && x.o.group).map((x) => x.o.group));
    let openCount = Object.keys(sl.positions).length;
    for (const x of prepared) {
      const { o, m } = x;
      const mm = m || { ticker: o.ticker };
      if (x.fail) { events.push(mkEvent(ctx, x.fail, hyp, mm, { inputs: { ...x.inputs, rule_code: o.code } })); continue; }
      if (o.atomic && o.group && blocked.has(o.group)) { events.push(mkEvent(ctx, 'SKIP_PAIR_LEG_NOT_FILLABLE', hyp, mm, { inputs: { rule_code: o.code } })); continue; }
      const legs = o.atomic && o.group ? prepared.filter((y) => y.o.group === o.group && !y.fail).length : 1;
      const already = o.atomic && o.group ? prepared.filter((y) => y.o.group === o.group && y.opened).length : 0;
      if (openCount + (legs - already) > cfg.maxOpen) {
        if (o.atomic && o.group) blocked.add(o.group);
        events.push(mkEvent(ctx, 'SKIP_MAX_OPEN_POSITIONS', hyp, mm, { inputs: { open: openCount, limit: cfg.maxOpen, rule_code: o.code } }));
        continue;
      }
      const px = x.fill.avgPrice; const fee = cfg.fee * x.qty * px;
      sl.seq += 1;
      const id = `${hyp}-L${String(sl.seq).padStart(5, '0')}`;
      sl.positions[o.ticker] = {
        id, hyp, ticker: o.ticker, side: o.target, qty: x.qty, entry_ts: nowSec, entry_px: px, entry_touch: x.fill.touch, entry_slip_bps: x.fill.slipBps,
        entry_fee: round(fee, 8), decision_ts: o.decision_ts, group: o.group ?? null, code_in: o.code, inputs_in: o.inputs,
        funding: 0, funding_prints: 0, last_mid: round((num(m.bid) + num(m.ask)) / 2, 6) || px, exiting: false, deferred: false,
      };
      if (!sl.first_trade_ts) sl.first_trade_ts = nowSec;
      x.opened = true; openCount += 1;
      events.push(mkEvent(ctx, o.code, hyp, m, { inputs: o.inputs, side: o.target > 0 ? 'long' : 'short', qty: x.qty, price: px, touch: x.fill.touch, slip_bps: x.fill.slipBps, notional: round(x.qty * px, 4), fee: round(fee, 6), trade_id: id }));
    }
  }
  return { events, closed };
}

/** Compact, publishable view of the paper book. */
export function summarize(state, marketsByTicker, categoriesOf) {
  const sleeves = {}; const positions = [];
  for (const [hyp, sl] of Object.entries(state.sleeves)) {
    let unreal = 0; let gross = 0;
    for (const p of Object.values(sl.positions)) {
      const v = positionValue(p); unreal += v; gross += p.qty * (p.last_mid ?? p.entry_px);
      const m = marketsByTicker[p.ticker];
      positions.push({
        id: p.id, hyp, ticker: p.ticker, asset_class: m?.asset_class ?? null, categories: m ? categoriesOf(m) : null, side: p.side, qty: p.qty,
        entry_ts: p.entry_ts, entry_px: p.entry_px, mark: p.last_mid ?? p.entry_px, unrealized: round(p.side * p.qty * ((p.last_mid ?? p.entry_px) - p.entry_px), 4),
        funding: round(p.funding, 4), entry_fee: round(p.entry_fee, 4), value: round(v, 4), code_in: p.code_in, text_in: reasonText(p.code_in, p.inputs_in), inputs_in: p.inputs_in,
        group: p.group, exiting: !!p.exiting,
      });
    }
    const realized = sl.realized.price + sl.realized.funding - sl.realized.fees;
    sleeves[hyp] = {
      open_positions: Object.keys(sl.positions).length, gross_exposure: round(gross, 2), closed_trades: sl.closed, wins: sl.wins,
      hit_rate: sl.closed ? round(sl.wins / sl.closed, 4) : null,
      realized_net: round(realized, 4), realized_price: round(sl.realized.price, 4), realized_funding: round(sl.realized.funding, 4), realized_fees: round(sl.realized.fees, 4),
      unrealized: round(unreal, 4), equity: round(realized + unreal, 4), day_pnl: round(realized + unreal - sl.day.start_equity, 4), first_trade_ts: sl.first_trade_ts,
    };
  }
  return { sleeves, positions };
}

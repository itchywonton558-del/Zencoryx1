// Session b1bf3569 — frozen-rule strategies and the causal bar simulator.
// Parameters come from scripts/session-b1bf3569/hypotheses.json (frozen); nothing here is tuned.
//
// Time convention: the bar with end time T covers (T-3600, T]. A rule evaluated at the close
// of bar T may read bars with end time <= T and funding prints with time <= T. Its orders fill
// at the OPEN quotes of the bar ending T+3600 (delay 0) — i.e. the quotes at time T.
import { BAR, dayOf, qtyForNotional, round, usableQuote } from './core.mjs';
import { mean, sampleSd } from './stats.mjs';

const H = 3600;

// ---------------------------------------------------------------------------
// Series: hour-grid arrays per market
// ---------------------------------------------------------------------------
export function buildSeries(ds, { maxSpread = 0.01, minBars = 200, tickers = null } = {}) {
  const names = (tickers || Object.keys(ds.bars)).filter((t) => (ds.bars[t] || []).length >= minBars && ds.markets[t]).sort();
  let t0 = Infinity; let t1 = -Infinity; let misaligned = 0;
  for (const t of names) for (const b of ds.bars[t]) {
    if (b[BAR.T] % H !== 0) { misaligned += 1; continue; }
    if (b[BAR.T] < t0) t0 = b[BAR.T];
    if (b[BAR.T] > t1) t1 = b[BAR.T];
  }
  if (!Number.isFinite(t0)) return { names: [], G: 0, grid: [], t0: 0, t1: 0, m: {}, misaligned };
  const G = Math.round((t1 - t0) / H) + 1;
  const grid = new Array(G); for (let g = 0; g < G; g += 1) grid[g] = t0 + g * H;
  const m = {};
  for (const t of names) {
    const mid = new Float64Array(G).fill(NaN);
    const bo = new Float64Array(G).fill(NaN); const ao = new Float64Array(G).fill(NaN);
    const has = new Uint8Array(G);
    for (const b of ds.bars[t]) {
      if (b[BAR.T] % H !== 0) continue;
      const g = Math.round((b[BAR.T] - t0) / H);
      has[g] = 1;
      if (usableQuote(b[BAR.BC], b[BAR.AC], maxSpread)) mid[g] = (b[BAR.BC] + b[BAR.AC]) / 2;
      if (usableQuote(b[BAR.BO], b[BAR.AO], maxSpread)) { bo[g] = b[BAR.BO]; ao[g] = b[BAR.AO]; }
    }
    const f = (ds.funding && ds.funding[t]) || [];
    const imp = ds.impact && ds.impact[t];
    m[t] = {
      ticker: t, meta: ds.markets[t], mid, bo, ao, has,
      ft: f.map((x) => x[0]), fr: f.map((x) => x[1]), fm: f.map((x) => x[2]),
      impactBps: imp && imp.ok && Number.isFinite(imp.impact_bps) ? Math.min(100, Math.max(0, imp.impact_bps)) : 100,
      fcur: 0,
    };
  }
  return { names, G, grid, t0, t1, m, misaligned };
}

// ---------------------------------------------------------------------------
// Strategies. Each returns orders: { ticker, target (-1|0|1), code, inputs, group?, atomic? }.
// `view.target(t)` = side the book is heading to; `view.pos(t)` = open position or null.
// ---------------------------------------------------------------------------

/** Index of the latest funding print with time <= T that is NEW since the previous hour, else -1. */
function newPrintIndex(mk, T, windowSec = H) {
  // cursor only moves forward (backtest); for a fresh Series it scans once (live).
  // windowSec is one hour in the backtest; the live bot widens it after missed hours.
  while (mk.fcur < mk.ft.length && mk.ft[mk.fcur] <= T - windowSec) mk.fcur += 1;
  let idx = -1; let k = mk.fcur;
  while (k < mk.ft.length && mk.ft[k] <= T) { idx = k; k += 1; }
  return idx;
}

export const STRATEGIES = {
  'XA-H1'(S, g, view, p) {
    const T = S.grid[g]; const out = [];
    for (const t of S.names) {
      const mk = S.m[t];
      if (!mk.ft.length) continue;
      const idx = newPrintIndex(mk, T, S.printWindow || H);
      if (idx < 0 || idx + 1 < p.lookback_prints) continue;
      let s = 0; for (let k = idx - p.lookback_prints + 1; k <= idx; k += 1) s += mk.fr[k];
      const f = s / p.lookback_prints;
      const cur = view.target(t);
      let want = cur; let code = null;
      if (f >= p.enter_abs_rate) { want = -1; code = 'ENTRY_FUNDING_CARRY_SHORT'; }
      else if (f <= -p.enter_abs_rate) { want = 1; code = 'ENTRY_FUNDING_CARRY_LONG'; }
      else if (Math.abs(f) <= p.exit_abs_rate) { want = 0; code = 'EXIT_FUNDING_FADED'; }
      if (want !== cur) out.push({ ticker: t, target: want, code, inputs: { mean_funding: round(f, 8), prints_used: p.lookback_prints, last_print_ts: mk.ft[idx], enter_abs_rate: p.enter_abs_rate, exit_abs_rate: p.exit_abs_rate } });
    }
    return out;
  },

  'XA-H2'(S, g, view, p) {
    const T = S.grid[g]; const rows = [];
    for (const t of S.names) {
      const mk = S.m[t];
      if (mk.meta.asset_class !== p.asset_class || !mk.ft.length) continue;
      const idx = newPrintIndex(mk, T, S.printWindow || H);
      if (idx >= 0) rows.push({ t, ft: mk.ft[idx], rate: mk.fr[idx] });
    }
    if (!rows.length) return [];
    const latest = Math.max(...rows.map((r) => r.ft));
    const grp = rows.filter((r) => r.ft === latest);
    if (grp.length < p.min_markets || grp.length < 2 * p.legs_each_side) return [];
    grp.sort((a, b) => (b.rate - a.rate) || a.t.localeCompare(b.t));
    const shorts = new Map(grp.slice(0, p.legs_each_side).map((r, i) => [r.t, { rank: i + 1, rate: r.rate }]));
    const longs = new Map(grp.slice(-p.legs_each_side).map((r, i) => [r.t, { rank: grp.length - p.legs_each_side + i + 1, rate: r.rate }]));
    const out = [];
    for (const t of S.names) {
      if (S.m[t].meta.asset_class !== p.asset_class) continue;
      const want = shorts.has(t) ? -1 : longs.has(t) ? 1 : 0;
      const cur = view.target(t);
      if (want === cur) continue;
      const info = shorts.get(t) || longs.get(t) || null;
      out.push({ ticker: t, target: want, code: want === -1 ? 'ENTRY_XS_FUNDING_SHORT_HIGH' : want === 1 ? 'ENTRY_XS_FUNDING_LONG_LOW' : 'EXIT_XS_FUNDING_RANK_CHANGED', inputs: { funding_time: latest, markets_ranked: grp.length, rank: info?.rank ?? null, funding_rate: info ? round(info.rate, 8) : null, legs_each_side: p.legs_each_side } });
    }
    return out;
  },

  'XA-H3'(S, g, view, p) {
    const T = S.grid[g];
    if (new Date(T * 1000).getUTCHours() !== p.decision_hour_utc) return [];
    const out = [];
    for (const t of S.names) {
      const mk = S.m[t]; const cur = view.target(t);
      let want = 0; let r = null; let g0 = -1;
      const mt = mk.mid[g];
      if (!Number.isNaN(mt)) {
        for (let k = p.lookback_hours; k <= p.lookback_hours + p.lookback_tolerance_hours; k += 1) {
          const j = g - k; if (j < 0) break;
          if (!Number.isNaN(mk.mid[j])) { g0 = j; break; }
        }
        if (g0 >= 0) { r = mt / mk.mid[g0] - 1; want = r >= p.min_abs_return ? 1 : r <= -p.min_abs_return ? -1 : 0; }
      }
      if (want === cur) continue;
      out.push({ ticker: t, target: want, code: want === 1 ? 'ENTRY_MOMENTUM_LONG' : want === -1 ? 'ENTRY_MOMENTUM_SHORT' : (r === null ? 'EXIT_MOMENTUM_NO_SIGNAL_DATA' : 'EXIT_MOMENTUM_BELOW_THRESHOLD'), inputs: { return_lookback: r === null ? null : round(r, 6), lookback_bar_ts: g0 >= 0 ? S.grid[g0] : null, min_abs_return: p.min_abs_return } });
    }
    return out;
  },

  'XA-H4'(S, g, view, p) {
    const T = S.grid[g]; const out = [];
    for (const t of S.names) {
      const mk = S.m[t]; const pos = view.pos(t);
      if (pos) {
        if (!pos.exiting && T >= pos.decisionT + p.hold_bars * H) out.push({ ticker: t, target: 0, code: 'EXIT_TIME_STOP', inputs: { hold_bars: p.hold_bars, entry_decision_ts: pos.decisionT } });
        continue;
      }
      if (view.target(t) !== 0 || g < 2) continue;
      const a = mk.mid[g]; const b = mk.mid[g - 1];
      if (Number.isNaN(a) || Number.isNaN(b)) continue;
      const r1 = a / b - 1;
      if (Math.abs(r1) < p.min_abs_return) continue;
      const rets = [];
      for (let k = 1; k <= p.sigma_window; k += 1) {
        const j = g - k; if (j < 1) break;
        const x = mk.mid[j]; const y = mk.mid[j - 1];
        if (!Number.isNaN(x) && !Number.isNaN(y)) rets.push(x / y - 1);
      }
      if (rets.length < p.sigma_min_obs) continue;
      const sd = sampleSd(rets);
      if (!(sd > 0)) continue;
      const z = r1 / sd;
      if (z <= -p.k_sigma) out.push({ ticker: t, target: 1, code: 'ENTRY_REVERSAL_LONG_AFTER_DROP', inputs: { hourly_return: round(r1, 6), sigma: round(sd, 6), z: round(z, 3), k_sigma: p.k_sigma, obs: rets.length } });
      else if (z >= p.k_sigma) out.push({ ticker: t, target: -1, code: 'ENTRY_REVERSAL_SHORT_AFTER_SPIKE', inputs: { hourly_return: round(r1, 6), sigma: round(sd, 6), z: round(z, 3), k_sigma: p.k_sigma, obs: rets.length } });
    }
    return out;
  },

  'XA-H5'(S, g, view, p) {
    const T = S.grid[g]; const out = [];
    for (const [A, B] of p.pairs) {
      const ma = S.m[A]; const mb = S.m[B];
      if (!ma || !mb) continue;
      const group = `pair:${A}|${B}`;
      const pa = view.pos(A); const pb = view.pos(B);
      const on = view.target(A) !== 0 || view.target(B) !== 0 || !!pa || !!pb;
      const ref = pa || pb;
      const a = ma.mid[g]; const b = mb.mid[g];
      let z = null; let n = 0;
      if (!Number.isNaN(a) && !Number.isNaN(b)) {
        const hist = [];
        for (let j = g - 1; j >= 0 && hist.length < p.z_window; j -= 1) {
          const x = ma.mid[j]; const y = mb.mid[j];
          if (!Number.isNaN(x) && !Number.isNaN(y)) hist.push(Math.log(x) - Math.log(y));
        }
        n = hist.length;
        if (n >= p.z_min_obs) { const sd = sampleSd(hist); if (sd > 0) z = (Math.log(a) - Math.log(b) - mean(hist)) / sd; }
      }
      if (on) {
        if (!ref || ref.exiting) continue;
        let code = null;
        if (z !== null && Math.abs(z) <= p.z_exit) code = 'EXIT_PAIR_REVERTED';
        else if (z !== null && Math.abs(z) >= p.z_stop) code = 'EXIT_PAIR_STOP';
        else if (T >= ref.decisionT + p.max_hold_bars * H) code = 'EXIT_PAIR_TIME_STOP';
        if (code) {
          const inputs = { z: z === null ? null : round(z, 3), obs: n, z_exit: p.z_exit, z_stop: p.z_stop, max_hold_bars: p.max_hold_bars, entry_decision_ts: ref.decisionT };
          if (pa && !pa.exiting) out.push({ ticker: A, target: 0, code, inputs, group });
          if (pb && !pb.exiting) out.push({ ticker: B, target: 0, code, inputs, group });
        }
      } else if (z !== null && Math.abs(z) >= p.z_enter) {
        const sideA = z > 0 ? -1 : 1;
        const inputs = { z: round(z, 3), obs: n, z_enter: p.z_enter, leg_a: A, leg_b: B };
        out.push({ ticker: A, target: sideA, code: sideA === -1 ? 'ENTRY_PAIR_SHORT_RICH_LEG' : 'ENTRY_PAIR_LONG_CHEAP_LEG', inputs, group, atomic: true });
        out.push({ ticker: B, target: -sideA, code: sideA === -1 ? 'ENTRY_PAIR_LONG_CHEAP_LEG' : 'ENTRY_PAIR_SHORT_RICH_LEG', inputs, group, atomic: true });
      }
    }
    return out;
  },
};

// ---------------------------------------------------------------------------
// Simulator
// ---------------------------------------------------------------------------
export function simulate(hypId, S, params, opts = {}) {
  const delay = opts.delay ?? 0;
  const notional = opts.notional ?? 100;
  const maxOpen = opts.maxOpen ?? 40;
  const decide = STRATEGIES[hypId];
  if (!decide) throw new Error(`no retrospective strategy for ${hypId}`);
  for (const t of S.names) S.m[t].fcur = 0;

  const book = new Map();        // ticker -> open position
  const pendingEntry = new Map(); // ticker -> queued entry order (delay > 0)
  let queue = [];                 // orders waiting for their fill time index
  const trades = []; const skips = {}; const days = new Map();
  let closedPrice = 0; let seq = 0; let firstDay = null;
  const skip = (code) => { skips[code] = (skips[code] || 0) + 1; };
  const dayRec = (T) => { const d = dayOf(T); let r = days.get(d); if (!r) { r = { day: d, funding: 0, traded: 0, impactW: 0, eqPrice: null }; days.set(d, r); } return r; };

  const view = {
    target(t) { if (pendingEntry.has(t)) return pendingEntry.get(t).target; const p = book.get(t); return p && !p.exiting ? p.side : 0; },
    pos(t) { return book.get(t) || null; },
  };

  function applyFunding(pos, mk, T, mode) {
    // mode 'before': prints with time < T, full. 'at-full': time == T, full. 'at-cost': time == T, cost only.
    while (pos.fi < mk.ft.length) {
      const ft = mk.ft[pos.fi];
      if (mode === 'before' ? ft >= T : ft !== T) break;
      const cash = -pos.side * pos.qty * mk.fm[pos.fi] * mk.fr[pos.fi];
      if (mode !== 'at-cost' || cash < 0) { pos.funding += cash; pos.fundingPrints += 1; dayRec(Math.max(ft, S.grid[0])).funding += cash; }
      pos.fi += 1;
    }
  }

  function quoteAt(mk, g) { // open quotes of the bar ending grid[g+1] = quotes at time grid[g]
    const j = g + 1;
    if (j >= S.G || !mk.has[j] || Number.isNaN(mk.bo[j])) return null;
    return { bid: mk.bo[j], ask: mk.ao[j] };
  }

  function open(o, g, q) {
    const mk = S.m[o.ticker]; const T = S.grid[g];
    const px = o.target > 0 ? q.ask : q.bid;
    const qty = qtyForNotional(mk.meta, notional, px);
    if (!(qty > 0)) { skip('SKIP_QTY_BELOW_MINIMUM'); return false; }
    let fi = 0; while (fi < mk.ft.length && mk.ft[fi] < T) fi += 1;
    const pos = {
      id: `${hypId}-${String(seq += 1).padStart(5, '0')}`, ticker: o.ticker, side: o.target, qty, entryTs: T, entryPx: px, entryBid: q.bid, entryAsk: q.ask,
      decisionT: o.decisionT, group: o.group || null, codeIn: o.code, inputsIn: o.inputs, fi, funding: 0, fundingPrints: 0, lastMid: (q.bid + q.ask) / 2, exiting: false, deferred: false,
    };
    applyFunding(pos, mk, T, 'at-cost');
    book.set(o.ticker, pos);
    const r = dayRec(T); r.traded += qty * px; r.impactW += (mk.impactBps / 1e4) * qty * px;
    if (!firstDay) firstDay = dayOf(T);
    return true;
  }

  function close(pos, g, q, code, inputs) {
    const mk = S.m[pos.ticker]; const T = S.grid[g];
    applyFunding(pos, mk, T, 'before');
    applyFunding(pos, mk, T, 'at-cost');
    const px = pos.side > 0 ? q.bid : q.ask;
    const pricePnl = pos.side * pos.qty * (px - pos.entryPx);
    closedPrice += pricePnl;
    const r = dayRec(T); r.traded += pos.qty * px; r.impactW += (mk.impactBps / 1e4) * pos.qty * px;
    trades.push(tradeRow(pos, mk, { open: false, exitTs: T, exitPx: px, exitBid: q.bid, exitAsk: q.ask, pricePnl, codeOut: code, inputsOut: inputs }));
    book.delete(pos.ticker);
  }

  function tradeRow(pos, mk, x) {
    const entryNotional = pos.qty * pos.entryPx; const exitNotional = x.open ? 0 : pos.qty * x.exitPx;
    return {
      id: pos.id, hyp: hypId, ticker: pos.ticker, asset_class: mk.meta.asset_class, categories: mk.meta.categories, group: pos.group,
      side: pos.side, qty: pos.qty, open: x.open,
      decision_ts: pos.decisionT, entry_ts: pos.entryTs, entry_px: pos.entryPx, entry_bid: pos.entryBid, entry_ask: pos.entryAsk,
      exit_ts: x.exitTs, exit_px: round(x.exitPx, 6), exit_bid: x.exitBid ?? null, exit_ask: x.exitAsk ?? null,
      entry_notional: round(entryNotional, 4), fee_notional: round(entryNotional + exitNotional, 4), impact_w: round((mk.impactBps / 1e4) * (entryNotional + exitNotional), 6),
      price_pnl: round(x.pricePnl, 6), funding_pnl: round(pos.funding, 6), funding_prints: pos.fundingPrints,
      code_in: pos.codeIn, inputs_in: pos.inputsIn, code_out: x.codeOut, inputs_out: x.inputsOut ?? null,
    };
  }

  function execute(orders, g) {
    // exits first, then entries (flips close before they open); atomic groups are all-or-nothing.
    const exits = orders.filter((o) => book.has(o.ticker) && o.target !== book.get(o.ticker).side);
    for (const o of exits) {
      const pos = book.get(o.ticker); const q = quoteAt(S.m[o.ticker], g);
      if (q) close(pos, g, q, o.code, o.inputs);
      else { if (!pos.deferred) skip('EXIT_DEFERRED_NO_QUOTE'); pos.deferred = true; pos.exiting = true; pos.exitCode = o.code; pos.exitInputs = o.inputs; }
    }
    const entries = orders.filter((o) => o.target !== 0);
    const groupsBlocked = new Set();
    for (const o of entries) {
      if (!o.atomic || !o.group) continue;
      if (book.has(o.ticker) || !quoteAt(S.m[o.ticker], g)) groupsBlocked.add(o.group);
    }
    for (const grp of new Set(entries.filter((o) => o.atomic && o.group).map((o) => o.group))) {
      const legs = entries.filter((o) => o.group === grp && o.atomic).length;
      if (!groupsBlocked.has(grp) && book.size + legs > maxOpen) { groupsBlocked.add(grp); skip('SKIP_MAX_OPEN_POSITIONS'); }
      else if (groupsBlocked.has(grp)) skip('SKIP_PAIR_LEG_NOT_FILLABLE');
    }
    for (const o of entries) {
      pendingEntry.delete(o.ticker);
      if (o.atomic && o.group && groupsBlocked.has(o.group)) continue;
      if (book.has(o.ticker)) { skip('SKIP_POSITION_STILL_OPEN'); continue; }
      const q = quoteAt(S.m[o.ticker], g);
      if (!q) { skip('SKIP_ENTRY_NO_USABLE_QUOTE'); continue; }
      if (!o.atomic && book.size + 1 > maxOpen) { skip('SKIP_MAX_OPEN_POSITIONS'); continue; }
      open(o, g, q);
    }
  }

  for (let g = 0; g < S.G; g += 1) {
    const T = S.grid[g];
    // 1) funding prints strictly before T for positions already open
    for (const pos of book.values()) applyFunding(pos, S.m[pos.ticker], T, 'before');
    const openBefore = new Set(book.keys());
    // 2) deferred exits retry
    for (const pos of Array.from(book.values())) {
      if (!pos.deferred) continue;
      const q = quoteAt(S.m[pos.ticker], g);
      if (q) close(pos, g, q, pos.exitCode, pos.exitInputs);
    }
    // 3) queued orders due now (delay > 0)
    if (queue.length) {
      const due = queue.filter((o) => o.dueG === g); queue = queue.filter((o) => o.dueG !== g);
      if (due.length) execute(due, g);
    }
    // 4) decide at the close of bar T
    const orders = decide(S, g, view, params).map((o) => ({ ...o, decisionT: T, dueG: g + delay }));
    if (orders.length) {
      if (delay === 0) execute(orders, g);
      else {
        for (const o of orders) {
          queue.push(o);
          const held = book.get(o.ticker);
          if (held && o.target !== held.side) held.exiting = true; // exit is on its way
          if (o.target !== 0) pendingEntry.set(o.ticker, o);
        }
      }
    }
    // 5) prints exactly at T for positions that were open before T and are still open
    for (const pos of book.values()) if (openBefore.has(pos.ticker) && pos.entryTs < T) applyFunding(pos, S.m[pos.ticker], T, 'at-full');
    // 6) mark to market
    let unreal = 0;
    for (const pos of book.values()) {
      const mk = S.m[pos.ticker]; const md = mk.mid[g];
      if (!Number.isNaN(md)) pos.lastMid = md;
      unreal += pos.side * pos.qty * (pos.lastMid - pos.entryPx);
    }
    if (firstDay) dayRec(T).eqPrice = closedPrice + unreal;
  }

  // censored (still open) positions: marked at the last usable mid
  for (const pos of book.values()) {
    const mk = S.m[pos.ticker];
    trades.push(tradeRow(pos, mk, { open: true, exitTs: null, exitPx: pos.lastMid, pricePnl: pos.side * pos.qty * (pos.lastMid - pos.entryPx), codeOut: 'OPEN_AT_END_OF_DATA' }));
  }

  // daily series from the first day with a position to the end of the data
  const lastDay = dayOf(S.grid[S.G - 1]);
  const daily = [];
  if (firstDay) {
    let prev = 0;
    for (let d = Date.parse(`${firstDay}T00:00:00Z`); d <= Date.parse(`${lastDay}T00:00:00Z`); d += 86400000) {
      const key = new Date(d).toISOString().slice(0, 10);
      const r = days.get(key) || { day: key, funding: 0, traded: 0, impactW: 0, eqPrice: null };
      const eq = r.eqPrice === null ? prev : r.eqPrice;
      daily.push({ day: key, price: round(eq - prev, 6), funding: round(r.funding, 6), traded: round(r.traded, 4), impactW: round(r.impactW, 6) });
      prev = eq;
    }
  }
  return { hyp: hypId, params, delay, notional, trades, daily, skips, grid: { start: S.grid[0], end: S.grid[S.G - 1], bars: S.G, markets: S.names.length } };
}

// ---------------------------------------------------------------------------
// Cost recomputation (no re-simulation needed: costs are linear in traded notional)
// ---------------------------------------------------------------------------
export const tradeNet = (t, fee, impactMult) => t.price_pnl + t.funding_pnl - fee * t.fee_notional - impactMult * t.impact_w;
export const dayNet = (d, fee, impactMult) => d.price + d.funding - fee * d.traded - impactMult * d.impactW;

/** P&L of a trade had its direction been `side` instead (same slot, other side of each quote). */
export function tradeNetWithSide(t, side, fee, impactMult) {
  if (side === t.side) return tradeNet(t, fee, impactMult);
  if (t.open || t.exit_bid === null || t.exit_ask === null) {
    // censored trade: flip around the entry quote and the last mark
    const entry = side > 0 ? t.entry_ask : t.entry_bid;
    return side * t.qty * (t.exit_px - entry) - t.funding_pnl - fee * t.fee_notional - impactMult * t.impact_w;
  }
  const entry = side > 0 ? t.entry_ask : t.entry_bid;
  const exit = side > 0 ? t.exit_bid : t.exit_ask;
  return side * t.qty * (exit - entry) - t.funding_pnl - fee * t.fee_notional - impactMult * t.impact_w;
}

// ---------------------------------------------------------------------------
// Amendment A1 (data integrity, logged in hypotheses.json → amendments).
// Kalshi re-denominated some DEMO perps by a factor of ten (contract-size change). A raw
// candle series shows that as a 90% "price move", which no holder would have realised.
// Detection: consecutive usable mids differ by a factor in [8,12] (or its inverse) AND the
// medians of the 24 usable bars before and after differ by the same kind of factor.
// Treatment: like a stock-split adjustment — every earlier price of that market (bars and
// funding mark prices) is multiplied by the power of ten, so the series is continuous.
// ---------------------------------------------------------------------------
export function adjustRedenominations(ds, { maxSpread = 0.01, window = 24 } = {}) {
  const inBand = (r) => (r >= 8 && r <= 12) || (r >= 1 / 12 && r <= 1 / 8);
  const median = (a) => { const s = [...a].sort((x, y) => x - y); const n = s.length; return n ? (n % 2 ? s[(n - 1) / 2] : (s[n / 2 - 1] + s[n / 2]) / 2) : null; };
  const events = []; const bars = { ...ds.bars }; const funding = { ...(ds.funding || {}) };
  for (const t of Object.keys(ds.bars)) {
    const src = ds.bars[t];
    const usable = [];
    src.forEach((b, i) => { if (usableQuote(b[BAR.BC], b[BAR.AC], maxSpread)) usable.push([i, (b[BAR.BC] + b[BAR.AC]) / 2]); });
    const found = [];
    for (let k = 1; k < usable.length; k += 1) {
      const r = usable[k][1] / usable[k - 1][1];
      if (!inBand(r)) continue;
      const before = median(usable.slice(Math.max(0, k - window), k).map((x) => x[1]));
      const after = median(usable.slice(k, k + window).map((x) => x[1]));
      if (before === null || after === null || !inBand(after / before)) continue;
      found.push({ barIndex: usable[k][0], factor: r > 1 ? 10 : 0.1, ratio: r, prevIndex: usable[k - 1][0] });
    }
    if (!found.length) continue;
    const out = src.map((b) => b.slice());
    const f = (funding[t] || []).map((x) => x.slice());
    for (const e of found) {
      // open quotes of the event bar still belong to the old denomination when the bar opened before the change
      for (let i = 0; i < e.barIndex; i += 1) for (const c of [BAR.BO, BAR.AO, BAR.BC, BAR.AC, BAR.PC]) if (out[i][c] !== null) out[i][c] = round(out[i][c] * e.factor, 6);
      const evBar = out[e.barIndex];
      const openMid = evBar[BAR.BO] !== null && evBar[BAR.AO] !== null ? (evBar[BAR.BO] + evBar[BAR.AO]) / 2 : null;
      const closeMid = (evBar[BAR.BC] + evBar[BAR.AC]) / 2;
      if (openMid !== null && inBand(closeMid / openMid)) for (const c of [BAR.BO, BAR.AO]) evBar[c] = round(evBar[c] * e.factor, 6);
      const cutTs = src[e.barIndex][BAR.T];
      for (const row of f) if (row[0] < cutTs && row[2] !== null) row[2] = round(row[2] * e.factor, 6);
      events.push({ ticker: t, bar_end_ts: cutTs, previous_usable_bar_ts: src[e.prevIndex][BAR.T], observed_ratio: round(e.ratio, 4), factor_applied_to_earlier_prices: e.factor });
    }
    bars[t] = out; funding[t] = f;
  }
  return { ds: { ...ds, bars, funding }, events };
}

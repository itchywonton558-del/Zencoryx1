/**
 * Zencoryx1 — simulated-trading + alerting engine (pure, deterministic).
 * Input: a snapshot derived from the PUBLIC Kalshi demo REST API (no auth).
 * Output: new state. No I/O, no network, no wall-clock calls (pass `now` in seconds).
 */
import {
  TOPICS, detectSwings, modelScore, openTrade, settleTrade, markPosition,
  strategyStats, round, num, STRATEGY_IDS,
} from './lib.mjs';

export const CONFIG = {
  startCash: 10000,
  contracts: 10,
  maxOpenPerStrategy: 12,
  maxOpenPerMarketPerStrategy: 1,
  alertThreshold: 0.10,
  model: { retrace: 0.35, edgeMin: 0.05, roiMin: 0.25 },
  holdMinPrice: 0.70,
  holdMaxDaysToClose: 7,
  holdMaxNewPerRun: 3,
  historyCap: 90,
  alertsCap: 400,
  closedCap: 500,
  resolutionsCap: 300,
  equityCap: 500,
  runsCap: 60,
};

/** Trade-type category per strategy (used in analytics + Supabase live_trades.category). */
export const TRADE_TYPE = {
  'swing-reversion': 'mean-reversion',
  'model-high-roi': 'model-selected',
  'momentum': 'momentum',
  'resolution-hold': 'resolution-carry',
};

export function newState(now = 0) {
  const strategies = {};
  for (const id of STRATEGY_IDS) {
    strategies[id] = { cash: CONFIG.startCash, positions: [], closed: [], holdSeen: [] };
  }
  return {
    version: 1, createdAt: now, updatedAt: now, runCount: 0,
    tracked: {}, lastObs: {}, history: {},
    alerts: [], resolutions: [], sim: { startCash: CONFIG.startCash, strategies, equityCurve: [] },
    runs: [], demoOrders: [],
  };
}

const iso = (t) => new Date(t * 1000).toISOString();

function hasOpenPosition(s, ticker) {
  for (const id of STRATEGY_IDS) {
    const st = s.sim && s.sim.strategies && s.sim.strategies[id];
    if (st && st.positions && st.positions.some((p) => p.ticker === ticker)) return true;
  }
  return false;
}

function pushCapped(arr, item, cap) {
  arr.push(item);
  if (arr.length > cap) arr.splice(0, arr.length - cap);
}

/**
 * Apply one market snapshot + any newly observed resolutions to the state.
 * @param {object} state  prior state (not mutated)
 * @param {object} snap   { markets: {ticker: market}, topics: {gas:{events:[...]}} }
 * @param {number} now    unix seconds
 * @param {object} [opts] { catalysts: {alertId: [items]} }
 */
export function applySnapshot(state, snap, now, opts = {}) {
  const s = structuredClone(state);
  s.updatedAt = now;
  s.runCount = (s.runCount || 0) + 1;
  const stats = { seen: 0, newAlerts: 0, highRoiAlerts: 0, newTicks: 0, newResolutions: 0, opened: 0, settled: 0, skipped: [] };
  const newAlerts = [];

  // 1) Refresh tracked market metadata from the snapshot.
  // Event.markets may be ticker strings (compact output) or market objects.
  // When snap.watch is given, only watch-listed markets are tracked (keeps state small).
  const restrictToWatch = snap.watch instanceof Set || Array.isArray(snap.watch);
  const watchOnly = snap.watch instanceof Set ? snap.watch : new Set(Array.isArray(snap.watch) ? snap.watch : []);
  for (const topic of TOPICS) {
    const t = snap.topics && snap.topics[topic];
    if (!t) continue;
    for (const ev of t.events || []) {
      for (const raw of ev.markets || []) {
        const m = typeof raw === 'string' ? (snap.markets && snap.markets[raw]) : raw;
        if (!m || !m.ticker) continue;
        if (restrictToWatch && !watchOnly.has(m.ticker)) continue;
        const tr = s.tracked[m.ticker] || { firstSeen: now };
        s.tracked[m.ticker] = {
          ...tr,
          ticker: m.ticker, event_ticker: m.event_ticker, event_title: ev.title || '',
          title: m.title || ev.title || '', topic,
          series_ticker: ev.series_ticker || '',
          kalshi_url: ev.kalshi_url || '',
          api_url: m.api_url || '',
          lastSeen: now,
        };
      }
    }
  }

  // 2) Detect swings + record ticks for every market in the snapshot.
  const marketList = Object.values(snap.markets || {});
  for (const m of marketList) {
    if (!m || !m.ticker) continue;
    stats.seen++;
    const cur = { t: now, last: num(m.last), bid: num(m.yes_bid), yesAsk: num(m.yes_ask) };
    const prev = s.lastObs[m.ticker];
    const meta = s.tracked[m.ticker] || { ticker: m.ticker, topic: null, event_ticker: m.event_ticker, title: m.title || '', kalshi_url: '' };
    if (prev) {
      const swings = detectSwings(prev, cur, { threshold: CONFIG.alertThreshold });
      for (const sw of swings) {
        const model = modelScore(sw.to, sw.delta, CONFIG.model);
        const alert = {
          id: `${m.ticker}|${sw.basis}|${now}`,
          ts: now, iso: iso(now),
          ticker: m.ticker, event_ticker: m.event_ticker, topic: meta.topic,
          title: meta.title || m.title || m.ticker,
          kalshi_url: meta.kalshi_url || `https://kalshi.com/events/${m.event_ticker}`,
          source_url: m.api_url || `https://external-api.demo.kalshi.co/trade-api/v2/markets/${m.ticker}`,
          basis: sw.basis, from: sw.from, to: sw.to, delta: sw.delta, direction: sw.direction,
          model: { side: model.side, modelProb: model.modelProb, price: model.price, edge: model.edge, roi: model.roi, highRoi: model.highRoi },
          catalysts: (opts.catalysts && opts.catalysts[`${m.ticker}|${sw.basis}|${now}`]) || [],
        };
        newAlerts.push(alert);
        stats.newAlerts++;
        if (model.highRoi) stats.highRoiAlerts++;
      }
    }
    s.lastObs[m.ticker] = cur;
    const watch = snap.watch instanceof Set ? snap.watch.has(m.ticker) : (Array.isArray(snap.watch) && snap.watch.includes(m.ticker));
    const alerted = newAlerts.some((a) => a.ticker === m.ticker);
    if (watch || alerted || hasOpenPosition(s, m.ticker)) {
      const h = s.history[m.ticker] || (s.history[m.ticker] = []);
      const lastPt = h[h.length - 1];
      const changed = !lastPt || lastPt[1] !== cur.last || lastPt[2] !== cur.bid || lastPt[3] !== cur.yesAsk;
      if (changed) { h.push([now, cur.last, cur.bid, cur.yesAsk]); stats.newTicks++; }
      if (h.length > CONFIG.historyCap) h.splice(0, h.length - CONFIG.historyCap);
    }
  }
  for (const a of newAlerts) pushCapped(s.alerts, a, CONFIG.alertsCap);

  // 3) Resolutions: markets that settled (from the snapshot or the resolutions probe).
  const resolvedNow = [];
  const consider = [...marketList, ...Object.values(snap.resolvedExtra || {})];
  const seenRes = new Set();
  for (const m of consider) {
    if (!m || !m.ticker || seenRes.has(m.ticker)) continue;
    const res = String(m.result || '').toLowerCase();
    const finalized = m.status === 'finalized' || m.status === 'settled' || res === 'yes' || res === 'no';
    if (!finalized || (res !== 'yes' && res !== 'no')) continue;
    seenRes.add(m.ticker);
    const tr = s.tracked[m.ticker];
    const existing = s.resolutions.find((r) => r.ticker === m.ticker);
    const sv = m.settlement_value_dollars != null ? num(m.settlement_value_dollars) : (res === 'yes' ? 1 : 0);
    const rec = {
      ticker: m.ticker, event_ticker: m.event_ticker || (tr && tr.event_ticker) || '',
      topic: (tr && tr.topic) || null, title: (tr && tr.title) || m.title || m.ticker,
      result: res, settlementValue: sv,
      settlementTs: m.settlement_ts || m.updated_time || iso(now),
      resolvedAt: now,
      firstTrackedAt: (tr && tr.firstSeen) || null,
      kalshi_url: (tr && tr.kalshi_url) || `https://kalshi.com/events/${m.event_ticker}`,
      source_url: m.api_url || `https://external-api.demo.kalshi.co/trade-api/v2/markets/${m.ticker}`,
      recordedAt: iso(now),
    };
    if (!existing) {
      pushCapped(s.resolutions, rec, CONFIG.resolutionsCap);
      stats.newResolutions++;
    } else if (existing.result !== rec.result) {
      Object.assign(existing, rec);
    }
    if (tr) resolvedNow.push(rec);
  }
  const resolutionByTicker = {};
  for (const r of s.resolutions) resolutionByTicker[r.ticker] = r;
  for (const r of resolvedNow) resolutionByTicker[r.ticker] = r;

  // 3b) Prune to keep state compact: drop history for markets no longer watched,
  //     drop tracked metadata for markets unseen for 7 days with no positions.
  const watchSet = snap.watch instanceof Set ? snap.watch : new Set(Array.isArray(snap.watch) ? snap.watch : []);
  for (const ticker of Object.keys(s.history)) {
    if (!watchSet.has(ticker) && !hasOpenPosition(s, ticker) && !(snap.markets && snap.markets[ticker])) {
      delete s.history[ticker];
    }
  }
  const resTickers = new Set(s.resolutions.map((r) => r.ticker));
  for (const [ticker, tr] of Object.entries(s.tracked)) {
    const recent = tr.lastSeen != null && (now - tr.lastSeen) < 7 * 86400;
    const notWatched = tr.watch === false || (snap.watch instanceof Set && !snap.watch.has(ticker));
    const keepForContext = resTickers.has(ticker) || hasOpenPosition(s, ticker) || Boolean(snap.markets && snap.markets[ticker]);
    if (notWatched && !keepForContext) {
      delete s.tracked[ticker];
      delete s.lastObs[ticker];
      delete s.history[ticker];
      continue;
    }
    if (!recent && !keepForContext) {
      delete s.tracked[ticker];
      delete s.lastObs[ticker];
      delete s.history[ticker];
    }
  }
  if (snap.markets) {
    for (const ticker of Object.keys(s.lastObs)) {
      if (!snap.markets[ticker] && !resTickers.has(ticker) && !hasOpenPosition(s, ticker)) {
        const tr = s.tracked[ticker];
        if (tr && tr.lastSeen != null && (now - tr.lastSeen) > 7 * 86400) { delete s.lastObs[ticker]; }
      }
    }
  }

  // 4) Simulated trading per strategy.
  const priceOf = (m) => (m ? { last: num(m.last), yesAsk: num(m.yes_ask), noAsk: num(m.no_ask) } : null);
  const mkt = (ticker) => (snap.markets && snap.markets[ticker]) || null;

  for (const strategyId of STRATEGY_IDS) {
    const st = s.sim.strategies[strategyId] || (s.sim.strategies[strategyId] = { cash: CONFIG.startCash, positions: [], closed: [], holdSeen: [] });

    // 4a) Settle positions whose market resolved.
    const stillOpen = [];
    for (const pos of st.positions) {
      const r = resolutionByTicker[pos.ticker];
      if (r) {
        const res = settleTrade({ side: pos.side, contracts: pos.contracts, cost: pos.cost }, r.settlementValue);
        st.cash = round(st.cash + res.payout, 4);
        pushCapped(st.closed, {
          ...pos, exitPrice: res.exitPrice, payout: res.payout, pnl: res.pnl, pnlPct: res.pnlPct,
          resolution: res.resolution, closedAt: now, closedIso: iso(now), exitReason: 'resolved',
        }, CONFIG.closedCap);
        stats.settled++;
      } else {
        stillOpen.push(pos);
      }
    }
    st.positions = stillOpen;

    // 4b) Open positions from new alerts.
    if (strategyId !== 'resolution-hold') {
      for (const a of newAlerts) {
        let side = null;
        if (strategyId === 'swing-reversion') side = a.model.side;
        else if (strategyId === 'model-high-roi') side = a.model.highRoi ? a.model.side : null;
        else if (strategyId === 'momentum') side = a.direction === 'up' ? 'yes' : 'no';
        if (!side) continue;
        evaluateEntry(s, st, strategyId, a, side, mkt(a.ticker), now, stats);
      }
    } else {
      // resolution-hold: favourites closing soon
      let opened = 0;
      for (const m of marketList) {
        if (opened >= CONFIG.holdMaxNewPerRun) break;
        const meta = s.tracked[m.ticker];
        if (!meta || !meta.topic) continue;
        if (st.holdSeen.includes(m.ticker)) continue;
        if (m.status !== 'active' && m.status !== 'open') continue;
        if (resolutionByTicker[m.ticker]) continue;
        const last = num(m.last);
        if (last < CONFIG.holdMinPrice) continue;
        const closeMs = Date.parse(m.close_time || '');
        if (!Number.isFinite(closeMs)) continue;
        const days = (closeMs / 1000 - now) / 86400;
        if (days < 0 || days > CONFIG.holdMaxDaysToClose) continue;
        st.holdSeen.push(m.ticker);
        const ask = num(m.yes_ask);
        if (!(ask > 0 && ask < 1)) { stats.skipped.push({ strategy: strategyId, ticker: m.ticker, reason: 'no_ask' }); continue; }
        const pseudo = { id: `hold|${m.ticker}|${now}`, ticker: m.ticker, event_ticker: m.event_ticker, topic: meta.topic, title: meta.title || m.title, ts: now, iso: iso(now), basis: 'resolution_hold', from: last, to: last, delta: 0, direction: 'flat', model: { side: 'yes', modelProb: null, price: ask, edge: 0, roi: 0, highRoi: false }, kalshi_url: meta.kalshi_url, source_url: m.api_url, catalysts: [] };
        if (evaluateEntry(s, st, strategyId, pseudo, 'yes', m, now, stats) === 'opened') opened++;
      }
      if (st.holdSeen.length > 2000) st.holdSeen.splice(0, st.holdSeen.length - 2000);
    }

    // 4c) Mark-to-market.
    for (const pos of st.positions) {
      const m = mkt(pos.ticker) || (snap.lastKnown && snap.lastKnown[pos.ticker]) || null;
      const mark = markPosition(pos, m ? m.last : null);
      pos.markSide = mark.markSide; pos.value = mark.value; pos.unrealized = mark.unrealized; pos.priced = mark.priced;
    }
  }

  // 5) Total equity point + run record.
  const totals = portfolioSummary(s);
  pushCapped(s.sim.equityCurve, { t: now, iso: iso(now), equity: totals.equity, realized: totals.realizedPnl, unrealized: totals.unrealizedPnl, open: totals.openPositions }, CONFIG.equityCap);
  pushCapped(s.runs, { t: now, iso: iso(now), ok: true, seen: stats.seen, newAlerts: stats.newAlerts, highRoiAlerts: stats.highRoiAlerts, newTicks: stats.newTicks, newResolutions: stats.newResolutions, opened: stats.opened, settled: stats.settled, skipped: stats.skipped.length, equity: totals.equity }, CONFIG.runsCap);

  return { state: s, stats, newAlerts, totals };
}

function evaluateEntry(s, st, strategyId, alert, side, market, now, stats) {
  if (!market) return 'skip';
  if (st.positions.length >= CONFIG.maxOpenPerStrategy) { stats.skipped.push({ strategy: strategyId, ticker: alert.ticker, reason: 'max_open' }); return 'skip'; }
  const openInMarket = st.positions.filter((p) => p.ticker === alert.ticker).length;
  if (openInMarket >= CONFIG.maxOpenPerMarketPerStrategy) { stats.skipped.push({ strategy: strategyId, ticker: alert.ticker, reason: 'already_open' }); return 'skip'; }
  const ask = side === 'yes' ? num(market.yes_ask) : num(market.no_ask);
  if (!(ask > 0 && ask < 1)) { stats.skipped.push({ strategy: strategyId, ticker: alert.ticker, reason: 'no_ask', side }); return 'skip'; }
  const contracts = CONFIG.contracts;
  const { cost } = openTrade({ contracts, price: ask });
  if (cost > st.cash) { stats.skipped.push({ strategy: strategyId, ticker: alert.ticker, reason: 'insufficient_cash' }); return 'skip'; }
  st.cash = round(st.cash - cost, 4);
  const meta = s.tracked[alert.ticker] || {};
  st.positions.push({
    id: `${strategyId}|${alert.ticker}|${now}`, strategy: strategyId, base: TRADE_TYPE[strategyId] || 'other', mode: 'sim',
    ticker: alert.ticker, event_ticker: alert.event_ticker || meta.event_ticker || '',
    topic: alert.topic || meta.topic || null, title: alert.title || meta.title || alert.ticker,
    side, contracts, entryPrice: round(ask, 4), cost: round(cost, 4),
    openedAt: now, openedIso: iso(now), alertId: alert.id,
    basis: alert.basis, from: alert.from, to: alert.to, delta: alert.delta,
    modelEdge: alert.model ? alert.model.edge : null, modelRoi: alert.model ? alert.model.roi : null,
    kalshi_url: alert.kalshi_url || meta.kalshi_url || '', source_url: alert.source_url || meta.api_url || '',
    markSide: round(ask, 4), value: round(cost, 4), unrealized: 0, priced: false,
  });
  stats.opened++;
  return 'opened';
}

/** Aggregate portfolio across strategies. */
export function portfolioSummary(s) {
  let cash = 0, realized = 0, unrealized = 0, openValue = 0, openCost = 0, openCount = 0, closedCount = 0, wins = 0;
  const byStrategy = {};
  for (const id of STRATEGY_IDS) {
    const st = s.sim.strategies[id] || { cash: 0, positions: [], closed: [] };
    const positions = st.positions || [];
    const closed = st.closed || [];
    const posVal = positions.reduce((a, p) => a + (p.value || 0), 0);
    const posUn = positions.reduce((a, p) => a + (p.unrealized || 0), 0);
    const posCost = positions.reduce((a, p) => a + (p.cost || 0), 0);
    const stRealized = closed.reduce((a, t) => a + t.pnl, 0);
    const stWins = closed.filter((t) => t.pnl > 0).length;
    const stats = strategyStats({ cash: st.cash, start: CONFIG.startCash, positions: positions.map((p) => ({ ...p, value: p.value || p.cost })), closedTrades: closed, unrealized: posUn });
    byStrategy[id] = {
      ...stats,
      cash: round(st.cash, 2), equity: round(st.cash + posVal, 2),
      realizedPnl: round(stRealized, 2), unrealizedPnl: round(posUn, 2),
      openPositions: positions.length, openCost: round(posCost, 2), openValue: round(posVal, 2),
      closedTrades: closed.length, wins: stWins, losses: closed.filter((t) => t.pnl < 0).length,
      winRate: closed.length ? round(stWins / closed.length, 4) : null,
      returnPct: round((st.cash + posVal - CONFIG.startCash) / CONFIG.startCash, 4),
    };
    cash += st.cash; realized += stRealized; unrealized += posUn; openValue += posVal; openCost += posCost;
    openCount += positions.length; closedCount += closed.length; wins += stWins;
  }
  const start = CONFIG.startCash * STRATEGY_IDS.length;
  const equity = round(cash + openValue, 2);
  return {
    start, cash: round(cash, 2), equity, realizedPnl: round(realized, 2), unrealizedPnl: round(unrealized, 2),
    openPositions: openCount, openCost: round(openCost, 2), openValue: round(openValue, 2),
    closedTrades: closedCount, wins, losses: closedCount - wins,
    winRate: closedCount ? round(wins / closedCount, 4) : null,
    totalReturnPct: round((equity - start) / start, 4),
    byStrategy,
  };
}

/** Performance of closed trades grouped by (strategy, topic) and by trade type. */
export function tradeBreakdown(s) {
  const groups = {};
  for (const id of STRATEGY_IDS) {
    for (const t of (s.sim.strategies[id] || {}).closed || []) {
      for (const [kind, key] of [['strategy', id], ['topic', t.topic || 'unknown'], ['strategy_topic', `${id}|${t.topic || 'unknown'}`]]) {
        const k = `${kind}:${key}`;
        const g = groups[k] || (groups[k] = { kind, key, trades: 0, wins: 0, losses: 0, cost: 0, pnl: 0 });
        g.trades++; g.cost += t.cost; g.pnl += t.pnl;
        if (t.pnl > 0) g.wins++; else if (t.pnl < 0) g.losses++;
      }
    }
  }
  return Object.values(groups).map((g) => ({
    ...g, cost: round(g.cost, 2), pnl: round(g.pnl, 2),
    roi: g.cost > 0 ? round(g.pnl / g.cost, 4) : 0,
    winRate: g.trades ? round(g.wins / g.trades, 4) : null,
  })).sort((a, b) => b.pnl - a.pnl);
}

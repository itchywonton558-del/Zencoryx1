import { DEFAULTS, TOPICS, executable, fee, feeMultiplier, iso, marketUrl, modelScore, round, seriesOf, swing } from './strategy.mjs';

export function newPaper() { return { version: 1, generatedAt: null, startingCash: DEFAULTS.startingCash, strategies: { fade: { cash: DEFAULTS.startingCash, open: [], closed: [], seen: [] }, momentum: { cash: DEFAULTS.startingCash, open: [], closed: [], seen: [] } }, observations: {}, alerts: [], resolutions: [], pending: [], runs: [] }; }
export function sanitizePaper(p) { if (p?.version === 1 && p.strategies?.fade && p.strategies?.momentum) return structuredClone(p); return newPaper(); }
const key = (ticker, t) => `${ticker}|${t}`;
function observation(m, t) { return { t, last: m.last, bid: m.yes_bid, ask: m.yes_ask, source: m.api_url || marketUrl(m.ticker) }; }
function closePaper(p, strategy, position, exit, now) {
  const st = p.strategies[strategy];
  const payout = round(exit.price * position.contracts);
  const exitFee = exit.fee ?? 0;
  const pnl = round(payout - position.cost - position.entryFee - exitFee);
  st.cash = round(st.cash + payout - exitFee);
  st.open = st.open.filter((v) => v.id !== position.id);
  st.closed.push({ ...position, exitT: now, exitIso: iso(now), exitPrice: exit.price, exitFee, payout, pnl, reason: exit.reason, exitSource: exit.source || position.source });
  st.closed = st.closed.slice(-1000);
}
export function advancePaper(prior, markets, now, { resolutions = [], maxNew = 4 } = {}) {
  const p = sanitizePaper(prior); p.generatedAt = now;
  const byTicker = new Map(markets.filter((m) => m?.ticker).map((m) => [m.ticker, m]));
  const known = new Map(resolutions.filter((r) => r?.ticker && ['yes', 'no'].includes(r.result)).map((r) => [r.ticker, r]));
  const events = [];
  for (const strategy of ['fade', 'momentum']) {
    const st = p.strategies[strategy];
    for (const pos of [...st.open]) {
      const r = known.get(pos.ticker);
      if (r && (r.status === 'finalized' || r.status === 'settled' || r.settlementTs)) {
        const rt = Number(r.settlementTs ? Date.parse(r.settlementTs) / 1000 : now);
        if (Number.isFinite(rt) && rt >= pos.entryT) { closePaper(p, strategy, pos, { price: pos.side === r.result ? 1 : 0, fee: 0, reason: 'official-settlement', source: r.source_url || r.source || marketUrl(pos.ticker) }, rt); continue; }
      }
      const m = byTicker.get(pos.ticker); const q = m && executable(observation(m, now), pos.side, DEFAULTS.maxSpread);
      if (q && now - pos.entryT >= DEFAULTS.minHold && now - pos.entryT <= DEFAULTS.maxHold) closePaper(p, strategy, pos, { price: q.bid, fee: fee(q.bid, pos.contracts, true, feeMultiplier(seriesOf(m))), reason: 'observed-bid', source: m.api_url || marketUrl(pos.ticker) }, now);
    }
  }
  let opened = 0;
  const pending = Array.isArray(p.pending) ? p.pending : []; p.pending = [];
  for (const alert of pending) {
    const m = byTicker.get(alert.ticker);
    if (!m || now - alert.ts < DEFAULTS.minGap || now - alert.ts > DEFAULTS.maxGap || opened >= maxNew) continue;
    for (const strategy of ['fade', 'momentum']) {
      const st = p.strategies[strategy];
      const id = `${strategy}|${m.ticker}|${alert.ts}`;
      if (st.seen.includes(id) || st.open.some((v) => v.ticker === m.ticker)) continue;
      const side = strategy === 'fade' ? (alert.direction === 'up' ? 'no' : 'yes') : (alert.direction === 'up' ? 'yes' : 'no');
      const q = executable(observation(m, now), side, DEFAULTS.maxSpread);
      if (!q || q.ask < DEFAULTS.minPrice || q.ask > DEFAULTS.maxPrice) continue;
      if (st.open.length >= DEFAULTS.maxOpen || st.open.filter((v) => v.event === m.event_ticker).length >= DEFAULTS.maxEvent) continue;
      const multiplier = feeMultiplier(seriesOf(m)); const entryFee = fee(q.ask, 1, true, multiplier), cost = round(q.ask);
      if (entryFee === null || cost + entryFee > st.cash) continue;
      st.cash = round(st.cash - cost - entryFee);
      st.open.push({ id, ticker: m.ticker, event: m.event_ticker, topic: m.topic, title: m.title || m.event_title || m.ticker, side, contracts: 1, entryT: now, entryIso: iso(now), entryPrice: q.ask, cost, entryFee, feeMultiplier: multiplier, source: m.api_url || marketUrl(m.ticker), candleSource: null, alertId: alert.id, strategy, mode: 'paper' });
      st.seen.push(id); opened++;
      if (opened >= maxNew) break;
    }
  }
  for (const m of markets) {
    if (!m?.ticker || !TOPICS.includes(m.topic)) continue;
    const current = observation(m, now), prev = p.observations[m.ticker];
    p.observations[m.ticker] = current;
    if (!prev || now - prev.t < DEFAULTS.minGap || now - prev.t > DEFAULTS.maxGap) continue;
    const sw = swing(prev.last, current.last);
    if (!sw) continue;
    const alert = { id: key(m.ticker, now), ticker: m.ticker, event_ticker: m.event_ticker, topic: m.topic, title: m.title || m.event_title || m.ticker, ts: now, iso: iso(now), from: sw.from, to: sw.to, delta: sw.delta, direction: sw.direction, basis: 'last_price', origin: 'research-live', model: modelScore(sw.to, sw.delta), source_url: m.api_url || marketUrl(m.ticker), kalshi_url: m.kalshi_url || null };
    events.push(alert);
    if (!p.alerts.some((x) => x.id === alert.id)) p.alerts.unshift(alert);
    if (!p.pending.some((x) => x.id === alert.id)) p.pending.push(alert);
  }
  for (const [ticker, r] of known) if (!p.resolutions.some((x) => x.ticker === ticker)) p.resolutions.push({ ticker, result: r.result, settlementTs: r.settlementTs || null, source: r.source_url || r.source || marketUrl(ticker) });
  p.alerts = p.alerts.slice(0, 300); p.resolutions = p.resolutions.slice(-1000);
  for (const st of Object.values(p.strategies)) { st.seen = st.seen.slice(-1000); for (const pos of st.open) { const m = byTicker.get(pos.ticker); if (m) { const mark = pos.side === 'yes' ? m.last : (m.last > 0 && m.last < 1 ? round(1 - m.last) : null); pos.mark = mark; pos.unrealized = mark !== null ? round(mark * pos.contracts - pos.cost - pos.entryFee) : null; } } }
  p.runs.push({ t: now, iso: iso(now), alerts: events.length, opened }); p.runs = p.runs.slice(-1000);
  return p;
}
export function paperSummary(p) { return Object.fromEntries(Object.entries(p.strategies).map(([id, st]) => { const realized = round(st.closed.reduce((s, t) => s + t.pnl, 0)); const openValue = st.open.reduce((s, t) => s + (t.mark ?? t.cost), 0); return [id, { cash: st.cash, open: st.open.length, closed: st.closed.length, realized, equity: round(st.cash + openValue), wins: st.closed.filter((t) => t.pnl > 0).length, losses: st.closed.filter((t) => t.pnl < 0).length }]; })); }

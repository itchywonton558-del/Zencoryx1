#!/usr/bin/env node
// Session b1bf3569 — one bot cycle (the workflow loops it): public DEMO data → frozen rules →
// PAPER fills against live public order books → categorised reason ledger → optional,
// fail-closed authenticated DEMO mirror orders. Writes data/session-b1bf3569/live/**.
import { createHash } from 'node:crypto';
import { appendFile, mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { CATEGORY_LABELS, DEMO_BASE, compactCandle, isEligibleMarket, isoFromSec, normalizeBook, num, round, siteCategories, usableQuote } from './lib/core.mjs';
import { candles, corporateActions, createPublicClient, exchangeStatus, fundingHistory, listMarkets, orderbooks, schedules } from './lib/http.mjs';
import { adjustRedenominations, buildSeries } from './lib/engine.mjs';
import { applyFunding, decideBasis, decideHourly, executePaper, isMarketOpen, markToMarket, newState, retryDeferred, rollDay, summarize } from './lib/paper.mjs';
import { EXEC_LIMITS, createExecutor, planMirrorOrders } from './lib/executor.mjs';
import { CATEGORIES, categoryOf, reasonText } from './lib/reasons.mjs';

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), '../..');
const LIVE_ENV = process.env.B1BF_LIVE_DIR || 'data/session-b1bf3569/live';
const LIVE = path.isAbsolute(LIVE_ENV) ? LIVE_ENV : path.join(ROOT, LIVE_ENV);
const rd = async (p, fallback) => { try { return JSON.parse(await readFile(p, 'utf8')); } catch { return fallback; } };
const wr = (p, obj) => writeFile(p, `${JSON.stringify(obj)}\n`);

const regBuf = await readFile(path.join(ROOT, 'scripts/session-b1bf3569/hypotheses.json'));
const REG = JSON.parse(regBuf.toString('utf8'));
const { amendments: _a, ...regCore } = REG;
const regCoreSha = createHash('sha256').update(JSON.stringify(regCore)).digest('hex');
const control = { enabled: true, continuous: false, cadence_seconds: 900, min_interval_seconds: 600, demo_execution: false, ...(await rd(path.join(ROOT, 'data/session-b1bf3569/control.json'), {})) };

const CFG = {
  fee: REG.execution_model.taker_fee_rate_per_side, notional: REG.execution_model.notional_per_leg_usd, maxOpen: REG.execution_model.max_open_positions_per_hypothesis,
  maxSpread: REG.bars.max_spread, entrySlip: 0.01, exitSlip: 0.05, dailyLossStop: 50,
  liveWindowDays: 12, liveMinBars: 100, hourlyDelaySeconds: 90, completeness: 0.8,
};
const HYP_IDS = REG.hypotheses.map((h) => h.id);
const H6 = REG.hypotheses.find((h) => h.id === 'XA-H6');

await mkdir(path.join(LIVE, 'ledger'), { recursive: true });
await mkdir(path.join(LIVE, 'charts'), { recursive: true });

const t0 = Date.now(); const nowSec = Math.floor(t0 / 1000); const nowIso = new Date(t0).toISOString(); const today = nowIso.slice(0, 10);
const runner = { run_id: process.env.GITHUB_RUN_ID || null, run_number: process.env.GITHUB_RUN_NUMBER || null, ref: process.env.GITHUB_REF_NAME || null, sha: process.env.GITHUB_SHA || null, event: process.env.GITHUB_EVENT_NAME || 'local' };

if (!control.enabled) {
  await wr(path.join(LIVE, 'status.json'), { session: 'b1bf3569', generated_at: nowIso, enabled: false, note: 'Bot is switched off in data/session-b1bf3569/control.json', runner });
  console.log('bot disabled by control.json');
  process.exit(0);
}

const state = await rd(path.join(LIVE, 'state.json'), null) || Object.assign(newState(nowIso, HYP_IDS), { last_funding_ts: nowSec });
for (const id of HYP_IDS) if (!state.sleeves[id]) Object.assign(state.sleeves, newState(nowIso, [id]).sleeves);
// hourly-only material lives in cache.json so that light cycles rewrite a small state.json
state.cache = (await rd(path.join(LIVE, 'cache.json'), null)) || state.cache || { derived: {}, corp: [], closures: [], closures_day: null };
const cacheBefore = JSON.stringify(state.cache);
state.exec ||= { notice_day: null, orders_day: null, orders_today: 0, funding_check_day: null };
state.cycle += 1;
const ctx = { nowIso, nowSec, cycle: state.cycle, categoriesOf: siteCategories };
const c = createPublicClient({ minGapMs: process.env.B1BF_MIN_GAP_MS !== undefined ? Number(process.env.B1BF_MIN_GAP_MS) : 230 });
const events = []; const errors = []; const dur = {};
const step = async (name, fn) => { const s = Date.now(); try { return await fn(); } catch (err) { errors.push({ step: name, message: String(err?.message || err).slice(0, 200) }); return undefined; } finally { dur[name] = Date.now() - s; } };
const dataEvent = (code, inputs) => events.push({ ts: nowIso, cycle: state.cycle, category: categoryOf(code), code, hyp: null, ticker: null, asset_class: null, categories: null, side: null, qty: null, price: null, touch: null, slip_bps: null, notional: null, fee: null, trade_id: null, pnl: null, text: reasonText(code, inputs), inputs, evidence: [] });

// 1) markets -----------------------------------------------------------------
const exch = await step('exchange_status', () => exchangeStatus(c));
const listed = await step('markets', () => listMarkets(c, 'active'));
if (!listed) {
  dataEvent('DATA_CYCLE_ERROR', { message: errors.map((e) => `${e.step}: ${e.message}`).join('; ') });
  await appendFile(path.join(LIVE, 'ledger', `${today}.jsonl`), events.map((e) => JSON.stringify(e)).join('\n') + '\n');
  const prev = await rd(path.join(LIVE, 'status.json'), {});
  await wr(path.join(LIVE, 'status.json'), { ...prev, generated_at: nowIso, last_error_at: nowIso, errors, runner });
  { const { cache: _c, ...slimState } = state; await wr(path.join(LIVE, 'state.json'), slimState); }
  console.log('markets unavailable — cycle aborted without decisions');
  process.exit(0);
}
const eligible = listed.filter(isEligibleMarket).sort((a, b) => a.ticker.localeCompare(b.ticker));
const byTicker = Object.fromEntries(eligible.map((m) => [m.ticker, m]));
rollDay(state, today);
markToMarket(state, byTicker, CFG.maxSpread);

// 2) funding prints since the last cycle --------------------------------------
const prints = await step('funding_new', async () => {
  const rows = await fundingHistory(c, { startTs: Math.max(state.last_funding_ts + 1, nowSec - 3 * 86400), endTs: nowSec });
  return rows.map((r) => ({ ticker: r.market_ticker, t: Math.floor(Date.parse(r.funding_time) / 1000), rate: r.funding_rate, mark: num(r.mark_price) }));
});
if (prints) events.push(...applyFunding(state, prints, ctx, byTicker));

// 3) hourly decision ----------------------------------------------------------
const orders = [];
const hourT = Math.floor(nowSec / 3600) * 3600;
let hourly = { ran: false, reason: 'already decided this hour' };
if (hourT > state.last_decided_hour && nowSec >= hourT + CFG.hourlyDelaySeconds) {
  hourly = await step('hourly', async () => {
    const start = hourT - CFG.liveWindowDays * 86400;
    const ds = { markets: {}, bars: {}, funding: {}, impact: {} };
    for (const m of eligible) {
      ds.markets[m.ticker] = { ticker: m.ticker, asset_class: m.asset_class, fractional_trading_enabled: m.fractional_trading_enabled, minimum_quantity: m.minimum_quantity, categories: siteCategories(m) };
      try { ds.bars[m.ticker] = (await candles(c, m.ticker, start, hourT + 60, REG.bars.interval_minutes)).map(compactCandle).filter((b) => b[0] <= hourT); } catch { ds.bars[m.ticker] = []; }
    }
    for (let s = start - 3 * 86400; s < nowSec; s += 7 * 86400) {
      for (const r of await fundingHistory(c, { startTs: s, endTs: Math.min(nowSec, s + 7 * 86400) })) {
        if (!ds.markets[r.market_ticker]) continue;
        (ds.funding[r.market_ticker] ||= []).push([Math.floor(Date.parse(r.funding_time) / 1000), r.funding_rate, num(r.mark_price)]);
      }
    }
    for (const k of Object.keys(ds.funding)) { const seen = new Set(); ds.funding[k] = ds.funding[k].filter((x) => (seen.has(x[0]) ? false : seen.add(x[0]))).sort((a, b) => a[0] - b[0]); }
    const adj = adjustRedenominations(ds, { maxSpread: CFG.maxSpread });
    const S = buildSeries(adj.ds, { maxSpread: CFG.maxSpread, minBars: CFG.liveMinBars });
    const g = S.G ? Math.round((hourT - S.t0) / 3600) : -1;
    if (g < 0 || g >= S.G) return { ran: false, reason: 'no bar for the completed hour yet', markets: S.names.length };
    const openNames = S.names.filter((t) => isMarketOpen(byTicker[t]).open);
    const have = openNames.filter((t) => S.m[t].has[g]).length;
    const share = openNames.length ? have / openNames.length : 0;
    if (share < CFG.completeness && nowSec < hourT + 40 * 60) return { ran: false, reason: `only ${have}/${openNames.length} open markets have the ${isoFromSec(hourT)} bar; retrying next cycle` };
    if (have < openNames.length) dataEvent('DATA_NO_NEW_BAR', { missing: openNames.length - have, markets: openNames.length, hour: isoFromSec(hourT) });
    // GitHub delivers runs irregularly: say so in the ledger, then catch up what can be caught up.
    const missed = state.last_decided_hour ? Math.round((hourT - state.last_decided_hour) / 3600) - 1 : 0;
    if (missed > 0) { dataEvent('DATA_HOURS_MISSED', { hours: missed, last_decided: isoFromSec(state.last_decided_hour), now_deciding: isoFromSec(hourT) }); state.missed_hours_total = (state.missed_hours_total || 0) + missed; }
    S.printWindow = state.last_decided_hour ? Math.min(24 * 3600, Math.max(3600, hourT - state.last_decided_hour)) : 3600; // funding prints since the last decision
    const o = [];
    const dailyHour = REG.hypotheses.find((h) => h.id === 'XA-H3').params.decision_hour_utc;
    const dayStart = Math.floor(hourT / 86400) * 86400; const dailyT = dayStart + dailyHour * 3600;
    if (state.last_decided_hour && state.last_decided_hour < dailyT && dailyT < hourT) {
      const gd = Math.round((dailyT - S.t0) / 3600);
      if (gd >= 0 && gd < S.G) o.push(...decideHourly(state, S, gd, REG.hypotheses, ['XA-H3']).map((x) => ({ ...x, inputs: { ...x.inputs, decided_late_by_hours: Math.round((hourT - dailyT) / 3600) } })));
    }
    o.push(...decideHourly(state, S, g, REG.hypotheses));
    orders.push(...o);
    state.last_decided_hour = hourT;
    // derived fields for the site: 24h change and a 48h sparkline of usable mids
    const derived = {};
    for (const t of S.names) {
      const mk = S.m[t]; const mid = mk.mid; let last = null; let lastG = -1;
      for (let j = g; j >= Math.max(0, g - 6); j -= 1) if (!Number.isNaN(mid[j])) { last = mid[j]; lastG = j; break; }
      let prev = null; if (lastG >= 0) for (let j = lastG - 24; j >= Math.max(0, lastG - 30); j -= 1) if (!Number.isNaN(mid[j])) { prev = mid[j]; break; }
      const spark = []; for (let j = Math.max(0, g - 47); j <= g; j += 2) spark.push(Number.isNaN(mid[j]) ? null : round(mid[j], 4));
      const lf = mk.ft.length ? { t: mk.ft[mk.ft.length - 1], rate: mk.fr[mk.fr.length - 1] } : null;
      derived[t] = { chg24h: last && prev ? round(last / prev - 1, 5) : null, spark, last_funding: lf, bars: ds.bars[t].length };
    }
    state.cache.derived = derived;
    // chart fallback files for the most active markets of each asset class and every pair leg
    const head = new Set(REG.hypotheses.find((h) => h.id === 'XA-H5').params.pairs.flat());
    const byClass = {};
    for (const m of eligible) (byClass[m.asset_class] ||= []).push(m);
    for (const arr of Object.values(byClass)) arr.sort((x, y) => (num(y.volume_24h_notional_value_dollars) || 0) - (num(x.volume_24h_notional_value_dollars) || 0)).slice(0, 4).forEach((m) => head.add(m.ticker));
    for (const p of Object.values(state.sleeves)) for (const t of Object.keys(p.positions)) head.add(t);
    for (const t of head) {
      const b = adj.ds.bars[t]; if (!b || !b.length) continue;
      await wr(path.join(LIVE, 'charts', `${t}.json`), {
        ticker: t, generated_at: nowIso, interval_minutes: 60, source: `${DEMO_BASE}/margin/markets/${t}/candlesticks`,
        columns: ['end_period_ts', 'bid_close', 'ask_close', 'last_close'], bars: b.slice(-240).map((x) => [x[0], x[3], x[4], x[5]]),
        funding_columns: ['funding_time_s', 'funding_rate'], funding: (adj.ds.funding[t] || []).slice(-60).map((x) => [x[0], x[1]]),
      });
    }
    state.cache.chart_tickers = Array.from(head).sort();
    // official events for chart annotations
    try {
      const corp = await corporateActions(c);
      state.cache.corp = corp.filter((x) => byTicker[x.market_ticker]).slice(0, 200).map((x) => ({
        ticker: x.market_ticker, ts: x.execution_time ? Math.floor(Date.parse(x.execution_time) / 1000) : null, type: x.type, status: x.status,
        ex_date: x.cash?.ex_date || x.split?.ex_date || null, detail: x.cash ? `cash ${x.cash.cash_per_contract} per contract` : x.split ? `split ${x.split.ratio_new}:${x.split.ratio_old}` : null,
        source_url: `${DEMO_BASE}/margin/corporate_actions?ticker=${x.market_ticker}`,
      }));
    } catch (e) { errors.push({ step: 'corporate_actions', message: String(e.message).slice(0, 160) }); }
    if (state.cache.closures_day !== today) {
      try {
        const sc = await schedules(c, Array.from(head));
        const out = [];
        for (const [t, v] of Object.entries(sc)) for (const hday of v?.kalshi_trading_holidays || []) {
          const from = Math.floor(Date.parse(hday.from) / 1000); const until = Math.floor(Date.parse(hday.until) / 1000);
          if (until >= nowSec - 30 * 86400 && from <= nowSec + 30 * 86400) out.push({ ticker: t, ts: from, until, type: 'scheduled_closure', detail: hday.reason, source_url: `${DEMO_BASE}/margin/markets/schedules?tickers=${t}` });
        }
        state.cache.closures = out; state.cache.closures_day = today;
      } catch (e) { errors.push({ step: 'schedules', message: String(e.message).slice(0, 160) }); }
    }
    return { ran: true, hour: isoFromSec(hourT), markets: S.names.length, open_markets: openNames.length, with_bar: have, orders: o.length, redenominations: adj.events.length };
  }) || { ran: false, reason: 'hourly step failed (see errors)' };
}

// 4) every cycle: basis rule + deferred exits ---------------------------------
orders.push(...decideBasis(state, eligible, nowSec, H6.params, CFG.maxSpread));
orders.push(...retryDeferred(state, nowSec));

// 5) paper execution against live books ---------------------------------------
let closed = []; let books = {};
if (orders.length) {
  const tickers = Array.from(new Set(orders.map((o) => o.ticker))).filter((t) => byTicker[t]);
  books = (await step('orderbooks', () => orderbooks(c, tickers))) || {};
  if (Object.keys(books).length || !tickers.length) {
    const r = executePaper(state, orders, books, byTicker, ctx, CFG);
    closed = r.closed;
    // one row per sleeve for signals refused by the position cap (the tickers stay in the inputs)
    const capped = new Map();
    for (const e of r.events) {
      if (e.code !== 'SKIP_MAX_OPEN_POSITIONS') { events.push(e); continue; }
      const g = capped.get(e.hyp) || capped.set(e.hyp, { first: e, tickers: [] }).get(e.hyp);
      g.tickers.push(e.ticker);
    }
    for (const [, g] of capped) {
      const inputs = { open: g.first.inputs.open, limit: g.first.inputs.limit, skipped: g.tickers.length, tickers: g.tickers.slice(0, 40) };
      events.push({ ...g.first, ticker: null, asset_class: null, categories: null, inputs, text: reasonText('SKIP_MAX_OPEN_POSITIONS', inputs), evidence: [] });
    }
  } else dataEvent('DATA_CYCLE_ERROR', { message: 'order books unavailable; no paper order was simulated this cycle' });
}
markToMarket(state, byTicker, CFG.maxSpread);

// 6) authenticated DEMO side (fail-closed) ------------------------------------
const exec = createExecutor({ env: process.env, control });
if (state.exec.orders_day !== today) { state.exec.orders_day = today; state.exec.orders_today = 0; }
let account = { available: false, code: exec.mode.code };
const execEvent = (code, inputs, e) => events.push({ ts: nowIso, cycle: state.cycle, category: 'EXEC', code, hyp: e?.hyp ?? null, ticker: e?.ticker ?? null, asset_class: e?.asset_class ?? null, categories: e?.categories ?? null, side: e?.side ?? null, qty: null, price: null, touch: null, slip_bps: null, notional: null, fee: null, trade_id: e?.trade_id ?? null, pnl: null, text: reasonText(code, inputs), inputs, evidence: ['https://docs.kalshi.com/margin', 'https://docs.kalshi.com/getting_started/api_keys'] });
if (exec.mode.mode === 'off' || exec.mode.mode === 'read') {
  if (state.exec.notice_day !== `${today}:${exec.mode.code}`) { execEvent(exec.mode.code, {}); state.exec.notice_day = `${today}:${exec.mode.code}`; }
}
if (exec.mode.mode !== 'off') {
  account = (await step('account', () => exec.account())) || { available: false, code: 'EXEC_ACCOUNT_READ_FAILED' };
  if (state.exec.funding_check_day !== today) { account.funding_history_sample = await step('funding_history', () => exec.fundingHistory()); state.exec.funding_check_day = today; }
  if (exec.mode.mode === 'trade') {
    if (account.margin_enabled !== true) execEvent('EXEC_BLOCKED_MARGIN_NOT_ENABLED', {});
    else {
      const nb = Object.fromEntries(Object.entries(books).map(([t, b]) => [t, normalizeBook(b)]));
      const plan = planMirrorOrders({ events, marketsByTicker: byTicker, books: nb, accountPositions: account.positions || [], ordersToday: state.exec.orders_today, limits: EXEC_LIMITS });
      for (const s of plan.skipped) execEvent('EXEC_LIMIT_REACHED', { limit: s.limit, paper_trade_id: s.trade_id });
      for (const p of plan.plan) {
        const src = events.find((e) => e.trade_id === p.trade_id) || {};
        const r = await exec.placeOrder(p.order);
        state.exec.orders_today += 1;
        if (r.accepted) execEvent('EXEC_ORDER_SENT', { side: p.order.side, count: p.order.count, price: p.order.price, fill_count: r.fill_count, remaining_count: r.remaining_count, average_fill_price: r.average_fill_price, average_fee_paid: r.average_fee_paid, client_order_id: r.client_order_id, paper_trade_id: p.trade_id, reduce_only: !!p.order.reduce_only }, src);
        else execEvent('EXEC_ORDER_REJECTED', { status: r.status, code: r.code, message: r.message, client_order_id: r.client_order_id, paper_trade_id: p.trade_id }, src);
      }
      if (plan.plan.length) account = (await step('account_after', () => exec.account())) || account;
    }
  }
}

// 7) publish -------------------------------------------------------------------
const sum = summarize(state, byTicker, siteCategories);
const openNow = eligible.filter((m) => isMarketOpen(m).open).length;
const snapshot = eligible.map((m) => {
  const bid = num(m.bid); const ask = num(m.ask); const ref = num(m.reference_price?.price); const ok = usableQuote(bid, ask, 0.05);
  const mid = ok ? (bid + ask) / 2 : null; const d = state.cache.derived[m.ticker] || {};
  return {
    t: m.ticker, title: m.title, ac: m.asset_class, cats: siteCategories(m), u: m.underlying_ticker || null,
    bid, ask, mid: mid === null ? null : round(mid, 6), last: num(m.price), ref, mark: num(m.settlement_mark_price?.price),
    spread_bps: ok ? round((ask - bid) / mid * 1e4, 2) : null, premium_bps: ok && ref > 0 ? round((mid / ref - 1) * 1e4, 2) : null,
    vol24h: num(m.volume_24h_notional_value_dollars), oi: num(m.open_interest_notional_value_dollars),
    taker_long_24h: num(m.taker_long_volume_24h), taker_short_24h: num(m.taker_short_volume_24h),
    open: isMarketOpen(m).open, next_close_ts: m.schedule?.next_close_ts ?? null, next_open_ts: m.schedule?.next_open_ts ?? null, always_open: m.schedule === null || m.schedule === undefined,
    lev: m.leverage_estimate ?? null, cs: m.contract_size, um: m.underlying_multiplier, tick: m.tick_size, minq: m.minimum_quantity, frac: !!m.fractional_trading_enabled,
    funding_cap: m.funding_cap ?? null, chg24h: d.chg24h ?? null, spark: d.spark ?? null, last_funding: d.last_funding ?? null,
  };
});
await wr(path.join(LIVE, 'snapshot.json'), { session: 'b1bf3569', generated_at: nowIso, source: `${DEMO_BASE}/margin/markets?status=active`, category_labels: CATEGORY_LABELS, markets: snapshot });
await wr(path.join(LIVE, 'positions.json'), { session: 'b1bf3569', generated_at: nowIso, simulated: true, positions: sum.positions });

const tradesFile = await rd(path.join(LIVE, 'trades.json'), { trades: [] });
const trades = tradesFile.trades.concat(closed).slice(-1500);
await wr(path.join(LIVE, 'trades.json'), { session: 'b1bf3569', generated_at: nowIso, simulated: true, note: 'PAPER trades: simulated fills against the public DEMO order book. Not exchange fills.', total_closed: Object.values(state.sleeves).reduce((s, x) => s + x.closed, 0), trades });

const decFile = await rd(path.join(LIVE, 'decisions.json'), { events: [] });
// sentences are regenerated from code + inputs so wording fixes apply to old rows too (the .jsonl ledger keeps the original)
await wr(path.join(LIVE, 'decisions.json'), { session: 'b1bf3569', generated_at: nowIso, categories: CATEGORIES, events: decFile.events.concat(events).slice(-800).map((e) => ({ ...e, text: reasonText(e.code, e.inputs) })) });
if (events.length) await appendFile(path.join(LIVE, 'ledger', `${today}.jsonl`), events.map((e) => JSON.stringify(e)).join('\n') + '\n');

const eqFile = await rd(path.join(LIVE, 'equity.json'), { columns: ['ts', ...HYP_IDS, 'total'], rows: [] });
const eqRow = [nowSec, ...HYP_IDS.map((id) => sum.sleeves[id]?.equity ?? 0)]; eqRow.push(round(eqRow.slice(1).reduce((s, x) => s + x, 0), 4));
let rows = eqFile.rows.concat([eqRow]);
if (rows.length > 4000) rows = rows.filter((r, i) => i >= rows.length - 2000 || i % 2 === 0);
await wr(path.join(LIVE, 'equity.json'), { session: 'b1bf3569', generated_at: nowIso, simulated: true, unit: 'USD paper P&L since the bot started (100 USD per leg)', columns: ['ts', ...HYP_IDS, 'total'], rows });

const fm = REG.forward_test;
const forward = {};
for (const h of REG.hypotheses) {
  const s = sum.sleeves[h.id]; const days = s.first_trade_ts ? round((nowSec - s.first_trade_ts) / 86400, 2) : 0;
  const mine = trades.filter((t) => t.hyp === h.id);
  const byClass = {}; for (const t of mine) { const r = (byClass[t.asset_class] ||= { closed: 0, net: 0 }); r.closed += 1; r.net = round(r.net + t.net, 4); }
  forward[h.id] = { name: h.name, ...s, forward_days: days, enough_for_any_claim: s.closed_trades >= 30 && days >= 20, by_asset_class: byClass, status: s.closed_trades >= 30 && days >= 20 ? 'EVALUABLE' : 'COLLECTING (too few forward trades/days for any claim)' };
}
await wr(path.join(LIVE, 'forward.json'), { session: 'b1bf3569', generated_at: nowIso, simulated: true, minimum_before_any_claim: fm.minimum_before_any_claim, started_at: state.created_at, hypotheses: forward });

await wr(path.join(LIVE, 'events.json'), {
  session: 'b1bf3569', generated_at: nowIso,
  note: 'Chart annotations from official Kalshi DEMO endpoints. Every row links to the endpoint it came from.',
  corporate_actions: state.cache.corp || [], scheduled_closures: state.cache.closures || [], chart_tickers: state.cache.chart_tickers || [],
});

await wr(path.join(LIVE, 'account.json'), {
  session: 'b1bf3569', generated_at: nowIso, environment: 'Kalshi DEMO (mock funds)', host: DEMO_BASE,
  executor: { ...exec.mode, counters: exec.counters, limits: EXEC_LIMITS, client_order_prefix: 'b1bf-', orders_today: state.exec.orders_today },
  account,
  how_to_enable: [
    'Create a NEW demo API key at https://demo.kalshi.co (Profile → API Keys). Do not reuse a key that was pasted into a chat.',
    'GitHub → repository → Settings → Secrets and variables → Actions → Secrets: add KALSHI_DEMO_KEY_ID and KALSHI_DEMO_PRIVATE_KEY.',
    'Same page → Variables: add KALSHI_DEMO_KEY_ROTATED = 1 (signed read-only reconciliation starts on the next cycle).',
    'To let the bot send small DEMO orders as well: add variable KALSHI_DEMO_EXECUTION = 1 and set "demo_execution": true in data/session-b1bf3569/control.json.',
  ],
});

const totals = { equity: round(Object.values(sum.sleeves).reduce((s, x) => s + x.equity, 0), 4), open_positions: sum.positions.length, closed_trades: Object.values(sum.sleeves).reduce((s, x) => s + x.closed_trades, 0), day_pnl: round(Object.values(sum.sleeves).reduce((s, x) => s + x.day_pnl, 0), 4) };
const cats = {}; for (const e of events) cats[e.category] = (cats[e.category] || 0) + 1;
const prevStatus = await rd(path.join(LIVE, 'status.json'), {});
await wr(path.join(LIVE, 'status.json'), {
  session: 'b1bf3569', generated_at: nowIso, enabled: true, cycle: state.cycle, started_at: state.created_at, runner,
  schedule: { mode: control.continuous ? 'continuous (one runner held, self-dispatching)' : 'event-driven (short runs whenever GitHub fires a trigger)', cadence_seconds: control.continuous ? control.cadence_seconds : null, min_interval_seconds: control.min_interval_seconds, stale_after_seconds: control.continuous ? 2400 : 7200, missed_hours_total: state.missed_hours_total || 0, seconds_since_previous_cycle: state.last_cycle_ts ? nowSec - state.last_cycle_ts : null },
  registry: { frozen_core_sha256: regCoreSha, frozen_at: REG.frozen_at, amendments: REG.amendments.map((a) => a.id) },
  exchange: exch || null,
  universe: { listed_active: listed.length, eligible: eligible.length, open_now: openNow, by_asset_class: eligible.reduce((a, m) => { a[m.asset_class] = (a[m.asset_class] || 0) + 1; return a; }, {}) },
  hourly, last_decided_hour: state.last_decided_hour ? isoFromSec(state.last_decided_hour) : null, funding_booked_through: state.last_funding_ts ? isoFromSec(state.last_funding_ts) : null,
  this_cycle: { orders_considered: orders.length, events: events.length, by_category: cats, closed_trades: closed.length },
  paper: { simulated: true, fee_rate_assumed: CFG.fee, notional_per_leg_usd: CFG.notional, max_open_per_sleeve: CFG.maxOpen, daily_loss_stop_usd: CFG.dailyLossStop, entry_max_slip: CFG.entrySlip, exit_max_slip: CFG.exitSlip },
  totals, sleeves: sum.sleeves,
  executor: { mode: exec.mode.mode, code: exec.mode.code, key_id_present: exec.mode.key_id_present, private_key_present: exec.mode.private_key_present, rotated_flag: exec.mode.rotated_flag, execution_var: exec.mode.execution_var, execution_control: exec.mode.execution_control },
  requests: c.stats, durations_ms: { ...dur, total: Date.now() - t0 }, errors,
  cycles_with_errors: (prevStatus.cycles_with_errors || 0) + (errors.length ? 1 : 0),
});
state.last_cycle_ts = nowSec;
const { cache, ...slim } = state;
if (JSON.stringify(cache) !== cacheBefore || !(await rd(path.join(LIVE, 'cache.json'), null))) await wr(path.join(LIVE, 'cache.json'), cache);
await wr(path.join(LIVE, 'state.json'), slim);
console.log(JSON.stringify({ cycle: state.cycle, hourly, orders: orders.length, events: events.length, by_category: cats, closed: closed.length, open: sum.positions.length, equity: totals.equity, executor: exec.mode.mode, requests: c.stats.requests, http429: c.stats.http429, errors: errors.length, ms: Date.now() - t0 }));

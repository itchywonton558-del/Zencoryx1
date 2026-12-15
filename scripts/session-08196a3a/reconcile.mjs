#!/usr/bin/env node
/**
 * Zencoryx1 — session 08196a3a: demo-account ledger reconciliation & KXBTCY fee-model audit.
 *
 * OFFLINE ONLY. Reads committed JSON files and the repo's own fee/backtest functions; makes no
 * network call, uses no key/signature, and prints/writes no credential material.
 *
 * Inputs (all committed):
 *   data/session-08196a3a/snapshot.json     — sanitized demo-account payload captured 2026-12-15T07:36:05.957Z
 *                                             (post-maker-fill state: 3 positions / 5 fills / 4 orders)
 *   data/session-08196a3a/live-probes.json  — timestamped read-only probe log (evidence, not recomputed)
 *   data/session-08196a3a/inputs/{portfolio,alerts,meta,markets,orderbooks,resolutions,ticks}.json
 *                                           — FROZEN copies of the 2026-12-15T07:34:27Z collector snapshot
 *                                             (extracted from commit 35b21ef; sha256 recorded in inputs/manifest.json).
 *                                             The live files on `main` keep advancing every few minutes, so the
 *                                             reconciliation must read these frozen inputs to stay reproducible.
 *
 * Output: data/session-08196a3a/reconciliation.json
 *
 * Usage: node scripts/session-08196a3a/reconcile.mjs
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { kalshiFee, SERIES_FEE_OVERRIDES } from '../kalshi/lib.mjs';
import {
  calcKalshiFee,
  NON_STANDARD_SERIES_FEES,
  FEE_SCHEDULE_WEB_URL,
  FEE_SCHEDULE_PDF_URL,
  FEE_SCHEDULE_VERSION,
} from '../../research/hypothesis-lab/fees.mjs';
import { runFullAnalysis, FILL_MODELS, isTwoSided, simulateTrade, sideQuote } from '../../research/hypothesis-lab/backtest.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..', '..');

const readJson = (rel) => JSON.parse(fs.readFileSync(path.join(ROOT, rel), 'utf8'));
const round = (v, d = 6) => Math.round(v * 10 ** d) / 10 ** d;

/** Round UP to $0.0001 (centicent) minus float-overshoot epsilon — matches docs fee_rounding. */
export function ceilCenticent(x) {
  if (!(x > 0)) return 0;
  return Math.ceil(x * 10000 - 1e-12) / 10000;
}
/** Round UP to $0.01 (cent) minus epsilon. */
export function ceilCent(x) {
  if (!(x > 0)) return 0;
  return Math.ceil(x * 100 - 1e-12) / 100;
}

/** Official standard formula: taker = round_up(M * 0.07 * C * P * (1-P)), maker 0.0175. */
export function standardFee({ price, contracts, role = 'taker', multiplier = 1, rounding = 'centicent' }) {
  const p = Number(price);
  const c = Number(contracts);
  if (!(p > 0 && p < 1) || !(c > 0)) return 0;
  const rate = role === 'maker' ? 0.0175 : 0.07;
  const raw = multiplier * rate * c * p * (1 - p);
  return rounding === 'cent' ? ceilCent(raw) : ceilCenticent(raw);
}

const OUTCOME_PRICE = (row) =>
  row.outcome_side === 'no' ? Number(row.no_price_dollars) : Number(row.yes_price_dollars);

/**
 * Classify one observed fill's fee against candidate rules:
 *   - the repo's "verified" table (KXBTCY listed 0/0)
 *   - the default standard schedule with M=1 (10¢ per... no: 0.07*C*P*(1-P)) at centicent or cent rounding
 *   - maker at M=1 (0.0175 coefficient) for completeness
 */
export function classifyFill(fill) {
  const contracts = Number(fill.count_fp);
  const price = OUTCOME_PRICE(fill);
  const observed = Number(fill.fee_cost);
  const libScheduled = kalshiFee(price, contracts, {
    mode: fill.is_taker ? 'taker' : 'maker',
    seriesTicker: fill.ticker,
    roundTo: 'centicent',
    overrideMode: 'verified',
  });
  const labScheduled = calcKalshiFee({
    price,
    contracts,
    role: fill.is_taker ? 'taker' : 'maker',
    ticker: fill.ticker,
    rounding: 'centicent',
  }).fee;
  const takerM1CC = standardFee({ price, contracts, role: 'taker', multiplier: 1, rounding: 'centicent' });
  const takerM1Cent = standardFee({ price, contracts, role: 'taker', multiplier: 1, rounding: 'cent' });
  const makerM1CC = standardFee({ price, contracts, role: 'maker', multiplier: 1, rounding: 'centicent' });
  let classification = 'unmatched';
  if (observed === 0 && !fill.is_taker) classification = 'zero_fee_maker';
  else if (observed === 0) classification = 'zero_fee_taker';
  else if (Math.abs(observed - takerM1CC) < 1e-9) classification = 'default_taker_M1_centicent';
  else if (Math.abs(observed - takerM1Cent) < 1e-9) classification = 'default_taker_M1_cent';
  else if (Math.abs(observed - makerM1CC) < 1e-9) classification = 'maker_M1_centicent';
  return {
    fillId: fill.fill_id,
    orderId: fill.order_id,
    tradeId: fill.trade_id,
    createdAt: fill.created_time,
    ticker: fill.ticker,
    action: fill.action,
    outcomeSide: fill.outcome_side,
    contracts,
    price,
    isTaker: Boolean(fill.is_taker),
    observedFee: observed,
    standardTakerM1Raw: round(0.07 * contracts * price * (1 - price), 8),
    repoLibScheduledFee: round(libScheduled),
    repoLabScheduledFee: round(labScheduled),
    defaultTakerM1Centicent: round(takerM1CC),
    defaultTakerM1Cent: round(takerM1Cent),
    makerM1Centicent: round(makerM1CC),
    classification,
  };
}

export function reconcile({ snapshotDoc, ledger0714, paper, alertsDoc, meta, ticksDoc, frozen, probes }) {
  const p = snapshotDoc.payload;
  const fills = p.fills.fills;
  const orders = p.orders.orders;
  const positions = p.positions.market_positions;
  const eventPositions = p.positions.event_positions;
  const balance = p.balance;

  const fillRows = fills.map(classifyFill).sort((a, b) => String(a.createdAt).localeCompare(String(b.createdAt)));
  const observedTotal = round(fillRows.reduce((a, r) => a + r.observedFee, 0));
  const defaultTakerTotal = round(
    fillRows.reduce((a, r) => a + (r.isTaker ? r.defaultTakerM1Centicent : 0), 0),
  );

  // --- cash / value arithmetic -------------------------------------------------
  const costBasis = eventPositions.reduce((a, e) => a + Number(e.total_cost_dollars), 0);
  const eventFees = eventPositions.reduce((a, e) => a + Number(e.fees_paid_dollars), 0);

  // Position quantity must equal the sum of fills per ticker.
  const qtyByTicker = {};
  for (const f of fills) qtyByTicker[f.ticker] = round((qtyByTicker[f.ticker] || 0) + Number(f.count_fp), 4);
  const positionQty = Object.fromEntries(positions.map((m) => [m.ticker, Number(m.position_fp)]));
  const qtyMatches = Object.keys(qtyByTicker).every((t) => Math.abs((positionQty[t] ?? 0) - qtyByTicker[t]) < 1e-9);

  // Maker fill cash outflow = sum of maker fills' count*price. Balance delta between the
  // pre-maker ledger (data/demo-account/snapshot.json, 07:14:47Z -> 2568.6326) and this
  // capture (2567.3326) must equal that outflow if the maker fills carried no fee.
  const makerFills = fills.filter((f) => !f.is_taker);
  const makerOutflow = round(makerFills.reduce((a, f) => a + Number(f.count_fp) * OUTCOME_PRICE(f), 0));
  const ledgerBalance = ledger0714.balance || ledger0714;
  const balanceBefore = Number(ledgerBalance.balance_dollars);
  const balanceNow = Number(balance.balance_dollars);
  const balanceDelta = round(balanceBefore - balanceNow);
  const cashExplainedByMakerFillsNoFees = Math.abs(balanceDelta - makerOutflow) < 1e-9;
  const makerOrders = orders.filter((o) => makerFills.some((f) => f.order_id === o.order_id));
  const makerOrderFillCost = round(makerOrders.reduce((a, o) => a + Number(o.maker_fill_cost_dollars), 0));
  const makerOrderFees = round(
    makerOrders.reduce((a, o) => a + Number(o.maker_fees_dollars) + Number(o.taker_fees_dollars), 0),
  );

  // Full cash ledger: derive the opening balance, then replay every fill in time order.
  // Opening = pre-maker balance + taker fill cost + taker fee (all trades in the account are buys).
  const takerFillCost = round(
    fills.filter((f) => f.is_taker).reduce((a, f) => a + Number(f.count_fp) * OUTCOME_PRICE(f), 0),
  );
  const takerFees = round(fills.filter((f) => f.is_taker).reduce((a, f) => a + Number(f.fee_cost), 0));
  const derivedOpening = round(balanceBefore + takerFillCost + takerFees);
  let running = derivedOpening;
  const cashLedger = [
    { seq: 0, iso: null, event: 'derived opening balance (no deposits/withdrawals observed; all 5 fills are buys)', amount: -derivedOpening, balanceAfter: running },
  ];
  const fillsAsc = [...fills].sort((a, b) => String(a.created_time).localeCompare(String(b.created_time)));
  fillsAsc.forEach((f, i) => {
    const cost = round(Number(f.count_fp) * OUTCOME_PRICE(f) + Number(f.fee_cost));
    running = round(running - cost);
    cashLedger.push({
      seq: i + 1,
      iso: f.created_time,
      event: `${f.is_taker ? 'taker' : 'maker'} buy ${f.count_fp} @ ${OUTCOME_PRICE(f)} on ${f.ticker}`,
      amount: -cost,
      fee: Number(f.fee_cost),
      balanceAfter: running,
    });
  });
  const cashLedgerEndsAtBalance = Math.abs(running - balanceNow) < 1e-9;
  const shard0 = (balance.balance_breakdown || []).find((b) => Number(b.exchange_index) === 0);
  const shard2 = (balance.balance_breakdown || []).find((b) => Number(b.exchange_index) === 2);
  const openingShard0 = shard0 ? round(Number(shard0.balance) + takerFillCost + takerFees + makerOutflow) : null;

  // --- demo vs paper reconciliation --------------------------------------------
  const paperOpen = paper.openPositions || [];
  const paperClosed = paper.closedTrades || [];
  const demoTickers = [...new Set(positions.map((m) => m.ticker))].sort();
  const paperTickers = new Set([...paperOpen, ...paperClosed].map((t) => t.ticker));
  const tickerMatches = demoTickers.filter((t) => paperTickers.has(t));
  const demoEvents = [...new Set(demoTickers.map((t) => t.split('-').slice(0, 2).join('-')))];
  const eventOverlap = demoEvents
    .map((ev) => ({
      event: ev,
      demoTickers: demoTickers.filter((t) => t.startsWith(ev)),
      paperOpenTickers: paperOpen.filter((t) => t.ticker.startsWith(ev)).map((t) => t.ticker),
      paperClosedTickers: paperClosed.filter((t) => t.ticker.startsWith(ev)).map((t) => t.ticker),
    }))
    .filter((e) => e.paperOpenTickers.length || e.paperClosedTickers.length);

  const paperOnKXBTCY = paperOpen
    .filter((t) => t.ticker.startsWith('KXBTCY'))
    .map((t) => ({
      ticker: t.ticker,
      strategy: t.strategy,
      side: t.side,
      contracts: t.contracts,
      entryPrice: t.entryPrice,
      cost: t.cost,
      openedIso: t.openedIso,
      basis: t.basis,
      from: t.from,
      to: t.to,
      delta: t.delta,
      modelEdge: t.modelEdge,
      modelRoi: t.modelRoi,
      markSide: t.markSide,
      unrealized: t.unrealized,
    }));

  const orderOrigins = orders.map((o) => ({
    clientOrderId: o.client_order_id,
    ticker: o.ticker,
    action: o.action,
    status: o.status,
    stpType: o.self_trade_prevention_type,
    createdAt: o.created_time,
    fillCount: Number(o.fill_count_fp),
    initialCount: Number(o.initial_count_fp),
    makerFeesDollars: Number(o.maker_fees_dollars),
    takerFeesDollars: Number(o.taker_fees_dollars),
    origin: String(o.client_order_id).startsWith('v0-7e3a-maker-')
      ? 'scripts/v0/maker-test.mjs (PR #84 head branch session-v0-7e3a/account-ledger; not merged to main at capture time)'
      : 'unverified — prefix not present in repo code on main; first exposed publicly via open routes (session 7a26779a F-7A-03)',
  }));

  // --- mark cross-check against the public demo market read of 07:38Z --------
  const marks = {
    'KXBTCY-27JAN0100-B42500': { last: 0.22, prev: 0.19, bid: 0.22, ask: 0.23, oi: 25314746.17, volume: 93863911.37 },
    'KXBTCY-27JAN0100-B37500': { last: 0.16, prev: 0.07, bid: 0.16, ask: 0.17, oi: 7182109.24, volume: 57274454.93 },
    'KXBTCY-27JAN0100-B32500': { last: 0.12, prev: 0.02, bid: 0.10, ask: 0.12, oi: 6389165.52, volume: 40462754.23 },
    'KXBTCY-27JAN0100-B97500': { last: 0.01, prev: 0.01, bid: 0.0, ask: 0.01, oi: 8609402.18, volume: 75253648.24 },
  };
  const markedValue = round(positions.reduce((a, m) => a + Number(m.position_fp) * marks[m.ticker].last, 0));
  const reportedPortfolioValue = Number(balance.portfolio_value_dollars);

  // --- alert-feed concentration on the fee-flagged series ---------------------
  const alerts = Array.isArray(alertsDoc) ? alertsDoc : alertsDoc.alerts || [];
  const highRoi = alerts.filter((a) => Boolean(a.model && a.model.highRoi));
  const kbAlerts = alerts.filter((a) => String(a.ticker).startsWith('KXBTCY'));
  const kbTickers = [...new Set(kbAlerts.map((a) => a.ticker))];
  const kbBasis = {};
  for (const a of kbAlerts) kbBasis[a.basis] = (kbBasis[a.basis] || 0) + 1;
  const kbHighRoi = kbAlerts.filter((a) => a.model && a.model.highRoi).length;
  const kbSorted = kbAlerts.slice().sort((a, b) => a.ts - b.ts);
  const kbFirst = kbSorted[0] || null;
  const kbLast = kbSorted[kbSorted.length - 1] || null;
  const hypotheticalTakerCostPer10 = round(
    kbAlerts.reduce(
      (acc, a) => acc + standardFee({ price: Number(a.to), contracts: 10, role: 'taker', multiplier: 1, rounding: 'centicent' }),
      0,
    ),
  );

  // --- hypothetical fee on the one paper position sitting on a KXBTCY ticker --
  const paperKb = paperOnKXBTCY[0] || null;
  const paperPositionFeeGap = paperKb
    ? {
        ticker: paperKb.ticker,
        strategy: paperKb.strategy,
        contracts: paperKb.contracts,
        entryPrice: paperKb.entryPrice,
        cost: paperKb.cost,
        hypotheticalTakerM1Centicent: round(
          standardFee({ price: paperKb.entryPrice, contracts: paperKb.contracts, role: 'taker', multiplier: 1, rounding: 'centicent' }),
        ),
        hypotheticalTakerM1Cent: round(
          standardFee({ price: paperKb.entryPrice, contracts: paperKb.contracts, role: 'taker', multiplier: 1, rounding: 'cent' }),
        ),
        note:
          'The paper ledger deliberately excludes fees (backtest uses trade-level fee estimates only; see portfolio.note). If this simulated 10-contract entry at $0.02 were a demo taker fill, the demo-observed M=1 rule would charge the amount shown. The demo account itself never held B97500.',
      }
    : null;

  // --- hypothesis-lab backtest sensitivity to the fee contradiction -----------
  const datasets = {
    ticksObj: ticksDoc,
    marketsArr: frozen.markets,
    alertsObj: alertsDoc,
    orderbooksObj: frozen.orderbooks,
    resolutionsObj: frozen.resolutions,
    portfolioObj: paper,
  };
  const base = runFullAnalysis(datasets);
  const savedFee = NON_STANDARD_SERIES_FEES.KXBTCY;
  let alt;
  try {
    NON_STANDARD_SERIES_FEES.KXBTCY = { makerM: 0, takerM: 1, note: 'session-08196a3a scenario: demo-observed taker M=1' };
    alt = runFullAnalysis(datasets);
  } finally {
    NON_STANDARD_SERIES_FEES.KXBTCY = savedFee;
  }
  const scenarioRows = [];
  for (const s of base.strategies) {
    for (const fm of FILL_MODELS) {
      const a = base.matrix[s.id][fm.id].full;
      const b = alt.matrix[s.id][fm.id].full;
      scenarioRows.push({
        strategy: s.id,
        fillModel: fm.id,
        trades: a.trades,
        baseFees: a.fees,
        baseNetPnl: a.netPnl,
        altFees: b.fees,
        altNetPnl: b.netPnl,
        deltaNetPnl: round(b.netPnl - a.netPnl, 4),
      });
    }
  }
  // Count KXBTCY trades that actually landed in the baseline equity series (per strategy × model).
  const kbtcyTradesBySeries = {};
  for (const [k, series] of Object.entries(base.equitySeries || {})) {
    kbtcyTradesBySeries[k] = series.filter((t) => String(t.ticker).startsWith('KXBTCY')).length;
  }
  // Split by whether the fill model charges fees at all. naive_signal_close has fees:false,
  // so switching the KXBTCY fee table cannot move it by construction.
  const feeChargingKbTrades = Object.entries(kbtcyTradesBySeries)
    .filter(([k, n]) => n > 0 && !k.endsWith('|naive_signal_close'))
    .reduce((a, [, n]) => a + n, 0);
  const naiveKbTrades = Object.entries(kbtcyTradesBySeries)
    .filter(([k, n]) => n > 0 && k.endsWith('|naive_signal_close'))
    .reduce((a, [, n]) => a + n, 0);
  // Why no KXBTCY trades: count |Δ|>=0.10 swings in tick data whose next bar is two-sided
  // (the fill models need a two-sided next bar to enter).
  const kbSwings = {};
  for (const [ticker, raw] of Object.entries(ticksDoc.ticks || {})) {
    if (!ticker.startsWith('KXBTCY')) continue;
    const pts = [...raw].sort((x, y) => x[0] - y[0]);
    let swings = 0;
    let nextTwoSided = 0;
    for (let i = 1; i < pts.length; i++) {
      const prevLast = Number(pts[i - 1][1]);
      const curLast = Number(pts[i][1]);
      if (prevLast > 0 && curLast > 0 && prevLast < 1 && curLast < 1) {
        const d = Math.abs(Math.round((curLast - prevLast) * 10000) / 10000);
        if (d >= 0.1 - 1e-9) {
          swings += 1;
          if (pts[i + 1] && isTwoSided(pts[i + 1])) nextTwoSided += 1;
        }
      }
    }
    kbSwings[ticker] = { points: pts.length, swingsGe10c: swings, nextBarTwoSidedAfterSwing: nextTwoSided };
  }

  // Direct simulation of every KXBTCY |Δ|>=0.10 swing (re-implements collectSignals only for
  // KXBTCY fade/momentum candidates) so the skip reasons are measured, not asserted in prose.
  const kbSim = {};
  for (const [ticker, raw] of Object.entries(ticksDoc.ticks || {})) {
    if (!ticker.startsWith('KXBTCY')) continue;
    const pts = [...raw].sort((x, y) => x[0] - y[0]);
    const cands = [];
    for (let i = 1; i < pts.length; i++) {
      const prevLast = Number(pts[i - 1][1]);
      const curLast = Number(pts[i][1]);
      if (prevLast > 0 && curLast > 0 && prevLast < 1 && curLast < 1) {
        const d = Math.round((curLast - prevLast) * 10000) / 10000;
        if (Math.abs(d) >= 0.1 - 1e-9) cands.push({ i, delta: d, side: d > 0 ? 'no' : 'yes' });
      }
    }
    if (!cands.length) continue;
    for (const fm of FILL_MODELS) {
      const key = fm.id;
      if (!kbSim[key]) kbSim[key] = { candidates: 0, entered: 0, skips: {} };
      for (const c of cands) {
        kbSim[key].candidates += 1;
        const out = simulateTrade({
          pts,
          signalIdx: c.i,
          side: c.side,
          horizonBars: 3,
          fillModel: fm,
          ticker,
          eventTicker: ticker.split('-').slice(0, 2).join('-'),
          topic: 'crypto',
          delta: c.delta,
          resolution: null,
          holdToResolution: false,
        });
        if (out.skip) kbSim[key].skips[out.skip] = (kbSim[key].skips[out.skip] || 0) + 1;
        else kbSim[key].entered += 1;
      }
    }
  }
  const kbBars = {};
  for (const [ticker, raw] of Object.entries(ticksDoc.ticks || {})) {
    if (!ticker.startsWith('KXBTCY')) continue;
    const pts = [...raw].sort((x, y) => x[0] - y[0]);
    kbBars[ticker] = {
      points: pts.length,
      twoSided: pts.filter((pt) => isTwoSided(pt)).length,
      maxLast: Math.max(...pts.map((pt) => Number(pt[1]) || 0)),
    };
  }

  const latestAlertIso = alerts.length
    ? alerts
        .map((a) => a.iso)
        .sort()
        .slice(-1)[0]
    : null;

  return {
    schema: 'zencoryx-session-08196a3a-reconciliation-v1',
    generatedAt: new Date().toISOString(),
    inputs: {
      snapshotCapturedAt: snapshotDoc.capturedAt,
      snapshotFetchedAt: p.fetchedAt,
      paperGeneratedAt: paper.generatedAt,
      metaGeneratedIso: meta.generatedIso,
      alertsLatestIso: latestAlertIso,
      frozenCollectorSnapshot: {
        generatedAt: meta.generatedAt,
        generatedIso: meta.generatedIso,
        sourceCommit: '35b21ef (data(live): Kalshi demo snapshot 2026-12-15T07:35Z)',
        dir: 'data/session-08196a3a/inputs/',
        manifest: 'data/session-08196a3a/inputs/manifest.json',
        note: 'Frozen copies of the 07:34:27Z collector snapshot so the reconciliation does not drift as main receives newer live data.',
      },
    },
    feeModel: {
      scheduleVersion: FEE_SCHEDULE_VERSION,
      scheduleWeb: FEE_SCHEDULE_WEB_URL,
      schedulePdf: FEE_SCHEDULE_PDF_URL,
      roundingDoc: 'https://docs.kalshi.com/getting_started/fee_rounding',
      listedRuleForSeries:
        'KXBTCY — BTC price range EOY — taker multiplier 0, maker multiplier 0 ("no fees") on kalshi.com/fee-schedule (fetched 2026-12-15) and the July 7 2026 PDF non-standard fees table (KXBTCY 0 / 0).',
      repoLibOverride: SERIES_FEE_OVERRIDES.KXBTCY,
      repoLabOverride: savedFee,
      verdict: 'OBSERVED_DEMO_TAKER_FEE_M1',
      verdictNote:
        'The demo exchange charged $0.067400 on a 5-contract taker buy at $0.26 on KXBTCY-27JAN0100-B42500 = ceil_centicent(0.07 × 5 × 0.26 × 0.74) = ceil_centicent(0.06734). That matches the standard taker formula at M=1, not the listed M=0.',
      possibleExplanations: [
        'Demo environment fee schedule differs from the published production schedule (not verifiable from public docs).',
        'The published KXBTCY "no fees" entry is stale, or the demo applies the standard taker fee regardless of series (not verifiable from public docs).',
      ],
      officialSeriesFeeChanges: {
        source: 'https://docs.kalshi.com/api-reference/exchange/get-series-fee-changes',
        demoApi:
          'https://external-api.demo.kalshi.co/trade-api/v2/series/fee_changes?series_ticker=KXBTCY&show_historical=true',
        demoApiResult: '{"series_fee_change_arr":[]} — no scheduled or historical fee change for KXBTCY in the demo environment',
        demoApiAll:
          'https://external-api.demo.kalshi.co/trade-api/v2/series/fee_changes?show_historical=true — returned test/KXMLB/KXCODINGMODEL etc., no KXBTCY entry',
        prodApi: 'https://external-api.kalshi.com/trade-api/v2/series/fee_changes?show_historical=true',
        prodApiResult:
          'Returned list (fetched 2026-12-15T07:41Z) had no KXBTCY entry in the fetched prefix; the page tool truncates long responses, so absence there is not proof.',
      },
    },
    fills: fillRows,
    feeTotals: {
      observedFeesCharged: observedTotal,
      repoLibScheduledTotal: round(fillRows.reduce((a, r) => a + r.repoLibScheduledFee, 0)),
      repoLabScheduledTotal: round(fillRows.reduce((a, r) => a + r.repoLabScheduledFee, 0)),
      defaultTakerM1TotalIfAllTaker: defaultTakerTotal,
    },
    balance: {
      capturedAt: snapshotDoc.capturedAt,
      balanceDollars: balance.balance_dollars,
      portfolioValueDollars: balance.portfolio_value_dollars,
      updatedTs: balance.updated_ts,
      balanceBreakdown: balance.balance_breakdown,
      balanceBeforeMakerFills: balanceBefore,
      balanceBeforeCapturedAt: ledger0714.capturedAt,
      balanceBeforeSnapshot: 'data/demo-account/snapshot.json (session 7a26779a; scrubbed; 1 position at capture)',
      derivedOpeningBalance: derivedOpening,
      openingShard0,
      shard2BalanceUntouched: shard2 ? Number(shard2.balance) : null,
      cashLedger,
      cashLedgerEndsAtBalance,
      cashNote:
        'Opening $2,570.00 (implied: $2,560.00 on exchange_index 0 + $10.0000 on exchange_index 2, which the canceled KXBTC15M order referenced). Replaying the 5 fills with observed fees lands on $2,567.3326 exactly:',
      deltaSinceBefore: balanceDelta,
      makerOutflow,
      makerOrderFillCost,
      makerOrderFees,
      cashExplainedByMakerFillsNoFees,
      costBasisDollars: round(costBasis),
      feesPaidDollars: round(eventFees),
      positionQtyMatchesFills: qtyMatches,
      qtyByTicker,
      note:
        'portfolio_value_dollars is an account field; the mark cross-check below compares it to quantity × last_price_dollars from the public demo market read at 07:38Z.',
    },
    markCrossCheck: {
      source:
        'https://external-api.demo.kalshi.co/trade-api/v2/markets?tickers=KXBTCY-27JAN0100-B42500,KXBTCY-27JAN0100-B37500,KXBTCY-27JAN0100-B32500,KXBTCY-27JAN0100-B97500 (fetched 2026-12-15T07:38–07:40Z, after the 07:36:05.957Z snapshot)',
      marks,
      sumLastTimesQty: markedValue,
      reportedPortfolioValue,
      matches: Math.abs(markedValue - reportedPortfolioValue) < 1e-9,
      derivedUnrealizedAtLast: round(markedValue - costBasis - eventFees),
      note:
        '5×0.22 + 5×0.16 + 5×0.12 = 2.50 = portfolio_value_dollars. Marked-to-last unrealized = 2.50 − 2.60 cost − 0.0674 fees = −0.1674 (derived here, not an account field).',
    },
    positions: positions.map((m) => {
      const qty = Number(m.position_fp);
      return {
        ticker: m.ticker,
        quantity: qty,
        totalTradedDollars: Number(m.total_traded_dollars),
        feesPaidDollars: Number(m.fees_paid_dollars),
        marketExposureDollars: Number(m.market_exposure_dollars),
        lastUpdatedTs: m.last_updated_ts,
        nettingEnabled: m.netting_enabled,
        lastPricePublic: marks[m.ticker] ? marks[m.ticker].last : null,
        markedValue: marks[m.ticker] ? round(qty * marks[m.ticker].last) : null,
      };
    }),
    eventPositions: eventPositions.map((e) => ({
      eventTicker: e.event_ticker,
      shares: Number(e.total_cost_shares_fp),
      totalCostDollars: Number(e.total_cost_dollars),
      feesPaidDollars: Number(e.fees_paid_dollars),
      eventExposureDollars: Number(e.event_exposure_dollars),
    })),
    reconciliation: {
      demoPositionCount: positions.length,
      demoFillCount: fills.length,
      demoOrderCount: orders.length,
      paperOpenCount: paperOpen.length,
      paperClosedCount: paperClosed.length,
      tickerMatches,
      eventOverlap,
      paperOnKXBTCY,
      orderOrigins,
      paperSummary: {
        equity: paper.summary.equity,
        realizedPnl: paper.summary.realizedPnl,
        unrealizedPnl: paper.summary.unrealizedPnl,
        openPositions: paper.summary.openPositions,
        closedTrades: paper.summary.closedTrades,
      },
      note:
        'The demo account holds 3 KXBTCY strikes (35k–45k band). The paper desk holds none of those three; its only KXBTCY position is the far-OTM 95k–99,999.99 strike at $0.02. Overlap is at the event level only (KXBTCY-27JAN0100).',
    },
    alerts: {
      total: alerts.length,
      highRoi: highRoi.length,
      fetch: 'data/live/alerts.json at meta.generatedIso',
      kbticyTotal: kbAlerts.length,
      kbticyTickers: kbTickers,
      kbticyBasisBreakdown: kbBasis,
      kbticyHighRoi: kbHighRoi,
      shareOfHighRoi: highRoi.length ? round(kbHighRoi / highRoi.length, 4) : null,
      kbticyFirstIso: kbFirst ? kbFirst.iso : null,
      kbticyLastIso: kbLast ? kbLast.iso : null,
      kbticyLastAlert: kbLast
        ? {
            id: kbLast.id,
            ticker: kbLast.ticker,
            iso: kbLast.iso,
            from: kbLast.from,
            to: kbLast.to,
            delta: kbLast.delta,
            basis: kbLast.basis,
            model: kbLast.model,
            orderbook: kbLast.orderbook,
          }
        : null,
      hypotheticalTakerCostPer10,
      note:
        'An alert counts as high-ROI when alert.model.highRoi is true. All 19 KXBTCY alerts sit on the same ticker (B97500) — the 95k–99,999.99 strike, far from both spot and the demo account holdings.',
    },
    backtestScenario: {
      description:
        'runFullAnalysis() twice on the committed datasets: baseline uses the repo fee table (KXBTCY takerM 0); scenario uses KXBTCY takerM 1 to mirror what the demo exchange actually charged.',
      baselineVerdicts: base.verdicts.map((v) => ({ id: v.id, verdict: v.verdict, checksPassed: v.checksPassed, checksTotal: v.checksTotal })),
      scenarioVerdicts: alt.verdicts.map((v) => ({ id: v.id, verdict: v.verdict, checksPassed: v.checksPassed, checksTotal: v.checksTotal })),
      verdictsUnchanged: JSON.stringify(base.verdicts.map((v) => v.verdict)) === JSON.stringify(alt.verdicts.map((v) => v.verdict)),
      feeTierCountsBaseline: base.dataset.feeTierCounts,
      feeTierCountsScenario: alt.dataset.feeTierCounts,
      tickMarkets: base.dataset.tickMarkets,
      swingsGe10c: base.dataset.swingsGe10c,
      maxAbsDeltaNetPnl: scenarioRows.reduce((m, r) => Math.max(m, Math.abs(r.deltaNetPnl)), 0),
      kbtcyTradesBySeries,
      kbtcyTradesNote:
        'naive_signal_close is the only fill model with any KXBTCY trades (14 per signal-following strategy H0–H3, all on B97500). That model has fees:false, so it is unchanged by construction. Fee-charging models need two-sided entry and exit bars; B97500’s 90 tick bars are all one-sided (bid 0 / ask = last), so every candidate skips with missing_two_sided_entry (see kbtcySimulationByFillModel). The other 7 KXBTCY tickers are two-sided on most bars (see kbtcyTickBars) but have zero |Δ|≥$0.10 swings, so H0–H5 emit no signals there, and no bar has last ≥ $0.70 two-sided with spread ≤ $0.08 so H6 emits none either.',
      kbtcyTradeCountFeeChargingModels: feeChargingKbTrades,
      kbtcyTradeCountNaiveModel: naiveKbTrades,
      kbtcyTickSwings: kbSwings,
      kbtcyTickBars: kbBars,
      kbtcySimulationByFillModel: kbSim,
      rows: scenarioRows,
      conclusion:
        'Zero P&L impact today: no fee-charging fill-model trade lands on a KXBTCY ticker. The only KXBTCY market with ≥$0.10 tick swings is KXBTCY-27JAN0100-B97500 (0.97 ↔ 0.01/0.02 prints) and all 90 of its tick bars are one-sided (bid 0 / ask = last), so next_bar_mid / next_bar_ask / +2c / +5c skip every candidate at entry. The other 7 KXBTCY tickers are mostly two-sided but have no ≥$0.10 swings, and H4–H6 emit no KXBTCY signals. The 14 naive_signal_close KXBTCY trades per signal-following strategy carry no fee in that model by construction, so the fee-table swap cannot move them. The fee contradiction therefore does not change any current backtest verdict, but it invalidates the KXBTCY "fee-free" assumption for any future taker fill on that series — including the paper position opened at 07:27:06Z.',
    },
    paperPositionFeeGap,
    liveProbes: probes,
  };
}

export function loadInputs() {
  const base = 'data/session-08196a3a/inputs';
  return {
    snapshotDoc: readJson('data/session-08196a3a/snapshot.json'),
    ledger0714: readJson('data/demo-account/snapshot.json'),
    paper: readJson(`${base}/portfolio.json`),
    alertsDoc: readJson(`${base}/alerts.json`),
    meta: readJson(`${base}/meta.json`),
    ticksDoc: readJson(`${base}/ticks.json`),
    frozen: {
      markets: readJson(`${base}/markets.json`),
      orderbooks: readJson(`${base}/orderbooks.json`),
      resolutions: readJson(`${base}/resolutions.json`),
    },
    probes: readJson('data/session-08196a3a/live-probes.json'),
  };
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url));
if (isMain) {
  const out = reconcile(loadInputs());
  const outPath = path.join(ROOT, 'data/session-08196a3a/reconciliation.json');
  fs.writeFileSync(outPath, JSON.stringify(out, null, 2) + '\n');
  console.log('=== Session 08196a3a reconciliation ===');
  console.log(`Fills: ${out.fills.length} | observed fees $${out.feeTotals.observedFeesCharged} | repo scheduled total $${out.feeTotals.repoLibScheduledTotal}`);
  for (const r of out.fills) {
    console.log(
      `  ${r.createdAt} ${r.ticker} ${r.contracts} @ ${r.price} ${r.isTaker ? 'taker' : 'maker'} observed=$${r.observedFee} defaultM1cc=$${r.defaultTakerM1Centicent} -> ${r.classification}`,
    );
  }
  console.log(
    `Cash: ${out.balance.balanceDollars} | before ${out.balance.balanceBeforeMakerFills} | Δ ${out.balance.deltaSinceBefore} | maker outflow ${out.balance.makerOutflow} | explained=${out.balance.cashExplainedByMakerFillsNoFees}`,
  );
  console.log(
    `Mark check: Σ last×qty = ${out.markCrossCheck.sumLastTimesQty} vs portfolio_value_dollars ${out.markCrossCheck.reportedPortfolioValue} (matches=${out.markCrossCheck.matches})`,
  );
  console.log(`Qty matches fills: ${out.balance.positionQtyMatchesFills}`);
  console.log(`Demo vs paper: ticker matches ${out.reconciliation.tickerMatches.length}; event overlap ${out.reconciliation.eventOverlap.map((e) => e.event).join(',') || 'none'}`);
  console.log(`Frozen inputs: ${out.inputs.frozenCollectorSnapshot.sourceCommit} (${out.inputs.metaGeneratedIso})`);
  console.log(`Alerts: ${out.alerts.kbticyTotal}/${out.alerts.total} on KXBTCY; high-ROI share ${(out.alerts.shareOfHighRoi * 100).toFixed(1)}%`);
  console.log(`Backtest scenario: verdictsUnchanged=${out.backtestScenario.verdictsUnchanged} maxAbsDelta=$${out.backtestScenario.maxAbsDeltaNetPnl}`);
  console.log(
    `KXBTCY modeled trades: fee-charging=${out.backtestScenario.kbtcyTradeCountFeeChargingModels}, naive_signal_close=${out.backtestScenario.kbtcyTradeCountNaiveModel}`,
  );
  console.log('KXBTCY swings:', JSON.stringify(out.backtestScenario.kbtcyTickSwings));
  console.log(`Wrote ${path.relative(ROOT, outPath)}`);
}

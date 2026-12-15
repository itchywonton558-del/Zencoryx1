#!/usr/bin/env node
/**
 * Session fc965e31 — actual demo-account performance tracker (offline, deterministic).
 *
 * Reads ONLY the committed, sanitized observations in
 *   data/session-fc965e31/account-observations.json
 * (public unauthenticated reads captured 2026-12-15T18:24Z–18:53Z; no Kalshi credentials
 * were used and no identifier fields are stored), plus the prior committed evidence in
 *   data/demo-account/snapshot.json (read-only, for the 07:14:47Z cash/fee baseline),
 * and writes
 *   data/session-fc965e31/actual-performance.json
 *
 * Usage:
 *   node scripts/session-fc965e31/track.mjs           # write actual-performance.json
 *   node scripts/session-fc965e31/track.mjs --check   # fail if the committed file is stale
 *
 * Every derived number is arithmetic on observed fields — nothing is inferred or filled.
 * Where the public schema does not document something (e.g. the mark price behind
 * portfolio_value_dollars), the result is reported as a candidate match, not asserted.
 *
 * Official sources (fetched 2026-12-15):
 *   Get Balance     https://docs.kalshi.com/api-reference/portfolio/get-balance
 *   Get Positions   https://docs.kalshi.com/api-reference/portfolio/get-positions
 *   Get Orders      https://docs.kalshi.com/api-reference/orders/get-orders
 *   Get Markets     https://docs.kalshi.com/api-reference/market/get-markets
 *   Fee rounding    https://docs.kalshi.com/getting_started/fee_rounding
 *   Fee schedule    https://kalshi.com/fee-schedule
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const obsPath = path.join(root, 'data/session-fc965e31/account-observations.json');
const priorPath = path.join(root, 'data/demo-account/snapshot.json');
const outPath = path.join(root, 'data/session-fc965e31/actual-performance.json');
const checkOnly = process.argv.includes('--check');

export const round = (x, dp) => Math.round(x * 10 ** dp) / 10 ** dp;

/** Fee-rounding mechanics per https://docs.kalshi.com/getting_started/fee_rounding */
export function feeRounding({ contracts, price, modelFeeRate = 0.07, precision = 0.0001 }) {
  const modelFee = modelFeeRate * contracts * price * (1 - price);
  const tradeFee = Math.ceil(modelFee * 1e6 - 1e-9) / 1e6; // ceil_6dp
  const revenue = -(contracts * price); // buyer: signed revenue negative
  const preRebate = revenue - tradeFee;
  const aligned = Math.floor(preRebate / precision + 1e-9) * precision; // floor to grid
  const roundingFee = round(preRebate - aligned, 6);
  const netFee = round(tradeFee + roundingFee, 6);
  return { modelFee: round(modelFee, 8), tradeFee, revenue, alignedChange: round(aligned, 4), roundingFee, netFee };
}

/** Marks implied by a quote batch for the given held positions (YES side, last price units). */
export function markSum(quotes, positions, basis) {
  let total = 0;
  for (const p of positions) {
    const q = quotes.find((x) => x.ticker === p.ticker);
    if (!q) return null;
    const bid = Number(q.yes_bid_dollars);
    const ask = Number(q.yes_ask_dollars);
    const last = Number(q.last_price_dollars);
    let v;
    if (basis === 'last') v = last;
    else if (basis === 'bid') v = bid;
    else if (basis === 'ask') v = ask;
    else if (basis === 'mid') v = (bid + ask) / 2;
    else return null;
    total += v * p.position;
  }
  return round(total, 4);
}

export function build(obs, prior) {
  const first = obs.observations[0];
  const last = obs.observations[obs.observations.length - 1];
  const positions = first.positions.map((p) => ({
    ticker: p.ticker,
    contracts: p.position,
    costBasisDollars: p.marketExposureDollars,
    impliedEntryPrice: round(p.marketExposureDollars / p.position, 4),
    realizedPnlDollars: p.realizedPnlDollars,
    feesPaidDollars: p.feesPaidDollars,
    lastUpdatedTs: p.lastUpdatedTs,
    source: 'https://docs.kalshi.com/api-reference/portfolio/get-positions',
  }));
  const costBasis = round(positions.reduce((s, p) => s + p.costBasisDollars, 0), 4);
  const feesPaid = round(positions.reduce((s, p) => s + p.feesPaidDollars, 0), 4);
  const contracts = positions.reduce((s, p) => s + p.contracts, 0);
  const realized = round(positions.reduce((s, p) => s + p.realizedPnlDollars, 0), 4);

  // Every observation must agree on cash, positions and order counts; otherwise fail loudly.
  for (const o of obs.observations) {
    if (JSON.stringify(o.positions) !== JSON.stringify(first.positions)) throw new Error(`observation ${o.id}: positions changed`);
    if (JSON.stringify(o.orders) !== JSON.stringify(first.orders)) throw new Error(`observation ${o.id}: orders changed`);
    if (o.balance.cashDollars !== first.balance.cashDollars) throw new Error(`observation ${o.id}: cash changed`);
  }

  const valuationSeries = obs.observations.map((o) => ({
    id: o.id,
    generatedAt: o.generatedAt,
    updatedTs: o.balance.updatedTs,
    updatedIso: new Date(o.balance.updatedTs * 1000).toISOString(),
    cashDollars: o.balance.cashDollars,
    portfolioValueDollars: o.balance.portfolioValueDollars,
    grossUnrealizedVsCost: round(o.balance.portfolioValueDollars - costBasis, 4),
    netUnrealizedAfterFees: round(o.balance.portfolioValueDollars - costBasis - feesPaid, 4),
    cached: o.cached,
    source: 'https://docs.kalshi.com/api-reference/portfolio/get-balance',
  }));

  // Mark-basis candidates: which simple mark reproduces portfolio_value_dollars?
  const markPairings = (obs.pairings || []).map((pr) => {
    const s = obs.observations.find((o) => o.id === pr.summary);
    const q = obs.quoteBatches.find((b) => b.id === pr.quoteBatch);
    const bases = ['last', 'bid', 'mid', 'ask'];
    const marks = Object.fromEntries(bases.map((b) => [b, markSum(q.quotes, first.positions, b)]));
    const deltas = Object.fromEntries(bases.map((b) => [b, marks[b] === null ? null : round(s.balance.portfolioValueDollars - marks[b], 4)]));
    const exact = bases.filter((b) => deltas[b] === 0);
    return {
      id: pr.id,
      summaryId: s.id,
      portfolioValueDollars: s.balance.portfolioValueDollars,
      quoteBatchId: q.id,
      quoteApproxObservedAt: q.approxObservedAt,
      summaryGeneratedAt: s.generatedAt,
      marks,
      deltas,
      exactMatches: exact,
      note: pr.note,
      source: 'https://docs.kalshi.com/api-reference/market/get-markets',
    };
  });

  // Fee reconciliation for the one observed taker fill (5 YES @ $0.26, fee 0.067400).
  const taker = feeRounding({ contracts: 5, price: 0.26 });
  const observedTakerFee = 0.0674;
  const feeCheck = {
    formula: 'https://docs.kalshi.com/getting_started/fee_rounding — trade fee = ceil_6dp(0.07 * C * P * (1-P)); balance aligned to $0.0001 (direct member); rounding fee restores the $0.0001 grid',
    inputs: { contracts: 5, price: 0.26, modelFeeRate: 0.07, precision: 0.0001 },
    computed: taker,
    observedFeeDollars: observedTakerFee,
    matches: Math.abs(taker.netFee - observedTakerFee) < 1e-9,
    note: 'Reproduces the observed fee exactly from the official rounding mechanics. Whether the KXBTCY series is fee-free on kalshi.com/fee-schedule remains an open flag from prior sessions (F-7A-05) and is not re-litigated here.',
    source: 'https://docs.kalshi.com/getting_started/fee_rounding',
  };

  // Cash bridge from the prior committed snapshot (07:14:47Z) to the first observed read (18:24:30Z).
  const priorBal = prior?.balance;
  const makerOrders = first.orders.filter((o) => o.status === 'executed' && o.action === 'buy' && o.createdTime >= '2026-12-15T07:00:00Z');
  const makerCost = round(makerOrders.reduce((s, o) => s + Number(o.priceDollars) * Number(o.fillCount), 0), 4);
  const cashBridge = priorBal
    ? {
        priorObservedAt: priorBal.updated_ts_iso || new Date(priorBal.updated_ts * 1000).toISOString(),
        priorCashDollars: Number(priorBal.balance_dollars),
        purchasesBetween: makerOrders.map((o) => ({ ticker: o.ticker, priceDollars: o.priceDollars, fillCount: o.fillCount, createdTime: o.createdTime })),
        purchasesCostDollars: makerCost,
        expectedCashDollars: round(Number(priorBal.balance_dollars) - makerCost, 4),
        observedCashDollars: first.balance.cashDollars,
        matches: Math.abs(round(Number(priorBal.balance_dollars) - makerCost, 4) - first.balance.cashDollars) < 1e-9,
        source: 'data/demo-account/snapshot.json (prior session commit) + https://docs.kalshi.com/api-reference/orders/get-orders',
      }
    : null;

  const orderRows = first.orders.map((o) => ({
    ticker: o.ticker,
    action: o.action,
    side: o.side,
    status: o.status,
    priceDollars: o.priceDollars,
    initialCount: o.initialCount,
    fillCount: o.fillCount,
    remainingCount: o.remainingCount,
    createdTime: o.createdTime,
    source: 'https://docs.kalshi.com/api-reference/orders/get-orders',
  }));

  const exactMatches = markPairings.map((m) => ({ pairing: m.id, exact: m.exactMatches }));
  const basisTally = {};
  for (const m of markPairings) for (const b of m.exactMatches) basisTally[b] = (basisTally[b] || 0) + 1;

  return {
    schema: 'zencoryx.session-fc965e31.actual-performance/1',
    session: 'fc965e31',
    generatedAt: obs.capturedAt,
    environment: 'demo',
    disclaimer: 'DEMO account only (mock funds). Observed from public sanitized reads; no order was placed by this session and no strategy profitability is claimed.',
    sources: obs.sources,
    account: {
      cashDollars: first.balance.cashDollars,
      costBasisDollars: costBasis,
      feesPaidDollars: feesPaid,
      totalCostDollars: round(costBasis + feesPaid, 4),
      realizedPnlDollars: realized,
      contracts,
      openPositions: positions.length,
      ordersReturned: first.orders.length,
      orderStatusCounts: first.counts.orderStatusCounts,
      firstObservedAt: first.generatedAt,
      lastObservedAt: last.generatedAt,
      source: 'https://zencoryx1-kalshi-relay.vercel.app/api/account/summary',
    },
    positions,
    orders: orderRows,
    valuationSeries,
    markPairings,
    markBasis: {
      documentedBySchema: false,
      note: 'Get Balance documents portfolio_value_dollars as "portfolio value for a member" without specifying the mark basis (https://docs.kalshi.com/api-reference/portfolio/get-balance). Pairings test last/bid/mid/ask sums of held positions; a match is an observation at that timestamp, not proof of the exchange formula (reads are ~5–40 s apart and markets move).',
      exactMatches,
      basisTally,
    },
    feeCheck,
    cashBridge,
    verdict: {
      strategyProfitability: 'not_demonstrated',
      openPositions: positions.length,
      closedTrades: 0,
      reason: 'Three open demo positions from prior sessions; zero realized P&L observed; portfolio value marks are below total cost in every observation. No sample size for any strategy inference.',
    },
    sanitization: {
      identifiersIncluded: false,
      note: 'Identifier fields named in the relay projection exclusions (user_id, subaccount_number, order_id, fill_id, client_order_id, trade_id) are absent from every observation stored here.',
      detail: obs.sanitization,
    },
  };
}

function assertSanitized(obj) {
  const forbidden = ['user_id', 'subaccount_number', 'order_id', 'fill_id', 'client_order_id', 'trade_id'];
  // The sanitization metadata block intentionally lists the forbidden key NAMES; scan the payload itself.
  const { sanitization, ...payload } = obj;
  const text = JSON.stringify(payload);
  for (const k of forbidden) if (text.includes(`"${k}"`)) throw new Error(`forbidden identifier key present: ${k}`);
  if (/BEGIN [A-Z ]*PRIVATE KEY/.test(text)) throw new Error('private key material present');
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  const obs = JSON.parse(fs.readFileSync(obsPath, 'utf8'));
  const prior = fs.existsSync(priorPath) ? JSON.parse(fs.readFileSync(priorPath, 'utf8')) : null;
  const result = build(obs, prior);
  assertSanitized(result);
  const serialized = JSON.stringify(result, null, 1) + '\n';
  if (checkOnly) {
    const committed = fs.existsSync(outPath) ? fs.readFileSync(outPath, 'utf8') : '';
    let same = false;
    try { same = JSON.stringify(JSON.parse(committed)) === JSON.stringify(result); } catch { same = false; }
    if (!same) { console.error('data/session-fc965e31/actual-performance.json is stale; run node scripts/session-fc965e31/track.mjs'); process.exit(1); }
    console.log(JSON.stringify({ ok: true, mode: 'check', observations: obs.observations.length, pairings: result.markPairings.length, feeMatches: result.feeCheck.matches, cashBridgeMatches: result.cashBridge ? result.cashBridge.matches : null }, null, 2));
  } else {
    fs.writeFileSync(outPath, serialized);
    console.log(JSON.stringify({ ok: true, wrote: path.relative(root, outPath), observations: obs.observations.length, feeMatches: result.feeCheck.matches, cashBridgeMatches: result.cashBridge ? result.cashBridge.matches : null, markExact: result.markBasis.exactMatches }, null, 2));
  }
}

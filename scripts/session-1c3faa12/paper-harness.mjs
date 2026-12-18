#!/usr/bin/env node
/**
 * Deterministic in-memory paper exchange for session 1c3faa12.
 * No fetch, network, credentials, real order endpoint or account state.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { takerFee } from '../strategy-lab/fees.mjs';
import { mockV2Payload } from './causal-replay.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '..', '..');
const OUT = path.join(ROOT, 'data/session-1c3faa12/paper-mock-results.json');
const round6 = (value) => Math.round((value + Number.EPSILON) * 1e6) / 1e6;

export function validatePaperPayload(payload) {
  if (!payload || typeof payload !== 'object') return 'payload_not_object';
  if (typeof payload.ticker !== 'string' || !payload.ticker.trim()) return 'ticker_required';
  if (typeof payload.client_order_id !== 'string' || !payload.client_order_id.trim()) return 'client_order_id_required';
  if (!['bid', 'ask'].includes(payload.side)) return 'invalid_yes_leg_side';
  if (payload.count !== '1.00') return 'only_one_contract_paper_size_allowed';
  if (typeof payload.price !== 'string' || !/^0\.\d{4}$/.test(payload.price)) return 'price_must_be_fixed4';
  const price = Number(payload.price);
  if (!(price > 0 && price < 1)) return 'price_out_of_range';
  if (payload.time_in_force !== 'fill_or_kill') return 'paper_requires_fill_or_kill';
  if (!['taker_at_cross', 'maker'].includes(payload.self_trade_prevention_type)) return 'invalid_self_trade_prevention';
  if (payload.post_only !== false) return 'paper_taker_must_not_be_post_only';
  return null;
}

/** A small deterministic matching engine; all IDs and fills are explicitly local paper records. */
export function createPaperExchange({ seriesTicker = 'SYNTHETIC' } = {}) {
  const orders = new Map();
  const positions = new Map();
  const reasonLedger = [];
  let cash = 0;
  let nextOrder = 1;
  let submitAttempts = 0;

  function record(row) {
    reasonLedger.push({ sequence: reasonLedger.length + 1, mode: 'in_memory_paper_mock', ...row });
  }

  function submit(payload, book, { tsMs = 1000 } = {}) {
    submitAttempts++;
    const invalid = validatePaperPayload(payload);
    if (invalid) {
      record({ type: 'order_rejected', reasonCode: invalid, ticker: payload?.ticker || null });
      return { accepted: false, reason: invalid, fill_count: '0.00' };
    }
    const fingerprint = JSON.stringify(payload);
    if (orders.has(payload.client_order_id)) {
      const prior = orders.get(payload.client_order_id);
      if (prior.fingerprint === fingerprint) {
        record({ type: 'idempotent_replay', reasonCode: 'same_client_order_id_no_new_fill', orderId: prior.response.order_id });
        return { ...prior.response, idempotentReplay: true };
      }
      record({ type: 'order_rejected', reasonCode: 'client_order_id_conflict', ticker: payload.ticker });
      return { accepted: false, reason: 'client_order_id_conflict', fill_count: '0.00' };
    }

    const limit = Number(payload.price);
    const levels = payload.side === 'bid' ? (book.yesAsks || []) : (book.yesBids || []);
    const eligible = levels
      .map((level, index) => ({ ...level, index }))
      .filter((level) => Number.isFinite(Number(level.price)) && Number.isFinite(Number(level.count)) && Number(level.count) >= 1 &&
        (payload.side === 'bid' ? Number(level.price) <= limit + 1e-12 : Number(level.price) >= limit - 1e-12))
      .sort((a, b) => payload.side === 'bid' ? (Number(a.price) - Number(b.price)) || (a.index - b.index) : (Number(b.price) - Number(a.price)) || (a.index - b.index));
    if (!eligible.length) {
      const response = { accepted: false, reason: 'insufficient_depth', fill_count: '0.00', remaining_count: '0.00' };
      orders.set(payload.client_order_id, { fingerprint, payload, response, status: 'rejected' });
      record({ type: 'order_rejected', reasonCode: 'insufficient_depth', ticker: payload.ticker, clientOrderId: payload.client_order_id });
      return response;
    }

    const selected = eligible[0];
    const yesFillPrice = Math.round(Number(selected.price) * 10000) / 10000;
    const economicSide = payload.side === 'bid' ? 'yes' : 'no';
    const economicPrice = payload.side === 'bid' ? yesFillPrice : Math.round((1 - yesFillPrice) * 10000) / 10000;
    const fee = takerFee(economicPrice, 1, { seriesTicker, rounding: 'cent' });
    const cost = round6(economicPrice + fee);
    const orderId = `paper-local-${nextOrder++}`;
    const response = {
      accepted: true,
      order_id: orderId,
      fill_count: '1.00',
      remaining_count: '0.00',
      average_fill_price: yesFillPrice.toFixed(4),
      average_fee_paid: fee.toFixed(6),
      ts_ms: tsMs,
      paper: true,
    };
    levels[selected.index].count = Number(levels[selected.index].count) - 1;
    cash = round6(cash - cost);
    const positionKey = `${payload.ticker}|${economicSide}`;
    if (positions.has(positionKey)) throw new Error('Synthetic harness permits one open position per ticker/side');
    positions.set(positionKey, {
      ticker: payload.ticker,
      side: economicSide,
      contracts: 1,
      entryTsMs: tsMs,
      economicPrice,
      yesFillPrice,
      fee,
      cost,
      orderId,
    });
    orders.set(payload.client_order_id, {
      fingerprint, payload, response, status: 'filled', economicSide, economicPrice, fee, cost, tsMs, positionKey,
    });
    record({
      type: 'paper_fill', reasonCode: economicSide === 'yes' ? 'yes_bid_matched' : 'no_economic_buy_via_yes_ask_matched',
      ticker: payload.ticker, orderId, economicSide, economicPrice, yesFillPrice, fee, cash: round6(cash),
      source: 'synthetic orderbook; not an exchange response',
    });
    return response;
  }

  function settle(ticker, result, tsMs) {
    const positionKey = [...positions.keys()].find((key) => key.startsWith(`${ticker}|`));
    if (!positionKey) {
      record({ type: 'settlement_rejected', reasonCode: 'no_open_paper_position', ticker });
      return { accepted: false, reason: 'no_open_paper_position' };
    }
    const position = positions.get(positionKey);
    if (!['yes', 'no'].includes(result)) {
      record({ type: 'settlement_rejected', reasonCode: 'invalid_result', ticker });
      return { accepted: false, reason: 'invalid_result' };
    }
    if (!Number.isFinite(tsMs) || tsMs <= position.entryTsMs) {
      record({ type: 'settlement_rejected', reasonCode: 'settlement_not_after_entry', ticker });
      return { accepted: false, reason: 'settlement_not_after_entry' };
    }
    const payout = position.side === result ? 1 : 0;
    cash = round6(cash + payout);
    const netPnl = round6(payout - position.cost);
    positions.delete(positionKey);
    const order = [...orders.values()].find((row) => row.response.order_id === position.orderId);
    if (order) order.status = 'settled';
    record({
      type: 'paper_settlement', reasonCode: 'recorded_synthetic_result_after_entry', ticker,
      orderId: position.orderId, result, payout, netPnl, cash: round6(cash),
      source: 'synthetic result supplied directly to mock; never used for signal evaluation',
    });
    return { accepted: true, payout, netPnl, cash: round6(cash), orderId: position.orderId };
  }

  function reconcile() {
    let expectedCash = 0;
    for (const order of orders.values()) {
      if (order.status === 'filled' || order.status === 'settled') expectedCash -= order.cost;
      if (order.status === 'settled') {
        const positionSide = order.economicSide;
        const settlement = reasonLedger.find((row) => row.type === 'paper_settlement' && row.orderId === order.response.order_id);
        if (settlement) expectedCash += settlement.payout;
      }
    }
    return {
      balanced: Math.abs(cash - round6(expectedCash)) < 1e-9 && positions.size === [...orders.values()].filter((order) => order.status === 'filled').length,
      cash: round6(cash),
      expectedCash: round6(expectedCash),
      openPaperPositions: positions.size,
      submitAttempts,
      acceptedOrders: [...orders.values()].filter((order) => order.response.accepted === true).length,
      realOrders: 0,
      networkRequests: 0,
    };
  }

  return { submit, settle, reconcile, reasonLedger, positions, orders };
}

function payload(side, economicPrice, id) {
  return mockV2Payload({
    ticker: `SYNTHETIC-${side.toUpperCase()}`,
    side,
    economicPrice,
    scenarioId: 'paper',
    signalInputSha256: id.padEnd(64, '0'),
  });
}

export function runPaperMockSuite() {
  const cases = [];
  for (const side of ['yes', 'no']) {
    const exchange = createPaperExchange();
    const order = payload(side, 0.90, side === 'yes' ? 'a' : 'b');
    const book = side === 'yes'
      ? { yesAsks: [{ price: 0.90, count: 1 }], yesBids: [] }
      : { yesBids: [{ price: 0.10, count: 1 }], yesAsks: [] };
    const submitted = exchange.submit(order, book, { tsMs: 1000 });
    const replay = exchange.submit(order, { yesAsks: [], yesBids: [] }, { tsMs: 1001 });
    const early = exchange.settle(order.ticker, side, 1000);
    const settled = exchange.settle(order.ticker, side, 2000);
    const reconciliation = exchange.reconcile();
    cases.push({
      id: `paper_${side}_round_trip`,
      synthetic: true,
      payload: order,
      submitted,
      idempotentReplay: replay.idempotentReplay === true,
      earlySettlementRejected: early.reason === 'settlement_not_after_entry',
      settled,
      reconciliation,
      reasonLedger: exchange.reasonLedger,
    });
  }

  const depthExchange = createPaperExchange();
  const depthOrder = payload('yes', 0.90, 'c');
  const depthRejected = depthExchange.submit(depthOrder, { yesAsks: [{ price: 0.90, count: 0 }], yesBids: [] });
  const depthReconciliation = depthExchange.reconcile();
  cases.push({
    id: 'paper_depth_fail_closed', synthetic: true, payload: depthOrder, submitted: depthRejected,
    reconciliation: depthReconciliation, reasonLedger: depthExchange.reasonLedger,
  });

  const conflictExchange = createPaperExchange();
  const original = payload('yes', 0.90, 'd');
  const first = conflictExchange.submit(original, { yesAsks: [{ price: 0.90, count: 1 }], yesBids: [] });
  const conflicting = conflictExchange.submit({ ...original, price: '0.8900' }, { yesAsks: [{ price: 0.89, count: 1 }], yesBids: [] });
  cases.push({
    id: 'paper_client_id_conflict', synthetic: true, first, conflicting,
    reconciliation: conflictExchange.reconcile(), reasonLedger: conflictExchange.reasonLedger,
  });

  const malformedExchange = createPaperExchange();
  const malformed = malformedExchange.submit({ ...payload('no', 0.90, 'e'), price: '0.9' }, { yesBids: [{ price: 0.10, count: 1 }] });
  cases.push({
    id: 'paper_malformed_price_rejected', synthetic: true, submitted: malformed,
    reconciliation: malformedExchange.reconcile(), reasonLedger: malformedExchange.reasonLedger,
  });

  const yes = cases.find((row) => row.id === 'paper_yes_round_trip');
  const no = cases.find((row) => row.id === 'paper_no_round_trip');
  const depth = cases.find((row) => row.id === 'paper_depth_fail_closed');
  const conflict = cases.find((row) => row.id === 'paper_client_id_conflict');
  const malformedCase = cases.find((row) => row.id === 'paper_malformed_price_rejected');
  const pass = yes.submitted.accepted && yes.settled.netPnl === 0.09 && yes.idempotentReplay && yes.earlySettlementRejected && yes.reconciliation.balanced &&
    no.submitted.accepted && no.submitted.average_fill_price === '0.1000' && no.settled.netPnl === 0.09 && no.reconciliation.balanced &&
    !depth.submitted.accepted && depth.reconciliation.cash === 0 && depth.reconciliation.openPaperPositions === 0 &&
    firstAccepted(conflict) && !conflict.conflicting.accepted && conflict.reconciliation.balanced &&
    !malformedCase.submitted.accepted && malformedCase.reconciliation.cash === 0;
  return {
    version: 1,
    mode: 'deterministic_in_memory_paper_mock',
    networkRequests: 0,
    authenticatedCalls: 0,
    realOrders: 0,
    pass: Boolean(pass),
    summary: {
      cases: cases.length,
      syntheticRoundTrips: 2,
      syntheticNetPnlEach: 0.09,
      accountBalance: null,
      accountRealizedPnl: null,
      note: 'Synthetic mock accounting only; blank account fields are intentional and no profitability inference is allowed.',
    },
    cases,
  };
}

function firstAccepted(conflict) {
  return Boolean(conflict.first?.accepted);
}

function main() {
  const check = process.argv.includes('--check');
  const generated = runPaperMockSuite();
  const serialized = `${JSON.stringify(generated, null, 2)}\n`;
  if (check) {
    if (!fs.existsSync(OUT) || fs.readFileSync(OUT, 'utf8') !== serialized) throw new Error('Stale paper mock artifact');
  } else {
    fs.mkdirSync(path.dirname(OUT), { recursive: true });
    fs.writeFileSync(OUT, serialized);
  }
  console.log(JSON.stringify({ ok: generated.pass, check, summary: generated.summary }, null, 2));
  if (!generated.pass) process.exitCode = 1;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try { main(); } catch (error) { console.error(error.stack || error); process.exitCode = 1; }
}

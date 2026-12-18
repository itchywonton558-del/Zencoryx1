import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { spawnSync } from 'node:child_process';
import { createPaperExchange, runPaperMockSuite, validatePaperPayload } from '../scripts/session-1c3faa12/paper-harness.mjs';
import { mockV2Payload } from '../scripts/session-1c3faa12/causal-replay.mjs';

const order = (side = 'yes', id = 'a', price = 0.90) => mockV2Payload({
  ticker: `SYNTHETIC-${id}`,
  side,
  economicPrice: price,
  scenarioId: 'unit',
  signalInputSha256: id.padEnd(64, '0'),
});

test('paper payload validation is fail-closed and fixed-point', () => {
  assert.equal(validatePaperPayload(order()), null);
  assert.equal(validatePaperPayload({ ...order(), count: '2.00' }), 'only_one_contract_paper_size_allowed');
  assert.equal(validatePaperPayload({ ...order(), price: '0.9' }), 'price_must_be_fixed4');
  assert.equal(validatePaperPayload({ ...order(), side: 'yes' }), 'invalid_yes_leg_side');
  assert.equal(validatePaperPayload({ ...order(), time_in_force: 'good_till_canceled' }), 'paper_requires_fill_or_kill');
  assert.equal(validatePaperPayload({ ...order(), post_only: true }), 'paper_taker_must_not_be_post_only');
});

test('YES and NO economic fills reconcile to one synthetic cent-fee round trip', () => {
  const generated = runPaperMockSuite();
  assert.equal(generated.pass, true);
  assert.equal(generated.networkRequests, 0);
  assert.equal(generated.realOrders, 0);
  assert.equal(generated.summary.accountBalance, null);
  assert.equal(generated.summary.accountRealizedPnl, null);
  const yes = generated.cases.find((row) => row.id === 'paper_yes_round_trip');
  const no = generated.cases.find((row) => row.id === 'paper_no_round_trip');
  assert.equal(yes.payload.side, 'bid');
  assert.equal(yes.payload.price, '0.9000');
  assert.equal(yes.settled.netPnl, 0.09);
  assert.equal(yes.idempotentReplay, true);
  assert.equal(yes.earlySettlementRejected, true);
  assert.equal(no.payload.side, 'ask');
  assert.equal(no.payload.price, '0.1000');
  assert.equal(no.submitted.average_fill_price, '0.1000');
  assert.equal(no.settled.netPnl, 0.09);
  assert.equal(yes.reconciliation.balanced, true);
  assert.equal(no.reconciliation.balanced, true);
});

test('mock depth is consumed and a second order cannot fill the same contract', () => {
  const exchange = createPaperExchange();
  const book = { yesAsks: [{ price: 0.90, count: 1 }], yesBids: [] };
  const first = exchange.submit(order('yes', 'a'), book, { tsMs: 1000 });
  const second = exchange.submit(order('yes', 'b'), book, { tsMs: 1001 });
  assert.equal(first.accepted, true);
  assert.equal(second.accepted, false);
  assert.equal(second.reason, 'insufficient_depth');
  assert.equal(book.yesAsks[0].count, 0);
  assert.equal(exchange.reconcile().openPaperPositions, 1);
  assert.equal(exchange.reconcile().acceptedOrders, 1);
});

test('same id is idempotent but a conflicting payload cannot submit twice', () => {
  const exchange = createPaperExchange();
  const original = order('yes', 'a');
  const book = { yesAsks: [{ price: 0.90, count: 2 }], yesBids: [] };
  const first = exchange.submit(original, book, { tsMs: 1000 });
  const replay = exchange.submit(original, book, { tsMs: 1001 });
  const conflict = exchange.submit({ ...original, price: '0.8900' }, book, { tsMs: 1002 });
  assert.equal(first.accepted, true);
  assert.equal(replay.idempotentReplay, true);
  assert.equal(replay.order_id, first.order_id);
  assert.equal(conflict.accepted, false);
  assert.equal(conflict.reason, 'client_order_id_conflict');
  assert.equal(book.yesAsks[0].count, 1);
  assert.equal(exchange.reconcile().acceptedOrders, 1);
  assert.equal(exchange.reconcile().balanced, true);
});

test('depth, malformed orders and early settlement leave no fabricated fill or account return', () => {
  const generated = runPaperMockSuite();
  const depth = generated.cases.find((row) => row.id === 'paper_depth_fail_closed');
  const malformed = generated.cases.find((row) => row.id === 'paper_malformed_price_rejected');
  assert.equal(depth.submitted.accepted, false);
  assert.equal(depth.reconciliation.cash, 0);
  assert.equal(depth.reconciliation.openPaperPositions, 0);
  assert.equal(malformed.submitted.reason, 'price_must_be_fixed4');
  assert.equal(malformed.reconciliation.cash, 0);
  const yes = generated.cases.find((row) => row.id === 'paper_yes_round_trip');
  assert.ok(yes.reasonLedger.some((row) => row.reasonCode === 'settlement_not_after_entry'));
});

test('paper mock artifact is deterministic and contains no network or credential path', () => {
  const run = spawnSync(process.execPath, ['scripts/session-1c3faa12/paper-harness.mjs'], { encoding: 'utf8' });
  assert.equal(run.status, 0, run.stderr);
  const check = spawnSync(process.execPath, ['scripts/session-1c3faa12/paper-harness.mjs', '--check'], { encoding: 'utf8' });
  assert.equal(check.status, 0, check.stderr);
  const content = fs.readFileSync('scripts/session-1c3faa12/paper-harness.mjs', 'utf8');
  assert.doesNotMatch(content, /\bfetch\s*\(/);
  assert.doesNotMatch(content, /BEGIN [A-Z ]*PRIVATE KEY/);
  assert.doesNotMatch(content, /portfolio\/events\/orders/);
  const artifact = JSON.parse(fs.readFileSync('data/session-1c3faa12/paper-mock-results.json', 'utf8'));
  assert.equal(artifact.pass, true);
  assert.equal(artifact.networkRequests, 0);
  assert.equal(artifact.authenticatedCalls, 0);
  assert.equal(artifact.realOrders, 0);
});

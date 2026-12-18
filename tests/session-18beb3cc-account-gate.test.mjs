import { test } from 'node:test';
import assert from 'node:assert/strict';
import { evaluateAccountState } from '../scripts/kalshi/demo-trade.mjs';

const valid = () => ({ reads: { balance: true, positions: true, orders: true }, balance: { balance: 0 }, positions: [], orders: [] });
test('malformed account values cannot pass the execution gate', () => {
  for (const value of [null, '', ' ', undefined, 'not-a-number', false]) {
    assert.equal(evaluateAccountState({ ...valid(), balance: { balance: value } }).ok, false);
    assert.equal(evaluateAccountState({ ...valid(), positions: [{ position_fp: value }] }).ok, false);
  }
  for (const order of [null, {}, { status: '' }, { status: 'new-exchange-status', remaining_count_fp: '0' }]) {
    assert.equal(evaluateAccountState({ ...valid(), orders: [order] }).ok, false);
  }
});
test('known positions and order statuses still count toward limits', () => {
  const result = evaluateAccountState({ ...valid(), positions: [{ position_fp: '-1.00' }, { position_fp: '0.00' }], orders: [{ status: 'resting' }, { status: 'executed' }] });
  assert.equal(result.ok, true);
  assert.equal(result.openPositions.length, 1);
  assert.equal(result.restingOrders.length, 1);
});

import test from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { stress } from '../research/stress/stress.mjs'

const trade = (overrides = {}) => ({
  id: 'sim-1',
  event_ticker: 'EVT-A',
  ticker: 'EVT-A-MKT-1',
  mode: 'sim',
  contracts: 10,
  side: 'yes',
  resolution: 'yes',
  cost: 4,
  pnl: 6,
  ...overrides,
})

test('groups markets/strikes into event clusters and applies hypothetical friction per contract', () => {
  const rows = [
    trade({ id: 'a1', ticker: 'EVT-A-1', cost: 4, pnl: 6 }),
    trade({ id: 'a2', ticker: 'EVT-A-2', cost: 5, pnl: 5 }),
    trade({ id: 'b1', event_ticker: 'EVT-B', ticker: 'EVT-B-1', side: 'yes', resolution: 'no', cost: 4, pnl: -4 }),
  ]

  const result = stress(rows, 2)
  assert.equal(result.gross, 7)
  assert.ok(Math.abs(result.net - 6.4) < 1e-12) // $0.60 estimated friction across 30 contracts.
  assert.equal(result.count, 2) // EVT-A's two market tickers are one independent event cluster.
  assert.ok(Math.abs(result.worst - (-4.2)) < 1e-12) // Drop EVT-A's +$10.60 contribution, not just one ticker.
})

test('single-event results do not claim a leave-one-event-out robustness result', () => {
  const result = stress([trade()], 0)
  assert.deepEqual(result, { gross: 6, net: 6, count: 1, worst: null })
})

test('empty ledger returns no apparent profit or event count', () => {
  assert.deepEqual(stress([], 2), { gross: 0, net: 0, count: 0, worst: null })
})

test('rejects duplicate trade IDs rather than double-counting copied ledger rows', () => {
  assert.throws(() => stress([trade(), trade({ ticker: 'EVT-A-MKT-2' })], 0), /Unverified ledger/)
})

test('rejects malformed, non-simulated, or economically inconsistent ledger records', () => {
  const invalid = [
    trade({ mode: 'live' }),
    trade({ contracts: 0 }),
    trade({ event_ticker: '' }),
    trade({ resolution: 'pending' }),
    trade({ cost: -1, pnl: 7 }),
    trade({ pnl: 100 }),
  ]
  for (const row of invalid) assert.throws(() => stress([row], 0), /Unverified ledger/)
})

test('rejects negative or non-finite cost assumptions', () => {
  for (const cents of [-0.01, Number.NaN, Number.POSITIVE_INFINITY]) {
    assert.throws(() => stress([trade()], cents), /transaction-cost assumption/)
  }
})

test('current closed paper ledger rows pass validation per strategy without treating them as account trades', async () => {
  const ledger = JSON.parse(await readFile(new URL('../data/live/portfolio.json', import.meta.url), 'utf8'))
  assert.ok(Array.isArray(ledger.closedTrades))
  assert.ok(ledger.generatedAt)

  for (const strategy of new Set(ledger.closedTrades.map((row) => row.strategy))) {
    const rows = ledger.closedTrades.filter((row) => row.strategy === strategy)
    const result = stress(rows, 0)
    assert.equal(result.count, new Set(rows.map((row) => row.event_ticker)).size)
    assert.ok(Number.isFinite(result.gross))
    assert.ok(Number.isFinite(result.net))
    assert.ok(result.worst === null || Number.isFinite(result.worst))
    assert.ok(rows.every((row) => row.mode === 'sim'))
  }
})

import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runLab, selectRows, scoreArm, entryForMarket, entryFee, datasetSha256, DATASET_PATH, DATASET_SHA256, SEEDS, mulberry32 } from '../scripts/session-65cd7724/lab.mjs';

const dataset = JSON.parse(readFileSync(DATASET_PATH, 'utf8'));

test('dataset hash matches the frozen pre-registered input', () => {
  const buf = readFileSync(DATASET_PATH);
  assert.equal(datasetSha256(buf), DATASET_SHA256);
});

test('lab is deterministic across two runs (same seeds, same numbers)', () => {
  const a = runLab();
  const b = runLab();
  assert.deepEqual(a.hypotheses, b.hypotheses);
  assert.deepEqual(a.calibration, b.calibration);
});

test('frozen rule: entry bar has v>0, 0<bid<ask<1, ask<=0.05, within 24h and >=1h before close_ts', () => {
  const rows = selectRows(dataset.markets, 'yes').rows;
  assert.ok(rows.length > 0, 'expected at least one primary row');
  for (const r of rows) {
    assert.ok(r.bar_volume > 0, `${r.ticker}: v>0`);
    assert.ok(r.bar_bid > 0 && r.bar_ask < 1 && r.bar_bid < r.bar_ask, `${r.ticker}: two-sided interior quote`);
    assert.ok(r.bar_ask <= 0.05, `${r.ticker}: ask<=0.05`);
    assert.equal(r.price, r.bar_ask, `${r.ticker}: fill at ask`);
    assert.ok(r.hours_to_close >= 1, `${r.ticker}: >=1h lead`);
    assert.ok(r.hours_to_close <= 24, `${r.ticker}: <=24h window`);
  }
});

test('one contract per event: event tickers are unique in primary rows', () => {
  const rows = selectRows(dataset.markets, 'yes').rows;
  const events = rows.map((r) => r.event_ticker);
  assert.equal(new Set(events).size, events.length);
  // Highest-volume quote is the kept one when an event had several candidates.
  const multi = rows.filter((r) => r.alternatives_in_event > 1);
  assert.ok(multi.every((r) => r.alternatives_in_event <= 2));
});

test('P&L identity: pnl == win - price - fee, fee is the cent-rounded taker fee', () => {
  const rows = selectRows(dataset.markets, 'yes').rows;
  for (const r of rows) {
    assert.equal(r.fee, entryFee(r.price, r.series_ticker));
    assert.equal(r.pnl, Math.round((r.win - r.price - r.fee) * 10000) / 10000);
    assert.equal(r.win, r.result === 'yes' ? 1 : 0);
  }
});

test('frozen primary verdict matches the committed record (H-65CD-1)', () => {
  const lab = runLab();
  const primary = lab.hypotheses.find((h) => h.id === 'H-65CD-1');
  assert.equal(primary.role, 'primary');
  assert.equal(primary.summary.events, 37);
  assert.equal(primary.summary.wins, 6);
  assert.equal(primary.summary.netPnl, 4.52);
  assert.equal(primary.verdict, 'NOT ROBUST (positive but fragile)');
  assert.equal(primary.gates.G1_sample, true);
  assert.equal(primary.gates.G2_bootstrap_ci_excludes_zero, true);
  assert.equal(primary.gates.G3_permutation_p_lt_0_05, true);
  assert.equal(primary.gates.G4_walk_forward_3_of_4, false);
  assert.equal(primary.gates.G5_slippage_1c_positive, true);
  assert.equal(primary.gates.G6_fee_1_5x_positive, true);
  assert.equal(primary.walkForward.positiveFolds, 2);
  assert.equal(primary.concentration.flagTriggered, false);
});

test('frozen control verdict matches (H-65CD-2 UNDERPOWERED)', () => {
  const lab = runLab();
  const control = lab.hypotheses.find((h) => h.id === 'H-65CD-2');
  assert.equal(control.summary.events, 8);
  assert.equal(control.verdict, 'UNDERPOWERED');
  assert.equal(control.gates.G1_sample, false);
  assert.equal(control.concentration.flagTriggered, true);
});

test('the runner refuses a tampered dataset (hash pin)', () => {
  assert.throws(() => runLab({ datasetPath: 'package.json' }), /SHA-256 mismatch/);
});

test('no look-ahead: entry bar is strictly before close_ts by >= 1h for every row', () => {
  for (const arm of ['yes', 'no']) {
    for (const r of selectRows(dataset.markets, arm).rows) {
      assert.ok(r.bar_t <= r.close_ts - 3600, `${r.ticker}`);
    }
  }
});

test('PRNG is reproducible from the frozen seeds', () => {
  const a = mulberry32(SEEDS.bootstrapYes);
  const b = mulberry32(SEEDS.bootstrapYes);
  for (let i = 0; i < 5; i += 1) assert.equal(a(), b());
});

test('entryForMarket returns null when the quote is degenerate (ask=1 / bid=0)', () => {
  const market = {
    ticker: 'X', result: 'yes', close_ts: 100000,
    bars: [{ t: 100000 - 7200, c: 0.01, v: 10, bid: 0, ask: 1 }],
  };
  assert.equal(entryForMarket(market, 'yes'), null);
});

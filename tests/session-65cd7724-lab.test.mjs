import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { runLab, selectRows, scoreArm, entryForMarket, entryFee, datasetSha256, loadFrozenInput, DATASET_PATH, DATASET_SHA256, FROZEN_INPUT_PATH, SEEDS, mulberry32 } from '../scripts/session-65cd7724/lab.mjs';

const dataset = JSON.parse(readFileSync(DATASET_PATH, 'utf8'));

test('frozen pre-registered row set exists and the current dataset reproduces every frozen row', () => {
  const frozen = loadFrozenInput(FROZEN_INPUT_PATH);
  assert.equal(frozen.schema, 'zencoryx-session-65cd7724-frozen-input-v1');
  assert.equal(frozen.primary.length, 37);
  assert.equal(frozen.control.length, 8);
  assert.equal(frozen.datasetSha256Initial, DATASET_SHA256);
  const lab = runLab();
  assert.equal(lab.inputCheck.allFrozenRowsReproduced, true);
  assert.equal(lab.inputCheck.frozenRows.primary, 37);
  assert.equal(lab.inputCheck.frozenRows.control, 8);
  // Exact-dataset mode when the file is byte-identical to the frozen run; otherwise a reported refresh.
  assert.ok(['exact-dataset-sha', 'frozen-rows-reproduced-on-refreshed-dataset'].includes(lab.inputCheck.mode));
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

test('the runner refuses a dataset or frozen file that breaks the frozen contract', () => {
  // A dataset without the frozen rows (package.json is not a valid dataset).
  assert.throws(() => runLab({ datasetPath: 'package.json' }), /Frozen pre-registered input violated|Unexpected token|missing from refreshed public rows/);
  // A tampered frozen row must abort: mutate one frozen row's ask and expect the verifier to fail.
  const frozen = JSON.parse(readFileSync(FROZEN_INPUT_PATH, 'utf8'));
  const dir = path.join(os.tmpdir(), `frozen-tamper-${process.pid}`);
  fs.mkdirSync(dir, { recursive: true });
  const tampered = path.join(dir, 'frozen.json');
  const bad = structuredClone(frozen);
  bad.primary[0].bar_ask = 0.99;
  fs.writeFileSync(tampered, JSON.stringify(bad));
  try {
    assert.throws(() => runLab({ frozenPath: tampered }), /row changed/);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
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

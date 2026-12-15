/**
 * Session 98f46c26 re-test fixture tests — verify the runner's guard logic,
 * determinism and verdict vocabulary on a tiny synthetic dataset (no network,
 * no recorded-data dependency). Run:
 *   node --test tests/session-98f46c26-retest.test.mjs
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { runRetest, H4_MIN_VOLUME_24H } from '../scripts/session-98f46c26/retest.mjs';

/** Synthetic two-market state: one liquid (passes H4 guard), one without volume (excluded). */
function fixture() {
  const markets = [
    {
      ticker: 'FIXCRYPTO-31DEC26-T',
      topic: 'crypto',
      event_ticker: 'FIXCRYPTO-31DEC26',
      title: 'Fixture liquid market',
      close_time: '2026-12-31T12:00:00Z',
      fee_multiplier: 1,
      volume24h: 120, // passes guard
    },
    {
      ticker: 'FIXGOLF-31DEC26-T',
      topic: 'golf',
      event_ticker: 'FIXGOLF-31DEC26',
      title: 'Fixture market without recorded volume',
      close_time: '2026-12-31T12:00:00Z',
      fee_multiplier: 1,
      // volume24h deliberately missing -> must be excluded from H4 universe
    },
  ];
  const swing = [
    [1700000000, 0.5, 0.49, 0.51],
    [1700000900, 0.65, 0.64, 0.66], // +15c upswing -> H1 fades with NO
    [1700001800, 0.6, 0.59, 0.61], // +15 min -> time stop
  ];
  const state = {
    version: 'fixture',
    history: {
      'FIXCRYPTO-31DEC26-T': swing,
      'FIXGOLF-31DEC26-T': swing,
    },
    resolutions: [],
  };
  return { state, markets };
}

const VERDICTS = [
  'NOT TESTABLE',
  'PROVISIONALLY SUPPORTED',
  'NOT ROBUST',
  'NOT SUPPORTED',
];

test('H4 volume guard excludes markets with missing recorded volume', () => {
  const { state, markets } = fixture();
  const { report } = runRetest({ state, markets, reps: 50, seed: 42 });
  assert.equal(report.dataset.markets, 2);
  assert.equal(report.dataset.markets_in_h4_universe, 1, 'only the market with recorded volume24h >= 50 may enter the H4 universe');
  assert.ok(report.dataset.ticks_h4_universe < report.dataset.ticks, 'H4 universe must be a strict subset');
  assert.equal(report.dataset.h4_guard, `recorded volume24h >= ${H4_MIN_VOLUME_24H} contracts; missing volume excluded`);
});

test('re-test produces all four pre-registered hypotheses with allowed verdicts', () => {
  const { state, markets } = fixture();
  const { report } = runRetest({ state, markets, reps: 50, seed: 42 });
  const ids = report.results.map((r) => r.hypothesis.id);
  assert.deepEqual(ids, ['H1', 'H2', 'H3', 'H4']);
  for (const r of report.results) {
    assert.ok(
      VERDICTS.some((v) => r.verdict.startsWith(v)),
      `unexpected verdict vocabulary: ${r.verdict}`,
    );
    assert.ok(r.hypothesis.claim && r.hypothesis.falsify, 'each hypothesis keeps claim + falsify text');
    assert.ok(r.robustness.bootstrap && r.robustness.permutation, 'robustness battery present');
    assert.ok(typeof r.robustness.deflated_sharpe === 'object', 'DSR reported for every hypothesis');
  }
});

test('fixture swing produces at least one H1 trade (pipeline is live, not vacuous)', () => {
  const { state, markets } = fixture();
  const { report } = runRetest({ state, markets, reps: 50, seed: 42 });
  const h1 = report.results.find((r) => r.hypothesis.id === 'H1');
  assert.ok(h1.base_run.trade_count >= 1, 'the +15c fixture swing must trigger the pre-registered H1 rule');
});

test('H4 trades (if any) only touch guarded markets', () => {
  const { state, markets } = fixture();
  const { report } = runRetest({ state, markets, reps: 50, seed: 42 });
  const h4 = report.results.find((r) => r.hypothesis.id === 'H4');
  const volByTicker = new Map(markets.map((m) => [m.ticker, m.volume24h]));
  for (const t of [...h4.closed_trades, ...h4.open_trades]) {
    const v = volByTicker.get(t.ticker);
    assert.ok(Number.isFinite(v) && v >= H4_MIN_VOLUME_24H, `H4 traded unguarded market ${t.ticker}`);
  }
});

test('deterministic given the same seed', () => {
  const { state, markets } = fixture();
  const a = runRetest({ state, markets, reps: 50, seed: 42 }).report;
  const b = runRetest({ state, markets, reps: 50, seed: 42 }).report;
  assert.equal(JSON.stringify(a.results), JSON.stringify(b.results));
  assert.equal(JSON.stringify(a.comparison), JSON.stringify(b.comparison));
});

test('preregistration links are carried in the report', () => {
  const { state, markets } = fixture();
  const { report } = runRetest({ state, markets, reps: 50, seed: 42 });
  assert.match(report.preregistration.h1_h3, /HYPOTHESIS\.md$/);
  assert.match(report.preregistration.h4, /H4-preregistration\.md$/);
  assert.match(report.preregistration.h4_commit, /5bc420a/);
  assert.ok(report.headline.length > 0);
});

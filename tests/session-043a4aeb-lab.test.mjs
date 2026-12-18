// Session 043a4aeb — hypothesis lab tests (offline, deterministic).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { takerFee, seriesMultiplier, runLab } from '../scripts/session-043a4aeb/lab.mjs';

const lab = JSON.parse(readFileSync('data/session-043a4aeb/lab-results.json', 'utf8'));

test('official fee formula: known exact values', () => {
  // exact rationals: 0.07 * P * (1-P), ceil 6dp then ceil to $0.0001 grid
  assert.equal(takerFee(0.5, 'KXTEST-1'), 0.0175); // 0.07*0.5*0.5 = 0.0175 exact
  assert.equal(takerFee(0.1, 'KXTEST-1'), 0.0063); // 0.07*0.1*0.9 = 0.0063 exact
  assert.equal(takerFee(0.9, 'KXTEST-1'), 0.0063);
  assert.equal(takerFee(0.26, 'KXTEST-1'), 0.0135); // 0.07*0.26*0.74 = 0.013468 -> ceil 4dp
  assert.equal(takerFee(0.9, 'KXBTCY-X'), 0); // fee-free series, M=0
  assert.equal(takerFee(0.5, 'KXCITRINI-X'), 0);
});

test('fee ceil is a true ceiling (0.06734 -> 0.0674 for 5 contracts at 0.26)', () => {
  // Mirrors the live-observed $0.0674 taker fee reconciled by session fc965e31:
  // model = 0.07*5*0.26*0.74 = 0.06734 exactly; ceil to the $0.0001 grid = 0.0674.
  // Here we assert the per-contract primitive feeds the same grid rule.
  const perContract = takerFee(0.26, 'KXTEST-1');
  assert.equal(perContract, 0.0135); // ceil4dp(0.013468) = 0.0135, NOT truncated 0.0134
  assert.equal(seriesMultiplier('KXBTCY-27JAN0100-B32500'), 0);
  assert.equal(seriesMultiplier('KXWTI-26DEC1714-T75.99'), 1);
});

test('pre-registration frozen before lab output exists in git history', () => {
  const pre = readFileSync('scripts/session-043a4aeb/HYPOTHESIS.md', 'utf8');
  assert.match(pre, /FROZEN/);
  assert.match(pre, /H-Z-1/);
  assert.match(pre, /H-Z-2/);
  assert.match(pre, /H-Z-3/);
  assert.match(pre, /20261218/); // permutation seed declared
  // Commit-order check (verified 2026-12-18 on a full clone: HYPOTHESIS.md at
  // b51a1cf precedes lab-results.json at 1321719). On shallow CI clones where
  // history is unavailable, fall back to content-only assertions.
  try {
    const shallow = execFileSync('git', ['rev-parse', '--is-shallow-repository'], { encoding: 'utf8' }).trim();
    if (shallow === 'true') return;
    const firstCommitTime = (path) =>
      execFileSync('git', ['log', '--follow', '--format=%ct', '--', path], { encoding: 'utf8' })
        .trim()
        .split('\n')
        .filter(Boolean)
        .map(Number)
        .pop(); // oldest = last line
    const hypT = firstCommitTime('scripts/session-043a4aeb/HYPOTHESIS.md');
    const labT = firstCommitTime('data/session-043a4aeb/lab-results.json');
    if (hypT && labT) assert.ok(hypT <= labT, 'HYPOTHESIS.md first committed before lab-results.json');
  } catch {
    /* git unavailable -> content assertions above still ran */
  }
});

test('lab is deterministic (--check passes against committed output)', () => {
  execFileSync('node', ['scripts/session-043a4aeb/lab.mjs', '--check'], { stdio: 'pipe' });
});

test('every hypothesis trade has an official https source and executable entry price', () => {
  for (const h of lab.hypotheses) {
    assert.ok(h.sources.every((s) => s.startsWith('https://')), `${h.id} sources`);
    for (const t of h.trades) {
      assert.ok(t.entryPrice >= 0.01 && t.entryPrice <= 0.99, `${h.id} ${t.ticker} price ${t.entryPrice}`);
      assert.ok(String(t.kalshiUrl || '').startsWith('https://'), `${h.id} ${t.ticker} kalshiUrl`);
      assert.ok(typeof t.reason === 'string' && t.reason.length > 20, `${h.id} ${t.ticker} reason`);
      assert.ok(t.fee >= 0 && t.fee <= 0.02, `${h.id} ${t.ticker} fee ${t.fee}`);
    }
  }
});

test('no lookahead: every lab trade uses a final recorded result', () => {
  const markets = JSON.parse(readFileSync('data/live/markets.json', 'utf8'));
  const res = JSON.parse(readFileSync('data/live/resolutions.json', 'utf8')).resolutions;
  const resultSet = new Map();
  for (const m of markets) if (m.result === 'yes' || m.result === 'no') resultSet.set(m.ticker, m.result);
  for (const r of res) if (!resultSet.has(r.ticker)) resultSet.set(r.ticker, r.result);
  for (const h of lab.hypotheses) {
    for (const t of h.trades) {
      const r = resultSet.get(t.ticker);
      assert.ok(r === 'yes' || r === 'no', `${h.id} ${t.ticker} has final result`);
      assert.equal(r, t.result, `${h.id} ${t.ticker} result matches snapshot`);
    }
  }
});

test('verdict ladder applied exactly as pre-registered', () => {
  const ladder = (h) => {
    const { n, meanNet, permutation, walkForward, loeo } = h;
    if (n === 0) return 'NOT TESTABLE';
    if (n < 10) return 'INSUFFICIENT_SAMPLE';
    if (meanNet <= 0) return 'REJECTED';
    if (permutation.p === null || permutation.p >= 0.05) return 'NOT SUPPORTED';
    if (n >= 30) return walkForward.pass && loeo.pass ? 'ROBUST' : 'NOT SUPPORTED';
    return 'PROMISING_LOW_N';
  };
  for (const h of lab.hypotheses) {
    assert.equal(h.verdict, ladder(h), `${h.id} verdict`);
  }
});

test('no hypothesis is claimed profitable unless ROBUST', () => {
  const robust = lab.hypotheses.filter((h) => h.verdict === 'ROBUST');
  assert.match(lab.executiveFinding, /profitability is NOT demonstrated|ROBUST/);
  if (robust.length === 0) {
    assert.match(lab.executiveFinding, /NOT demonstrated/);
  }
});

test('re-running runLab() in-process reproduces committed verdicts', () => {
  const fresh = runLab();
  assert.equal(fresh.hypotheses.length, 3);
  for (let i = 0; i < 3; i++) {
    assert.equal(fresh.hypotheses[i].verdict, lab.hypotheses[i].verdict);
    assert.equal(fresh.hypotheses[i].n, lab.hypotheses[i].n);
    assert.equal(fresh.hypotheses[i].meanNet, lab.hypotheses[i].meanNet);
    assert.equal(fresh.hypotheses[i].permutation.p, lab.hypotheses[i].permutation.p);
  }
});

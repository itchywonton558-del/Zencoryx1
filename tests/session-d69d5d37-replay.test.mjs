import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { RUNS, runReplay } from '../scripts/session-d69d5d37/replay.mjs';
import { eligiblePaperTrade, runPaperReplay } from '../scripts/session-d69d5d37/paper-replay.mjs';

const root = process.cwd();
function temporary() {
  return mkdtempSync(path.join(os.tmpdir(), 'd69d5d37-test-'));
}
function read(file) {
  return readFileSync(path.join(root, file), 'utf8');
}

test('frozen replay is byte-identical to the recorded historical result', () => {
  const output = temporary();
  try {
    runReplay('frozen', output);
    assert.equal(
      readFileSync(path.join(output, 'results.json'), 'utf8'),
      read('data/session-ffe0fb23/results.json'),
    );
    const provenance = JSON.parse(readFileSync(path.join(output, 'provenance.json'), 'utf8'));
    assert.equal(provenance.sourceCommit, RUNS.frozen.commit);
    assert.equal(provenance.network, 'none');
    assert.equal(provenance.inputs.length, 5);
    assert.ok(provenance.inputs.every((input) => /^[a-f0-9]{64}$/.test(input.sha256)));
  } finally {
    rmSync(output, { recursive: true, force: true });
  }
});

test('pinned snapshot replay is deterministic and records its input hashes', () => {
  const output = temporary();
  try {
    runReplay('snapshot', output);
    assert.equal(
      readFileSync(path.join(output, 'results.json'), 'utf8'),
      read('data/session-d69d5d37/replay/snapshot/results.json'),
    );
    const results = JSON.parse(readFileSync(path.join(output, 'results.json'), 'utf8'));
    assert.deepEqual(results.hypotheses.map((hypothesis) => [hypothesis.id, hypothesis.verdict]), [
      ['H-EED-1', 'LOW_N'],
      ['H-EED-2', 'REJECTED'],
    ]);
  } finally {
    rmSync(output, { recursive: true, force: true });
  }
});

test('paper replay publishes only aligned active simulated entries', () => {
  const output = temporary();
  try {
    const ledger = runPaperReplay(output);
    assert.equal(ledger.summary.total, 3);
    assert.equal(ledger.summary.open, 3);
    assert.equal(ledger.summary.settled, 0);
    assert.equal(ledger.summary.realizedPnl, 0);
    assert.equal(ledger.summary.excluded, 1);
    assert.equal(ledger.accountPerformance, null);
    for (const trade of ledger.trades) {
      assert.equal(trade.mode, 'paper');
      assert.equal(trade.status, 'open');
      assert.equal(trade.replay.settlementInferred, false);
      assert.ok(trade.reasonCode);
      assert.ok(trade.reasoning);
      assert.ok(trade.category);
      assert.ok(trade.sources.market.startsWith('https://external-api.demo.kalshi.co/'));
      assert.ok(trade.replay.entryObservedAt > trade.replay.baselineObservedAt);
    }
    assert.ok(ledger.excluded.some((item) => item.reason.includes('market-not-active')));
  } finally {
    rmSync(output, { recursive: true, force: true });
  }
});

test('eligibility fails closed for stale, closed, resolved, or missing evidence', () => {
  const baseline = { ticker: 'TEST-1', status: 'active', result: '', last: 0.5 };
  const entry = { ticker: 'TEST-1', status: 'active', result: '', last: 0.7 };
  const trade = { ticker: 'TEST-1', mode: 'paper', status: 'open', side: 'no', entry: 0.3 };
  assert.equal(eligiblePaperTrade(trade, baseline, entry).eligible, true);
  assert.equal(eligiblePaperTrade(trade, baseline, entry, 200, 100).reason, 'snapshot-times-not-aligned');
  assert.equal(eligiblePaperTrade(trade, { ...baseline, status: 'closed' }, entry).eligible, false);
  assert.equal(eligiblePaperTrade(trade, baseline, { ...entry, result: 'yes' }).reason, 'already-resolved');
  assert.equal(eligiblePaperTrade(trade, null, entry).reason, 'missing-market-pair');
  assert.equal(eligiblePaperTrade({ ...trade, status: 'settled' }, baseline, entry).reason, 'not-an-open-paper-entry');
});

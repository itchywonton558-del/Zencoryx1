import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { feePerContract } from '../scripts/session-eed557b7/lab.mjs';
import { kalshiFee } from '../scripts/kalshi/lib.mjs';

const root = process.cwd();
const labBin = path.join(root, 'scripts/session-eed557b7/lab.mjs');

function runLab(outDir, now) {
  execFileSync(process.execPath, [labBin], {
    cwd: root,
    env: { ...process.env, EED_LAB_OUT: outDir, EED_LAB_NOW: String(now) },
    stdio: 'pipe',
  });
  return JSON.parse(fs.readFileSync(path.join(outDir, 'results.json'), 'utf8'));
}

test('frozen taker fee formula matches the official lib implementation (standard mode)', () => {
  for (const p of [0.01, 0.03, 0.075, 0.1, 0.19, 0.285, 0.41, 0.5, 0.6025, 0.77, 0.91, 0.97]) {
    for (const c of [1, 3, 10]) {
      const mine = feePerContract(p) * c;
      const lib = kalshiFee(p, c, { mode: 'taker', overrideMode: 'standard' });
      // lib rounds the TOTAL up to the centicent; ours rounds per contract then sums.
      // For c=1 they must match exactly.
      if (c === 1) assert.equal(mine, lib, `price ${p}`);
      else assert.ok(Math.abs(mine - lib) <= 0.0001 * c + 1e-12, `price ${p} contracts ${c}: ${mine} vs ${lib}`);
    }
  }
  assert.equal(feePerContract(0), 0);
  assert.equal(feePerContract(1), 0);
  assert.equal(feePerContract(0.5), 0.0175); // 0.07*0.25 = 0.0175 exactly
});

test('lab run is deterministic under a pinned clock', () => {
  const a = fs.mkdtempSync(path.join(os.tmpdir(), 'eed-lab-a-'));
  const b = fs.mkdtempSync(path.join(os.tmpdir(), 'eed-lab-b-'));
  const now = 1797400000000;
  const ra = runLab(a, now);
  const rb = runLab(b, now);
  assert.equal(
    fs.readFileSync(path.join(a, 'results.json'), 'utf8'),
    fs.readFileSync(path.join(b, 'results.json'), 'utf8'),
  );
  assert.equal(ra.generatedAt, now);
  assert.equal(rb.generatedAt, now);
});

test('committed lab results match a fresh pinned rerun while inputs are unchanged', () => {
  const committed = JSON.parse(fs.readFileSync(path.join(root, 'data/session-eed557b7/results.json'), 'utf8'));
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'eed-lab-c-'));
  const fresh = runLab(tmp, committed.generatedAt);
  // If upstream inputs (alerts/resolutions/candles) moved since the committed run,
  // the fresh run legitimately differs — then only validate shape and verdicts.
  const inputsUnchanged = fresh.inputs.every((i) => {
    const prev = committed.inputs.find((x) => x.path === i.path);
    return prev && prev.sha256 === i.sha256;
  });
  for (const h of fresh.hypotheses) {
    assert.ok(['ROBUST', 'LOW_N', 'INCONCLUSIVE', 'REJECTED'].includes(h.verdict), `${h.id} verdict in frozen set`);
    assert.ok(h.base.n >= 0);
    if (inputsUnchanged) {
      const prev = committed.hypotheses.find((x) => x.id === h.id);
      assert.ok(prev, `hypothesis ${h.id} present in committed results`);
      assert.equal(h.verdict, prev.verdict, `${h.id} verdict stable`);
      assert.equal(h.base.n, prev.base.n, `${h.id} n stable`);
      assert.equal(h.base.net, prev.base.net, `${h.id} net stable`);
      assert.deepEqual(h.gates, prev.gates, `${h.id} gates stable`);
    }
  }
});

test('H-EED-1 causality: alert precedes recorded settlement; entries in (0,1)', () => {
  const results = JSON.parse(fs.readFileSync(path.join(root, 'data/session-eed557b7/results.json'), 'utf8'));
  const h1 = results.hypotheses.find((h) => h.id === 'H-EED-1');
  assert.ok(h1.trades.length > 0, 'at least one scored trade');
  for (const t of h1.trades) {
    assert.ok(t.entry > 0 && t.entry < 1, 'entry price in (0,1)');
    assert.ok(t.fee >= 0, 'fee non-negative');
    assert.ok(['yes', 'no'].includes(t.side), 'side valid');
    if (t.settlementTs) assert.ok(Date.parse(t.settlementTs) / 1000 >= t.ts, `settlement after alert for ${t.ticker}`);
    assert.equal(t.payout, t.result === t.side ? 1 : 0, 'payout follows recorded result only');
  }
  // structural finding must be recorded: agreement is vacuous on this data
  assert.equal(h1.agreement.sideIsAlwaysFade, true, 'model.side defined as fade side (structural)');
  assert.ok(h1.agreement.structuralNote.includes('vacuous'), 'structural note published');
});

test('H-EED-2 causality: swing and entry precede settlement; frozen verdict mapping holds', () => {
  const results = JSON.parse(fs.readFileSync(path.join(root, 'data/session-eed557b7/results.json'), 'utf8'));
  const h2 = results.hypotheses.find((h) => h.id === 'H-EED-2');
  assert.ok(h2.trades.length >= 30, `n=${h2.trades.length} recorded`);
  for (const t of h2.trades) {
    assert.ok(t.entry > 0 && t.entry < 1, 'entry in (0,1)');
    assert.ok(t.swingTs < t.entryTs, 'swing before entry bar');
    if (t.settlementTs) assert.ok(t.entryTs < t.settlementTs, `entry before settlement for ${t.ticker}`);
    assert.equal(t.payout, t.result === t.side ? 1 : 0, 'payout follows recorded result only');
  }
  // frozen mapping: net <= 0 -> REJECTED; n >= 30 and p >= 0.05 -> REJECTED
  if (h2.base.net <= 0) assert.equal(h2.verdict, 'REJECTED');
  else if (h2.base.n >= 30 && h2.battery.permutation.p >= 0.05) assert.equal(h2.verdict, 'REJECTED');
  else if (h2.base.n < 30 || !h2.gates.topicBreadth) assert.equal(h2.verdict, 'LOW_N');
  // both hypotheses must never claim ROBUST while any gate is false
  for (const h of results.hypotheses) {
    if (h.verdict === 'ROBUST') {
      for (const [k, v] of Object.entries(h.gates)) assert.equal(v, true, `ROBUST requires gate ${k}`);
    }
  }
});

test('no key material or credentials appear in lab outputs', () => {
  for (const p of [
    'data/session-eed557b7/results.json',
    'data/session-eed557b7/report.md',
  ]) {
    const text = fs.readFileSync(path.join(root, p), 'utf8');
    assert.ok(!text.includes('PRIVATE KEY'), `${p} has no private key`);
    assert.ok(!/KALSHI_DEMO_KEY_ID\s*=\s*\S/.test(text), `${p} has no key id assignment`);
    assert.ok(!text.includes('BEGIN OPENSSH'), `${p} has no ssh material`);
  }
});

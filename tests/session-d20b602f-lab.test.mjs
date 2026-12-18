// Session d20b602f — lab integrity: gates are recomputed independently from
// the trade rows and checked against the recorded verdict; inputs and the
// pre-registration are hashed; the run is deterministic.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { sha256Hex, mean, round4 } from '../scripts/session-d20b602f/lib.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const DATA = path.join(ROOT, 'data', 'session-d20b602f');
const results = JSON.parse(fs.readFileSync(path.join(DATA, 'results.json'), 'utf8'));

test('pre-registration hash matches the committed HYPOTHESIS.md', () => {
  const text = fs.readFileSync(path.join(ROOT, 'scripts', 'session-d20b602f', 'HYPOTHESIS.md'), 'utf8');
  assert.equal(results.hypothesisSha256, sha256Hex(text));
});

test('input hash matches the committed history dataset', () => {
  const text = fs.readFileSync(path.join(ROOT, 'docs', 'strategy-lab', 'data', 'history-dataset.json'), 'utf8');
  assert.equal(results.inputs[0].sha256, sha256Hex(text));
});

for (const key of ['h_d1', 'h_d2']) {
  test(`${key}: gates recompute from the trade rows`, () => {
    const h = results[key];
    const settled = h.trades.filter((t) => typeof t.net === 'number');
    assert.equal(h.n_settled, settled.length);
    if (settled.length) {
      assert.equal(h.mean_net_per_contract, round4(mean(settled.map((t) => t.net))));
    }
    // G1 consistency
    assert.equal(h.gates.G1_profitability.pass, h.mean_net_per_contract > 0);
    // G5 consistency
    assert.equal(h.gates.G5_sample_size.pass, h.n_settled >= 30);
    // G2 p-value bounds
    const p = h.gates.G2_permutation.p;
    assert.ok(p === null || (p > 0 && p <= 1), `p=${p}`);
    // verdict mapping is exactly the frozen one
    const g1 = h.gates.G1_profitability.pass;
    const battery = h.gates.G2_permutation.pass && h.gates.G3_fee_stress_2x.pass && h.gates.G4_split_half.pass && h.gates.G6_placebo.pass;
    const g5 = h.gates.G5_sample_size.pass;
    const expected = !g1 ? 'NOT SUPPORTED' : (!battery ? 'NOT ROBUST' : (!g5 ? 'LOW_N' : 'SUPPORTED'));
    assert.equal(h.verdict, expected);
    // LOW_N flag recorded alongside whenever G5 fails
    if (!g5) assert.ok(h.flags.includes('LOW_N'));
    // every trade carries categorized reasoning
    for (const t of h.trades) {
      assert.ok(t.reasoning && t.reasoning.length > 20, t.ticker);
      assert.equal(t.category, 'momentum');
    }
  });
}

test('placebo trades exist and are labelled', () => {
  assert.ok(results.h_d1.placeboTrades.length > results.h_d1.trades.length);
  for (const t of results.h_d1.placeboTrades) assert.match(t.hypothesis, /-placebo$/);
});

test('benchmarks are recorded and never gated', () => {
  const b = results.benchmarks;
  assert.ok(b.universe_markets > 100);
  assert.ok(b.yes_base_rate > 0 && b.yes_base_rate < 1);
  assert.match(b.note, /not gates/);
});

test('run is deterministic (second run reproduces identical results)', () => {
  const before = fs.readFileSync(path.join(DATA, 'results.json'), 'utf8');
  const r = spawnSync(process.execPath, [path.join(ROOT, 'scripts', 'session-d20b602f', 'lab.mjs')], { encoding: 'utf8' });
  assert.equal(r.status, 0, r.stderr);
  const after = fs.readFileSync(path.join(DATA, 'results.json'), 'utf8');
  assert.equal(after, before);
});

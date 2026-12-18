// Session b1bf3569 — the pre-registration cannot be edited silently.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync, existsSync } from 'node:fs';

const url = (p) => new URL(`../${p}`, import.meta.url);
const REG = JSON.parse(readFileSync(url('scripts/session-b1bf3569/hypotheses.json'), 'utf8'));
// sha256 of the registry with `amendments` removed, as committed at the freeze (commit "freeze
// cross-asset perps pre-registration", 2026-12-18T07:5xZ, before any rule was evaluated).
const FROZEN_CORE_SHA256 = '1fe360b6b813686257a0ca6cac491b849563b95fbdd24ed5610e56e167978cbf';

test('frozen core of the registry is unchanged (amendments are append-only and separate)', () => {
  const { amendments, ...core } = REG;
  assert.equal(createHash('sha256').update(JSON.stringify(core)).digest('hex'), FROZEN_CORE_SHA256);
  assert.ok(Array.isArray(amendments));
  for (const a of amendments) for (const k of ['id', 'logged_at', 'type', 'finding', 'rule', 'reporting']) assert.ok(a[k], `amendment ${a.id || '?'} needs ${k}`);
});

test('registry is internally consistent', () => {
  assert.deepEqual(REG.hypotheses.map((h) => h.id), ['XA-H1', 'XA-H2', 'XA-H3', 'XA-H4', 'XA-H5', 'XA-H6']);
  assert.equal(REG.hypotheses.filter((h) => h.retrospective).length, 5);
  assert.equal(REG.bars.history_start_ts, Date.parse(REG.bars.history_start_iso) / 1000);
  assert.ok(REG.data_seen_before_freeze.length >= 3, 'what was seen before the freeze must be disclosed');
  assert.match(REG.verdicts.note, /DEMO exchange only/);
});

test('published results reference this registry and never promote a hypothesis beyond its gates', { skip: !existsSync(url('data/session-b1bf3569/research/results.json')) }, () => {
  const R = JSON.parse(readFileSync(url('data/session-b1bf3569/research/results.json'), 'utf8'));
  assert.equal(R.registry.frozen_core_sha256, FROZEN_CORE_SHA256);
  const ORDER = ['REJECTED_NET', 'INSUFFICIENT_SAMPLE', 'INCONCLUSIVE', 'SUPPORTED_ON_DEMO'];
  for (const [id, r] of Object.entries(R.results)) {
    assert.ok(ORDER.includes(r.published_verdict), `${id} verdict`);
    assert.ok(ORDER.indexOf(r.published_verdict) <= ORDER.indexOf(r.verdict_as_registered), `${id}: published verdict may not beat the as-registered one`);
    assert.ok(ORDER.indexOf(r.published_verdict) <= ORDER.indexOf(r.verdict_amended), `${id}: published verdict may not beat the amended one`);
    if (r.published_verdict === 'SUPPORTED_ON_DEMO') assert.ok(r.gates.every((g) => g.pass), `${id}: every gate must pass`);
    const dailySum = r.daily.reduce((s, d) => s + d[1], 0);
    assert.ok(Math.abs(dailySum - r.total_net) < 0.5, `${id}: daily series (${dailySum}) must sum to the ledger total (${r.total_net})`);
  }
});

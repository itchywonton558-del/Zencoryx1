// Session d20b602f — stats + derivation integrity tests.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { bootstrapMeanCI, permutationP, mulberry32, mean, round4 } from '../scripts/session-d20b602f/lib.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const DATA = path.join(ROOT, 'data', 'session-d20b602f');

test('seeded RNG and bootstrap are deterministic', () => {
  const vals = [0.1, -0.2, 0.3, -0.05, 0.0];
  const a = bootstrapMeanCI(vals, 42, 500);
  const b = bootstrapMeanCI(vals, 42, 500);
  assert.deepEqual(a, b);
  assert.ok(a.lo <= mean(vals) + 1e-9 && a.hi >= mean(vals) - 1e-9);
  const r1 = mulberry32(7);
  const r2 = mulberry32(7);
  assert.equal(r1(), r2());
});

test('permutation p stays in (0, 1] and is side-sensitive', () => {
  // four synthetic trades where the actual side is always right
  const trades = [
    { entryYes: 0.4, result: 'yes', actualSide: 'yes' },
    { entryYes: 0.45, result: 'yes', actualSide: 'yes' },
    { entryYes: 0.35, result: 'yes', actualSide: 'yes' },
    { entryYes: 0.55, result: 'yes', actualSide: 'yes' },
  ];
  const { p } = permutationP(trades, 20261220, 500);
  assert.ok(p > 0 && p <= 1, `p=${p}`);
  assert.ok(p < 0.2, `perfect sides should give small p, got ${p}`);
});

test('category-stats totals reconcile with the unified ledger', () => {
  const ledger = JSON.parse(fs.readFileSync(path.join(DATA, 'unified-ledger.json'), 'utf8'));
  const stats = JSON.parse(fs.readFileSync(path.join(DATA, 'category-stats.json'), 'utf8'));
  assert.equal(stats.totals.rows, ledger.counts.total);
  assert.equal(stats.totals.forward_rows, ledger.counts.forward_execution);
  assert.equal(stats.totals.replay_rows, ledger.counts.offline_replay);
  assert.equal(stats.totals.forward_deduplicated_rows <= stats.totals.forward_rows, true);
  // category buckets sum to totals
  let sum = 0;
  for (const c of Object.values(stats.byCategory)) sum += c.forward_all.rows + c.offline_replay.rows;
  assert.equal(sum, stats.totals.rows);
});

test('derivation is frozen to forward_execution rows and names its caveats', () => {
  const derivation = JSON.parse(fs.readFileSync(path.join(DATA, 'derivation.json'), 'utf8'));
  assert.match(derivation.basis, /forward_execution/);
  assert.ok(Array.isArray(derivation.category_ranking) && derivation.category_ranking.length > 0);
  assert.equal(derivation.h_d2_topic_restriction.length, 2);
  assert.ok(derivation.caveats.length >= 2);
});

test('challenge log covers the high-severity fundamentals', () => {
  const log = JSON.parse(fs.readFileSync(path.join(DATA, 'challenge-log.json'), 'utf8'));
  const highs = log.challenges.filter((c) => c.severity === 'high');
  assert.ok(highs.length >= 3);
  for (const c of log.challenges) {
    assert.ok(c.statement.length > 40, c.id);
    assert.ok(Array.isArray(c.evidence) && c.evidence.length >= 1, c.id);
    for (const e of c.evidence) assert.match(e.url, /^https?:\/\//, `${c.id} evidence url`);
  }
  for (const v of log.verdictRegister) {
    assert.ok(['H-D-1', 'H-D-2'].includes(v.id));
  }
});

test('stats pipeline rewrites byte-identical output for unchanged inputs', () => {
  const before = fs.readFileSync(path.join(DATA, 'category-stats.json'), 'utf8');
  const r = spawnSync(process.execPath, [path.join(ROOT, 'scripts', 'session-d20b602f', 'stats.mjs')], { encoding: 'utf8' });
  assert.equal(r.status, 0, r.stderr);
  const after = fs.readFileSync(path.join(DATA, 'category-stats.json'), 'utf8');
  assert.equal(after, before);
});

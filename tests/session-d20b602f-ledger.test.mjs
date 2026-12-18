// Session d20b602f — unified-ledger integrity tests. Every row must carry
// provenance; categories must come from the frozen vocabulary; no credential
// material may appear in any output.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { CATEGORY_VOCABULARY } from '../scripts/session-d20b602f/lib.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const DATA = path.join(ROOT, 'data', 'session-d20b602f');

test('ingest runs clean and writes the unified ledger', () => {
  const r = spawnSync(process.execPath, [path.join(ROOT, 'scripts', 'session-d20b602f', 'ingest.mjs')], { encoding: 'utf8' });
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /unified-ledger\.json: \d+ rows/);
  assert.doesNotMatch(r.stdout, /warn:/);
});

test('every row carries file + pointer + GitHub blob provenance and a known category', () => {
  const ledger = JSON.parse(fs.readFileSync(path.join(DATA, 'unified-ledger.json'), 'utf8'));
  assert.ok(ledger.rows.length >= 300, `expected >= 300 rows, got ${ledger.rows.length}`);
  for (const row of ledger.rows) {
    assert.match(row.source_blob, /^https:\/\/github\.com\/itchywonton558-del\/Zencoryx1\/blob\/main\//, row.row_id);
    assert.ok(row.source_file && fs.existsSync(path.join(ROOT, row.source_file)), `source file exists: ${row.source_file}`);
    assert.match(row.source_pointer, /^\//, row.row_id);
    assert.ok(CATEGORY_VOCABULARY.includes(row.category), `category ${row.category} in vocabulary`);
    assert.ok(['forward_execution', 'offline_replay'].includes(row.evidence_class), row.row_id);
    if (typeof row.net_per_contract === 'number') {
      assert.ok(['win', 'loss', 'flat'].includes(row.outcome), row.row_id);
    }
  }
});

test('evidence classes stay separated and counted honestly', () => {
  const ledger = JSON.parse(fs.readFileSync(path.join(DATA, 'unified-ledger.json'), 'utf8'));
  const fwd = ledger.rows.filter((r) => r.evidence_class === 'forward_execution');
  const rep = ledger.rows.filter((r) => r.evidence_class === 'offline_replay');
  assert.equal(ledger.counts.forward_execution, fwd.length);
  assert.equal(ledger.counts.offline_replay, rep.length);
  assert.equal(ledger.counts.total, fwd.length + rep.length);
  // dry-run rows settled by recorded resolution must be labelled simulated
  for (const r of fwd.filter((x) => x.status === 'dry-run' && typeof x.net_per_contract === 'number')) {
    assert.equal(r.pnl_basis, 'simulated_hold_to_recorded_resolution', r.row_id);
  }
});

test('no credential material in any session output', () => {
  const files = fs.readdirSync(DATA).filter((f) => f.endsWith('.json'));
  assert.ok(files.length >= 5);
  for (const f of files) {
    const text = fs.readFileSync(path.join(DATA, f), 'utf8');
    assert.ok(!text.includes('BEGIN PRIVATE KEY'), `${f} contains PEM marker`);
    assert.ok(!text.includes('6a77cab2'), `${f} contains key id`);
    assert.ok(!text.includes('MC4CAQAwBQYDK2Vw'), `${f} contains key body`);
  }
});

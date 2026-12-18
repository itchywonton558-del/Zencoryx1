// Session 3fbef4a3 — lab tests: fee math vs official table examples,
// pre-registered verdict logic on frozen fixtures, committed-output consistency.
import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, writeFileSync, rmSync, existsSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { takerFee, makerFee, seriesMultipliers } from '../scripts/session-3fbef4a3/fees.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const LAB = path.join(ROOT, 'scripts/session-3fbef4a3/lab.mjs');
const FIX = path.join(ROOT, 'data/session-3fbef4a3/fixtures');

function runLab(dataset, outDir) {
  execFileSync(process.execPath, [LAB, '--dataset', dataset, '--out-dir', outDir], { stdio: 'pipe' });
  return JSON.parse(readFileSync(path.join(outDir, 'fl-lab.json'), 'utf8'));
}

test('taker fee matches the official printed table examples', () => {
  // Examples from the General Trading Fees Table (ceil to next cent):
  // $0.01 at C=1,P=$0.01 · $0.34 at C=100,P=$0.05 · $1.60 at C=100,P=$0.35
  assert.equal(takerFee(0.01, 1), 0.01);
  assert.equal(takerFee(0.05, 100), 0.34);
  assert.equal(takerFee(0.35, 100), 1.6);
});

test('zero-fee series override and default multipliers', () => {
  assert.equal(takerFee(0.5, 10, { seriesTicker: 'KXBTCY' }), 0);
  assert.deepEqual(seriesMultipliers('KXBTCY'), { taker: 0, maker: 0, knownOverride: true });
  assert.deepEqual(seriesMultipliers('KXUNKNOWN'), { taker: 1, maker: 0, knownOverride: false });
  // Default maker multiplier is 0 (no maker fee) unless overridden.
  assert.equal(makerFee(0.5, 10), 0);
});

test('maker fee rounds up to the next cent when the multiplier is on', () => {
  assert.equal(makerFee(0.5, 10, { multiplier: 1 }), Math.ceil(0.0175 * 10 * 0.5 * 0.5 * 100) / 100);
});

test('case A fixture (favorites always win) → PROVISIONALLY SUPPORTED', () => {
  const out = mkdtempSync(path.join(os.tmpdir(), 'fl-a-'));
  try {
    const r = runLab(path.join(FIX, 'lab-case-a/dataset.json'), out);
    assert.equal(r.selectedVariant, 'primary');
    assert.equal(r.verdict, 'PROVISIONALLY SUPPORTED');
    const v = r.variants.find((x) => x.variant === 'primary');
    assert.equal(v.closedTrades, 12);
    assert.ok(v.netPnl > 0, 'net must be positive');
    assert.ok(v.permutation.pValue < 0.05, 'permutation must pass');
    assert.ok(v.bootstrap.ci95[0] > 0, 'bootstrap CI must exclude 0 favorably');
    assert.ok(v.walkForwardPositiveFolds >= 2, 'at least 2 of 4 folds positive');
    assert.ok(v.costStress.pnl > 0, 'cost stress must survive');
    assert.ok(v.feeStress.pnl > 0, 'fee stress must survive');
    assert.ok(Object.values(v.passes).every(Boolean));
  } finally { rmSync(out, { recursive: true, force: true }); }
});

test('case B fixture (favorites always lose) → NOT SUPPORTED', () => {
  const out = mkdtempSync(path.join(os.tmpdir(), 'fl-b-'));
  try {
    const r = runLab(path.join(FIX, 'lab-case-b/dataset.json'), out);
    assert.match(r.verdict, /^NOT SUPPORTED/);
    const v = r.variants.find((x) => x.variant === 'primary');
    assert.ok(v.netPnl < 0);
    assert.equal(v.walkForwardPositiveFolds, 0);
  } finally { rmSync(out, { recursive: true, force: true }); }
});

test('small fixture (<10 closed trades) → NOT TESTABLE, never a profit verdict', () => {
  const out = mkdtempSync(path.join(os.tmpdir(), 'fl-s-'));
  try {
    const r = runLab(path.join(FIX, 'lab-small/dataset.json'), out);
    assert.match(r.verdict, /^NOT TESTABLE/);
    assert.equal(r.selectedVariant, null);
  } finally { rmSync(out, { recursive: true, force: true }); }
});

test('lab does not open positions on markets without a recorded result', () => {
  const tmp = mkdtempSync(path.join(os.tmpdir(), 'fl-nr-'));
  try {
    const raw = JSON.parse(readFileSync(path.join(FIX, 'lab-case-a/dataset.json'), 'utf8'));
    for (const m of raw.markets) { m.result = null; }
    const ds = path.join(tmp, 'dataset.json');
    writeFileSync(ds, JSON.stringify(raw));
    const r = runLab(ds, path.join(tmp, 'out'));
    const v = r.variants.find((x) => x.variant === 'primary');
    assert.equal(v.closedTrades, 0);
    assert.equal(v.excluded.no_result_or_settlement, 12);
    assert.match(r.verdict, /^NOT TESTABLE/);
  } finally { rmSync(tmp, { recursive: true, force: true }); }
});

test('committed fl-lab.json is internally consistent and source-linked', () => {
  const labPath = path.join(ROOT, 'data/session-3fbef4a3/fl-lab.json');
  assert.ok(existsSync(labPath), 'committed lab output must exist');
  const r = JSON.parse(readFileSync(labPath, 'utf8'));
  assert.equal(r.hypothesisDoc, 'scripts/session-3fbef4a3/HYPOTHESIS.md');
  assert.ok(r.sources.dataset.startsWith('https://github.com/'));
  assert.ok(r.sources.fee_schedule.startsWith('https://'));
  assert.ok(r.sources.favorite_longshot.startsWith('https://papers.ssrn.com/'));
  const sel = r.variants.find((v) => v.variant === r.selectedVariant);
  assert.ok(sel, 'selected variant must exist in variants');
  if (r.selectedVariant === null) {
    assert.match(r.verdict, /^NOT TESTABLE/);
  } else {
    assert.equal(sel.netPnl, Math.round(sel.netPnl * 100) / 100);
    // verdict logic mirrors the frozen pre-registration
    if (sel.closedTrades < 10) assert.match(r.verdict, /^NOT TESTABLE/);
    else if (sel.netPnl <= 0) assert.match(r.verdict, /^NOT SUPPORTED/);
    else if (Object.values(sel.passes).every(Boolean)) assert.equal(r.verdict, 'PROVISIONALLY SUPPORTED');
    else assert.match(r.verdict, /^NOT ROBUST/);
  }
});

test('every committed favorite-carry trade row carries source links', () => {
  const p = path.join(ROOT, 'data/session-3fbef4a3/fl-trades.json');
  assert.ok(existsSync(p));
  const doc = JSON.parse(readFileSync(p, 'utf8'));
  assert.ok(Array.isArray(doc.trades) && doc.trades.length > 0);
  for (const t of doc.trades) {
    assert.match(String(t.kalshi_url), /^https:\/\//, `trade ${t.ticker} needs kalshi_url`);
    assert.match(String(t.sources.dataset), /^https:\/\//);
    assert.match(String(t.sources.fee_schedule), /^https:\/\//);
    assert.equal(t.category, t.category === 'favorite-carry' ? 'favorite-carry' : 'longshot-contrast');
    assert.ok(['yes', 'no'].includes(t.side));
    assert.ok(Number.isFinite(t.pnl));
  }
});

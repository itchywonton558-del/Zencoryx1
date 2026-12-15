import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { feeRounding, markSum, build, round } from '../scripts/session-fc965e31/track.mjs';
import { render } from '../scripts/session-fc965e31/build-site.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (p) => JSON.parse(readFileSync(path.join(root, p), 'utf8'));

const obs = read('data/session-fc965e31/account-observations.json');
const perf = read('data/session-fc965e31/actual-performance.json');
const probes = read('data/session-fc965e31/probes.json');
const prior = read('data/demo-account/snapshot.json');

test('feeRounding reproduces the observed 5 @ $0.26 taker fee from official mechanics', () => {
  const r = feeRounding({ contracts: 5, price: 0.26 });
  assert.equal(r.modelFee, 0.06734);
  assert.equal(r.tradeFee, 0.06734); // exact at 6dp
  assert.equal(r.alignedChange, -1.3674);
  assert.equal(r.roundingFee, 0.00006);
  assert.equal(r.netFee, 0.0674); // ceil centicent exactly as observed
  assert.equal(round(r.netFee, 4), 0.0674);
});

test('feeRounding crosses a centicent boundary by rounding up the trade fee', () => {
  // 0.07 * 1 * 0.5 * 0.5 = 0.0175 -> ceil_6dp 0.0175; alignment to 0.0001 grid is exact
  const r = feeRounding({ contracts: 1, price: 0.5 });
  assert.equal(r.tradeFee, 0.0175);
  assert.equal(r.roundingFee, 0);
  assert.equal(r.netFee, 0.0175);
});

test('markSum computes last/bid/mid/ask sums for the three held positions', () => {
  const positions = obs.observations[0].positions;
  const q1 = obs.quoteBatches.find((b) => b.id === 'Q1').quotes;
  assert.equal(markSum(q1, positions, 'last'), 1.95); // 0.05*5 + 0.10*5 + 0.24*5
  assert.equal(markSum(q1, positions, 'bid'), 1.9);
  assert.equal(markSum(q1, positions, 'mid'), 2.0);
  assert.equal(markSum(q1, positions, 'ask'), 2.1);
  assert.equal(markSum(q1, positions, 'bogus'), null);
});

test('build() derives the account aggregates from the five observations', () => {
  const built = build(obs, prior);
  assert.equal(built.account.cashDollars, 2567.3326);
  assert.equal(built.account.costBasisDollars, 2.6); // 0.5 + 0.8 + 1.3
  assert.equal(built.account.feesPaidDollars, 0.0674);
  assert.equal(built.account.totalCostDollars, 2.6674);
  assert.equal(built.account.contracts, 15);
  assert.equal(built.account.openPositions, 3);
  assert.equal(built.account.realizedPnlDollars, 0);
  assert.equal(built.account.ordersReturned, 4);
  assert.deepEqual(built.account.orderStatusCounts, { executed: 3, canceled: 1 });
  assert.equal(built.verdict.strategyProfitability, 'not_demonstrated');
});

test('valuation series marks every observation below cost and keeps cash constant', () => {
  const built = build(obs, prior);
  assert.equal(built.valuationSeries.length, 5);
  for (const row of built.valuationSeries) {
    assert.equal(row.cashDollars, 2567.3326);
    assert.ok(row.portfolioValueDollars < 2.6, `portfolio value ${row.portfolioValueDollars} should be below 2.6 cost`);
    assert.equal(row.grossUnrealizedVsCost, round(row.portfolioValueDollars - 2.6, 4));
    assert.equal(row.netUnrealizedAfterFees, round(row.portfolioValueDollars - 2.6 - 0.0674, 4));
  }
  assert.equal(built.valuationSeries[0].grossUnrealizedVsCost, -0.6);
  assert.equal(built.valuationSeries[2].grossUnrealizedVsCost, -0.65);
});

test('fee check and cash bridge both reconcile exactly', () => {
  const built = build(obs, prior);
  assert.equal(built.feeCheck.matches, true);
  assert.equal(built.feeCheck.computed.netFee, 0.0674);
  assert.equal(built.cashBridge.matches, true);
  assert.equal(built.cashBridge.priorCashDollars, 2568.6326);
  assert.equal(built.cashBridge.purchasesCostDollars, 1.3); // 5*0.16 + 5*0.10
  assert.equal(built.cashBridge.expectedCashDollars, 2567.3326);
  assert.equal(built.cashBridge.observedCashDollars, 2567.3326);
});

test('mark pairings are reported as candidates, not as a verified basis', () => {
  const built = build(obs, prior);
  assert.equal(built.markPairings.length, 3);
  assert.equal(built.markBasis.documentedBySchema, false);
  for (const m of built.markPairings) {
    for (const b of ['last', 'bid', 'mid', 'ask']) assert.equal(typeof m.marks[b], 'number');
  }
  // Exact matches observed: PR1 last, PR2 last, PR3 bid -> basis is inconsistent across pairings.
  const tally = built.markBasis.basisTally;
  assert.ok(!(tally.last === 3 || tally.bid === 3), 'the same basis should not match all three pairings');
});

test('committed actual-performance.json equals a fresh deterministic build', () => {
  const built = build(obs, prior);
  assert.deepEqual(JSON.parse(JSON.stringify(built)), perf);
});

test('sanitization: no identifier keys or key material in the session evidence files', () => {
  const forbidden = ['"user_id"', '"subaccount_number"', '"order_id"', '"fill_id"', '"client_order_id"', '"trade_id"'];
  for (const file of ['data/session-fc965e31/account-observations.json', 'data/session-fc965e31/actual-performance.json', 'data/session-fc965e31/probes.json']) {
    const text = readFileSync(path.join(root, file), 'utf8');
    for (const f of forbidden) {
      // The sanitization metadata lists forbidden NAMES as bare words, never as JSON keys with values.
      assert.ok(!text.includes(`${f}:`), `${file} must not contain ${f}`);
    }
    assert.ok(!/BEGIN [A-Z ]*PRIVATE KEY/.test(text), `${file} must not contain PEM material`);
    // probes.json records two public git blob SHA-256 hashes (bundle at a main commit); those are allowed.
    const allowed = new Set(['66829a56ea9064ddbc1cb8289301d349ef7387ebd3aba77203e81c4d020dd834', '6ad05af6ac0f07ec4acc20a8578a0b8525aff4ec818d074153ec1ba400403e54']);
    const hexes = (text.match(/[0-9a-f]{48,}/g) || []).filter((h) => !allowed.has(h));
    assert.equal(hexes.length, 0, `${file} must not contain long hex secret-like strings: ${hexes.slice(0, 2).join(', ')}`);
  }
});

test('probes record the open→closed transition in chronological order', () => {
  const oc = probes.openExposureClosed;
  assert.equal(oc.lastOpenRawAccountRead.at, '2026-12-15T18:24:45.527Z');
  assert.equal(oc.lastOpenSignedBalanceRead.at, '2026-12-15T18:35:07.388Z');
  assert.equal(oc.firstObservedClosed.at, '2026-12-15T18:37:06.784Z');
  assert.ok(Date.parse(oc.lastOpenRawAccountRead.at) < Date.parse(oc.firstObservedClosed.at));
  assert.ok(Date.parse(oc.lastOpenSignedBalanceRead.at) < Date.parse(oc.firstObservedClosed.at));
  // Every probe has an official source link and a classification.
  for (const p of probes.probes) {
    assert.match(p.source, /^https:\/\//);
    assert.ok(p.classification && p.target && p.result);
  }
  // The pair of "closed to reader" probes after the redeploy must exist.
  const closed = probes.probes.filter((p) => /CLOSED/.test(p.classification));
  assert.ok(closed.length >= 2, 'expected closed probes for kalshi/portfolio and desk-api/selftest');
});

test('rendered page contains the key observed values, every table row has an https source link, and local links exist', () => {
  const html = render({ obs, perf, probes });
  for (const needle of ['$2567.3326', '$2.05', '$2.60', '0.0674', 'not_demonstrated', 'KXBTCY-27JAN0100-B42500', 'F-FC-01', 'F-FC-10']) {
    assert.ok(html.includes(needle), `page should contain ${needle}`);
  }
  // Every <tr> with <td> must contain at least one https link (line-by-line source rule).
  const rows = html.split(/<tr[\s>]/).slice(1);
  for (const row of rows) {
    const body = row.split('</tr>')[0];
    if (!body.includes('<td')) continue; // header row
    assert.ok(body.includes('href="https://'), `row without https source: ${body.slice(0, 120)}`);
  }
  // Local relative links resolve on disk.
  for (const m of html.matchAll(/(?:href|src)="([^"]+)"/g)) {
    const url = m[1];
    if (/^(https?:|mailto:|data:|#)/.test(url)) continue;
    const target = path.resolve(root, 'docs/session-fc965e31', url.split('#')[0]);
    assert.ok(existsSync(target), `local link target missing: ${url}`);
  }
});

test('committed page equals a fresh render', () => {
  const html = render({ obs, perf, probes });
  const committed = readFileSync(path.join(root, 'docs/session-fc965e31/index.html'), 'utf8');
  assert.equal(committed, html);
});

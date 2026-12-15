// Session 597ed386: independently re-verify the committed Kalshi demo
// snapshot requirements, then confirm the audit script agrees.
// Expected values below are recomputed from the raw snapshot files in
// this test (not copied from the audit report).
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';

const root = process.cwd();
const dataDir = path.join(root, 'docs/kalshi-live/data');
const load = (name) => JSON.parse(fs.readFileSync(path.join(dataDir, name), 'utf8'));
const TOPICS = ['gas', 'elections', 'culture', 'crypto', 'golf'];

test('snapshot topics are exactly the five requested topics', () => {
  const meta = load('meta.json');
  assert.deepEqual(meta.topics.map((t) => t.topic).sort(), [...TOPICS].sort());
  assert.deepEqual(Object.keys(load('events.json').topics).sort(), [...TOPICS].sort());
  assert.equal(meta.environment, 'demo');
  assert.equal(meta.apiBase, 'https://external-api.demo.kalshi.co/trade-api/v2');
});

test('every alert is an inclusive >= $0.10 swing with consistent arithmetic', () => {
  const doc = load('alerts.json');
  assert.equal(doc.threshold, 0.1);
  assert.ok(doc.alerts.length > 0);
  for (const a of doc.alerts) {
    assert.ok(Math.abs(a.delta) >= 0.1 - 1e-9, `${a.id} below threshold`);
    assert.ok(Math.abs(a.to - a.from - a.delta) <= 0.011, `${a.id} delta mismatch`);
    assert.equal(a.direction, a.delta > 0 ? 'up' : 'down');
    assert.ok(TOPICS.includes(a.topic), `${a.id} topic ${a.topic}`);
    assert.ok(/^https:\/\/external-api\.demo\.kalshi\.co\/trade-api\/v2\//.test(a.source_url), `${a.id} source ${a.source_url}`);
    if (a.model) {
      assert.equal(Boolean(a.model.highRoi), a.model.edge >= 0.05 - 1e-9 && a.model.roi >= 0.25 - 1e-9, `${a.id} highROI`);
    }
    for (const c of a.catalysts || []) assert.match(c.note || '', /NOT established/);
  }
});

test('resolutions record yes/no outcomes with consistent settlement', () => {
  const resolutions = load('resolutions.json').resolutions;
  assert.ok(resolutions.length > 0);
  for (const r of resolutions) {
    assert.ok(['yes', 'no'].includes(r.result), `${r.ticker} result=${r.result}`);
    assert.equal(r.settlementValue, r.result === 'yes' ? 1 : 0, r.ticker);
  }
});

test('audit script reproduces the snapshot counts and flags the gas oil-series mapping', () => {
  const out = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'audit597-')), 'report.json');
  execFileSync('node', ['scripts/kalshi/audit-live.mjs', '--out', out], { cwd: root, stdio: 'pipe' });
  const report = JSON.parse(fs.readFileSync(out, 'utf8'));
  const meta = load('meta.json');
  assert.equal(report.summary.fail, 0);
  assert.equal(report.summary.alerts, load('alerts.json').alerts.length);
  assert.equal(report.summary.alerts, meta.counts.alerts);
  assert.equal(report.summary.highRoiAlerts, meta.counts.highRoiAlerts);
  assert.equal(report.summary.resolutions, meta.counts.resolutions);
  assert.equal(report.summary.watchMarkets, Object.keys(load('markets.json')).length);
  assert.equal(report.summary.closedPaperTrades, load('portfolio.json').closedTrades.length);
  assert.equal(report.summary.openPaperPositions, load('portfolio.json').openPositions.length);
  const gasFlag = report.checks.find((c) => c.id === 'gas-topic-series');
  assert.ok(gasFlag, 'gas-topic-series check present');
  assert.equal(gasFlag.status, 'flag', 'WTI/crude series inside kalshi-live gas topic must stay flagged for owner review');
  assert.ok(!/BEGIN [A-Z ]*PRIVATE KEY/.test(JSON.stringify(report)), 'report must carry no key material');
  for (const c of report.checks) assert.ok(/^https:\/\//.test(c.source), `${c.id} source link`);
});

import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, mkdtempSync, rmSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { buildH79_1, buildH79_2, feePerContract } from '../scripts/session-79dbc82d/lab.mjs';

const ROOT = process.cwd();

test('official fee formula rounds upward at $0.0001', () => {
  assert.equal(feePerContract(0.5), 0.0175);
  assert.equal(feePerContract(0), 0);
  assert.equal(feePerContract(1), 0);
});

test('H-79-1 uses last qualifying bar no later than market close', () => {
  const markets = [{ ticker: 'T1', result: 'yes', close_ts: 100000, bars: [
    { t: 50000, c: 0.9, ask: 0.91 },
    { t: 90000, c: 0.86, ask: 0.87 },
    { t: 100001, c: 0.95, ask: 0.96 },
  ] }];
  const { trades } = buildH79_1(markets);
  assert.equal(trades.length, 1);
  assert.equal(trades[0].entry, 0.87);
  assert.equal(trades[0].side, 'yes');
});

test('H-79-2 fades an opening rise and uses complementary NO price', () => {
  const markets = [{ ticker: 'T2', result: 'no', open_ts: 100, bars: [
    { t: 100, c: 0.4, ask: 0.42 },
    { t: 200, c: 0.58, ask: 0.6 },
  ] }];
  const { trades } = buildH79_2(markets);
  assert.equal(trades.length, 1);
  assert.equal(trades[0].side, 'no');
  assert.equal(trades[0].entry, 0.4);
});

test('lab, ledger and charts are reproducible and every simulated trade has official market links', () => {
  const tmp = mkdtempSync(path.join(os.tmpdir(), 'lab79-'));
  try {
    const env = { ...process.env, LAB79_OUT: tmp, LAB79_NOW: '1797559224000' };
    for (const script of ['lab.mjs', 'paper-ledger.mjs', 'chart-data.mjs']) {
      const r = spawnSync(process.execPath, [`scripts/session-79dbc82d/${script}`], { cwd: ROOT, env, encoding: 'utf8' });
      assert.equal(r.status, 0, `${script}: ${r.stderr}`);
    }
    const results = JSON.parse(readFileSync(path.join(tmp, 'results.json')));
    assert.equal(results.hypotheses.length, 2);
    assert.equal(results.inputs[0].sha256.length, 64);
    assert.ok(results.hypotheses.every((h) => h.trades.every((t) => t.source_url.startsWith('https://external-api.demo.kalshi.co/'))));
    const ledger = JSON.parse(readFileSync(path.join(tmp, 'paper-ledger.json')));
    assert.ok(ledger.rows.every((r) => r.category && r.reasoning && r.exitReasoning && r.kalshi_url && r.source_url));
    const charts = JSON.parse(readFileSync(path.join(tmp, 'chart-data.json')));
    assert.ok(charts.charts.length > 0);
    assert.ok(charts.charts.every((c) => c.kalshi_url && c.source_url && c.context_search_url));
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
});

import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const docs = path.join(root, 'docs/session-d69d5d37');
const dashboard = JSON.parse(readFileSync(path.join(docs, 'data/dashboard.json'), 'utf8'));
const htmlFiles = readdirSync(docs).filter((file) => file.endsWith('.html')).sort();

function localRefs(html) {
  return [...html.matchAll(/(?:href|src)="([^"]+)"/g)]
    .map((match) => match[1])
    .filter((ref) => !/^(?:https?:|#|mailto:)/.test(ref));
}

test('generated dashboard and evidence bundle are deterministic', () => {
  execFileSync(process.execPath, ['scripts/session-d69d5d37/build.mjs', '--check'], {
    cwd: root,
    stdio: 'pipe',
  });
  assert.equal(htmlFiles.length, 12);
  assert.deepEqual(
    dashboard.categories.map((category) => category.id),
    ['stocks', 'perps', 'futures', 'commodities'],
  );
  for (const category of dashboard.categories) {
    assert.equal(category.completeInventoryCount, null);
    assert.equal(category.status, 'flagged');
    assert.ok(category.officialSource.startsWith('https://'));
  }
});

test('unsupported inventory and actual account performance remain blank', () => {
  assert.equal(dashboard.metrics.actualDemoAccountPerformance, null);
  assert.equal(dashboard.metrics.actualDemoAccountStatus, 'unverified');
  const account = dashboard.metrics.historicalAccountSnapshot;
  assert.equal(account.status, 'not_configured');
  for (const field of ['balance', 'portfolio', 'positions', 'fills', 'orders']) {
    assert.equal(account[field], null, field);
  }
  for (const row of dashboard.categories) {
    assert.equal(row.completeInventoryCount, null);
  }
  assert.deepEqual(dashboard.categories.find((row) => row.id === 'stocks').directBinaryRows, []);
  assert.deepEqual(dashboard.categories.find((row) => row.id === 'futures').datedFuturesRows, []);
  assert.ok(dashboard.flags.some((flag) => flag.id === 'F-D69-02'));
  assert.ok(dashboard.flags.some((flag) => flag.id === 'F-D69-03'));
});

test('trade rows reconcile to replay summaries and keep paper entries unsettled', () => {
  for (const hypothesis of dashboard.hypotheses) {
    const rows = dashboard.trades.filter((trade) =>
      trade.replay === hypothesis.run
      && trade.strategy === hypothesis.id
      && trade.mode === 'historical-backtest');
    assert.equal(rows.length, hypothesis.n, `${hypothesis.run} ${hypothesis.id} row count`);
    const net = rows.reduce((sum, trade) => sum + (trade.pnl ?? 0), 0);
    assert.ok(Math.abs(net - hypothesis.net) < 1e-8, `${hypothesis.run} ${hypothesis.id} net`);
    for (const trade of rows) {
      assert.ok(trade.category);
      assert.ok(trade.reasoning);
      assert.ok(trade.sourceUrl.startsWith('https://'));
      assert.ok(trade.evidenceUrl.startsWith('https://'));
    }
  }
  const paper = dashboard.trades.filter((trade) => trade.mode === 'guarded-paper-replay');
  assert.equal(paper.length, 3);
  assert.ok(paper.every((trade) => trade.status === 'open' && trade.pnl === null));
  assert.equal(dashboard.paperReplay.summary.settled, 0);
  assert.equal(dashboard.paperReplay.summary.realizedPnl, 0);
  const simulated = dashboard.trades.filter((trade) => trade.mode === 'repository-simulated-paper');
  assert.equal(simulated.filter((trade) => trade.status === 'settled').length, 24);
  assert.equal(simulated.filter((trade) => trade.status === 'open').length, 46);
});

test('all generated local links and table evidence resolve without browser trading code', () => {
  for (const file of htmlFiles) {
    const html = readFileSync(path.join(docs, file), 'utf8');
    assert.ok(!/<script\b/i.test(html), `${file} must remain static`);
    assert.ok(!/\bfetch\s*\(/.test(html), `${file} must not fetch from the browser`);
    for (const ref of localRefs(html)) {
      const clean = ref.split('#')[0];
      if (!clean) continue;
      assert.ok(existsSync(path.resolve(docs, clean)), `${file}: missing ${ref}`);
    }
    for (const body of html.matchAll(/<tbody>([\s\S]*?)<\/tbody>/g)) {
      for (const row of body[1].matchAll(/<tr>([\s\S]*?)<\/tr>/g)) {
        assert.ok(/href="https:\/\//.test(row[1]), `${file}: table row lacks an HTTPS source`);
      }
    }
  }
  for (const file of [...htmlFiles, 'data/dashboard.json', 'style.css']) {
    const content = readFileSync(path.join(docs, file), 'utf8');
    assert.ok(!/-----BEGIN (?:[A-Z ]+ )?PRIVATE KEY-----/i.test(content), `${file}: credential material`);
  }
});

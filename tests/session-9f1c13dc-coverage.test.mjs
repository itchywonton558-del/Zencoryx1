import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (file) => fs.readFileSync(path.join(root, file), 'utf8');
const page = read('docs/session-9f1c13dc/coverage.html');
const collector = read('scripts/strategy-lab/collect-history.mjs');
const runner = read('scripts/strategy-lab/demo-trader.mjs');
const workflow = read('.github/workflows/strategy-lab.yml');
const nav = read('docs/strategy-lab/app.js');
const report = JSON.parse(read('docs/strategy-lab/data/report.json'));
const trader = JSON.parse(read('docs/strategy-lab/data/trader-last.json'));

test('coverage page describes the checked-in five-topic event collector, including commodity event series', () => {
  for (const topic of ['gas', 'crypto', 'elections', 'culture', 'golf']) {
    assert.match(collector, new RegExp(`^\\s+${topic}: \\[`, 'm'));
  }
  assert.match(collector, /'KXWTI'/);
  assert.match(collector, /'KXBRENTD'/);
  assert.match(page, /EVENT TOPIC ONLY/);
  assert.match(page, /not a direct commodity spot\/futures price feed/);
  assert.match(page, /Stocks \/ direct equities/);
  assert.match(page, /Crypto perpetual swaps/);
  assert.match(page, /Listed futures/);
});

test('coverage page characterizes six-hour paper schedule and gated demo execution accurately', () => {
  assert.match(workflow, /cron:\s*["']17 \*\/6 \* \* \*["']/);
  assert.match(workflow, /default:\s*["']paper["']/);
  assert.match(workflow, /inputs\.mode == 'live-demo'/);
  assert.match(workflow, /inputs\.confirm_demo_orders == 'DEMO-ONLY'/);
  assert.match(runner, /mode === 'live-demo' && Boolean\(allowLiveEnv\) && authConfigured/);
  assert.match(page, /not continuously/);
  assert.match(page, /No order is being placed in this audit/);
});

test('page links into Strategy Lab nav and does not claim current account verification or proven profitability', () => {
  assert.match(nav, /\.\.\/session-9f1c13dc\/coverage\.html/);
  assert.equal(report.headlineVerdict, 'NO_STRATEGY_PROVEN_PROFITABLE');
  assert.equal(trader.requestedMode, 'paper');
  assert.equal(trader.authConfigured, false);
  assert.equal(trader.reconciliation?.attempted, false);
  assert.match(page, /not a live API\/account probe/);
  assert.match(page, /did not fetch external documentation/);
});

test('every coverage matrix and review finding row has at least one HTTPS source link', () => {
  const sections = [...page.matchAll(/<tbody>([\s\S]*?)<\/tbody>/g)].map((m) => m[1]);
  assert.equal(sections.length, 2, 'coverage matrix and manual-review table should each have one body');
  for (const section of sections) {
    const rows = [...section.matchAll(/<tr>([\s\S]*?)<\/tr>/g)].map((m) => m[1]);
    assert.ok(rows.length >= 4);
    for (const row of rows) {
      assert.match(row, /<a href="https:\/\//, `row has no HTTPS source: ${row.slice(0, 100)}`);
    }
  }
});

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const root = new URL('../', import.meta.url);
const read = (path) => fs.readFileSync(new URL(path, root), 'utf8');
const meta = JSON.parse(read('data/live/meta.json'));
const robustness = JSON.parse(read('data/live/robustness.json'));
const summary = read('docs/kalshi-live/executive-summary.html');
const flagged = read('docs/kalshi-live/flagged.html');

test('executive summary reports current collector and paper evidence without implying account performance', () => {
  assert.ok(summary.includes(robustness.generatedIso.slice(0, 10)), 'summary date matches robustness snapshot');
  assert.match(summary, new RegExp(`${meta.counts.events.toLocaleString('en-US')} events`));
  assert.match(summary, new RegExp(`${meta.counts.markets.toLocaleString('en-US')} markets`));
  assert.match(summary, new RegExp(`${meta.counts.watch} watched markets`));
  assert.match(summary, new RegExp(`${meta.counts.alerts} swing alerts`));
  assert.match(summary, new RegExp(`${meta.counts.highRoiAlerts} heuristic picks`));
  assert.match(summary, new RegExp(`${robustness.overall.n} closed paper trades`));
  assert.match(summary, new RegExp(`−\\$${Math.abs(robustness.overall.totalPnl).toFixed(2)}`));
  assert.match(summary, /not a Kalshi account return or profitability claim/i);
  assert.match(summary, /insufficient sample/i);
});

test('unverified cross-asset coverage is explicit and points to the review record', () => {
  assert.match(summary, /stocks, perpetuals, and a broad futures\/commodities universe is not established/i);
  assert.match(summary, /flagged\.html#scope-review/);
  assert.match(flagged, /F-1758-01/);
  assert.match(flagged, /https:\/\/docs\.kalshi\.com\/api-reference\/market\/get-markets/);
});

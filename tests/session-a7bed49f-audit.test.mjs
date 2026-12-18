import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  analyzeHypothesis,
  groupEvents,
  net,
  renderReport,
} from '../scripts/efbd.mjs';
import {
  buildAudit,
  clusterBootstrap,
  gateReview,
  renderPages,
} from '../scripts/session-a7bed49f/audit.mjs';

function makeTrade({
  ticker = 'KXTEST-A',
  event = 'https://kalshi.com/events/KXTEST',
  ts = 1,
  entry = 0.2,
  fee = 0,
  payout = 1,
  topic = 'crypto',
  side = 'yes',
  delta = 0.1,
} = {}) {
  return {
    ticker,
    kalshi_url: event,
    source_url: `https://external-api.demo.kalshi.co/trade-api/v2/markets/${ticker}`,
    ts,
    entry,
    fee,
    payout,
    topic,
    side,
    delta,
  };
}

function makeHypothesis(trades, gates = { sampleGate: true }) {
  return {
    id: 'H-TEST',
    name: 'Synthetic test hypothesis',
    verdict: 'LOW_N',
    base: { n: trades.length, net: net(trades) },
    gates,
    trades,
  };
}

function makeResults(trades) {
  return {
    generatedIso: '2026-01-01T00:00:00.000Z',
    inputs: [],
    hypotheses: [makeHypothesis(trades)],
  };
}

test('event grouping uses event URL and keeps sibling contracts together', () => {
  const trades = [
    makeTrade({ ticker: 'KXTEST-A', ts: 2 }),
    makeTrade({ ticker: 'KXTEST-B', ts: 1 }),
    makeTrade({ ticker: 'KXOTHER', event: 'https://kalshi.com/events/KXOTHER', ts: 3 }),
  ];
  const groups = groupEvents(trades);
  assert.equal(groups.size, 2);
  assert.equal(groups.get('https://kalshi.com/events/KXTEST').length, 2);
  assert.equal(groups.get('https://kalshi.com/events/KXOTHER').length, 1);
});

test('event stress uses earliest entry and removes the highest-net event', () => {
  const trades = [
    makeTrade({ ticker: 'KXTEST-A', ts: 2, entry: 0.2, payout: 1 }),
    makeTrade({ ticker: 'KXTEST-B', ts: 1, entry: 0.1, payout: 0 }),
    makeTrade({ ticker: 'KXOTHER', event: 'https://kalshi.com/events/KXOTHER', ts: 3, entry: 0.4, payout: 1 }),
  ];
  const analysis = analyzeHypothesis(makeHypothesis(trades));
  assert.equal(analysis.first.length, 2);
  assert.equal(analysis.first[0].ticker, 'KXTEST-B');
  assert.ok(Math.abs(analysis.firstNet - 0.5) < 1e-9);
  assert.equal(analysis.highestNetEvent.key, 'https://kalshi.com/events/KXTEST');
  assert.ok(Math.abs(analysis.withoutHighestNetEvent - 0.6) < 1e-9);
});

test('leave-one-event-out remains correct when every event is negative', () => {
  const trades = [
    makeTrade({ ticker: 'KXTEST-A', event: 'https://kalshi.com/events/KXTEST', entry: 0.2, payout: 0 }),
    makeTrade({ ticker: 'KXOTHER', event: 'https://kalshi.com/events/KXOTHER', entry: 0.5, payout: 0 }),
  ];
  const analysis = analyzeHypothesis(makeHypothesis(trades));
  assert.equal(analysis.highestNetEvent.key, 'https://kalshi.com/events/KXTEST');
  assert.ok(Math.abs(analysis.withoutHighestNetEvent + 0.5) < 1e-9);
});

test('gate review fails when any listed gate is false', () => {
  assert.deepEqual(gateReview(makeHypothesis([], { a: true, b: false })), {
    gateCount: 2,
    allListedGatesPass: false,
    failedGates: ['b'],
    note: 'Independent review of every gate present in the frozen result; this does not rewrite the frozen verdict.',
  });
  assert.equal(gateReview(makeHypothesis([], { a: true, b: true })).allListedGatesPass, true);
});

test('cluster bootstrap is deterministic and resamples clusters, not individual trades', () => {
  const trades = [
    makeTrade({ ts: 1, entry: 0, payout: 1 }),
    makeTrade({ ts: 2, entry: 1, payout: 0 }),
    makeTrade({ ts: 3, entry: 0, payout: 1 }),
    makeTrade({ ts: 4, entry: 1, payout: 0 }),
  ];
  const a = clusterBootstrap(trades, { seed: 42, reps: 100 });
  const b = clusterBootstrap(trades, { seed: 42, reps: 100 });
  assert.deepEqual(a, b);
  assert.equal(a.clusters, 1);
  assert.equal(a.ci95[0], 0);
  assert.equal(a.ci95[1], 0);
});

test('report renderer emits closed table cells and source links without Map.groupBy', () => {
  const results = makeResults([makeTrade()]);
  const html = renderReport(results);
  assert.ok(html.includes('<th scope="col">Signal / entry time</th>'));
  assert.ok(html.includes('</td>'));
  assert.ok(html.includes('https://external-api.demo.kalshi.co/trade-api/v2/markets/KXTEST-A'));
  assert.ok(html.includes('https://kalshi.com/events/KXTEST'));
  assert.ok(!html.includes('Map.groupBy'));
  assert.ok(!/<th[^>]*>[^<]*<th/.test(html));
});

test('audit artifact keeps instrument/account values blank and contains no key material', () => {
  const audit = buildAudit(makeResults([makeTrade()]), { inputCommit: 'abc123' });
  assert.equal(audit.ordersPlaced, 0);
  assert.equal(audit.externalApiCalls, 0);
  assert.equal(audit.boundaries.actualDemoAccount, null);
  assert.equal(audit.boundaries.continuous24x7, null);
  assert.ok(audit.coverage.every((row) => row.observedValue === null));
  assert.ok(audit.findings.some((finding) => finding.id === 'A7-01'));
  const serialized = JSON.stringify(audit);
  assert.ok(!/BEGIN [A-Z ]*PRIVATE KEY/.test(serialized));
  assert.ok(!/KALSHI_(?:DEMO_)?PRIVATE_KEY\s*[:=]\s*\S+/.test(serialized));
});

test('all generated report pages are complete HTML documents with navigation', () => {
  const audit = buildAudit(makeResults([makeTrade()]));
  const pages = renderPages(audit);
  assert.deepEqual(Object.keys(pages).sort(), [
    'flagged.html', 'index.html', 'limitations.html', 'trades.html', 'verification.html',
  ]);
  for (const [file, html] of Object.entries(pages)) {
    assert.ok(html.startsWith('<!doctype html>'), file);
    assert.ok(html.includes('</html>'), file);
    assert.ok(html.includes('Flagged for Review'), file);
    assert.ok(html.includes('href="../../index.html"'), file);
  }
  assert.ok(pages['trades.html'].includes('KXTEST-A'));
  assert.ok(pages['flagged.html'].includes('A7-05'));
});

test('offline workflow is read-only and does not invoke order placement', () => {
  const workflow = readFileSync('.github/workflows/session-a7bed49f.yml', 'utf8');
  assert.ok(workflow.includes('contents: read'));
  assert.ok(!/place|order.*--|KALSHI_DEMO_PRIVATE_KEY/.test(workflow));
});

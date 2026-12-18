import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { buildQuoteEntryAudit } from '../scripts/session-ffe0fb23/quote-entry-audit.mjs';

const root = process.cwd();
const alertsDoc = JSON.parse(readFileSync(path.join(root, 'data/session-ffe0fb23/quote-entry-alerts.json'), 'utf8'));
const resultsDoc = JSON.parse(readFileSync(path.join(root, 'data/session-ffe0fb23/results.json'), 'utf8'));
const generatedAt = '2026-12-16T00:00:00.000Z';

function build(alerts = alertsDoc) {
  return buildQuoteEntryAudit({ alertsDoc: alerts, resultsDoc, generatedAt });
}

test('H-EED-1 audit reconciles frozen marks to timestamp-matched side asks', () => {
  const audit = build();
  assert.equal(audit.summary.frozenVerdict, 'REJECTED');
  assert.equal(audit.summary.tradeCount, 7);
  assert.equal(audit.summary.eventGroupCount, 5);
  assert.deepEqual(audit.summary.eventTradeCounts, {
    'KXBTCD-26DEC1500': 1,
    'KXBTC15M-26DEC150015': 1,
    'KXBTCD-26DEC1503': 3,
    'KXBTC15M-26DEC151330': 1,
    'KXBTC15M-26DEC151345': 1,
  });
  assert.deepEqual(audit.summary.basisCounts, { quote_mid: 5, last_price: 2, other: 0 });
  assert.equal(audit.summary.timestampAlignedBookCount, 7);
  assert.equal(audit.summary.askSensitivityEligibleCount, 7);
  assert.equal(audit.summary.askSensitivityComplete, true);
  assert.deepEqual(audit.summary.entryAskRelationCounts, {
    'entry-below-ask': 3,
    'entry-above-ask': 3,
    equal: 1,
    unavailable: 0,
  });
  assert.equal(audit.summary.frozenMarkEntryNet, -0.4978);
  assert.equal(audit.summary.sideImpliedAskNet, -0.4951);
  assert.equal(audit.summary.sideImpliedAskFees, 0.0951);
  assert.equal(audit.summary.sideImpliedAskMinusFrozenNet, 0.0027);

  const first = audit.trades[0];
  assert.equal(first.side, 'yes');
  assert.equal(first.sideImpliedTopAsk, 0.19);
  assert.equal(first.timestampsAligned, true);
  assert.equal(first.includedInAskSensitivity, true);
  const noSideTrade = audit.trades.find((trade) => trade.side === 'no');
  assert.equal(noSideTrade.sideImpliedTopAsk, 0.1); // NO ask = 1 - best YES bid.
});

test('audit excludes a stored book if it is not timestamp-aligned to the replay', () => {
  const alteredAlerts = structuredClone(alertsDoc);
  const firstAlert = alteredAlerts.alerts.find((alert) => alert.id === resultsDoc.hypotheses.find((item) => item.id === 'H-EED-1').trades[0].alertId);
  firstAlert.orderbook.fetchedAt += 1;

  const audit = build(alteredAlerts);
  assert.equal(audit.summary.askSensitivityEligibleCount, 6);
  assert.equal(audit.summary.askSensitivityComplete, false);
  assert.equal(audit.summary.sideImpliedAskNet, null);
  assert.equal(audit.trades[0].sideImpliedTopAsk, 0.19);
  assert.equal(audit.trades[0].timestampsAligned, false);
  assert.equal(audit.trades[0].askRelation, 'unavailable');
  assert.equal(audit.trades[0].includedInAskSensitivity, false);
});

test('audit uses immutable historical evidence and fails closed when an alert is missing', () => {
  assert.equal(alertsDoc.schema, 'zencoryx-ffe0fb23-historical-alerts-v1');
  assert.equal(alertsDoc.source.commit, '3618e0148b92e65369b92c7efb121248d164ed10');
  assert.equal(alertsDoc.source.sha256, '8d70d3b46aeb90190d062cba64cb70be22fb6032295afab5553fb81523cca727');
  assert.equal(alertsDoc.alerts.length, 7);

  const audit = build();
  assert.equal(audit.sources.alerts, 'data/session-ffe0fb23/quote-entry-alerts.json');
  assert.deepEqual(audit.sources.alertProvenance, alertsDoc.source);

  const incomplete = structuredClone(alertsDoc);
  incomplete.alerts.pop();
  assert.throws(
    () => build(incomplete),
    /missing from data\/session-ffe0fb23\/quote-entry-alerts\.json/,
  );
});

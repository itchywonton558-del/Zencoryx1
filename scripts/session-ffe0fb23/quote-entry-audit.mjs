import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { feePerContract } from '../session-eed557b7/lab.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const ALERT_PATH = 'data/session-ffe0fb23/quote-entry-alerts.json';
const OUT = path.join(ROOT, 'data/session-ffe0fb23/quote-entry-sensitivity.json');

function readJson(relativePath) {
  return JSON.parse(readFileSync(path.join(ROOT, relativePath), 'utf8'));
}

function sha256(relativePath) {
  return createHash('sha256').update(readFileSync(path.join(ROOT, relativePath))).digest('hex');
}

function round4(value) {
  return Math.round((value + Number.EPSILON) * 10000) / 10000;
}

function sideImpliedAsk(trade, alert) {
  const book = alert?.orderbook;
  if (!book) return null;
  // Kalshi-style binary order books publish bids on both sides; the implied
  // YES ask is 1 - best NO bid, and the implied NO ask is 1 - best YES bid.
  const oppositeBestBid = trade.side === 'yes' ? book.bestNoBid : book.bestYesBid;
  if (oppositeBestBid === null || oppositeBestBid === undefined || oppositeBestBid === '') return null;
  const bid = Number(oppositeBestBid);
  if (!Number.isFinite(bid) || bid < 0 || bid > 1) return null;
  const ask = round4(1 - bid);
  return ask > 0 && ask < 1 ? ask : null;
}

/**
 * Reconcile frozen H-EED-1 model-price entries with the side-implied top ask
 * in the stored order-book snapshot. Only timestamp-aligned snapshots enter
 * the descriptive ask sensitivity; this is not a fill or slippage simulator.
 */
export function buildQuoteEntryAudit({ alertsDoc, resultsDoc, generatedAt, sourceSha256 = {} }) {
  const hypothesis = resultsDoc?.hypotheses?.find((item) => item.id === 'H-EED-1');
  if (!hypothesis || !Array.isArray(hypothesis.trades) || hypothesis.trades.length === 0) {
    throw new Error('H-EED-1 trades are missing from the frozen-lab result.');
  }

  const alertById = new Map((alertsDoc?.alerts || []).map((alert) => [alert.id, alert]));
  const trades = hypothesis.trades.map((trade) => {
    const alert = alertById.get(trade.alertId);
    if (!alert) throw new Error(`Alert ${trade.alertId} is missing from ${ALERT_PATH}.`);
    if (alert.ticker !== trade.ticker) throw new Error(`Ticker mismatch for alert ${trade.alertId}.`);

    const entry = Number(trade.entry);
    const modelPrice = Number(alert.model?.price);
    if (!Number.isFinite(entry) || !Number.isFinite(modelPrice) || Math.abs(entry - modelPrice) > 0.0001) {
      throw new Error(`Frozen entry does not match alert.model.price for ${trade.ticker}.`);
    }

    const book = alert.orderbook || null;
    const alertTs = Number(alert.ts);
    const tradeTs = Number(trade.ts);
    const bookTs = book?.fetchedAt === null || book?.fetchedAt === undefined ? NaN : Number(book.fetchedAt);
    const timestampsAligned = Number.isFinite(alertTs)
      && Number.isFinite(tradeTs)
      && Number.isFinite(bookTs)
      && alertTs === tradeTs
      && alertTs === bookTs;
    const ask = sideImpliedAsk(trade, alert);
    const included = timestampsAligned && ask !== null;
    const feeAtAsk = included ? feePerContract(ask) : null;
    const netAtAsk = included ? round4(Number(trade.payout) - ask - feeAtAsk) : null;
    const askRelation = !included ? 'unavailable'
      : Math.abs(entry - ask) < 0.00005 ? 'equal'
        : entry < ask ? 'entry-below-ask' : 'entry-above-ask';
    const oppositeLevels = trade.side === 'yes' ? book?.noBids : book?.yesBids;
    const topLevel = Array.isArray(oppositeLevels) ? oppositeLevels[0] : null;
    const topBidCount = topLevel && Number.isFinite(Number(topLevel.count)) ? Number(topLevel.count) : null;

    return {
      ticker: trade.ticker,
      eventTicker: alert.event_ticker || null,
      basis: alert.basis || null,
      side: trade.side,
      alertModelSide: alert.model?.side || null,
      alertTimestamp: Number.isFinite(alertTs) ? alertTs : null,
      bookFetchedAt: Number.isFinite(bookTs) ? bookTs : null,
      timestampsAligned,
      frozenEntry: round4(entry),
      alertModelPrice: round4(modelPrice),
      sideImpliedTopAsk: ask,
      entryMinusAsk: included ? round4(entry - ask) : null,
      askRelation,
      outcomePayout: Number(trade.payout),
      frozenEntryFee: Number(trade.fee),
      askEntryFee: feeAtAsk,
      askEntryNet: netAtAsk,
      oppositeBookTopCount: topBidCount,
      includedInAskSensitivity: included,
    };
  });

  const eventTradeCounts = {};
  for (const trade of trades) {
    const key = trade.eventTicker || '(missing event_ticker)';
    eventTradeCounts[key] = (eventTradeCounts[key] || 0) + 1;
  }
  const askEligible = trades.filter((trade) => trade.includedInAskSensitivity);
  const complete = askEligible.length === trades.length;
  const relationCounts = { 'entry-below-ask': 0, 'entry-above-ask': 0, equal: 0, unavailable: 0 };
  for (const trade of trades) relationCounts[trade.askRelation]++;
  const basisCounts = { quote_mid: 0, last_price: 0, other: 0 };
  for (const trade of trades) {
    if (trade.basis === 'quote_mid') basisCounts.quote_mid++;
    else if (trade.basis === 'last_price') basisCounts.last_price++;
    else basisCounts.other++;
  }

  return {
    schema: 'zencoryx-ffe0fb23-h1-quote-entry-sensitivity-v1',
    generatedAt: generatedAt || new Date().toISOString(),
    scope: 'Offline audit of committed H-EED-1 replay and stored alert-time order-book snapshots; no network or Kalshi API calls.',
    sources: {
      alerts: ALERT_PATH,
      alertProvenance: alertsDoc?.source || null,
      frozenLabResult: 'data/session-ffe0fb23/results.json',
      frozenLabEntryAndFeeLogic: 'scripts/session-eed557b7/lab.mjs',
      swingBasisAndBinaryBookLogic: 'scripts/kalshi/lib.mjs',
      sourceSha256,
    },
    method: {
      frozenEntry: 'H-EED-1 uses alert.model.price as its one-contract entry.',
      sideImpliedAsk: 'YES ask = 1 - stored best NO bid; NO ask = 1 - stored best YES bid.',
      timestampRule: 'Include a row in the ask sensitivity only if alert.ts, frozen trade.ts, and orderbook.fetchedAt are identical.',
      askFees: 'Reuse the frozen lab feePerContract() formula at the side-implied ask; one contract per trade.',
      net: 'Outcome payout - side-implied ask - frozen standard taker fee; terminal resolution is unchanged.',
    },
    summary: {
      frozenVerdict: hypothesis.verdict,
      tradeCount: trades.length,
      eventGroupCount: Object.keys(eventTradeCounts).length,
      eventTradeCounts,
      basisCounts,
      timestampAlignedBookCount: trades.filter((trade) => trade.timestampsAligned).length,
      entryAskRelationCounts: relationCounts,
      askSensitivityEligibleCount: askEligible.length,
      askSensitivityComplete: complete,
      frozenMarkEntryNet: Number(hypothesis.base.net),
      sideImpliedAskNet: complete ? round4(askEligible.reduce((sum, trade) => sum + trade.askEntryNet, 0)) : null,
      sideImpliedAskFees: complete ? round4(askEligible.reduce((sum, trade) => sum + trade.askEntryFee, 0)) : null,
      sideImpliedAskMinusFrozenNet: complete
        ? round4(askEligible.reduce((sum, trade) => sum + trade.askEntryNet, 0) - Number(hypothesis.base.net))
        : null,
    },
    limitations: [
      'A stored order-book quote is not evidence of a submitted order, queue priority, fill, or achievable size.',
      'This sensitivity does not model latency, partial fills, market impact, stale-book risk, or a new out-of-sample period.',
      'The frozen n=7 row is concentrated in five event_ticker groups; three threshold-market rows share KXBTCD-26DEC1503.',
      'No event-clustered confidence interval or replacement significance test is calculated; do not use this descriptive reprice to change the frozen verdict.',
      'The frozen fee formula is retained for comparability; series-specific fee overrides are not applied.',
    ],
    trades,
  };
}

function main() {
  const alertPath = ALERT_PATH;
  const resultPath = 'data/session-ffe0fb23/results.json';
  const codePaths = [
    'scripts/session-eed557b7/lab.mjs',
    'scripts/kalshi/lib.mjs',
    'scripts/session-ffe0fb23/quote-entry-audit.mjs',
  ];
  const sourceSha256 = Object.fromEntries(
    [alertPath, resultPath, ...codePaths].map((relativePath) => [relativePath, sha256(relativePath)]),
  );
  const audit = buildQuoteEntryAudit({
    alertsDoc: readJson(alertPath),
    resultsDoc: readJson(resultPath),
    generatedAt: process.env.FFE_QUOTE_AUDIT_NOW || new Date().toISOString(),
    sourceSha256,
  });
  mkdirSync(path.dirname(OUT), { recursive: true });
  writeFileSync(OUT, `${JSON.stringify(audit, null, 2)}\n`);
  console.log(`[quote-entry-audit] ${audit.summary.tradeCount} trades / ${audit.summary.eventGroupCount} event groups; aligned-book ask sensitivity net=${audit.summary.sideImpliedAskNet}; wrote ${path.relative(ROOT, OUT)}`);
}

if (process.argv[1] && path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url))) main();

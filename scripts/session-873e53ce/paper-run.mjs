#!/usr/bin/env node
/** Scheduled, simulated-only paper loop for session 873e53ce.
 * Public Demo candle reads are optional; --offline replays committed evidence.
 * There is no order placement and no authenticated account call in this file.
 */
import { createHash } from 'node:crypto';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  DEFAULT_TICKERS, RULES, OFFICIAL, finite, evaluateRule, summarizeTrades, advancePaperState,
  robustnessBattery, verdictFor,
} from './lib.mjs';
import {
  DEFAULT_DATA_DIR, DEFAULT_SITE_DIR, readJson, writeJson, fetchCandles, publicErrorForPaper,
} from './collect.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');

function sha256(value) {
  return createHash('sha256').update(JSON.stringify(value)).digest('hex');
}

function emptyState() {
  return { schema: 'zencoryx-873-paper-state-v1', markets: {}, ledger: [] };
}

function selectedTickers(markets, requested = null) {
  const available = new Set((markets || []).map((m) => m.ticker));
  const candidates = requested?.length ? requested : DEFAULT_TICKERS;
  return candidates.filter((ticker) => !available.size || available.has(ticker));
}

function compactEvaluation(evaluation) {
  return {
    hypothesis: evaluation.rule.id,
    strategy: evaluation.rule.strategy,
    tradeType: evaluation.rule.tradeType,
    ticker: evaluation.market.ticker,
    family: evaluation.market.family,
    product: evaluation.market.product,
    summary: evaluation.summary,
    signalScan: evaluation.signalScan,
    verdict: evaluation.verdict,
    robustness: {
      bootstrap: evaluation.battery.bootstrap,
      permutation: evaluation.battery.permutation,
      walkForward: evaluation.battery.walkForward,
      costs: evaluation.battery.costs,
      note: evaluation.battery.note,
    },
    trades: evaluation.closed.map((t) => ({
      id: t.id, ticker: t.ticker, family: t.family, assetClass: t.assetClass,
      direction: t.direction, quantity: t.quantity, signalT: t.signalT,
      signalReturnPct: t.signalReturnPct, entryT: t.entryT, entryPrice: t.entryPrice,
      exitT: t.exitT, exitPrice: t.exitPrice, exitReason: t.exitReason,
      grossPnl: t.grossPnl, grossReturnPct: t.grossReturnPct,
      netPnl: t.netPnl, costsIncluded: t.costsIncluded,
      sourceUrl: t.sourceUrl, candleSourceUrl: t.candleSourceUrl,
    })),
    open: evaluation.open.map((t) => ({
      id: t.id, ticker: t.ticker, direction: t.direction, entryT: t.entryT,
      entryPrice: t.entryPrice, status: t.status, netPnl: t.netPnl,
      sourceUrl: t.sourceUrl,
    })),
  };
}

export async function runOnce({
  offline = false, now = Math.floor(Date.now() / 1000), outputDir = DEFAULT_DATA_DIR,
  siteDir = outputDir === DEFAULT_DATA_DIR ? DEFAULT_SITE_DIR : null,
  tickers = null, fetcher = fetch,
} = {}) {
  const marketsDocument = readJson(path.join(outputDir, 'markets.json'), { markets: [], warnings: [] });
  const candleDocument = readJson(path.join(outputDir, 'candles.json'), { candles: {}, warnings: [] });
  const statePath = path.join(outputDir, 'paper-state.json');
  const priorState = readJson(statePath, emptyState());
  let state = {
    ...emptyState(), ...priorState,
    markets: { ...(priorState.markets || {}) }, ledger: [...(priorState.ledger || [])],
  };
  const availableMarkets = new Map((marketsDocument.markets || []).map((m) => [m.ticker, m]));
  const selected = selectedTickers([...availableMarkets.values()], tickers);
  const warnings = [...(marketsDocument.warnings || []), ...(candleDocument.warnings || [])]
    .filter((warning) => !String(warning.endpoint || '').startsWith('candle-quality:'));
  const liveCandles = {};
  if (!offline) {
    const hasHistory = Object.keys(state.markets || {}).length > 0;
    for (const ticker of selected) {
      const market = availableMarkets.get(ticker);
      if (!market) continue;
      try {
        const result = await fetchCandles({ ticker, now, lookbackHours: hasHistory ? 8 : 24, fetcher });
        liveCandles[ticker] = result;
      } catch (error) {
        warnings.push({ endpoint: `paper-candles:${ticker}`, ...publicErrorForPaper(error) });
      }
    }
  }

  const evaluations = [];
  let opened = 0, closed = 0;
  for (const rule of Object.values(RULES)) {
    for (const ticker of selected) {
      const market = availableMarkets.get(ticker);
      if (!market) continue;
      const live = liveCandles[ticker];
      const saved = candleDocument.candles?.[ticker];
      const bars = live?.candles || saved?.candles || [];
      if (!bars.length) {
        warnings.push({ endpoint: `paper-input:${ticker}`, status: null, code: 'no-candles', message: 'no-observed-candles' });
        continue;
      }
      for (const candle of bars) {
        for (const flag of candle.qualityFlags || []) warnings.push({ endpoint: `candle-quality:${ticker}`, t: candle.end_period_ts ?? candle.t ?? null, code: flag });
      }
      const advanced = advancePaperState(state, market, bars, rule);
      state = advanced.state;
      opened += advanced.opened.length;
      closed += advanced.closed.length;
      const evaluation = evaluateRule(market, bars, rule);
      evaluations.push(compactEvaluation(evaluation));
    }
  }

  const uniqueWarnings = [...new Map(warnings.map((warning) => [JSON.stringify(warning), warning])).values()];
  warnings.splice(0, warnings.length, ...uniqueWarnings);
  const generatedAt = new Date(now * 1000).toISOString();
  const byRule = {};
  for (const rule of Object.values(RULES)) {
    const trades = state.ledger.filter((t) => t.ruleId === rule.id);
    const summary = summarizeTrades(trades);
    const battery = robustnessBattery(trades.filter((t) => t.status === 'closed'), rule);
    battery.closedTrades = trades.filter((t) => t.status === 'closed');
    byRule[rule.id] = {
      ...summary,
      rule: rule.id, strategy: rule.strategy, tradeType: rule.tradeType,
      verdict: verdictFor(summary, battery, { tickSize: null }, rule),
      robustness: {
        bootstrap: battery.bootstrap, permutation: battery.permutation,
        walkForward: battery.walkForward, costs: battery.costs, note: battery.note,
      },
    };
  }
  const ledgerDocument = {
    schema: 'zencoryx-873-paper-ledger-v1', generatedAt, generatedAtUnix: now,
    environment: 'kalshi-demo', mode: offline ? 'offline-replay' : 'scheduled-simulation',
    fillsVerified: false, accountFills: [], ordersSubmitted: 0,
    note: 'Simulated next-open entries and executable exits only. These are not account orders or fills.',
    official: { candles: OFFICIAL.marginCandles, margin: OFFICIAL.margin },
    summary: { ...summarizeTrades(state.ledger), byRule },
    trades: state.ledger,
    warnings,
  };
  const stateDocument = {
    ...state, schema: 'zencoryx-873-paper-state-v1', generatedAt, generatedAtUnix: now,
    inputSha256: sha256({ markets: marketsDocument.markets, candles: Object.keys(liveCandles).length ? liveCandles : candleDocument.candles }),
  };
  const researchDocument = {
    schema: 'zencoryx-873-research-v1', generatedAt, generatedAtUnix: now,
    environment: 'kalshi-demo', mode: offline ? 'offline-replay' : 'scheduled-simulation',
    preRegistration: 'scripts/session-873e53ce/HYPOTHESIS.md',
    official: OFFICIAL,
    hypotheses: evaluations,
    critique: [
      'Gross-only perps simulation: fees, funding, liquidation and net P&L remain unobserved.',
      'Short correlated Demo samples and multiple hypothesis families prohibit a general profitability claim.',
      'Gapped or missing candles are censored; no synthetic prices or inferred resolutions are used.',
      'Stock perps are not cash shares; unresolved FUTURE names are flagged rather than classified as dated futures.',
      'Observed schedules do not establish continuous 24/7 operation.',
    ],
    inputSha256: stateDocument.inputSha256,
  };

  const publishedCandles = offline ? candleDocument : {
    ...candleDocument, generatedAt, generatedAtUnix: now,
    candles: { ...candleDocument.candles, ...Object.fromEntries(Object.entries(liveCandles).map(([ticker, value]) => [ticker, value])) },
    warnings,
  };
  writeJson(path.join(outputDir, 'candles.json'), publishedCandles);
  writeJson(statePath, stateDocument);
  writeJson(path.join(outputDir, 'paper-ledger.json'), ledgerDocument);
  writeJson(path.join(outputDir, 'research.json'), researchDocument);
  if (siteDir) {
    writeJson(path.join(siteDir, 'paper-state.json'), stateDocument);
    writeJson(path.join(siteDir, 'paper-ledger.json'), ledgerDocument);
    writeJson(path.join(siteDir, 'research.json'), researchDocument);
    writeJson(path.join(siteDir, 'candles.json'), publishedCandles);
  }
  return { state, ledgerDocument, researchDocument, opened, closed, warnings };
}

async function main() {
  const args = process.argv.slice(2);
  const value = (name, fallback = null) => {
    const index = args.indexOf(`--${name}`);
    return index >= 0 ? args[index + 1] : fallback;
  };
  const outputDir = value('output') ? path.resolve(value('output')) : (process.env.SESSION_873_OUT ? path.resolve(process.env.SESSION_873_OUT) : DEFAULT_DATA_DIR);
  const tickersValue = value('tickers');
  const result = await runOnce({
    offline: args.includes('--offline'), now: finite(value('now')) ?? Math.floor(Date.now() / 1000),
    outputDir, tickers: tickersValue ? tickersValue.split(',').map((t) => t.trim()).filter(Boolean) : null,
  });
  console.log(JSON.stringify({
    mode: result.ledgerDocument.mode, opened: result.opened, closed: result.closed,
    trades: result.ledgerDocument.trades.length, summary: result.ledgerDocument.summary,
    warnings: result.warnings,
  }, null, 2));
}

if (process.argv[1] && path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url))) {
  main().catch((error) => { console.error(`[paper-873] ${error.message}`); process.exitCode = 1; });
}

#!/usr/bin/env node
/**
 * Reproducible offline strategy audit for the committed Kalshi DEMO paper ledger.
 * Prints fee-adjusted P&L (standard M=1 taker fee, rounded up to the cent — series
 * fee_multiplier still needs verification via GET /series/{series_ticker}),
 * model-vs-executable-ask slippage gaps, open event concentration, and Wilson 95% CI.
 *
 * Run: node scripts/kalshi/strategy-audit.mjs
 */
import fs from 'node:fs';
import path from 'node:path';
import { estimateTakerFee, modelScore, round } from './lib.mjs';

const root = path.resolve(import.meta.dirname, '../..');
const portfolio = JSON.parse(fs.readFileSync(path.join(root, 'data/live/portfolio.json'), 'utf8'));
const alerts = JSON.parse(fs.readFileSync(path.join(root, 'data/live/alerts.json'), 'utf8'));

const alertById = new Map((alerts.alerts || []).map((a) => [a.id, a]));

function wilson95(wins, n) {
  if (!n) return [null, null];
  const z = 1.959963984540054;
  const p = wins / n;
  const denom = 1 + (z * z) / n;
  const center = (p + (z * z) / (2 * n)) / denom;
  const half = (z * Math.sqrt((p * (1 - p) + (z * z) / (4 * n)) / n)) / denom;
  return [round(Math.max(0, center - half), 4), round(Math.min(1, center + half), 4)];
}

const byStrategy = {};
const slippageRows = [];
let totalGross = 0;
let totalFees = 0;
let totalCost = 0;
let totalWins = 0;
const uniqueMarkets = new Set();

for (const t of portfolio.closedTrades || []) {
  const fee = estimateTakerFee(t.contracts, t.entryPrice, 1);
  const netPnl = round(t.pnl - fee, 4);
  const g = byStrategy[t.strategy] || (byStrategy[t.strategy] = { trades: 0, wins: 0, cost: 0, gross: 0, fees: 0, net: 0 });
  g.trades++;
  if (t.pnl > 0) { g.wins++; totalWins++; }
  g.cost = round(g.cost + t.cost, 4);
  g.gross = round(g.gross + t.pnl, 4);
  g.fees = round(g.fees + fee, 4);
  g.net = round(g.net + netPnl, 4);
  totalGross = round(totalGross + t.pnl, 4);
  totalFees = round(totalFees + fee, 4);
  totalCost = round(totalCost + t.cost, 4);
  uniqueMarkets.add(t.ticker);

  const a = alertById.get(t.alertId);
  if (a && a.model && a.model.price != null && t.side === a.model.side) {
    const modelPrice = a.model.price;
    const askSlip = round(t.entryPrice - modelPrice, 4);
    const fairSide = round(a.model.side === 'yes' ? a.model.modelProb : 1 - a.model.modelProb, 4);
    const askAdjEdge = round(fairSide - t.entryPrice, 4);
    const askAdjRoi = t.entryPrice > 0 ? round(askAdjEdge / t.entryPrice, 4) : null;
    if (Math.abs(askSlip) >= 0.01) {
      slippageRows.push({
        strategy: t.strategy,
        ticker: t.ticker,
        basis: t.basis,
        from: t.from,
        to: t.to,
        modelPrice,
        entryPrice: t.entryPrice,
        slippage: askSlip,
        claimedRoi: a.model.roi,
        askAdjRoi,
        pnl: t.pnl,
        feeTakerM1: fee,
        netPnl,
      });
    }
  }
}

const openByEvent = {};
const openByStrategy = {};
for (const p of portfolio.openPositions || []) {
  openByEvent[p.event_ticker] = (openByEvent[p.event_ticker] || 0) + 1;
  openByStrategy[p.strategy] = openByStrategy[p.strategy] || [];
  openByStrategy[p.strategy].push(p.event_ticker);
}

const totalClosed = (portfolio.closedTrades || []).length;
const report = {
  generatedAt: new Date(portfolio.generatedAt * 1000).toISOString(),
  feeAssumption: 'Standard M=1 taker fee rounded up to $0.01: ceil(0.07 * C * P * (1-P)). Unverified per series until GET /series/{series_ticker}.',
  sources: {
    feeSchedule: 'https://kalshi.com/fee-schedule',
    feeRounding: 'https://docs.kalshi.com/getting_started/fee_rounding',
    ledger: 'data/live/portfolio.json',
  },
  totals: {
    closedTrades: totalClosed,
    uniqueClosedMarkets: uniqueMarkets.size,
    wins: totalWins,
    losses: totalClosed - totalWins,
    winRate: totalClosed ? round(totalWins / totalClosed, 4) : null,
    wilson95WinRate: wilson95(totalWins, totalClosed),
    cost: totalCost,
    grossPnl: totalGross,
    takerFeesM1: totalFees,
    feeShareOfCost: totalCost > 0 ? round(totalFees / totalCost, 4) : null,
    netPnl: round(totalGross - totalFees, 4),
  },
  byStrategy,
  askSlippageAnomalies: slippageRows,
  openConcentration: {
    openPositions: (portfolio.openPositions || []).length,
    uniqueOpenEvents: Object.keys(openByEvent).length,
    byEvent: openByEvent,
    resolutionHoldByEvent: (openByStrategy['resolution-hold'] || []).reduce((acc, ev) => {
      acc[ev] = (acc[ev] || 0) + 1;
      return acc;
    }, {}),
  },
  retraceSensitivityCheck: {
    note: 'KXBTC15M-26DEC150015-15 last_price 0.37 -> 0.95 (delta +0.58), model.price=0.05, actual no_ask=0.17',
    values: [0.15, 0.25, 0.35, 0.50].map((r) => ({
      retrace: r,
      atLastPrice: modelScore(0.95, 0.58, { retrace: r }),
    })),
  },
};

console.log(JSON.stringify(report, null, 2));

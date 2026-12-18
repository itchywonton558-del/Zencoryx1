#!/usr/bin/env node
/**
 * session 79dbc82d — paper-trade reasoning ledger.
 * Reads data/session-79dbc82d/results.json (produced by lab.mjs) and emits a
 * categorized, source-linked ledger of every simulated trade: each row carries
 * the reasoning category, the entry/exit rationale, fees, P&L, and official
 * links. No orders are placed; this is a simulated (paper) ledger only.
 *
 * Usage: node scripts/session-79dbc82d/paper-ledger.mjs
 * Env:   LAB79_OUT=<dir>  redirect outputs (tests use a temp dir)
 */
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const OUT_DIR = process.env.LAB79_OUT
  ? path.resolve(process.env.LAB79_OUT)
  : path.join(ROOT, 'data/session-79dbc82d');

const CATEGORY = {
  'H-79-1': 'favorite-longshot-bias',
  'H-79-2': 'opening-overreaction-fade',
};

function main() {
  const results = JSON.parse(readFileSync(path.join(OUT_DIR, 'results.json'), 'utf8'));
  const rows = [];
  for (const h of results.hypotheses) {
    for (const t of h.trades) {
      rows.push({
        hypothesis: h.id,
        category: CATEGORY[h.id] || 'uncategorized',
        ticker: t.ticker,
        event_ticker: t.event_ticker,
        topic: t.topic,
        title: t.title,
        side: t.side,
        entry: t.entry,
        entrySource: t.entrySource,
        entryIso: t.entryIso,
        fee: t.fee,
        payout: t.payout,
        result: t.result,
        settleIso: t.settleIso,
        net: t.net,
        outcome: t.net > 0 ? 'win' : t.net < 0 ? 'loss' : 'scratch',
        reasoning: t.reason,
        exitReasoning: 'held to resolution (payout $1/$0)',
        kalshi_url: t.kalshi_url,
        source_url: t.source_url,
        candle_url: t.candle_url,
      });
    }
  }
  rows.sort((a, b) => (a.entryIso || '').localeCompare(b.entryIso || ''));
  const byCategory = {};
  for (const r of rows) {
    const c = byCategory[r.category] ||= { trades: 0, wins: 0, losses: 0, net: 0 };
    c.trades++;
    if (r.outcome === 'win') c.wins++;
    if (r.outcome === 'loss') c.losses++;
    c.net = Math.round((c.net + r.net) * 10000) / 10000;
  }
  const ledger = {
    schema: 'zencoryx-79-paper-ledger-v1',
    generatedAt: results.generatedAt,
    generatedIso: results.generatedIso,
    environment: 'kalshi-demo (simulated paper trades; no orders placed)',
    sourceResults: 'data/session-79dbc82d/results.json',
    totalTrades: rows.length,
    byCategory,
    rows,
  };
  mkdirSync(OUT_DIR, { recursive: true });
  writeFileSync(path.join(OUT_DIR, 'paper-ledger.json'), JSON.stringify(ledger, null, 2) + '\n');
  console.log(`paper-ledger79: ${rows.length} trades across ${Object.keys(byCategory).length} categories`);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) main();

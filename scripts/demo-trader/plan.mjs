#!/usr/bin/env node
/**
 * Build data/demo-trades/plan.json from the committed live snapshots (session 6c13b7ea).
 * Offline and deterministic. The Vercel execution function (api/demo-exec.js,
 * action=strategy_run) fetches this file from GitHub raw and executes it with
 * per-order caps against the Kalshi demo account.
 *
 * Usage:
 *   node scripts/demo-trader/plan.mjs            # write plan.json + summary
 *   node scripts/demo-trader/plan.mjs --check    # validate schema, write nothing
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { generateCandidates } from './strategies.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const checkOnly = process.argv.includes('--check');

function loadJson(p) { return JSON.parse(fs.readFileSync(p, 'utf8')); }

function main() {
  const marketsPath = path.join(root, 'data/live/markets.json');
  const alertsPath = path.join(root, 'data/live/alerts.json');
  const journalPath = path.join(root, 'data/demo-trades/journal.json');
  const outPath = path.join(root, 'data/demo-trades/plan.json');

  const markets = loadJson(marketsPath);
  const alertsWrap = loadJson(alertsPath);
  const journal = fs.existsSync(journalPath) ? loadJson(journalPath) : { trades: [] };

  const { candidates, skips, parameters } = generateCandidates({
    markets,
    alerts: alertsWrap.alerts || [],
    journal,
    nowSec: alertsWrap.generatedAt ?? Math.floor(Date.now() / 1000),
  });

  // Deterministic ordering: strategy, then ticker.
  candidates.sort((a, b) => (a.strategy + a.ticker).localeCompare(b.strategy + b.ticker));

  const plan = {
    schema: 'zencoryx.demo-trade-plan/1',
    generatedIso: new Date().toISOString(),
    generator: 'scripts/demo-trader/plan.mjs',
    sources: {
      markets: 'data/live/markets.json',
      alerts: 'data/live/alerts.json',
      alertsGeneratedAt: alertsWrap.generatedAt ?? null,
      journal: journal.trades?.length ? 'data/demo-trades/journal.json' : 'none-yet',
    },
    parameters,
    candidates,
    skips,
  };

  // Schema validation (also used by --check).
  for (const c of candidates) {
    for (const k of ['strategy', 'ticker', 'side', 'price', 'count', 'reason']) {
      if (c[k] === undefined || c[k] === null || c[k] === '') throw new Error(`candidate missing ${k}: ${JSON.stringify(c)}`);
    }
    if (!['yes', 'no', 'bid', 'ask'].includes(c.side)) throw new Error(`bad side ${c.side}`);
    if (!(c.price > 0 && c.price < 1)) throw new Error(`bad price ${c.price}`);
    if (!(Number.isInteger(c.count) && c.count >= 1 && c.count <= 10)) throw new Error(`bad count ${c.count}`);
    if (c.price * c.count > 5) throw new Error(`notional cap exceeded for ${c.ticker}`);
  }

  if (checkOnly) {
    console.log(JSON.stringify({ ok: true, mode: 'check', candidates: candidates.length, skips: skips.length }, null, 2));
    return;
  }

  fs.mkdirSync(path.dirname(outPath), { recursive: true });
  fs.writeFileSync(outPath, JSON.stringify(plan, null, 2) + '\n');
  const byStrat = {};
  for (const c of candidates) byStrat[c.strategy] = (byStrat[c.strategy] || 0) + 1;
  console.log(JSON.stringify({ ok: true, wrote: path.relative(root, outPath), candidates: candidates.length, byStrategy: byStrat, skips: skips.length, generatedIso: plan.generatedIso }, null, 2));
}

main();

#!/usr/bin/env node
/**
 * Isolated, offline paper replay using two immutable collector snapshots.
 * The existing paper runner is executed unchanged in a temporary shadow root.
 * Only eligible, timestamp-aligned, active-market paper entries are published.
 * No network request, credential, authenticated account read, or order is made.
 */
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { execFileSync } from 'node:child_process';
import crypto from 'node:crypto';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const OUT = path.join(ROOT, 'data/session-d69d5d37/paper-replay');
const REPOSITORY = 'itchywonton558-del/Zencoryx1';
const BASELINE_COMMIT = '0cc7c048210db5a3ccdce82a255f84eeaff60099';
const ENTRY_COMMIT = '9568ad52deec2557382d1d40c92b953fd848a5b4';
const BASELINE_ISO = '2026-12-18T02:00:24.000Z';
const ENTRY_ISO = '2026-12-18T07:14:30.000Z';
const BASELINE_MS = Date.parse(BASELINE_ISO);
const ENTRY_MS = Date.parse(ENTRY_ISO);
const ACTIVE = new Set(['active', 'open']);
const RESULT = new Set(['yes', 'no']);
const FILES = [
  'data/live/markets.json',
  'data/live/resolutions.json',
  'scripts/session-eed557b7/paper-run.mjs',
  'scripts/kalshi/lib.mjs',
];

function sha256(data) {
  return crypto.createHash('sha256').update(data).digest('hex');
}
function gitBytes(commit, file) {
  return execFileSync('git', ['show', `${commit}:${file}`], {
    cwd: ROOT,
    maxBuffer: 64 * 1024 * 1024,
  });
}
function parseBytes(bytes) {
  return JSON.parse(bytes.toString('utf8'));
}
function listMarkets(doc) {
  return Array.isArray(doc) ? doc : (doc.markets || []);
}
function price(market) {
  return Number(market?.last_price ?? market?.last);
}
function round4(value) {
  return Math.round(value * 10000) / 10000;
}
function sourceUrl(commit, file) {
  return `https://github.com/${REPOSITORY}/blob/${commit}/${file}`;
}
function writeJson(file, value) {
  mkdirSync(path.dirname(file), { recursive: true });
  writeFileSync(file, `${JSON.stringify(value, null, 2)}\n`);
}

/**
 * Pure eligibility check used by the replay and its regression tests.
 * A missing timestamp, closed market, or recorded result always excludes.
 */
export function eligiblePaperTrade(trade, baselineMarket, entryMarket, baselineMs = BASELINE_MS, entryMs = ENTRY_MS) {
  if (!trade || !baselineMarket || !entryMarket) return { eligible: false, reason: 'missing-market-pair' };
  if (trade.ticker !== baselineMarket.ticker || trade.ticker !== entryMarket.ticker) return { eligible: false, reason: 'ticker-mismatch' };
  if (!ACTIVE.has(entryMarket.status) || !ACTIVE.has(baselineMarket.status)) return { eligible: false, reason: 'market-not-active-at-both-snapshots' };
  if (RESULT.has(entryMarket.result) || RESULT.has(baselineMarket.result)) return { eligible: false, reason: 'already-resolved' };
  if (['closed', 'finalized', 'settled'].includes(entryMarket.status) || ['closed', 'finalized', 'settled'].includes(baselineMarket.status)) return { eligible: false, reason: 'market-not-open' };
  const from = price(baselineMarket);
  const to = price(entryMarket);
  if (!(from > 0 && from < 1 && to > 0 && to < 1)) return { eligible: false, reason: 'invalid-price' };
  if (!Number.isFinite(baselineMs) || !Number.isFinite(entryMs) || !(entryMs > baselineMs)) return { eligible: false, reason: 'snapshot-times-not-aligned' };
  if (Math.abs(round4(to - from)) < 0.1) return { eligible: false, reason: 'below-swing-threshold' };
  if (trade.mode !== 'paper' || trade.status !== 'open') return { eligible: false, reason: 'not-an-open-paper-entry' };
  if (!['yes', 'no'].includes(trade.side) || !(Number(trade.entry) > 0 && Number(trade.entry) < 1)) return { eligible: false, reason: 'invalid-entry' };
  return { eligible: true, reason: null, from, to, delta: round4(to - from) };
}

function summarize(trades, excluded) {
  const by = (key) => {
    const out = {};
    for (const trade of trades) {
      const cell = out[trade[key] || 'unknown'] ||= { n: 0, open: 0, settled: 0, fees: 0, pnl: 0 };
      cell.n++;
      cell.open += trade.status === 'open' ? 1 : 0;
      cell.settled += trade.status === 'settled' ? 1 : 0;
      cell.fees = round4(cell.fees + (trade.fee || 0));
      cell.pnl = round4(cell.pnl + (trade.pnl || 0));
    }
    return out;
  };
  const settled = trades.filter((trade) => trade.status === 'settled');
  return {
    total: trades.length,
    open: trades.filter((trade) => trade.status === 'open').length,
    settled: settled.length,
    realizedPnl: round4(settled.reduce((sum, trade) => sum + (trade.pnl || 0), 0)),
    totalFees: round4(trades.reduce((sum, trade) => sum + (trade.fee || 0), 0)),
    excluded: excluded.length,
    byStrategy: by('strategy'),
    byTopic: by('topic'),
    bySide: by('side'),
    byStatus: by('status'),
  };
}

export function runPaperReplay(outputDir = OUT) {
  const shadow = mkdtempSync(path.join(os.tmpdir(), 'd69d5d37-paper-'));
  const provenance = {
    schema: 'zencoryx-d69d5d37-paper-replay-v1',
    generatedIso: ENTRY_ISO,
    environment: 'offline repository snapshot; simulated paper only',
    sourceRepository: REPOSITORY,
    baseline: { commit: BASELINE_COMMIT, generatedIso: BASELINE_ISO, sourceUrl: sourceUrl(BASELINE_COMMIT, 'data/live/markets.json') },
    entry: { commit: ENTRY_COMMIT, generatedIso: ENTRY_ISO, sourceUrl: sourceUrl(ENTRY_COMMIT, 'data/live/markets.json') },
    network: 'none',
    credentials: 'none; child environment contains no Kalshi credential variables',
    orderPlacement: 'disabled',
    inputHashes: {},
  };
  try {
    const bytes = new Map();
    for (const [commit, file] of [
      [BASELINE_COMMIT, 'data/live/markets.json'],
      [ENTRY_COMMIT, 'data/live/markets.json'],
      [ENTRY_COMMIT, 'data/live/resolutions.json'],
      [ENTRY_COMMIT, 'scripts/session-eed557b7/paper-run.mjs'],
      [ENTRY_COMMIT, 'scripts/kalshi/lib.mjs'],
    ]) {
      const key = `${commit}:${file}`;
      const data = gitBytes(commit, file);
      bytes.set(key, data);
      provenance.inputHashes[key] = { sha256: sha256(data), bytes: data.length, sourceUrl: sourceUrl(commit, file) };
      const destination = path.join(shadow, file);
      // The baseline and entry markets have different paths in the shadow root.
      const target = file === 'data/live/markets.json' && commit === BASELINE_COMMIT
        ? path.join(shadow, 'baseline-markets.json')
        : file === 'data/live/markets.json'
          ? path.join(shadow, 'fixtures/markets.json')
          : file === 'data/live/resolutions.json'
            ? path.join(shadow, 'fixtures/resolutions.json')
            : destination;
      mkdirSync(path.dirname(target), { recursive: true });
      writeFileSync(target, data);
    }

    const baselineMarkets = listMarkets(parseBytes(bytes.get(`${BASELINE_COMMIT}:data/live/markets.json`)));
    const entryMarkets = listMarkets(parseBytes(bytes.get(`${ENTRY_COMMIT}:data/live/markets.json`)));
    const baselineByTicker = new Map(baselineMarkets.map((market) => [market.ticker, market]));
    const entryByTicker = new Map(entryMarkets.map((market) => [market.ticker, market]));
    const paperDir = path.join(shadow, 'paper');
    const prices = {};
    for (const market of baselineMarkets) {
      const last = price(market);
      if (market.ticker && Number.isFinite(last) && last > 0 && last < 1) {
        prices[market.ticker] = { last, ts: Math.floor(BASELINE_MS / 1000) };
      }
    }
    writeJson(path.join(paperDir, 'loop-state.json'), { version: 1, prices, lastRun: BASELINE_MS });

    // The runner is copied byte-for-byte from ENTRY_COMMIT; no source edit is made.
    execFileSync(process.execPath, [path.join(shadow, 'scripts/session-eed557b7/paper-run.mjs'), '--offline'], {
      cwd: shadow,
      env: {
        PATH: process.env.PATH || '',
        EED_DATA_DIR: paperDir,
        EED_FIXTURES: path.join(shadow, 'fixtures'),
        EED_PAPER_NOW: String(ENTRY_MS),
        EED_PLACE_DEMO_ORDERS: '0',
      },
      stdio: 'inherit',
      maxBuffer: 16 * 1024 * 1024,
    });

    const rawLedger = JSON.parse(readFileSync(path.join(paperDir, 'paper-ledger.json'), 'utf8'));
    const valid = [];
    const excluded = [];
    for (const trade of rawLedger.trades || []) {
      const baseline = baselineByTicker.get(trade.ticker);
      const entry = entryByTicker.get(trade.ticker);
      const check = eligiblePaperTrade(trade, baseline, entry);
      if (!check.eligible) {
        excluded.push({
          ticker: trade.ticker || null,
          reason: check.reason,
          status: trade.status || null,
          sourceUrl: entry?.api_url || sourceUrl(ENTRY_COMMIT, 'data/live/markets.json'),
        });
        continue;
      }
      const direction = check.delta > 0 ? 'up' : 'down';
      valid.push({
        ...trade,
        strategy: 'H-EED-1',
        tradeType: 'mean_reversion',
        category: trade.topic || 'unclassified',
        reasonCode: direction === 'down' ? 'downward-swing-fade' : 'upward-swing-fade',
        reasoning: direction === 'down'
          ? 'Recorded price fell by at least $0.10; pre-registered fade side is YES at the model price.'
          : 'Recorded price rose by at least $0.10; pre-registered fade side is NO at the model price.',
        replay: {
          baselineCommit: BASELINE_COMMIT,
          entryCommit: ENTRY_COMMIT,
          baselineObservedAt: BASELINE_ISO,
          entryObservedAt: ENTRY_ISO,
          from: check.from,
          to: check.to,
          delta: check.delta,
          mode: 'simulated-paper',
          settlementInferred: false,
        },
      });
    }

    const ledger = {
      schema: 'zencoryx-d69d5d37-paper-replay-ledger-v1',
      generatedIso: ENTRY_ISO,
      mode: 'simulated-paper',
      accountPerformance: null,
      accountPerformanceStatus: 'not-verified-no-authenticated-request',
      source: 'Unchanged paper runner in a temporary shadow root; eligibility filtered against the two pinned Git snapshots.',
      summary: summarize(valid, excluded),
      trades: valid,
      excluded,
      limitations: [
        'These are simulated entries, not Kalshi demo-account fills or account performance.',
        'No open trade is settled without a recorded result and a valid post-entry settlement timestamp.',
        'The source runner is unchanged; this harness adds the eligibility filter only to its published output.',
      ],
    };
    writeJson(path.join(outputDir, 'ledger.json'), ledger);
    provenance.output = { path: 'ledger.json', sha256: sha256(readFileSync(path.join(outputDir, 'ledger.json'))) };
    provenance.validTrades = valid.length;
    provenance.excludedTrades = excluded.length;
    writeJson(path.join(outputDir, 'provenance.json'), provenance);
    return ledger;
  } finally {
    rmSync(shadow, { recursive: true, force: true });
  }
}

function main() {
  const ledger = runPaperReplay();
  console.log(`[d69d5d37 paper replay] published ${ledger.summary.total} eligible open paper entries; excluded ${ledger.summary.excluded}; realized P&L $${ledger.summary.realizedPnl}`);
}

if (process.argv[1] && path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url))) {
  main();
}

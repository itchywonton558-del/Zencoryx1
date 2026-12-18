#!/usr/bin/env node
/**
 * Build the documented Kalshi Perps rollout coverage map.
 *
 * The rollout ticker arrays below are transcribed from Kalshi's official
 * Perps Decimal Order Entry documentation. They are not claims of current
 * demo-market availability: that is populated only by bot.mjs from the public
 * demo `/margin/markets?status=active` response.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
export const SOURCES = Object.freeze({
  rollouts: 'https://docs.kalshi.com/margin/decimal-order-entry',
  perps: 'https://docs.kalshi.com/margin',
  demo: 'https://docs.kalshi.com/getting_started/demo_env',
  environments: 'https://docs.kalshi.com/getting_started/api_environments',
  marginMarkets: 'https://docs.kalshi.com/margin-rest/market/get-markets',
  eventMarkets: 'https://docs.kalshi.com/api-reference/market/get-markets',
  events: 'https://docs.kalshi.com/api-reference/events/get-events',
  corporateActions: 'https://docs.kalshi.com/margin-rest/corporate-actions/get-margin-corporate-actions',
});

// Labels, dates and ticker values are exactly as published in the official
// rollout table. Preserve the source's category names; do not infer contract
// mechanics from a ticker suffix or the rollout grouping.
export const ROLLOUTS = Object.freeze([
  {
    category: 'Initial SSPs Launch', date: '2026-11-23',
    tickers: `KXADPPERP KXANTPERP KXAPPPERP KXETNPERP KXMARPERP KXMRVLPERP KXSTXPERP KXUBERPERP KXWDCPERP`,
  },
  {
    category: 'Primary Equities Rollout', date: '2026-11-27',
    tickers: `KXAAPLPERP KXABBVPERP KXADBEPERP KXAMATPERP KXAMDPERP KXAMGNPERP KXAMZNPERP KXAVGOPERP KXBABAPERP KXBACPERP KXBAPERP KXBKNGPERP KXBRKBPERP KXCATPERP KXCOPPERP KXCOSTPERP KXCRMPERP KXCSCOPERP KXCVXPERP KXDISPERP KXGOOGLPERP KXHDPERP KXIBMPERP KXINTCPERP KXJNJPERP KXJPMPERP KXKOPERP KXLLYPERP KXLMTPERP KXMAPERP KXMCDPERP KXMETAPERP KXMRKPERP KXMSFTPERP KXMUPERP KXNEMPERP KXNFLXPERP KXNVDAPERP KXORCLPERP KXPANWPERP KXPEPPERP KXPFEPERP KXPGPERP KXPLDPERP KXPLTRPERP KXQCOMPERP KXQQQPERP KXSBUXPERP KXSNDKPERP KXSPCXPERP KXSPYPERP KXTSLAPERP KXTXNPERP KXUNHPERP KXVPERP KXVZPERP KXWMTPERP KXXOMPERP`,
  },
  {
    category: 'Trailing Equities Rollout', date: '2026-12-11',
    tickers: `KXABTPERP KXACNPERP KXADIPERP KXANETPERP KXAPHPERP KXARMPERP KXASMLPERP KXAXPPERP KXBLKPERP KXCPERP KXCRWDPERP KXDEPERP KXDELLPERP KXDHRPERP KXGEPERP KXGEVPERP KXGILDPERP KXGSPERP KXISRGPERP KXKLACPERP KXLINPERP KXLRCXPERP KXMSPERP KXNEEPERP KXPMPERP KXRTXPERP KXSCHWPERP KXSHOPPERP KXSKHYPERP KXTJXPERP KXTMOPERP KXTMUSPERP KXTSMPERP KXUNPPERP KXWELLPERP KXWFCPERP`,
  },
  {
    category: 'Metals', date: '2026-12-15',
    tickers: `KXALUMINUMPERP KXCOPPERPERP KXGOLDPERP KXPALLADIUMPERP KXPLATINUMPERP KXSILVERPERP`,
  },
  {
    category: 'Energy', date: '2026-12-15',
    tickers: `KXBRENTFUTURE KXHHGASFUTURE KXWTIFUTURE`,
  },
  {
    category: 'Indices', date: '2026-12-15',
    tickers: `KXUS2000PERP KXUS500PERP KXUSTECH100PERP`,
  },
  {
    category: 'Crypto', date: '2026-12-17',
    tickers: `KXAAVEPERP KXADAPERP KXBCHPERP KXBNBPERP KXBTCPERP KXDOGEPERP KXETHPERP KXHYPEPERP KXKSHIBPERP KXLINKPERP KXLTCPERP KXNEARPERP KXSOLPERP KXSUIPERP KXUNIPERP KXVVVPERP KXWLDPERP KXXRPPERP KXZECPERP`,
  },
]);

export function buildMapping({ meta = null, generatedAt = new Date().toISOString() } = {}) {
  const seen = new Set();
  const markets = [];
  for (const group of ROLLOUTS) {
    for (const ticker of group.tickers.trim().split(/\s+/)) {
      if (seen.has(ticker)) throw new Error(`Duplicate official rollout ticker: ${ticker}`);
      seen.add(ticker);
      markets.push({
        ticker,
        officialRolloutCategory: group.category,
        officialRolloutDate: group.date,
        currentDemoStatus: '',
        currentDemoStatusCode: 'unverified',
        docsSourceUrl: SOURCES.rollouts,
        liveCheckUrl: `https://external-api.demo.kalshi.co/trade-api/v2/margin/markets?tickers=${encodeURIComponent(ticker)}`,
      });
    }
  }

  const topicSummary = Array.isArray(meta?.topics) ? meta.topics.map((topic) => ({
    topic: String(topic.topic || ''),
    events: Number.isFinite(topic.events) ? topic.events : null,
    markets: Number.isFinite(topic.markets) ? topic.markets : null,
    sourceUrl: SOURCES.eventMarkets,
    evidenceAsOf: meta.generatedIso || null,
    evidenceStatus: 'repository snapshot; not a current live API read',
  })) : [];

  return {
    generatedAt,
    policy: 'Official rollout listing is distinct from current demo availability. Blank live values are unverified; no ticker suffix or market behavior is inferred.',
    source: { url: SOURCES.rollouts, label: 'Kalshi Docs · Perps Decimal Order Entry' },
    coverage: {
      officialRolloutTickerCount: markets.length,
      categories: ROLLOUTS.map((group) => ({
        officialCategory: group.category,
        rolloutDate: group.date,
        tickerCount: group.tickers.trim().split(/\s+/).length,
        sourceUrl: SOURCES.rollouts,
      })),
      demoAvailability: 'unverified until a successful public demo API observation',
    },
    markets,
    existingEventContractSnapshot: {
      generatedAt: meta?.generatedIso || null,
      environment: meta?.environment || '',
      apiBase: meta?.apiBase || '',
      authUsed: meta?.authUsed === true,
      counts: meta?.counts || {},
      topics: topicSummary,
      sourceUrl: SOURCES.events,
      status: meta ? 'repository snapshot only' : 'unverified: snapshot unavailable',
    },
    notes: [
      'The Perps API uses the /margin namespace and documents a demo REST base URL.',
      'Kalshi documentation states demo prices and behavior may not reflect real markets.',
      'The rollout list records category/date/ticker values only; it does not establish that each ticker is currently active in demo.',
      'Energy tickers are listed under the Energy category; their contract mechanics are not inferred here.',
    ],
  };
}

export function writeMapping(outPath = path.join(ROOT, 'data/session-dbcae2ad/mapping.json')) {
  let meta = null;
  try { meta = JSON.parse(fs.readFileSync(path.join(ROOT, 'data/live/meta.json'), 'utf8')); } catch { /* no snapshot */ }
  const data = buildMapping({ meta });
  fs.mkdirSync(path.dirname(outPath), { recursive: true });
  fs.writeFileSync(outPath, `${JSON.stringify(data, null, 2)}\n`);
  return data;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const arg = process.argv.indexOf('--out');
  const outPath = arg >= 0 && process.argv[arg + 1]
    ? path.resolve(process.argv[arg + 1])
    : path.join(ROOT, 'data/session-dbcae2ad/mapping.json');
  const data = writeMapping(outPath);
  console.log(`Wrote ${data.coverage.officialRolloutTickerCount} official rollout tickers to ${path.relative(ROOT, outPath)}`);
}

#!/usr/bin/env node
/**
 * session 79dbc82d — chart data for the live-chart sub-site.
 * Picks the markets with the largest recorded price range from the committed
 * history dataset and emits their hourly bars plus annotation links (Kalshi
 * event page + a clearly-labeled news-search context link). News-search links
 * are CONTEXT for manual review, never claimed as verified causes of a move.
 *
 * Usage: node scripts/session-79dbc82d/chart-data.mjs
 * Env:   LAB79_OUT=<dir>  redirect outputs (tests use a temp dir)
 */
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const OUT_DIR = process.env.LAB79_OUT
  ? path.resolve(process.env.LAB79_OUT)
  : path.join(ROOT, 'data/session-79dbc82d');

function contextSearchUrl(title) {
  return `https://news.google.com/search?q=${encodeURIComponent(title || '')}`;
}

function main() {
  const dataset = JSON.parse(
    readFileSync(path.join(ROOT, 'docs/strategy-lab/data/history-dataset.json'), 'utf8'),
  );
  const markets = (dataset.markets || [])
    .map((m) => {
      const bars = (m.bars || [])
        .filter((b) => typeof b.c === 'number' && typeof b.t === 'number')
        .sort((a, b) => a.t - b.t);
      if (bars.length < 3) return null;
      const closes = bars.map((b) => b.c);
      const range = Math.max(...closes) - Math.min(...closes);
      return { m, bars, range };
    })
    .filter(Boolean)
    .sort((a, b) => b.range - a.range)
    .slice(0, 6);

  const charts = markets.map(({ m, bars, range }) => ({
    ticker: m.ticker,
    event_ticker: m.event_ticker,
    topic: m.topic,
    title: m.title,
    result: m.result,
    range: Math.round(range * 10000) / 10000,
    bars: bars.map((b) => ({ t: b.t, iso: new Date(b.t * 1000).toISOString(), c: b.c })),
    kalshi_url: m.kalshi_url,
    source_url: m.api_url,
    candle_url: m.candle_url,
    context_search_url: contextSearchUrl(m.title),
    context_note:
      'News-search link is context for manual review only; no causal claim is made about what moved the price.',
  }));

  const out = {
    schema: 'zencoryx-79-chart-data-v1',
    generatedIso: new Date().toISOString(),
    source: 'docs/strategy-lab/data/history-dataset.json (committed Kalshi DEMO hourly candlesticks)',
    charts,
  };
  mkdirSync(OUT_DIR, { recursive: true });
  writeFileSync(path.join(OUT_DIR, 'chart-data.json'), JSON.stringify(out, null, 2) + '\n');
  console.log(`chart-data79: ${charts.length} markets`);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) main();

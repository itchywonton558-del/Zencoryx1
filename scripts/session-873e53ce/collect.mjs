#!/usr/bin/env node
/** Read-only public Kalshi Demo collector for session 873e53ce.
 * No credentials are read, no signing headers are created, and no write/order
 * method is accepted by this module. Tests may inject a fetcher and output dir.
 */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  DEMO_BASE, MARGIN_BASE, DEFAULT_TICKERS, OFFICIAL,
  finite, normalizeCandle, normalizeMarkets, candleSourceUrl,
} from './lib.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
export const DEFAULT_DATA_DIR = path.join(ROOT, 'data/session-873e53ce');
export const DEFAULT_SITE_DIR = path.join(ROOT, 'docs/session-873e53ce/data');

export function readJson(file, fallback = null) {
  try { return JSON.parse(readFileSync(file, 'utf8')); } catch { return fallback; }
}

export function writeJson(file, value) {
  mkdirSync(path.dirname(file), { recursive: true });
  writeFileSync(file, `${JSON.stringify(value, null, 2)}\n`);
}

function publicUrl(pathname, params = {}) {
  const url = new URL(`${DEMO_BASE}${pathname.startsWith('/') ? pathname : `/${pathname}`}`);
  if (url.origin !== new URL(DEMO_BASE).origin || !url.pathname.startsWith('/trade-api/v2/')) {
    throw new Error('Refusing a non-Demo API URL');
  }
  for (const [key, value] of Object.entries(params)) {
    if (value !== null && value !== undefined && value !== '') url.searchParams.set(key, String(value));
  }
  return url;
}

async function fetchJson(url, fetcher, { retries = 2 } = {}) {
  let lastError = null;
  for (let attempt = 0; attempt <= retries; attempt++) {
    try {
      const response = await fetcher(url.href, {
        method: 'GET', redirect: 'error',
        headers: { Accept: 'application/json' },
        signal: AbortSignal.timeout(20000),
      });
      const text = await response.text();
      if (response.status === 429 && attempt < retries) {
        const retryAfter = finite(response.headers?.get?.('retry-after'));
        await new Promise((resolve) => setTimeout(resolve, Math.min(5000, Math.max(250, (retryAfter || 1) * 1000))));
        continue;
      }
      if (!response.ok) {
        let code = null;
        try { code = JSON.parse(text)?.code || JSON.parse(text)?.error?.code || null; } catch { /* non-JSON error */ }
        const error = new Error(`HTTP ${response.status}${code ? ` ${code}` : ''}`);
        error.publicStatus = response.status;
        error.publicCode = code;
        throw error;
      }
      try { return JSON.parse(text); } catch { throw new Error('Demo response was not JSON'); }
    } catch (error) {
      lastError = error;
      if (error.publicStatus && error.publicStatus !== 429 && attempt < retries && error.publicStatus >= 500) continue;
      if (!error.publicStatus && attempt < retries) continue;
      break;
    }
  }
  throw lastError || new Error('Demo request failed');
}

function publicError(error) {
  return {
    status: finite(error.publicStatus),
    code: typeof error.publicCode === 'string' ? error.publicCode.slice(0, 100) : null,
    message: error.message?.includes('not JSON') ? 'non-JSON-response' : 'request-failed',
  };
}

export function publicErrorForPaper(error) {
  return publicError(error);
}

export async function fetchMarketPage({ tickers = null, cursor = null, fetcher = fetch } = {}) {
  const params = tickers?.length ? { tickers: tickers.join(',') } : { status: 'active' };
  if (cursor) params.cursor = cursor;
  const url = publicUrl('/margin/markets', params);
  const json = await fetchJson(url, fetcher);
  if (!Array.isArray(json?.markets)) throw new Error('Demo markets response missing markets array');
  return { json, url: url.href };
}

export async function fetchAllMarkets({ tickers = null, fetcher = fetch, maxPages = 8 } = {}) {
  const raw = [];
  const urls = [];
  const warnings = [];
  let cursor = null;
  for (let page = 0; page < maxPages; page++) {
    try {
      const result = await fetchMarketPage({ tickers, cursor, fetcher });
      raw.push(...result.json.markets);
      urls.push(result.url);
      cursor = typeof result.json.cursor === 'string' && result.json.cursor ? result.json.cursor : null;
      if (!cursor) break;
    } catch (error) {
      warnings.push({ endpoint: 'margin-markets', ...publicError(error) });
      break;
    }
  }
  return { raw, urls, warnings, complete: !cursor && warnings.length === 0 };
}

export async function fetchCandles({ ticker, now = Math.floor(Date.now() / 1000), lookbackHours = 24, intervalMinutes = 60, fetcher = fetch }) {
  const end = Math.floor(finite(now) ?? Math.floor(Date.now() / 1000));
  const start = end - lookbackHours * 3600;
  const url = publicUrl(`/margin/markets/${encodeURIComponent(ticker)}/candlesticks`, {
    start_ts: start, end_ts: end, period_interval: intervalMinutes,
  });
  const json = await fetchJson(url, fetcher);
  if (!Array.isArray(json?.candlesticks)) throw new Error('Demo candles response missing candlesticks array');
  const candles = json.candlesticks.map(normalizeCandle).filter(Boolean)
    .sort((a, b) => a.t - b.t);
  return { ticker, sourceUrl: url.href, intervalMinutes, start, end, candles };
}

export async function collectPublic({
  tickers = null, includeCandles = true, now = Math.floor(Date.now() / 1000),
  fetcher = fetch, outputDir = null, siteDir = null,
} = {}) {
  const generatedAt = new Date(now * 1000).toISOString();
  const marketResult = await fetchAllMarkets({ tickers, fetcher });
  const markets = normalizeMarkets(marketResult.raw);
  const warnings = [...marketResult.warnings];
  const candleMap = {};
  if (includeCandles) {
    const requested = tickers?.length ? tickers : DEFAULT_TICKERS;
    const available = new Set(markets.map((m) => m.ticker));
    const selected = available.size ? requested.filter((ticker) => available.has(ticker)) : [];
    for (const ticker of selected) {
      try {
        const result = await fetchCandles({ ticker, now, fetcher });
        candleMap[ticker] = result;
      } catch (error) {
        warnings.push({ endpoint: `candles:${ticker}`, ...publicError(error) });
        candleMap[ticker] = {
          ticker, sourceUrl: candleSourceUrl(ticker, now - 86400, now), intervalMinutes: 60,
          start: now - 86400, end: now, candles: [], error: publicError(error),
        };
      }
    }
  }
  const document = {
    schema: 'zencoryx-873-markets-v1', generatedAt, generatedAtUnix: now,
    environment: 'kalshi-demo', mode: 'public-unauthenticated',
    source: DEMO_BASE, sourceUrls: marketResult.urls,
    complete: marketResult.complete,
    official: { markets: OFFICIAL.marginMarkets, candles: OFFICIAL.marginCandles },
    markets, warnings,
  };
  const candleDocument = {
    schema: 'zencoryx-873-candles-v1', generatedAt, generatedAtUnix: now,
    environment: 'kalshi-demo', mode: 'public-unauthenticated', intervalMinutes: 60,
    official: OFFICIAL.marginCandles, candles: candleMap, warnings,
  };
  const writeCollection = (dir) => {
    if (!dir) return;
    const marketPath = path.join(dir, 'markets.json');
    const previous = readJson(marketPath, null);
    // A failed refresh must not erase a previously verified public snapshot.
    if (!marketResult.raw.length && Array.isArray(previous?.markets) && previous.markets.length) {
      writeJson(marketPath, { ...previous, warnings: [...(previous.warnings || []), ...warnings] });
    } else writeJson(marketPath, document);
    if (includeCandles) {
      const candlePath = path.join(dir, 'candles.json');
      const previousCandles = readJson(candlePath, null);
      if (!Object.keys(candleMap).length && previousCandles?.candles) {
        writeJson(candlePath, { ...previousCandles, warnings: [...(previousCandles.warnings || []), ...warnings] });
      } else writeJson(candlePath, candleDocument);
    }
  };
  writeCollection(outputDir);
  writeCollection(siteDir);
  return { document, candleDocument, markets, warnings };
}

async function main() {
  const args = process.argv.slice(2);
  const value = (name, fallback = null) => {
    const index = args.indexOf(`--${name}`);
    return index >= 0 ? args[index + 1] : fallback;
  };
  const tickersValue = value('tickers');
  const tickers = tickersValue ? tickersValue.split(',').map((t) => t.trim()).filter(Boolean) : null;
  const curated = args.includes('--curated');
  const includeCandles = !args.includes('--no-candles');
  const outputDir = value('output') ? path.resolve(value('output')) : (process.env.SESSION_873_OUT ? path.resolve(process.env.SESSION_873_OUT) : DEFAULT_DATA_DIR);
  const siteDir = outputDir === DEFAULT_DATA_DIR ? DEFAULT_SITE_DIR : null;
  const now = finite(value('now')) ?? Math.floor(Date.now() / 1000);
  const result = await collectPublic({
    tickers: tickers ?? (curated ? DEFAULT_TICKERS : null), includeCandles, now,
    outputDir, siteDir,
  });
  console.log(JSON.stringify({
    generatedAt: result.document.generatedAt, markets: result.markets.length,
    candles: Object.keys(result.candleDocument.candles).length,
    warnings: result.warnings, outputDir,
  }, null, 2));
}

if (process.argv[1] && path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url))) {
  main().catch((error) => { console.error(`[collect-873] ${error.message}`); process.exitCode = 1; });
}

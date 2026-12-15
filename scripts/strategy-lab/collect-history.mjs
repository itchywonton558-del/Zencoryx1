#!/usr/bin/env node
/**
 * Historical settled-market & candlestick collector for Kalshi DEMO API.
 *
 * Uses ONLY public, unauthenticated Kalshi demo REST endpoints:
 *   GET /markets?status=settled&mve_filter=exclude&series_ticker=<S>&limit=200
 *   GET /series/{series_ticker}/markets/{ticker}/candlesticks?start_ts=...&end_ts=...&period_interval=...
 *   GET /events?status=settled&limit=200&with_nested_markets=true (supplemental discovery)
 *
 * Official docs:
 *   https://docs.kalshi.com/getting_started/api_environments
 *   https://docs.kalshi.com/api-reference/market/get-markets
 *   https://docs.kalshi.com/api-reference/market/get-market-candlesticks
 *   https://docs.kalshi.com/api-reference/events/get-events
 *
 * Security: strict demo-host-only guard. Zero API keys, zero signing, zero writes to Kalshi.
 * Runs on GitHub Actions (ubuntu-latest) where *.demo.kalshi.co is reachable.
 *
 * Output: docs/strategy-lab/data/history-dataset.json (compact, auditable, every market
 * carries its official api_url, candle_url, and kalshi_url).
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { classifyTopic, num, round } from '../kalshi/lib.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..', '..');

const args = process.argv.slice(2);
const flag = (name, def = null) => {
  const i = args.indexOf(`--${name}`);
  if (i === -1) return def;
  const v = args[i + 1];
  return v === undefined || v.startsWith('--') ? true : v;
};

const API_BASE = String(flag('base', process.env.KALSHI_API_BASE || 'https://external-api.demo.kalshi.co/trade-api/v2')).replace(/\/+$/, '');
const OUT_FILE = path.resolve(ROOT, String(flag('out', 'docs/strategy-lab/data/history-dataset.json')));
const MAX_MARKETS_PER_TOPIC = Math.max(10, parseInt(flag('max-per-topic', '160'), 10));
const MAX_MARKETS_TOTAL = Math.max(50, parseInt(flag('max-total', '650'), 10));
const MAX_PAGES_PER_SERIES = Math.max(1, parseInt(flag('pages-per-series', '6'), 10));
const EVENT_SWEEP_PAGES = Math.max(0, parseInt(flag('event-pages', '25'), 10));
const MIN_VOLUME = parseFloat(flag('min-volume', '1'));
const MAX_MARKETS_PER_EVENT = Math.max(2, parseInt(flag('max-per-event', '12'), 10));
const UA = 'zencoryx1-strategy-lab-collector/1.0 (public demo REST; github.com/itchywonton558-del/Zencoryx1)';

const ALLOWED_DEMO_HOSTS = new Set(['external-api.demo.kalshi.co', 'demo-api.kalshi.co', '127.0.0.1', 'localhost']);
function assertDemoHost(baseUrl) {
  const u = new URL(baseUrl);
  if (!ALLOWED_DEMO_HOSTS.has(u.hostname)) {
    throw new Error(`Refusing non-demo host: ${u.hostname}. Allowed: ${[...ALLOWED_DEMO_HOSTS].join(', ')}`);
  }
}

/**
 * Curated real Kalshi series tickers observed in data/live/events.json +
 * scripts/kalshi/collect.mjs across the 5 allowed topics only.
 */
const SERIES_BY_TOPIC = {
  gas: [
    'KXAAAGASM', 'KXAAAGASW', 'KXAAAGASD', 'KXAAAGASMINTX', 'KXAAAGASMINCA',
    'KXWTI', 'KXWTIMAX', 'KXWTIMIN', 'KXBRENTD', 'KXWTIVSBRENT',
    'KXDIESELMINY', 'KXDIESELMAXY', 'KXDIESELMON', 'KXWHENWTIHIT',
  ],
  crypto: [
    'KXBTCD', 'KXBTC', 'KXBTC15M', 'KXBTCMAX100', 'KXBTCMAXMON', 'KXBTCMINY', 'KXBTCY',
    'KXETHD', 'KXETH', 'KXETH15M', 'KXETHY', 'KXSOL', 'KXSOL15M', 'KXXRP', 'KXXRP15M',
  ],
  elections: [
    'KXPRESNOMD', 'KXPRESNOMR', 'KXPRESPERSON', 'KXGOVAK', 'KXMAYORLA', 'KXPERUPRES',
    'KXSENATE', 'KXHOUSE', 'KXGOV', 'KXMAYORNYC', 'KXELECTIRAN', 'KXPRES',
  ],
  culture: [
    'KXRT', 'KXOSCARPIC', 'KXOSCARACTO', 'KXOSCARACTR', 'KXNOBELPEACE',
    'KXGTA6UNITS', 'KXGTAONLINE', 'KXGRAMMY', 'KXEMMYCSERIES', 'KXEMMYDSERIES',
    'KXBOXOFFICE', 'KXSPOTIFY', 'KXBILLBOARD',
  ],
  golf: [
    'KXPGATOUR', 'KXPGAPLAYOFF', 'KXPGAFUTURE', 'KXPGAR1LEAD', 'KXGOLFMAJOR',
    'KXLIVCOMPETE', 'KXRYDERCUPCAPTAIN', 'KXPGATIGER', 'KXMASTERS', 'KXLPGA',
  ],
};

const STRICT_ELECTION_RE = /(election|presiden|senate|senator|congress|house of rep|governor|mayor|parliament|prime minister|nominee|primary|midterm|ballot|caucus|referendum|\bvote\b|\bvoters\b|vice pres|speaker of the house)/i;
const STRICT_CULTURE_RE = /(oscar|grammy|emmy|tony award|box office|\bmovie\b|\bfilm\b|\balbum\b|billboard|song of|rotten tomatoes|spotify|netflix|\btv\b|\bgta\b|video game|festival|coachella|eurovision|celebrity|taylor swift|nobel|book|music|award|halftime|stranger things|avengers|disney|marvel)/i;

export function isStrictTopic(topic, m, seriesTicker) {
  if (topic === 'gas' || topic === 'crypto' || topic === 'golf') return true;
  const text = `${m.title || ''} ${m.event_ticker || ''} ${seriesTicker || ''}`;
  if (topic === 'elections') return STRICT_ELECTION_RE.test(text);
  if (topic === 'culture') return STRICT_CULTURE_RE.test(text);
  return false;
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function apiGet(pathname, { tries = 3, timeout = 25000 } = {}) {
  let lastErr = null;
  for (let a = 0; a < tries; a++) {
    try {
      const res = await fetch(API_BASE + pathname, {
        headers: { Accept: 'application/json', 'User-Agent': UA },
        signal: AbortSignal.timeout(timeout),
      });
      if (res.status === 429) {
        const retry = parseInt(res.headers.get('x-retry-after') || res.headers.get('retry-after') || '0', 10);
        await sleep(Math.max(1200 * (a + 1), retry * 1000));
        lastErr = new Error(`HTTP 429 ${pathname}`);
        continue;
      }
      const text = await res.text();
      let json = null;
      try { json = text ? JSON.parse(text) : null; } catch { json = null; }
      if (!res.ok) {
        const err = new Error(`HTTP ${res.status} ${pathname}`);
        err.status = res.status;
        throw err;
      }
      return json;
    } catch (e) {
      lastErr = e;
      if (e.status && e.status >= 400 && e.status < 500 && e.status !== 429) throw e;
      await sleep(500 * (a + 1));
    }
  }
  throw lastErr || new Error(`fetch failed ${pathname}`);
}

function toSec(iso) {
  if (!iso) return null;
  const ms = Date.parse(iso);
  return Number.isFinite(ms) ? Math.floor(ms / 1000) : null;
}

function pNum(v) {
  if (v === null || v === undefined || v === '') return null;
  const x = parseFloat(v);
  return Number.isFinite(x) ? round(x, 4) : null;
}

function compactBar(c) {
  const t = Number(c.end_period_ts);
  if (!Number.isFinite(t) || t <= 0) return null;
  const pr = c.price || {};
  const yb = c.yes_bid || {};
  const ya = c.yes_ask || {};
  const v = num(c.volume_fp);
  const close = pNum(pr.close_dollars);
  const bid = pNum(yb.close_dollars) ?? 0;
  const ask = pNum(ya.close_dollars) ?? 0;
  // Skip completely dead bars with zero volume, no trade, and no two-sided quote
  const twoSided = bid > 0 && ask > 0 && ask < 1;
  if (close === null && v <= 0 && !twoSided) return null;
  const bar = { t, c: close, v: round(v, 2), bid, ask };
  const o = pNum(pr.open_dollars), h = pNum(pr.high_dollars), l = pNum(pr.low_dollars);
  if (o !== null && o !== close) bar.o = o;
  if (h !== null && h !== close) bar.h = h;
  if (l !== null && l !== close) bar.l = l;
  const bo = pNum(yb.open_dollars), bl = pNum(yb.low_dollars), bh = pNum(yb.high_dollars);
  if (bo !== null && bo !== bid) bar.bid_o = bo;
  if (bl !== null && bl !== bid) bar.bid_l = bl;
  if (bh !== null && bh !== bid) bar.bid_h = bh;
  const ao = pNum(ya.open_dollars), al = pNum(ya.low_dollars), ah = pNum(ya.high_dollars);
  if (ao !== null && ao !== ask) bar.ask_o = ao;
  if (al !== null && al !== ask) bar.ask_l = al;
  if (ah !== null && ah !== ask) bar.ask_h = ah;
  return bar;
}

/** Choose period_interval in {1, 60, 1440} respecting Kalshi's 5,000-period cap. */
function chooseInterval(openTs, closeTs, seriesTicker) {
  const span = Math.max(3600, (closeTs || 0) - (openTs || 0));
  if (/15M$/i.test(seriesTicker || '') || span <= 3 * 3600) {
    return { period: 1, startTs: Math.max(openTs || closeTs - 3600, closeTs - 2 * 3600) };
  }
  // Hourly handles up to 4800 hours (~200 days)
  if (span <= 4500 * 3600) {
    const startTs = Math.max(openTs || closeTs - 30 * 86400, closeTs - 45 * 86400);
    return { period: 60, startTs };
  }
  // Daily for very long-dated markets
  const startTs = Math.max(openTs || closeTs - 365 * 86400, closeTs - 365 * 86400);
  return { period: 1440, startTs };
}

async function fetchCandles(seriesTicker, ticker, openTs, closeTs) {
  const endTs = closeTs || Math.floor(Date.now() / 1000);
  const { period, startTs } = chooseInterval(openTs || endTs - 14 * 86400, endTs, seriesTicker);
  const qs = new URLSearchParams({
    start_ts: String(Math.floor(startTs)),
    end_ts: String(Math.floor(endTs + period * 60)),
    period_interval: String(period),
  });
  const pathname = `/series/${encodeURIComponent(seriesTicker)}/markets/${encodeURIComponent(ticker)}/candlesticks?${qs.toString()}`;
  try {
    const res = await apiGet(pathname, { tries: 2, timeout: 20000 });
    const bars = (res.candlesticks || []).map(compactBar).filter(Boolean).sort((a, b) => a.t - b.t);
    return { ok: true, period, bars, candleUrl: API_BASE + pathname };
  } catch (e) {
    return { ok: false, period, bars: [], candleUrl: API_BASE + pathname, error: String(e.message || e).slice(0, 140) };
  }
}

async function main() {
  assertDemoHost(API_BASE);
  const startedAt = new Date().toISOString();
  const warnings = [];
  const seriesStats = [];
  const candidatesByTicker = new Map();

  // 1) Sweep curated series across the 5 topics
  for (const [topic, seriesList] of Object.entries(SERIES_BY_TOPIC)) {
    for (const series of seriesList) {
      let cursor = '';
      let pages = 0;
      let fetched = 0;
      let kept = 0;
      let errMsg = null;
      while (pages < MAX_PAGES_PER_SERIES) {
        const qs = new URLSearchParams({
          status: 'settled',
          mve_filter: 'exclude',
          series_ticker: series,
          limit: '200',
        });
        if (cursor) qs.set('cursor', cursor);
        try {
          const data = await apiGet(`/markets?${qs.toString()}`, { tries: 2 });
          const list = data.markets || [];
          pages++;
          fetched += list.length;
          for (const m of list) {
            const res = String(m.result || '').toLowerCase();
            if (res !== 'yes' && res !== 'no') continue;
            const vol = num(m.volume_fp);
            if (vol < MIN_VOLUME) continue;
            if (!candidatesByTicker.has(m.ticker)) {
              candidatesByTicker.set(m.ticker, { m, topic, series_ticker: series, source: 'series_sweep' });
              kept++;
            }
          }
          cursor = data.cursor || '';
          if (!cursor || list.length < 200) break;
          await sleep(100);
        } catch (e) {
          errMsg = String(e.message || e).slice(0, 120);
          break;
        }
      }
      seriesStats.push({ topic, series, pages, fetched, kept, error: errMsg });
      if (errMsg && !/HTTP 404/.test(errMsg)) warnings.push(`series ${series}: ${errMsg}`);
    }
  }

  // 2) Supplemental sweep of /events?status=settled to catch elections/culture/golf series not in curated list
  let evCursor = '';
  let evPages = 0;
  let evKept = 0;
  for (let p = 0; p < EVENT_SWEEP_PAGES; p++) {
    const qs = new URLSearchParams({ status: 'settled', limit: '200', with_nested_markets: 'true' });
    if (evCursor) qs.set('cursor', evCursor);
    try {
      const data = await apiGet(`/events?${qs.toString()}`, { tries: 2 });
      const evs = data.events || [];
      evPages++;
      for (const ev of evs) {
        const topic = classifyTopic({
          category: ev.category, title: ev.title,
          seriesTicker: ev.series_ticker, eventTicker: ev.event_ticker,
          marketTitles: (ev.markets || []).slice(0, 3).map((x) => x.title || ''),
        });
        if (!topic || topic === 'crypto') continue; // crypto already richly covered by series sweep
        for (const m of ev.markets || []) {
          const res = String(m.result || '').toLowerCase();
          if (res !== 'yes' && res !== 'no') continue;
          if (num(m.volume_fp) < MIN_VOLUME) continue;
          if (!candidatesByTicker.has(m.ticker)) {
            candidatesByTicker.set(m.ticker, {
              m, topic, series_ticker: ev.series_ticker || String(ev.event_ticker || '').split('-')[0],
              source: 'event_sweep', event_title: ev.title || '', category: ev.category || '',
            });
            evKept++;
          }
        }
      }
      evCursor = data.cursor || '';
      if (!evCursor || evs.length < 200) break;
      await sleep(120);
    } catch (e) {
      warnings.push(`event sweep p=${p}: ${String(e.message || e).slice(0, 120)}`);
      break;
    }
  }

  // 3) Select balanced, high-diversity, highest-volume markets per topic (capping per event for diversity!)
  const byTopic = { gas: [], elections: [], culture: [], crypto: [], golf: [] };
  for (const item of candidatesByTicker.values()) {
    if (byTopic[item.topic]) byTopic[item.topic].push(item);
  }

  const selected = [];
  for (const topic of Object.keys(byTopic)) {
    const arr = byTopic[topic];
    // Prefer recent & liquid markets (sort by settlement_ts desc weighted with volume)
    arr.sort((a, b) => {
      const strictDiff = Number(isStrictTopic(topic, b.m, b.series_ticker)) - Number(isStrictTopic(topic, a.m, a.series_ticker));
      if (strictDiff !== 0) return strictDiff;
      const volDiff = num(b.m.volume_fp) - num(a.m.volume_fp);
      return volDiff !== 0 ? volDiff : (toSec(b.m.settlement_ts) || 0) - (toSec(a.m.settlement_ts) || 0);
    });
    // Round-robin across unique events so we maximize independent event clusters,
    // while keeping up to MAX_MARKETS_PER_EVENT strikes per ladder event for H5 testing.
    const evBuckets = new Map();
    for (const item of arr) {
      const ek = item.m.event_ticker;
      const b = evBuckets.get(ek) || [];
      if (b.length < MAX_MARKETS_PER_EVENT) b.push(item);
      evBuckets.set(ek, b);
    }
    const buckets = [...evBuckets.values()].sort((a, b) => (toSec(b[0].m.settlement_ts) || 0) - (toSec(a[0].m.settlement_ts) || 0));
    let added = 0;
    let roundIdx = 0;
    while (added < MAX_MARKETS_PER_TOPIC && selected.length < MAX_MARKETS_TOTAL) {
      let progressed = false;
      for (const b of buckets) {
        if (roundIdx < b.length) {
          selected.push(b[roundIdx]);
          added++;
          progressed = true;
          if (added >= MAX_MARKETS_PER_TOPIC || selected.length >= MAX_MARKETS_TOTAL) break;
        }
      }
      if (!progressed) break;
      roundIdx++;
    }
  }

  // 4) Fetch candlesticks for selected markets (with gentle rate limiting)
  const marketsOut = [];
  let candleOk = 0, candleEmpty = 0, candleFail = 0, totalBars = 0;
  for (let i = 0; i < selected.length; i++) {
    const { m, topic, series_ticker, event_title, category } = selected[i];
    const openTs = toSec(m.open_time || m.created_time);
    const closeTs = toSec(m.close_time || m.expected_expiration_time || m.settlement_ts);
    const settleTs = toSec(m.settlement_ts || m.updated_time || m.close_time);
    const cRes = await fetchCandles(series_ticker, m.ticker, openTs, closeTs);
    if (!cRes.ok) {
      candleFail++;
      if (candleFail <= 15) warnings.push(`candles ${m.ticker}: ${cRes.error}`);
    } else if (cRes.bars.length < 2) {
      candleEmpty++;
    } else {
      candleOk++;
      // Keep last 240 bars to bound JSON size cleanly while preserving resolution dynamics
      const bars = cRes.bars.slice(-240);
      totalBars += bars.length;
      marketsOut.push({
        ticker: m.ticker,
        event_ticker: m.event_ticker,
        series_ticker,
        topic,
        topic_strict: isStrictTopic(topic, m, series_ticker),
        category: category || '',
        title: m.title || event_title || m.ticker,
        strike_type: m.strike_type || null,
        floor_strike: m.floor_strike ?? null,
        cap_strike: m.cap_strike ?? null,
        open_ts: openTs,
        close_ts: closeTs,
        settlement_ts: settleTs,
        settlement_iso: settleTs ? new Date(settleTs * 1000).toISOString() : null,
        result: String(m.result).toLowerCase(),
        settlement_value: m.settlement_value_dollars != null ? num(m.settlement_value_dollars) : (String(m.result).toLowerCase() === 'yes' ? 1 : 0),
        volume: round(num(m.volume_fp), 2),
        open_interest: round(num(m.open_interest_fp), 2),
        period_interval: cRes.period,
        api_url: `${API_BASE}/markets/${encodeURIComponent(m.ticker)}`,
        candle_url: cRes.candleUrl,
        kalshi_url: `https://kalshi.com/events/${encodeURIComponent(m.event_ticker)}`,
        bars,
      });
    }
    if (i % 5 === 4) await sleep(120);
  }

  marketsOut.sort((a, b) => (a.settlement_ts || 0) - (b.settlement_ts || 0));

  const topicCounts = {};
  for (const t of Object.keys(SERIES_BY_TOPIC)) {
    const sub = marketsOut.filter((m) => m.topic === t);
    topicCounts[t] = {
      candidates: byTopic[t].length,
      marketsWithBars: sub.length,
      strictMarkets: sub.filter((m) => m.topic_strict).length,
      uniqueEvents: new Set(sub.map((m) => m.event_ticker)).size,
      yesCount: sub.filter((m) => m.result === 'yes').length,
      noCount: sub.filter((m) => m.result === 'no').length,
    };
  }

  const dataset = {
    version: 1,
    environment: 'demo',
    apiBase: API_BASE,
    authUsed: false,
    collectedAt: new Date().toISOString(),
    startedAt,
    sourceDocs: [
      'https://docs.kalshi.com/getting_started/api_environments',
      'https://docs.kalshi.com/api-reference/market/get-markets',
      'https://docs.kalshi.com/api-reference/market/get-market-candlesticks',
      'https://docs.kalshi.com/api-reference/events/get-events',
    ],
    stats: {
      totalCandidates: candidatesByTicker.size,
      selectedForCandles: selected.length,
      candleOk,
      candleEmpty,
      candleFail,
      marketsStored: marketsOut.length,
      uniqueEventsStored: new Set(marketsOut.map((m) => m.event_ticker)).size,
      totalBars,
      eventSweepPages: evPages,
      eventSweepKept: evKept,
      earliestSettlementIso: marketsOut.length ? marketsOut[0].settlement_iso : null,
      latestSettlementIso: marketsOut.length ? marketsOut[marketsOut.length - 1].settlement_iso : null,
      topicCounts,
    },
    seriesStats: seriesStats.filter((s) => s.kept > 0 || s.error),
    warnings: warnings.slice(0, 40),
    markets: marketsOut,
  };

  fs.mkdirSync(path.dirname(OUT_FILE), { recursive: true });
  fs.writeFileSync(OUT_FILE, JSON.stringify(dataset));
  console.log(JSON.stringify({ ok: true, outFile: path.relative(ROOT, OUT_FILE), stats: dataset.stats, warnings: dataset.warnings.length }, null, 2));
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch((e) => { console.error('[collect-history] FAILED:', e && e.stack || e); process.exit(1); });
}

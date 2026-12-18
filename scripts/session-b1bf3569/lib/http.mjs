// Session b1bf3569 — unauthenticated, read-only GET client for the public Kalshi DEMO API.
// No credential is read here. Every URL is checked against the DEMO allowlist first.
import { DEMO_BASE, assertDemoUrl, redact } from './core.mjs';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export function createPublicClient(opts = {}) {
  const fetchImpl = opts.fetchImpl || globalThis.fetch;
  const base = opts.base || DEMO_BASE;
  const minGapMs = opts.minGapMs ?? 260; // ≈ 4 requests/second, well under any documented budget
  const maxRetries = opts.maxRetries ?? 4;
  const timeoutMs = opts.timeoutMs ?? 30000;
  const stats = { requests: 0, ok: 0, retries: 0, http429: 0, http5xx: 0, errors: 0, bytes: 0, started_at: new Date().toISOString() };
  let last = 0;

  async function get(pathname, params = {}) {
    const u = new URL(base + pathname);
    for (const [k, v] of Object.entries(params)) {
      if (v === undefined || v === null || v === '') continue;
      u.searchParams.set(k, String(v));
    }
    assertDemoUrl(u);
    let attempt = 0;
    // eslint-disable-next-line no-constant-condition
    while (true) {
      const wait = last + minGapMs - Date.now();
      if (wait > 0) await sleep(wait);
      last = Date.now();
      stats.requests += 1;
      let res; let text;
      try {
        res = await fetchImpl(u, {
          method: 'GET',
          headers: { accept: 'application/json', 'user-agent': 'zencoryx1-session-b1bf3569 (public read-only)' },
          signal: AbortSignal.timeout(timeoutMs),
        });
        text = await res.text();
      } catch (err) {
        stats.errors += 1;
        if (attempt >= maxRetries) throw new Error(`GET ${u.pathname} failed: ${redact(err?.message || err)}`);
        attempt += 1; stats.retries += 1;
        await sleep(500 * 2 ** attempt);
        continue;
      }
      stats.bytes += text.length;
      if (res.status === 429 || res.status >= 500) {
        if (res.status === 429) stats.http429 += 1; else stats.http5xx += 1;
        if (attempt >= maxRetries) throw new Error(`GET ${u.pathname} → HTTP ${res.status} after ${attempt} retries`);
        attempt += 1; stats.retries += 1;
        await sleep(700 * 2 ** attempt); // exponential backoff; 429 carries no Retry-After (rate-limits doc)
        continue;
      }
      if (!res.ok) {
        const e = new Error(`GET ${u.pathname} → HTTP ${res.status}: ${redact(text).slice(0, 200)}`);
        e.status = res.status;
        throw e;
      }
      stats.ok += 1;
      try { return JSON.parse(text); } catch { throw new Error(`GET ${u.pathname} → non-JSON body`); }
    }
  }
  return { get, stats, base };
}

// ---------------------------------------------------------------------------
// Endpoint wrappers (paths and parameters per the pinned perps OpenAPI spec)
// ---------------------------------------------------------------------------
const chunk = (arr, n) => { const out = []; for (let i = 0; i < arr.length; i += n) out.push(arr.slice(i, i + n)); return out; };

export async function listMarkets(c, status) {
  const d = await c.get('/margin/markets', status ? { status } : {});
  return d.markets || [];
}

/** Candles; splits the range so no request exceeds 5,000 periods (API limit). */
export async function candles(c, ticker, startTs, endTs, interval = 60) {
  const maxSpan = 4900 * interval * 60;
  const out = [];
  for (let s = startTs; s < endTs; s += maxSpan) {
    const e = Math.min(endTs, s + maxSpan);
    const d = await c.get(`/margin/markets/${encodeURIComponent(ticker)}/candlesticks`, { start_ts: s, end_ts: e, period_interval: interval });
    for (const x of d.candlesticks || []) out.push(x);
  }
  const seen = new Set();
  return out.filter((x) => (seen.has(x.end_period_ts) ? false : seen.add(x.end_period_ts))).sort((a, b) => a.end_period_ts - b.end_period_ts);
}

export async function fundingHistory(c, { ticker, startTs, endTs } = {}) {
  const d = await c.get('/margin/funding_rates/historical', { ticker, start_ts: startTs, end_ts: endTs });
  return d.funding_rates || [];
}

export async function fundingEstimate(c, ticker) {
  return c.get('/margin/funding_rates/estimate', { ticker });
}

export async function orderbooks(c, tickers) {
  const out = {};
  for (const part of chunk(tickers, 50)) {
    const d = await c.get('/margin/markets/orderbooks', { tickers: part.join(',') });
    for (const ob of d.orderbooks || []) out[ob.ticker] = ob.orderbook;
  }
  return out;
}

export async function exchangeStatus(c) { return c.get('/margin/exchange/status'); }
export async function riskParameters(c) { return c.get('/margin/risk_parameters'); }
export async function corporateActions(c) { const d = await c.get('/margin/corporate_actions'); return d.corporate_actions || []; }
export async function schedules(c, tickers) {
  const out = {};
  for (const part of chunk(tickers, 50)) {
    const d = await c.get('/margin/markets/schedules', { tickers: part.join(',') });
    Object.assign(out, d.schedules || d);
  }
  return out;
}

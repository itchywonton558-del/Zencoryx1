// Session b1bf3569 — test preload: replaces fetch and the clock so one full bot cycle can run
// offline against the committed research dataset and pinned public API samples.
// Usage: node --import ./tests/fixtures/session-b1bf3569-mock-net.mjs scripts/session-b1bf3569/bot.mjs
//   B1BF_FAKE_NOW=<unix seconds>  fixed clock      B1BF_LIVE_DIR=<dir relative to repo root>
import { readFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';

const root = new URL('../../', import.meta.url);
const read = (p) => JSON.parse(readFileSync(new URL(p, root), 'utf8'));
const ds = JSON.parse(gunzipSync(readFileSync(new URL('data/session-b1bf3569/research/dataset.json.gz', root))).toString('utf8'));
const marketsFile = read('data/session-b1bf3569/probe/api-margin-markets-active.json');
const fakeNow = Number(process.env.B1BF_FAKE_NOW || 0) * 1000;
if (fakeNow) { const RealDate = Date; globalThis.Date = class extends RealDate { constructor(...a) { if (a.length) super(...a); else super(fakeNow); } static now() { return fakeNow; } }; }
const nowSec = () => Math.floor(Date.now() / 1000);
const s4 = (x) => (x === null || x === undefined ? null : Number(x).toFixed(4));
const calls = { n: 0, signed: 0, hosts: new Set() };
globalThis.__b1bfMockCalls = calls;

globalThis.fetch = async (url, init = {}) => {
  const u = new URL(String(url)); calls.n += 1; calls.hosts.add(u.host);
  if (init.headers && Object.keys(init.headers).some((k) => /^kalshi-access/i.test(k))) calls.signed += 1;
  if (u.host !== 'external-api.demo.kalshi.co') throw new Error(`mock: unexpected host ${u.host}`);
  if ((init.method || 'GET') !== 'GET') throw new Error(`mock: unexpected method ${init.method}`);
  const p = u.pathname.replace('/trade-api/v2', ''); const q = u.searchParams;
  const ok = (obj) => ({ ok: true, status: 200, text: async () => JSON.stringify(obj) });
  if (p === '/margin/exchange/status') return ok({ exchange_active: true, trading_active: true });
  if (p === '/margin/markets') {
    // quotes as of the fake clock: last bar at or before now; reference price = that mid
    const t = nowSec();
    return ok({ markets: marketsFile.markets.map((m) => {
      const bars = ds.bars[m.ticker]; if (!bars) return m;
      let b = null; for (let i = bars.length - 1; i >= 0; i -= 1) if (bars[i][0] <= t && bars[i][3] > 0 && bars[i][4] > bars[i][3]) { b = bars[i]; break; }
      if (!b) return m;
      const mid = (b[3] + b[4]) / 2;
      return { ...m, bid: s4(b[3]), ask: s4(b[4]), price: s4(b[5] ?? mid), reference_price: { price: s4(mid), ts_ms: t * 1000 }, schedule: null, halt_sources: [] };
    }) });
  }
  let m = p.match(/^\/margin\/markets\/([^/]+)\/candlesticks$/);
  if (m) {
    const a = Number(q.get('start_ts')); const e = Math.min(Number(q.get('end_ts')), nowSec());
    return ok({ ticker: m[1], candlesticks: (ds.bars[m[1]] || []).filter((b) => b[0] >= a && b[0] <= e).map((b) => ({ end_period_ts: b[0], bid: { open: s4(b[1]), close: s4(b[3]) }, ask: { open: s4(b[2]), close: s4(b[4]) }, price: { close: s4(b[5]) }, volume_notional_value_dollars: String(b[6]) })) });
  }
  if (p === '/margin/funding_rates/historical') {
    const a = Number(q.get('start_ts') || 0); const e = Math.min(Number(q.get('end_ts') || 9e9), nowSec()); const out = [];
    for (const [t, rows] of Object.entries(ds.funding)) for (const r of rows) if (r[0] >= a && r[0] <= e) out.push({ market_ticker: t, funding_time: new Date(r[0] * 1000).toISOString(), funding_rate: r[1], mark_price: s4(r[2]) });
    return ok({ funding_rates: out });
  }
  if (p === '/margin/markets/orderbooks') {
    const t = nowSec();
    return ok({ orderbooks: q.get('tickers').split(',').map((ticker) => {
      const bars = ds.bars[ticker] || []; let b = null;
      for (let i = bars.length - 1; i >= 0; i -= 1) if (bars[i][0] <= t && bars[i][3] > 0 && bars[i][4] > bars[i][3]) { b = bars[i]; break; }
      if (!b) return { ticker, orderbook: { asks: [], bids: [] } };
      // deep book, best level LAST like the real API
      return { ticker, orderbook: { asks: [[s4(b[4] * 1.002), '5000.00'], [s4(b[4]), '5000.00']], bids: [[s4(b[3] * 0.998), '5000.00'], [s4(b[3]), '5000.00']] } };
    }) });
  }
  if (p === '/margin/corporate_actions') return ok(read('data/session-b1bf3569/probe/api-margin-corporate-actions.json'));
  if (p === '/margin/markets/schedules') return ok(read('data/session-b1bf3569/probe/api-margin-schedules.json'));
  return { ok: false, status: 404, text: async () => '{}' };
};
process.on('exit', () => { if (process.env.B1BF_MOCK_REPORT) process.stderr.write(`MOCK_CALLS ${JSON.stringify({ n: calls.n, signed: calls.signed, hosts: Array.from(calls.hosts) })}\n`); });

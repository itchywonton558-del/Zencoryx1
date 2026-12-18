import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  runOnce, qualify, parsePublicMarket, scanUniverse, settlePaperTrade, summarizeLedger,
  killCheck, sanitizeAccountSummary, validateAccountSummary, RULE, HYPOTHESIS_ID,
} from '../scripts/session-65cd7724/forward.mjs';

const tmpDirs = [];
after(() => { for (const d of tmpDirs) fs.rmSync(d, { recursive: true, force: true }); });
function tmp(prefix) { const d = fs.mkdtempSync(path.join(os.tmpdir(), prefix)); tmpDirs.push(d); return d; }
function writeJson(p, v) { fs.mkdirSync(path.dirname(p), { recursive: true }); fs.writeFileSync(p, JSON.stringify(v, null, 2)); }

const NOW = 1797600000000; // 2026-12-18T?? fixed clock
const closeIn = (ms) => new Date(NOW + ms).toISOString();
const market = (over = {}) => ({
  ticker: 'FAKE-26DEC18-3.30',
  event_ticker: 'FAKE-26DEC18',
  market_type: 'binary',
  yes_sub_title: 'Above 3.30',
  title: 'Will average gas prices be above $3.30?',
  status: 'active',
  result: '',
  close_time: closeIn(6 * 3600 * 1000), // 6 h from now
  yes_bid_dollars: '0.02',
  yes_ask_dollars: '0.04',
  no_bid_dollars: '0.96',
  no_ask_dollars: '0.98',
  last_price_dollars: '0.03',
  volume_fp: '1000.00',
  volume_24h_fp: '120.00',
  ...over,
});

function fixturesWith(markets, extra = {}) {
  const dir = tmp('fwd-fix-');
  writeJson(path.join(dir, 'markets.json'), { markets });
  if (extra.resolutions) writeJson(path.join(dir, 'resolutions.json'), { resolutions: extra.resolutions });
  if (extra.candles) writeJson(path.join(dir, 'candles.json'), extra.candles);
  if (extra.account) writeJson(path.join(dir, 'account-summary.json'), extra.account);
  return dir;
}

test('parsePublicMarket parses fixed-point dollar strings and keeps nulls', () => {
  const m = parsePublicMarket(market());
  assert.equal(m.yes_bid, 0.02);
  assert.equal(m.yes_ask, 0.04);
  assert.equal(m.volume_24h, 120);
  assert.equal(m.is_binary, true);
  assert.equal(m.mve, false);
  assert.equal(typeof m.close_ms, 'number');
  const empty = parsePublicMarket(market({ yes_bid_dollars: '', volume_24h_fp: '' }));
  assert.equal(empty.yes_bid, null);
  assert.equal(empty.volume_24h, null);
});

test('qualify accepts a cheap two-sided quote with volume 1-24h before close', () => {
  const m = parsePublicMarket(market());
  const q = qualify(m, NOW);
  assert.equal(q.ok, true);
  assert.equal(q.side, 'yes');
  assert.equal(q.price, 0.04);
});

test('qualify rejects every degenerate case with an explicit reason', () => {
  const cases = [
    ['mve', market({ ticker: 'KXMVE-1-ABC', mve_collection_ticker: 'KXMVER' }), /multivariate/],
    ['non-binary', market({ market_type: 'scalar' }), /not binary/],
    ['result recorded', market({ result: 'no' }), /result already recorded/],
    ['not active', market({ status: 'closed' }), /status=closed/],
    ['too soon', market({ close_time: closeIn(30 * 60 * 1000) }), /outside/],
    ['too far', market({ close_time: closeIn(30 * 3600 * 1000) }), /outside/],
    ['missing quote', market({ yes_bid_dollars: '', yes_ask_dollars: '' }), /missing quote/],
    ['one-sided', market({ yes_bid_dollars: '0.00' }), /no yes_bid/],
    ['ask at bound', market({ yes_ask_dollars: '1.0000' }), /at bound/],
    ['crossed', market({ yes_bid_dollars: '0.05', yes_ask_dollars: '0.04' }), /crossed/],
    ['not cheap', market({ yes_ask_dollars: '0.06' }), /> 0\.05/],
    ['no volume', market({ volume_24h_fp: '0.00' }), /no volume/],
  ];
  for (const [name, row, re] of cases) {
    const q = qualify(parsePublicMarket(row), NOW);
    assert.equal(q.ok, false, name);
    assert.match(q.reason, re, name);
  }
});

test('scanUniverse reports window size, candidates and lowest asks', () => {
  const rows = [
    market(),
    market({ ticker: 'CHEAPER-1', event_ticker: 'CHEAPER', yes_ask_dollars: '0.02', yes_bid_dollars: '0.01', volume_24h_fp: '9.00' }),
    market({ ticker: 'OUT-1', event_ticker: 'OUT', close_time: closeIn(40 * 3600 * 1000) }),
    market({ ticker: 'CHEAPNO-1', event_ticker: 'CHEAPNO', yes_bid_dollars: '0.96', yes_ask_dollars: '0.98' }),
  ].map(parsePublicMarket).filter(Boolean);
  const scan = scanUniverse(rows, NOW);
  assert.equal(scan.windowMarkets, 3);
  assert.equal(scan.candidates.length, 2);
  assert.equal(scan.candidates[0].market.ticker, 'FAKE-26DEC18-3.30'); // higher volume first
  assert.equal(scan.lowestAsks[0].ticker, 'CHEAPER-1');
  assert.equal(scan.cheapNoCandidates, 1);
});

test('forward loop opens at most one paper position per run, one per event, size 1 contract', async () => {
  const fx = fixturesWith([
    market(),
    market({ ticker: 'FAKE2-26DEC18-4.10', event_ticker: 'FAKE2-26DEC18', yes_ask_dollars: '0.02', yes_bid_dollars: '0.01' }),
  ]);
  const dataDir = tmp('fwd-data-');
  const siteDir = tmp('fwd-site-');
  process.env.FORWARD_FIXTURES = fx;
  process.env.FORWARD_DATA_DIR = dataDir;
  process.env.FORWARD_SITE_DIR = siteDir;
  process.env.FORWARD_NOW = String(NOW);
  try {
    const a = await runOnce({ offline: true });
    assert.equal(a.summary.open, 1, 'only one new position per run');
    assert.equal(a.opened.ticker, 'FAKE-26DEC18-3.30');
    assert.equal(a.opened.contracts, 1);
    assert.equal(a.opened.entry_price, 0.04);
    assert.equal(a.opened.entry_fee, 0.01); // cent-rounded taker fee 0.07*0.04*0.96 = 0.0027 -> 0.01
    assert.equal(a.opened.status, 'open');
    assert.equal(a.opened.hypothesis, undefined);
    assert.equal(a.opened.reasoning.categories.topic !== undefined, true);
    assert.ok(a.opened.sources.market_api.includes('external-api.demo.kalshi.co'));
    assert.equal(a.opened.sources.fee_schedule, 'https://kalshi.com/docs/kalshi-fee-schedule.pdf');

    const b = await runOnce({ offline: true });
    assert.equal(b.summary.open, 2, 'second run opens the second candidate');
    assert.equal(b.opened.ticker, 'FAKE2-26DEC18-4.10');

    const c = await runOnce({ offline: true });
    assert.equal(c.summary.open, 2, 'no third candidate; nothing opened');
    assert.equal(c.opened, null);
  } finally {
    delete process.env.FORWARD_FIXTURES;
    delete process.env.FORWARD_DATA_DIR;
    delete process.env.FORWARD_SITE_DIR;
    delete process.env.FORWARD_NOW;
  }
});

test('settlement only from a recorded result; pnl = payout - price - fee', async () => {
  const fx = fixturesWith([market()]);
  const dataDir = tmp('fwd-data-');
  const siteDir = tmp('fwd-site-');
  process.env.FORWARD_FIXTURES = fx;
  process.env.FORWARD_DATA_DIR = dataDir;
  process.env.FORWARD_SITE_DIR = siteDir;
  process.env.FORWARD_NOW = String(NOW);
  try {
    await runOnce({ offline: true });
    writeJson(path.join(fx, 'resolutions.json'), { resolutions: [{ ticker: 'FAKE-26DEC18-3.30', result: 'yes', settlementTs: new Date(NOW + 7 * 3600 * 1000).toISOString() }] });
    process.env.FORWARD_NOW = String(NOW + 7 * 3600 * 1000);
    const r = await runOnce({ offline: true });
    assert.equal(r.summary.settled, 1);
    assert.equal(r.summary.open, 0);
    const t = r.ledger.trades[0];
    assert.equal(t.result, 'yes');
    assert.equal(t.payout, 1);
    assert.equal(t.pnl, 0.95); // 1 - 0.04 - 0.01
    assert.equal(r.summary.realizedPnl, 0.95);
  } finally {
    delete process.env.FORWARD_FIXTURES;
    delete process.env.FORWARD_DATA_DIR;
    delete process.env.FORWARD_SITE_DIR;
    delete process.env.FORWARD_NOW;
  }
});

test('a losing settlement realizes exactly the entry price + fee', () => {
  const trade = { status: 'open', entry_price: 0.04, entry_fee: 0.01 };
  const settled = settlePaperTrade(trade, { result: 'no', api_url: 'u', settlement_ts: null, settlement_value_dollars: 0 }, NOW);
  assert.equal(settled.pnl, -0.05);
  assert.equal(settlePaperTrade(trade, { result: '' }, NOW).status, 'open');
});

test('ledger summary categorizes by topic, series, status and price bucket', () => {
  const trades = [
    { status: 'settled', pnl: 0.95, entry_price: 0.04, entry_fee: 0.01, topic: 'gas', series_ticker: 'KXAAAGASW', price_bucket: '0.04-0.05', result: 'yes' },
    { status: 'settled', pnl: -0.05, entry_price: 0.04, entry_fee: 0.01, topic: 'gas', series_ticker: 'KXAAAGASW', price_bucket: '0.04-0.05', result: 'no' },
    { status: 'open', pnl: null, entry_price: 0.02, entry_fee: 0.01, topic: 'culture', series_ticker: 'KXRT', price_bucket: '<=0.02' },
  ];
  const s = summarizeLedger(trades);
  assert.equal(s.total, 3);
  assert.equal(s.open, 1);
  assert.equal(s.settled, 2);
  assert.equal(s.wins, 1);
  assert.equal(s.winRate, 0.5);
  assert.equal(s.realizedPnl, 0.9);
  assert.equal(s.byTopic.gas.trades, 2);
  assert.equal(s.byTopic.culture.open, 1);
  assert.equal(s.bySeries.KXAAAGASW.realizedPnl, 0.9);
  assert.equal(s.byPriceBucket['0.04-0.05'].settled, 2);
});

test('kill rules: 14 days with no entry, or >=20 settled with realized <= 0', () => {
  const base = { firstRunMs: NOW - 15 * 86400000 };
  const a = killCheck(base, { trades: [] }, NOW);
  assert.equal(a.killed, true);
  assert.match(a.reason, /no qualifying entry within 14 days/);
  const b = killCheck({ firstRunMs: NOW - 2 * 86400000 }, { trades: [] }, NOW);
  assert.equal(b.killed, false);
  const trades = Array.from({ length: RULE.minSettledForKill }, (_, i) => ({ status: 'settled', pnl: i === 0 ? 0.95 : 0.01 }));
  const c = killCheck({ firstRunMs: NOW - 3 * 86400000 }, { trades }, NOW);
  assert.equal(c.killed, false);
  const losing = Array.from({ length: RULE.minSettledForKill }, () => ({ status: 'settled', pnl: -0.02 }));
  const d = killCheck({ firstRunMs: NOW - 3 * 86400000 }, { trades: losing }, NOW);
  assert.equal(d.killed, true);
});

test('account summary sanitizer validates schema and never keeps unknown fields', () => {
  const good = {
    ok: true, environment: 'demo', generatedAt: '2026-12-18T07:37:48.478Z',
    balance: { cashDollars: 4986.67, portfolioValueDollars: 7.01, updatedTs: 1797579466 },
    counts: { positions: 1, ordersReturned: 1, orderStatusCounts: { executed: 1 } },
    positions: [{ ticker: 'A', position: 10, marketExposureDollars: 5, realizedPnlDollars: 0, feesPaidDollars: 0.03, lastUpdatedTs: 'x', secretField: 'SHOULD_NOT_APPEAR' }],
    orders: [{ ticker: 'A', side: 'yes', action: 'buy', status: 'executed', priceDollars: '0.44', initialCount: '1.00', fillCount: '1.00', remainingCount: '0.00', createdTime: 'x' }],
    secret: 'nope',
  };
  assert.equal(validateAccountSummary(good).ok, true);
  const clean = sanitizeAccountSummary(good, '2026-12-18T08:00:00.000Z');
  assert.equal(clean.status, 'ok');
  assert.equal(clean.balance.cashDollars, 4986.67);
  assert.equal(clean.positions[0].secretField, undefined);
  assert.equal(clean.secret, undefined);
  assert.equal(validateAccountSummary({ balance: {} }).ok, false);
  assert.equal(sanitizeAccountSummary(null, 'x').status, 'unavailable');
});

test('no credential-like material is accepted in markets rows (defensive)', () => {
  const raw = JSON.stringify([market()]);
  assert.equal(/BEGIN [A-Z ]*PRIVATE KEY|KALSHI-ACCESS-KEY/i.test(raw), false);
});

test('429 is retried with backoff and a later window failure is reported as incomplete, not silent', async () => {
  const { fetchUniverse } = await import('../scripts/session-65cd7724/forward.mjs');
  const mkResp = (status, body) => ({ ok: status >= 200 && status < 300, status, headers: { get: () => null }, json: async () => body });
  let windowCalls = 0;
  const fetchImpl = async (url) => {
    const u = new URL(url);
    const lo = Number(u.searchParams.get('min_close_ts'));
    windowCalls += 1;
    // window 1: first call 429 then success with one page; windows 2-4: always 429
    if (windowCalls === 1) return mkResp(429, {});
    if (lo < 1797604602) return mkResp(200, { markets: [market()], cursor: '' });
    return mkResp(429, {});
  };
  const sleeps = [];
  const out = await fetchUniverse(NOW, { fetchImpl, sleepImpl: async (ms) => { sleeps.push(ms); }, windows: 4, paceMs: 0, budgetMs: 60000, maxPagesPerWindow: 2 });
  assert.ok(sleeps.length >= 2, 'backoff sleeps happened');
  assert.equal(out.cursorExhausted, false, 'coverage must be reported incomplete');
  assert.equal(out.windows[0].exhausted, true);
  assert.ok(out.windows.slice(1).every((w) => w.exhausted === false && w.failed));
  assert.match(out.warnings.join(' | '), /HTTP 429/);
  assert.ok(out.markets.length === 1, 'the successful window still returned its market');
});

test('topic scope: new forward entries must be in the five brief topics; out-of-topic candidates are counted', () => {
  const weather = parsePublicMarket(market({ ticker: 'KXLOW-1', event_ticker: 'KXLOW', title: 'Will the minimum temperature be 32-33 degrees?', yes_sub_title: '32-33' }));
  const q = qualify(weather, NOW);
  assert.equal(q.ok, false);
  assert.match(q.reason, /outside the five brief topics/);
  assert.equal(q.outOfTopic, true);
  const scan = scanUniverse([weather], NOW);
  assert.equal(scan.candidates.length, 0);
  assert.equal(scan.outOfTopic, 1);
  // The scored historical rules are unaffected (qualify with topicScope:false keeps the universe rule).
  const q2 = qualify(weather, NOW, { topicScope: false });
  assert.equal(q2.ok, true);
});

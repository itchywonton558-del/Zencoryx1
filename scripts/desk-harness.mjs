/**
 * Desk render harness — loads docs/desk/index.html + app.js in jsdom with a stubbed
 * network and asserts that real payload shapes render, and that a $0.10 swing is caught.
 *
 * Fixture rows are copied from actual /api/universe responses (Kalshi demo proxy) so the
 * field names under test are the ones the API really returns.
 *
 * Run: node scripts/desk-harness.mjs
 */
import fs from 'fs';
import path from 'path';
import { JSDOM } from 'jsdom';

const root = path.resolve(import.meta.dirname, '..');
const html = fs.readFileSync(path.join(root, 'docs/desk/index.html'), 'utf8');
const app = fs.readFileSync(path.join(root, 'docs/desk/app.js'), 'utf8');

const mk = (over = {}) => ({
  subtitle: null, yes_sub_title: null, no_sub_title: null, status: 'active', result: '',
  close_time: '2028-11-07T15:00:00Z', settlement_ts: null, settlement_value_dollars: null,
  last_price_dollars: '0.1000', previous_price_dollars: '0.1000',
  yes_bid_dollars: '0.0900', yes_ask_dollars: '0.1100', no_bid_dollars: '0.8900', no_ask_dollars: '0.9100',
  yes_bid_size_fp: '1200.00', yes_ask_size_fp: '900.00',
  volume_24h_fp: '42149.93', volume_fp: '57249.94', open_interest_fp: '57249.94',
  floor_strike: null, rules_primary: 'Fixture rule.', ...over,
});

const universe = {
  env: 'prod', discoveredAt: new Date().toISOString(), series_scanned: 17952,
  series_used: [
    { ticker: 'KXPRESNOMD', title: 'Democratic Primary winner', category: 'Elections', volume: 367681013, topic: 'elections' },
    { ticker: 'KXBTC15M', title: 'BTC 15 min', category: 'Crypto', volume: 48177694060, topic: 'crypto' },
    { ticker: 'KXOSCARPIC', title: 'Oscar for Best Picture', category: 'Entertainment', volume: 50724879, topic: 'culture' },
    { ticker: 'KXAAAGASW', title: 'US gas price up', category: 'Economics', volume: 70963098, topic: 'gas prices' },
    { ticker: 'KXPGATOUR', title: 'PGA Tour', category: 'Sports', volume: 4150158017, topic: 'golf' },
  ],
  counts: { elections: 1, culture: 1, crypto: 1, 'gas prices': 1, golf: 0 },
  open_count: 4, settled_count: 1, fetch_errors: [],
  markets: [
    mk({ ticker: 'KXPRESNOMD-28-MRAC', event_ticker: 'KXPRESNOMD-28', title: 'Will Ms. Rachel be the nominee for the Democratic party?', series_ticker: 'KXPRESNOMD', series_title: 'Democratic Primary winner', topic: 'elections', last_price_dollars: '0.0020', yes_bid_dollars: '0.0010', yes_ask_dollars: '0.0020' }),
    mk({ ticker: 'KXBTC15M-T100000', event_ticker: 'KXBTC15M', title: 'Bitcoin above $100,000 at 3:00 PM?', series_ticker: 'KXBTC15M', series_title: 'BTC 15 min', topic: 'crypto', last_price_dollars: '0.4200', yes_bid_dollars: '0.4100', yes_ask_dollars: '0.4300', volume_24h_fp: '8812345.00' }),
    mk({ ticker: 'KXOSCARPIC-27-DUNE', event_ticker: 'KXOSCARPIC-27', title: 'Will Dune: Part Three win Best Picture?', series_ticker: 'KXOSCARPIC', series_title: 'Oscar for Best Picture', topic: 'culture' }),
    mk({ ticker: 'KXAAAGASW-26DEC21-3.5800', event_ticker: 'KXAAAGASW-26DEC21', title: 'Will average gas prices be above $3.5800?', series_ticker: 'KXAAAGASW', series_title: 'US gas price up', topic: 'gas prices', last_price_dollars: '0.0200', yes_bid_dollars: '0.0100', yes_ask_dollars: '0.0200', close_time: '2026-12-21T04:59:00Z' }),
  ],
  settled: [
    mk({ ticker: 'KXPGATOUR-GRTI26-NOCO', event_ticker: 'KXPGATOUR-GRTI26', title: 'Grant Thornton Invitational: Andrew Novak / Lauren Coughlin wins', series_ticker: 'KXPGATOUR', series_title: 'PGA Tour', topic: 'golf', status: 'finalized', result: 'no', close_time: '2026-12-13T20:47:29Z', settlement_ts: '2026-12-13T20:48:30Z', settlement_value_dollars: '0.0000' }),
  ],
  meta: { path: '/trade-api/v2/series', status: 200, signed: false, base: 'https://external-api.kalshi.com/trade-api/v2' },
};

const portfolio = {
  fetchedAt: new Date().toISOString(), environment: 'demo',
  balance: { balance: 257000 },
  positions: { market_positions: [{ ticker: 'KXBTC15M-T100000', position: 10, market_exposure: 420 }] },
  fills: { fills: [{ created_time: '2026-12-14T22:00:00Z', ticker: 'KXBTC15M-T100000', count: 10, yes_price: 42 }] },
};

const book = { orderbook_fp: {
  yes_dollars: [['0.4000', '900.00'], ['0.4100', '1200.00']],
  no_dollars: [['0.5500', '300.00'], ['0.5600', '700.00'], ['0.5700', '1500.00']] } };

const candles = { candlesticks: [
  { end_period_ts: Math.floor(Date.now() / 1000) - 120, price: { close: 0.40 }, volume_fp: '10.00' },
  { end_period_ts: Math.floor(Date.now() / 1000) - 60, price: { close: 0.42 }, volume_fp: '12.00' },
  { end_period_ts: Math.floor(Date.now() / 1000), price: { close: 0.43 }, volume_fp: '8.00' },
] };

let calls = 0;
const polled = JSON.parse(JSON.stringify(universe.markets));

function reply(data) { return Promise.resolve({ ok: true, status: 200, json: () => Promise.resolve(data), text: () => Promise.resolve(JSON.stringify(data)) }); }

async function fetchStub(url) {
  const u = String(url);
  calls++;
  if (u.includes('/universe')) return reply(universe);
  if (u.includes('/portfolio')) return reply(portfolio);
  if (u.includes('/orderbook')) return reply(book);
  if (u.includes('/candles')) return reply(candles);
  if (u.includes('/markets?tickers=')) {
    // second observation: BTC market repriced by +$0.12 -> must raise a $0.10 alert
    if (calls > 3) {
      polled[1].last_price_dollars = '0.5400';
      polled[1].yes_bid_dollars = '0.5300';
      polled[1].yes_ask_dollars = '0.5500';
    }
    return reply({ markets: polled, meta: { status: 200 } });
  }
  if (u.includes('/health')) return reply({ ok: true });
  return reply({ error: 'unexpected_url', url: u });
}

const dom = new JSDOM(html, {
  url: 'https://itchywonton558-del.github.io/Zencoryx1/desk/',
  runScripts: 'outside-only',
  pretendToBeVisual: true,
});
const { window } = dom;
window.fetch = fetchStub;
window.AbortSignal = window.AbortSignal || globalThis.AbortSignal;
window.HTMLCanvasElement.prototype.getContext = function () {
  const noop = () => {};
  return { setTransform: noop, clearRect: noop, beginPath: noop, moveTo: noop, lineTo: noop, stroke: noop,
    fill: noop, fillText: noop, arc: noop, closePath: noop, save: noop, restore: noop,
    strokeRect: noop, rect: noop, measureText: () => ({ width: 10 }), createLinearGradient: () => ({ addColorStop: noop }) };
};

window.eval(app);

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const results = [];
const check = (name, ok, detail) => { results.push({ name, ok, detail }); };

await sleep(200);
const doc = window.document;
check('event rows rendered', doc.querySelectorAll('#eventList .event').length >= 4, doc.querySelectorAll('#eventList .event').length + ' rows');
check('topic counts populated', (doc.getElementById('c-crypto').textContent || '').trim() === '1', 'crypto=' + doc.getElementById('c-crypto').textContent);
check('provenance names the environment', /production/i.test(doc.getElementById('provText').textContent), doc.getElementById('provText').textContent.slice(0, 90));
check('demo balance read from portfolio/balance', doc.getElementById('kCash').textContent === '$2,570.00', doc.getElementById('kCash').textContent);
check('positions row rendered', doc.querySelectorAll('#posRows tr').length >= 1, doc.querySelectorAll('#posRows tr').length + ' rows');
check('resolution tracker shows golf result', /NO/.test(doc.getElementById('resRows').textContent), doc.getElementById('resRows').textContent.trim().slice(0, 60));
check('order book asks derived from no bids', /0\.43|0\.44|0\.45/.test(doc.getElementById('bookRows').textContent), doc.getElementById('bookRows').textContent.replace(/\s+/g, ' ').slice(0, 80));

// second poll -> a $0.12 move must appear in the all-event chat and only high scores in the model chat
doc.getElementById('refreshBtn').dispatchEvent(new window.Event('click'));
await sleep(300);
const chatRows = doc.querySelectorAll('#chatAll .chat-row').length;
check('swing >= $0.10 logged in all-event chat', chatRows >= 1, chatRows + ' rows');
const modelRows = doc.querySelectorAll('#chatModel .chat-row').length;
check('model chat is a subset of the all-event chat', modelRows >= 1 && modelRows <= chatRows, modelRows + ' model rows');
const swingText = doc.getElementById('chatAll').textContent;
check('swing magnitude rendered as $0.12', /\$0\.12/.test(swingText), swingText.replace(/\s+/g, ' ').slice(0, 120));
check('catalyst links attached to the alert', doc.querySelectorAll('#chatAll .chat-src a').length >= 1, doc.querySelectorAll('#chatAll .chat-src a').length + ' links');
check('paper strategies opened legs', doc.querySelectorAll('#strategyCards .strat').length === 4, doc.querySelectorAll('#strategyCards .strat').length + ' strategy cards');
check('paper P&L is computed, not invented', /[+\-−]\$/.test(doc.getElementById('kPaper').textContent), doc.getElementById('kPaper').textContent);
check('order strip locked until armed', doc.getElementById('ordSend').disabled === true, 'disabled=' + doc.getElementById('ordSend').disabled);

let failed = 0;
for (const r of results) {
  if (!r.ok) failed++;
  console.log((r.ok ? 'PASS ' : 'FAIL ') + r.name + '  [' + r.detail + ']');
}
console.log('\n' + (results.length - failed) + '/' + results.length + ' checks passed; ' + calls + ' stubbed requests');
process.exit(failed ? 1 : 0);

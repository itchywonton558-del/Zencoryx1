import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { JSDOM, VirtualConsole } from 'jsdom';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const terminalDir = path.join(root, 'docs', 'terminal');
const config = {
  API_BASE: 'https://feaxzaenefobyfiuyyur.supabase.co/functions/v1/desk-api',
  DEMO_API_BASE: 'https://external-api.demo.kalshi.co/trade-api/v2',
  DEMO_WEBSITE: 'https://demo.kalshi.co/',
  SNAPSHOT_REFRESH_MS: 600000,
  INSPECTOR_REFRESH_MS: 600000,
  REQUEST_TIMEOUT_MS: 2000,
  RELEASE: 'unit-fixture',
  WINDOWS: [[30, '30s'], [60, '1m'], [300, '5m'], [900, '15m'], [3600, '1h'], [10800, '3h'], [21600, '6h'], [86400, '24h']],
};
const topics = [
  { slug: 'gas', label: 'Gas Prices', accent: '#f4b860' },
  { slug: 'elections', label: 'Elections', accent: '#8da2fb' },
  { slug: 'culture', label: 'Culture', accent: '#e68cc7' },
  { slug: 'crypto', label: 'Crypto', accent: '#5eead4' },
  { slug: 'golf', label: 'Golf', accent: '#86efac' },
];
const now = Date.now();
const iso = (offsetMs = 0) => new Date(now + offsetMs).toISOString();
const API = config.DEMO_API_BASE;

function fixture() {
  const events = [], markets = [];
  for (const [index, topic] of topics.entries()) {
    const id = topic.slug === 'gas' ? 'KXAAAGASM-26DEC31' : `KX${topic.slug.toUpperCase()}-26DEC31`;
    const series = topic.slug === 'gas' ? 'KXAAAGASM' : `KX${topic.slug.toUpperCase()}`;
    events.push({
      event_ticker: id, series_ticker: series, topic: topic.slug,
      title: topic.slug === 'gas' ? '<img src=x onerror=alert(1)> Official gas event' : `${topic.label} official event`,
      topic_rank: 1, is_tracked: true, all_finalized_at: null,
      volume_24h_fp: String(1000 + index * 100), dollar_volume_24h: String(1000 + index * 100),
      lifetime_dollar_volume: '5000', estimated_turnover_24h: '450', open_interest_dollars: '200',
      settlement_sources: [{ name: 'Official settlement source', url: 'https://www.aaa.com/' }],
      last_open_scan_at: iso(-10000), updated_at: iso(-5000),
      source_url: `${API}/events/${id}?with_nested_markets=true`, website_url: `https://demo.kalshi.co/markets/${series.toLowerCase()}`,
    });
    markets.push({
      ticker: `${id}-T1`, event_ticker: id, series_ticker: series, topic: topic.slug,
      title: `${topic.label} contract`, yes_sub_title: 'Above strike', market_type: 'binary', status: 'active', result: null,
      yes_bid_dollars: '0.4000', yes_ask_dollars: '0.4200', no_bid_dollars: '0.5800', no_ask_dollars: '0.6000',
      yes_bid_size_fp: '100', yes_ask_size_fp: '120', last_price_dollars: '0.4100', previous_price_dollars: '0.3900',
      mark_dollars: '0.4100', mark_basis: 'yes_mid', volume_24h_fp: String(1000 + index * 100), volume_fp: '5000',
      open_interest_fp: '200', notional_value_dollars: '1.0000', dollar_volume_24h: String(1000 + index * 100),
      estimated_turnover_24h: '450', fee_multiplier: '1', close_time: iso(3600000), observed_at: iso(-5000),
      source_url: `${API}/markets/${id}-T1`, website_url: `https://demo.kalshi.co/markets/${series.toLowerCase()}`,
    });
  }
  const swingMarket = markets[3];
  const swing = {
    id: 1, ticker: swingMarket.ticker, event_ticker: swingMarket.event_ticker, topic: 'crypto',
    detection_method: 'official_previous_trade', baseline_at: iso(-25000), observed_at: iso(-20000), window_seconds: 5,
    from_price: '0.3000', to_price: '0.4200', delta: '0.1200', direction: 'up', model_score: 82, model_liked: true,
    model_version: 'execution-quality-v1', candidate_side: 'yes', candidate_entry: '0.4200', gross_payoff_roi: '1.3800', expected_roi: null,
    source_url: `${API}/markets/trades?ticker=${swingMarket.ticker}&limit=2`, event_source_url: swingMarket.source_url,
    website_url: swingMarket.website_url, causality_verified: false,
    context_links: [{ label: 'CF Benchmarks', url: 'https://www.cfbenchmarks.com/', causality: 'unverified' }],
  };
  const secondSwing = { ...swing, id: 2, ticker: markets[0].ticker, event_ticker: markets[0].event_ticker, topic: 'gas', delta: '-0.1000', direction: 'down', model_liked: false, observed_at: iso(-30000) };
  const trade = {
    id: 'd5d10e2a-67fd-4ad3-a4f4-2dbb8c86f201', strategy: 'swing_momentum', trade_type: 'momentum', topic: 'crypto',
    event_ticker: swingMarket.event_ticker, ticker: swingMarket.ticker, side: 'yes', quantity: '23', entry_price: '0.4200',
    entry_fee_estimate: '0.12', opened_at: iso(-15000), exit_price: '0.5400', exit_fee_estimate: '0.12', closed_at: iso(-5000),
    exit_reason: 'target', realized_pnl: '2.5200', status: 'closed', source_url: swingMarket.source_url, fee_source_url: 'https://kalshi.com/fee-schedule',
  };
  const analysis = ['topic', 'strategy', 'trade_type'].map((dimension) => ({
    dimension, key: dimension === 'topic' ? 'crypto' : dimension === 'strategy' ? 'swing_momentum' : 'momentum',
    trades: 1, open: 0, closed: 1, wins: 1, win_rate: 1, realized_pnl: 2.52, unrealized_pnl_after_estimated_fees: 0,
    closed_cost: 9.78, realized_roi: .2576, source_url: `${API}/markets`, source_urls: [swingMarket.source_url],
  }));
  return {
    meta: {
      demo: true, generated_at: iso(), strategies: {
        swing_momentum: { label: 'Swing momentum', tradeType: 'momentum', stake: 10, description: 'Fixture rule' },
        swing_fade: { label: 'Wide-spread fade', tradeType: 'mean_reversion', stake: 10, description: 'Fixture rule' },
        liquid_payoff: { label: 'Liquid payoff candidate', tradeType: 'model_candidate', stake: 10, description: 'Fixture rule' },
      },
      sources: { markets: 'https://docs.kalshi.com/api-reference/market/get-markets', series: 'https://docs.kalshi.com/api-reference/market/get-series-list', lifecycle: 'https://docs.kalshi.com/getting_started/market_lifecycle' },
    },
    topics, events, markets, swings: [swing, secondSwing], model_swings: [swing], trades: [trade], trade_analysis: analysis,
    backtests: [{
      strategy: 'swing_momentum', data_start: iso(-3600000), data_end: iso(), tick_count: 100, trade_count: 1, closed_trade_count: 1,
      win_count: 1, win_rate: 1, starting_equity: 10000, ending_equity: 10002.52, realized_pnl: 2.52, max_drawdown: .5,
      assumptions: { causal: true }, source_url: `${API}/markets`, created_at: iso(),
    }],
    resolutions: [{ ...markets[0], status: 'finalized', result: 'yes', settlement_ts: iso(-60000) }],
    flags: [{ code: 'Z7-001', severity: 'critical', area: 'Security', title: 'Rotate key', finding: 'Fixture finding', impact: 'Fixture impact', recommended_action: 'Rotate', status: 'open', source_url: 'https://docs.kalshi.com/getting_started/api_keys', evidence_url: 'https://demo.kalshi.co/', last_checked_at: iso() }],
    jobs: [
      { name: 'discover', last_started_at: iso(-10000), last_success_at: iso(-9000), last_duration_ms: 5000, last_error: null, metadata: { complete_scan: true, open_events_scanned: 1000, open_markets_scanned: 5000, quote_ticker_count: 5, backtests: { status: 'complete' } } },
      { name: 'quotes', last_started_at: iso(-5000), last_success_at: iso(-4500), last_duration_ms: 200, last_error: null, metadata: { tracked: 5, ticks_inserted: 3, alerts_inserted: 1 } },
      { name: 'account', last_started_at: iso(-5000), last_success_at: iso(-4500), last_duration_ms: 300, last_error: null, metadata: { positions: 1, orders: 1, fills: 1 } },
    ],
    account: {
      connected: true, environment: 'demo', captured_at: iso(-5000), balance_dollars: '2568.6326', portfolio_value_dollars: '1.3500',
      positions: [{ ticker: markets[3].ticker, position_fp: '5.00', market_exposure_dollars: '1.35', realized_pnl_dollars: '0.0000', fees_paid_dollars: '0.0174', last_updated_ts: iso() }],
      orders: [{ order_id: 'order-1', client_order_id: 'parallel-1', ticker: markets[3].ticker, side: 'bid', status: 'executed', yes_price_dollars: '0.2700', fill_count_fp: '5.00', remaining_count_fp: '0.00', created_time: iso(-60000) }],
      fills: [{ fill_id: 'fill-1', order_id: 'order-1', ticker: markets[3].ticker, side: 'yes', count_fp: '5.00', yes_price_dollars: '0.2700', fee_cost: '0.0174', is_taker: true, created_time: iso(-60000) }],
      settlements: [{ ticker: markets[0].ticker, event_ticker: markets[0].event_ticker, market_result: 'yes', yes_count_fp: '1', no_count_fp: '0', revenue_dollars: '1.0000', value_dollars: '1.0000', fee_cost: '0.01', settled_time: iso(-60000) }],
      source_urls: [`${API}/portfolio/balance`, `${API}/portfolio/positions`, `${API}/portfolio/orders`, `${API}/portfolio/fills`, `${API}/portfolio/settlements`],
    },
    demo_orders: [{
      client_order_id: 'z7-bootstrap-v2-001', order_id: 'order-z7', strategy: 'official_v2_liquidity_probe', ticker: markets[3].ticker,
      request_payload: { side: 'bid', count: '1.00', price: '0.2700' }, status: 'accepted', fill_count: '1', remaining_count: '0', average_fee_paid: '0.01',
      source_url: `${API}/portfolio/events/orders`, schema_source_url: 'https://docs.kalshi.com/api-reference/orders/create-order-v2',
    }],
  };
}

async function boot(page, fullFixture, { emptyBackend = false } = {}) {
  const html = fs.readFileSync(path.join(terminalDir, page), 'utf8');
  const errors = [];
  const virtualConsole = new VirtualConsole();
  virtualConsole.on('jsdomError', (error) => errors.push(error));
  virtualConsole.on('error', (message) => errors.push(new Error(String(message))));
  const dom = new JSDOM(html, { url: `http://localhost:4173/terminal/${page}`, pretendToBeVisual: true, virtualConsole });
  const { window } = dom;
  window.ZENCORYX_CONFIG = config;
  window.HTMLDialogElement.prototype.showModal = function () { this.open = true; };
  window.HTMLDialogElement.prototype.close = function () { this.open = false; this.dispatchEvent(new window.Event('close')); };
  const requests = [];
  const downloads = [];
  window.URL.createObjectURL = (blob) => { downloads.push({ blob }); return 'blob:fixture'; };
  window.URL.revokeObjectURL = () => {};
  window.HTMLAnchorElement.prototype.click = function () { if (this.download && downloads.length) downloads[downloads.length - 1].filename = this.download; };
  const fetchMock = async (input) => {
    const url = String(input);
    requests.push(url);
    if (url === 'data/connections.json') return new Response(fs.readFileSync(path.join(terminalDir, 'data/connections.json'), 'utf8'), { status: 200 });
    if (url === 'data/live-markets.json') {
      const series = fullFixture.events.map((event) => ({ ticker: event.series_ticker, topic: event.topic, settlement_sources: event.settlement_sources }));
      return Response.json({ schema_version: 1, meta: { ...fullFixture.meta, complete_scan: true, generated_at: iso(), data_tier: 'github_actions_verified_snapshot', open_events_scanned: 1000 }, topics: fullFixture.topics, events: fullFixture.events, markets: fullFixture.markets, series });
    }
    if (url === 'data/live-contracts.json') {
      const contracts = Object.fromEntries(fullFixture.events.map((event) => {
        const child = fullFixture.markets.find((market) => market.event_ticker === event.event_ticker);
        return [event.event_ticker, [child, { ...child, ticker: `${child.ticker}-SECOND` }]];
      }));
      return Response.json({ schema_version: 1, complete_scan: true, generated_at: iso(), contracts });
    }
    const parsed = new URL(url);
    const route = parsed.pathname.split('/').pop();
    if (route === 'health') return Response.json({ ok: true, version: 6, time: iso() });
    if (route === 'snapshot') {
      const topic = parsed.searchParams.get('topic');
      const copy = structuredClone(fullFixture);
      if (emptyBackend) { copy.events = []; copy.markets = []; }
      if (topic) {
        for (const key of ['events', 'markets', 'swings', 'model_swings', 'trades', 'resolutions']) copy[key] = copy[key].filter((row) => row.topic === topic);
      }
      return Response.json(copy);
    }
    if (route === 'chart') {
      if (emptyBackend) return Response.json({ error: { message: 'Market is not in the tracked desk set.' } }, { status: 404 });
      const hours = Number(parsed.searchParams.get('window')) >= 3600;
      return Response.json({
        ticker: parsed.searchParams.get('ticker'), window_seconds: Number(parsed.searchParams.get('window')),
        points: hours ? [
          { t: now - 1800000, p: .38, basis: 'official_candle_close', tier: 'official_candle', source: `${API}/candles` },
          { t: now - 600000, p: .40, basis: 'official_candle_close', tier: 'official_candle', source: `${API}/candles` },
          { t: now - 10000, p: .41, basis: 'yes_mid', tier: 'observed_tick', source: `${API}/markets/T` },
        ] : [
          { t: now - 20000, p: .40, basis: 'yes_mid', tier: 'observed_tick', source: `${API}/markets/T` },
          { t: now - 10000, p: .41, basis: 'yes_mid', tier: 'observed_tick', source: `${API}/markets/T` },
        ],
        observation_note: 'Fixture observation note', sources: [`${API}/markets/T`], meta: { generated_at: iso() },
      });
    }
    if (route === 'orderbook') {
      const no = parsed.searchParams.get('side') === 'no';
      return Response.json({
        outcome_side: no ? 'no' : 'yes', methodology: 'Fixture complement method', meta: { fetched_at: iso() },
        source_url: `${API}/markets/T/orderbook`,
        rows: [
          { side: 'ask', price: no ? .6 : .45, quantity: 20, cash_liquidity: no ? 12 : 9, derived_from: 'complement', source_url: `${API}/markets/T/orderbook` },
          { side: 'bid', price: no ? .55 : .4, quantity: 10, cash_liquidity: no ? 5.5 : 4, source_url: `${API}/markets/T/orderbook` },
        ],
      });
    }
    if (route === 'event') {
      if (emptyBackend) return Response.json({ error: { message: 'Event is not in the tracked desk set.' } }, { status: 404 });
      const event = fullFixture.events.find((row) => row.event_ticker === parsed.searchParams.get('ticker')) || fullFixture.events[0];
      const child = fullFixture.markets.find((row) => row.event_ticker === event.event_ticker) || fullFixture.markets[0];
      return Response.json({ event, markets: [child, { ...child, ticker: `${child.ticker}-SECOND`, yes_sub_title: 'Second contract' }], context_links: [{ label: 'AAA', url: 'https://gasprices.aaa.com/' }] });
    }
    throw new Error(`Unexpected fixture request: ${url}`);
  };
  const saved = {};
  const globals = {
    window, document: window.document, location: window.location, history: window.history,
    localStorage: window.localStorage, fetch: fetchMock,
    setInterval: window.setInterval.bind(window), clearInterval: window.clearInterval.bind(window),
  };
  for (const [key, value] of Object.entries(globals)) { saved[key] = globalThis[key]; globalThis[key] = value; }
  const rejectionHandler = (error) => errors.push(error);
  process.on('unhandledRejection', rejectionHandler);
  window.fetch = fetchMock;
  const module = await import(`../docs/terminal/assets/terminal.js?${page}-${Math.random()}`);
  await Promise.race([
    module.terminalReady,
    new Promise((_, reject) => setTimeout(() => reject(new Error(`${page} terminalReady timed out`)), 3000)),
  ]);
  return {
    window, requests, downloads, errors,
    close() {
      window.close();
      process.removeListener('unhandledRejection', rejectionHandler);
      for (const [key, value] of Object.entries(saved)) { if (value === undefined) delete globalThis[key]; else globalThis[key] = value; }
    },
  };
}

test('trader workspace renders sourced groups, safe text, charts, both chats and interactive inspector', async () => {
  const app = await boot('index.html', fixture());
  try {
    const { window, requests, downloads, errors } = app;
    const document = window.document;
    assert.deepEqual(errors, []);
    assert.equal(document.querySelectorAll('#eventStack .topic-card').length, 5);
    assert.equal(document.querySelectorAll('#eventStack tbody tr').length, 5);
    assert.equal(document.querySelector('.event-button img'), null, 'untrusted title must render as text, not markup');
    assert.ok(document.querySelector('.event-button').textContent.includes('<img'));
    assert.equal(document.getElementById('kpiBalance').textContent, '$2,568.6326');
    assert.equal(document.getElementById('allCount').textContent, '2');
    assert.equal(document.getElementById('modelCount').textContent, '1');
    assert.ok(document.getElementById('modelChat').textContent.includes('expected ROI uncalibrated'));
    assert.ok(document.getElementById('allChat').textContent.includes('Context ≠ verified cause'));
    assert.ok(document.querySelector('.price-chart .chart-line'));
    assert.ok(document.querySelector('.price-chart').textContent.includes('$1.00'));
    assert.ok(document.getElementById('bookTableBody').textContent.includes('YES ask*'));

    document.querySelector('[data-window="3600"]').click();
    await new Promise((resolve) => setTimeout(resolve, 40));
    assert.ok(document.getElementById('chartNote').textContent.includes('3 verified points'));
    assert.ok(requests.some((url) => url.includes('/chart?') && url.includes('window=3600')));

    document.querySelector('[data-book-side="no"]').click();
    await new Promise((resolve) => setTimeout(resolve, 40));
    assert.ok(document.getElementById('bookTableBody').textContent.includes('NO ask*'));

    document.querySelector('#eventStack .btn.compact.ghost').click();
    await new Promise((resolve) => setTimeout(resolve, 40));
    assert.equal(document.getElementById('eventDialog').open, true);
    assert.equal(document.querySelectorAll('#dialogBody tbody tr').length, 2);
    document.getElementById('dialogClose').click();

    document.getElementById('exportEvents').click();
    const csv = await downloads[0].blob.text();
    assert.ok(csv.includes('official_event_api'));
    assert.ok(csv.includes('https://external-api.demo.kalshi.co/trade-api/v2/events/'));
    assert.ok(downloads[0].filename.endsWith('.csv'));

    const coverage = document.getElementById('coverageBody');
    assert.equal(coverage, null, 'coverage table belongs on verification page');
  } finally {
    app.close();
  }
});

test('fresh Actions snapshot tier is explicit and preserves live book plus full contract dialog during DB warmup', async () => {
  const app = await boot('index.html', fixture(), { emptyBackend: true });
  try {
    const { window, errors } = app, document = window.document;
    assert.deepEqual(errors, []);
    assert.equal(document.getElementById('connectionText').textContent, 'DEMO · ACTIONS SNAPSHOT');
    assert.equal(document.querySelectorAll('#eventStack .topic-card').length, 5);
    assert.ok(document.querySelector('.chart-empty').textContent.includes('Price history sync pending'));
    assert.ok(document.getElementById('bookTableBody').textContent.includes('YES ask*'));
    assert.ok(document.getElementById('systemBanner').textContent.includes('cursor exhaustion'));
    document.querySelector('#eventStack .btn.compact.ghost').click();
    await new Promise((resolve) => setTimeout(resolve, 30));
    assert.equal(document.querySelectorAll('#dialogBody tbody tr').length, 2);
  } finally {
    app.close();
  }
});

test('all 14 terminal pages execute without runtime errors and category/topic filters stay isolated', async () => {
  const pages = fs.readdirSync(terminalDir).filter((name) => name.endsWith('.html')).sort();
  assert.equal(pages.length, 14);
  for (const page of pages) {
    const app = await boot(page, fixture());
    try {
      assert.deepEqual(app.errors, [], `${page} emitted a runtime error`);
      assert.ok(app.window.document.getElementById('releaseTime').textContent.includes('Data'), `${page} did not render snapshot: release=${app.window.document.getElementById('releaseTime').textContent}; banner=${app.window.document.getElementById('systemBanner').textContent}; errors=${app.errors.map((error) => error.stack || String(error)).join('|')}`);
      if (page === 'gas-prices.html') {
        assert.equal(app.window.document.querySelectorAll('#eventStack .topic-card').length, 1);
        assert.ok(app.requests.some((url) => url.includes('/snapshot?topic=gas')));
      }
      if (page === 'portfolio.html') {
        assert.ok(app.window.document.getElementById('positionBody').textContent.includes('5'));
        assert.ok(app.window.document.getElementById('demoOrderBody').textContent.includes('z7-bootstrap-v2-001'));
        assert.ok(app.window.document.getElementById('fillBody').textContent.includes('0.0174'));
      }
      if (page === 'verification.html') {
        assert.ok(app.window.document.getElementById('coverageBody').textContent.includes('100% linked'));
      }
    } finally {
      app.close();
    }
  }
});

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { JSDOM } from 'jsdom';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SITE = path.join(ROOT, 'docs/session-dbcae2ad');
const pages = ['index.html', 'bot.html', 'executive-summary.html', 'mapping.html', 'strategy.html', 'portfolio.html', 'ledger.html', 'sources.html', 'verification.html', 'flagged.html', 'limitations.html'];
const app = fs.readFileSync(path.join(SITE, 'app.js'), 'utf8');
const json = (name) => JSON.parse(fs.readFileSync(path.join(SITE, 'data', `${name}.json`), 'utf8'));
const wait = () => new Promise((resolve) => setTimeout(resolve, 0));

function domFor(page) {
  const html = fs.readFileSync(path.join(SITE, page), 'utf8');
  return new JSDOM(html, {
    url: `https://itchywonton558-del.github.io/Zencoryx1/docs/session-dbcae2ad/${page}`,
    runScripts: 'outside-only',
    pretendToBeVisual: true,
  });
}

function stubDataFetch(dom, data = {}) {
  const originalFetch = dom.window.fetch;
  dom.window.fetch = async (input, options = {}) => {
    const url = String(input);
    if (url.startsWith('https://external-api.demo.kalshi.co/')) throw new TypeError('fixture CORS denial');
    assert.equal(options.method || 'GET', 'GET');
    const name = url.split('/').at(-1).replace(/\.json(?:\?.*)?$/, '');
    if (!Object.hasOwn(data, name)) return { ok: false, status: 404, async json() { return {}; } };
    return { ok: true, status: 200, async json() { return structuredClone(data[name]); } };
  };
  return () => { dom.window.fetch = originalFetch; };
}

function seededData(overrides = {}) {
  return {
    current: json('current'),
    portfolio: json('portfolio'),
    mapping: json('mapping'),
    ledger: json('ledger'),
    lab: json('lab'),
    run: json('run'),
    ...overrides,
  };
}

function assertLocalLinksResolve(page) {
  const html = fs.readFileSync(path.join(SITE, page), 'utf8');
  const attrs = /(?:href|src)=["']([^"']+)["']/g;
  let match;
  while ((match = attrs.exec(html))) {
    const url = match[1].trim();
    if (/^(https?:|mailto:|data:|javascript:|\/\/|#)/i.test(url) || url.includes('${')) continue;
    const target = path.resolve(SITE, url.split('#')[0].split('?')[0] || '.');
    assert.ok(fs.existsSync(target), `${page} has a broken relative link: ${url}`);
  }
}

test('all isolated Pages route files and every relative href/src resolve', () => {
  for (const page of pages) {
    assert.ok(fs.existsSync(path.join(SITE, page)), `${page} exists`);
    assertLocalLinksResolve(page);
  }
  for (const page of pages) {
    const html = fs.readFileSync(path.join(SITE, page), 'utf8');
    assert.match(html, /<html lang="en">/);
    assert.match(html, /<meta name="viewport"/);
    assert.doesNotMatch(html, /\son[a-z]+\s*=/i, `${page} contains no inline event handler`);
  }
  assert.match(fs.readFileSync(path.join(SITE, 'index.html'), 'utf8'), /data-view="dashboard"/);
  assert.match(fs.readFileSync(path.join(SITE, 'executive-summary.html'), 'utf8'), /data-view="summary"/);
});

test('dashboard renders an honest blank seed, then supports a safe chart/table and stale-snapshot fallback', async () => {
  const emptyDom = domFor('index.html');
  const restoreEmpty = stubDataFetch(emptyDom, seededData());
  emptyDom.window.eval(app);
  await wait();
  const emptyDoc = emptyDom.window.document;
  assert.match(emptyDoc.querySelector('#bot-status').textContent, /has not run/i);
  assert.equal(emptyDoc.querySelectorAll('#markets-body tr').length, 0);
  assert.ok(!emptyDoc.querySelector('#market-empty').classList.contains('hidden'));
  assert.match(emptyDoc.body.textContent, /No successful live read/i);
  assert.ok(!/NaN|undefined/.test(emptyDoc.body.textContent));
  restoreEmpty();
  emptyDom.window.close();

  const market = {
    ticker: 'KXBTCPERP',
    title: '<img src=x onerror=alert(1)> fixture',
    assetClass: 'crypto',
    status: 'active',
    bid: '100.1',
    ask: '100.2',
    volume24hNotionalDollars: '9000',
    scheduleOpen: true,
    sourceUrl: 'https://external-api.demo.kalshi.co/trade-api/v2/margin/markets?tickers=KXBTCPERP',
  };
  const current = {
    generatedAt: '2026-12-18T12:00:00.000Z',
    status: 'success',
    activeMarketCount: 1,
    selectedWatchCount: 1,
    markets: [market],
    watchlist: [market],
    candles: { KXBTCPERP: { candlesticks: [
      { end_period_ts: 1766059200, price: { close: '100' } },
      { end_period_ts: 1766062800, price: { close: '100.5' } },
    ] } },
    corporateActions: [{ id: 'CA-TEST', ticker: 'KXBTCPERP', type: 'notice', status: 'announced', executionTime: '2026-12-18T12:30:00.000Z', sourceUrl: 'https://external-api.demo.kalshi.co/trade-api/v2/margin/corporate_actions?ticker=KXBTCPERP' }],
    corporateActionsSourceUrl: 'https://external-api.demo.kalshi.co/trade-api/v2/margin/corporate_actions',
    corporateActionsStatus: 'fresh',
  };
  const data = seededData({ current, run: { status: 'success', message: 'Public reads only.' } });
  const dom = domFor('index.html');
  const restore = stubDataFetch(dom, data);
  dom.window.eval(app);
  await wait();
  const doc = dom.window.document;
  assert.equal(doc.querySelectorAll('#markets-body tr').length, 1);
  assert.equal(doc.querySelector('#markets-body img'), null, 'API titles are inserted as text, not HTML');
  assert.match(doc.querySelector('#markets-body').textContent, /<img src=x/);
  const source = doc.querySelector('#markets-body a.source-link');
  assert.equal(source.hostname, 'external-api.demo.kalshi.co');
  assert.equal(source.rel, 'noopener noreferrer');
  assert.ok(doc.querySelectorAll('#price-chart path.chart-line').length === 1);
  assert.match(doc.querySelector('#chart-events').textContent, /not causal proof/i);
  doc.querySelector('#refresh-live').dispatchEvent(new dom.window.Event('click', { bubbles: true }));
  await wait();
  assert.match(doc.querySelector('#live-refresh-status').textContent, /unavailable/i);
  assert.equal(doc.querySelectorAll('#markets-body tr').length, 1, 'failed refresh keeps last snapshot rows');
  restore();
  dom.window.close();
});

test('stale corporate-action notices are not charted or described as current in dashboard and bot views', async () => {
  const market = { ticker: 'KXBTCPERP', assetClass: 'crypto' };
  const staleAction = { id: 'CA-STALE', ticker: 'KXBTCPERP', type: 'notice', status: 'announced', executionTime: '2026-12-18T12:30:00.000Z', sourceUrl: 'https://external-api.demo.kalshi.co/trade-api/v2/margin/corporate_actions?ticker=KXBTCPERP' };
  const current = {
    ...json('current'),
    generatedAt: '2026-12-18T12:00:00.000Z', status: 'success', activeMarketCount: 1, selectedWatchCount: 1,
    markets: [market], watchlist: [market],
    candles: { KXBTCPERP: { candlesticks: [
      { end_period_ts: 1766059200, price: { close: '100' } },
      { end_period_ts: 1766062800, price: { close: '100.5' } },
    ] } },
    corporateActions: [staleAction], corporateActionsStatus: 'stale-from-last-good', corporateActionsError: 'fixture read failure',
  };
  for (const page of ['index.html', 'bot.html']) {
    const dom = domFor(page);
    const restore = stubDataFetch(dom, seededData({ current, run: { status: 'success', generatedAt: current.generatedAt, message: 'Read succeeded.' } }));
    dom.window.eval(app);
    await wait();
    if (page === 'index.html') {
      assert.equal(dom.window.document.querySelectorAll('#price-chart .chart-marker').length, 0);
      assert.match(dom.window.document.querySelector('#chart-events').textContent, /stale context, not a current feed/i);
      assert.doesNotMatch(dom.window.document.querySelector('#chart-events').textContent, /CA-STALE|announced/);
    } else {
      assert.match(dom.window.document.querySelector('#bot-corporate-status').textContent, /stale.*fixture read failure/i);
    }
    restore();
    dom.window.close();
  }
});

test('coverage map filters correctly and leaves current Demo fields blank/unverified', async () => {
  const dom = domFor('mapping.html');
  const restore = stubDataFetch(dom, seededData());
  dom.window.eval(app);
  await wait();
  const doc = dom.window.document;
  assert.equal(doc.querySelectorAll('#mapping-body tr').length, 134);
  assert.equal(doc.querySelector('#mapping-total').textContent, '134');
  assert.equal(doc.querySelector('#mapping-body tr td:nth-child(4)').textContent, '—');
  assert.ok(doc.querySelector('#mapping-body tr td:nth-child(4)').classList.contains('blank'));
  assert.equal(doc.querySelectorAll('#mapping-body tr:first-child a').length, 2, 'rollout and Demo-check values each carry a source link');

  const filter = doc.querySelector('#ticker-filter');
  filter.value = 'KXBTCPERP';
  filter.dispatchEvent(new dom.window.Event('input', { bubbles: true }));
  assert.equal(doc.querySelectorAll('#mapping-body tr').length, 1);
  assert.equal(doc.querySelector('#mapping-body tr td').textContent, 'KXBTCPERP');

  filter.value = '';
  filter.dispatchEvent(new dom.window.Event('input', { bubbles: true }));
  const category = doc.querySelector('#mapping-category');
  category.value = 'commodities';
  category.dispatchEvent(new dom.window.Event('change', { bubbles: true }));
  assert.equal(doc.querySelectorAll('#mapping-body tr').length, 9, 'Energy plus Metals rollout labels remain grouped without inferred mechanics');
  restore();
  dom.window.close();
});

test('strategy report shows not-testable statuses, linked gates and an unpromoted sensitivity grid', async () => {
  const dom = domFor('strategy.html');
  const restore = stubDataFetch(dom, seededData());
  dom.window.eval(app);
  await wait();
  const doc = dom.window.document;
  assert.match(doc.querySelector('#lab-verdict').textContent, /NOT TESTABLE/);
  assert.equal(doc.querySelectorAll('#gates-body tr').length, 11);
  assert.equal(doc.querySelectorAll('#grid-body tr').length, 9);
  assert.ok([...doc.querySelectorAll('#grid-body tr')].every((row) => row.cells[6].textContent === 'No'));
  assert.equal(doc.querySelectorAll('#lab-trades-body tr').length, 0);
  assert.ok(!doc.querySelector('#lab-trades-empty').classList.contains('hidden'));
  for (const row of doc.querySelectorAll('#gates-body tr, #grid-body tr')) assert.ok(row.querySelector('a[href^="https://"]'));
  assert.match(doc.querySelector('#lab-cost-coverage').textContent, /Fees: unknown \/ blank/);
  restore();
  dom.window.close();
});

test('executive summary never converts unknown account values or empty paper history to zero', async () => {
  const dom = domFor('executive-summary.html');
  const restore = stubDataFetch(dom, seededData());
  dom.window.eval(app);
  await wait();
  const doc = dom.window.document;
  assert.match(doc.querySelector('#summary-lab-verdict').textContent, /NOT TESTABLE/);
  assert.equal(doc.querySelector('#summary-paper-pnl').textContent, '—');
  assert.equal(doc.querySelector('#summary-account').textContent, 'not connected; no authenticated API request was made');
  assert.equal(doc.querySelector('#summary-rollouts').textContent, '134');
  assert.ok(!/NaN|undefined/.test(doc.body.textContent));
  restore();
  dom.window.close();
});

test('bot page reflects unrun state and keeps the schedule explicitly best-effort', async () => {
  const dom = domFor('bot.html');
  const restore = stubDataFetch(dom, seededData());
  dom.window.eval(app);
  await wait();
  const doc = dom.window.document;
  assert.match(doc.querySelector('#bot-page-status').textContent, /No run yet/i);
  assert.equal(doc.querySelector('#bot-orders').textContent, '0');
  assert.match(doc.querySelector('#bot-run-message').textContent, /Waiting for first/i);
  assert.match(doc.body.textContent, /best-effort/i);
  assert.match(doc.body.textContent, /no order endpoint is called/i);
  restore();
  dom.window.close();
});

test('verification matrix links every claim row to official documentation', () => {
  const html = fs.readFileSync(path.join(SITE, 'verification.html'), 'utf8');
  const dom = new JSDOM(html);
  const rows = [...dom.window.document.querySelectorAll('table tbody tr')];
  assert.equal(rows.length, 11);
  for (const [index, row] of rows.entries()) {
    const links = [...row.querySelectorAll('a[href]')];
    assert.ok(links.length > 0, `verification row ${index + 1} has an official source`);
    assert.ok(links.some((link) => link.protocol === 'https:' && link.hostname === 'docs.kalshi.com' || link.hostname === 'docs.github.com'), `verification row ${index + 1} points to official docs`);
  }
  dom.window.close();
});

test('paper portfolio and trade ledger render source-linked model rows without implying account data', async () => {
  const api = 'https://external-api.demo.kalshi.co/trade-api/v2/margin/markets?tickers=KXBTCPERP';
  const openTrade = { id: 'P-1', ticker: 'KXBTCPERP', assetClass: 'crypto', side: 'long', status: 'open', quantity: 1, entryPrice: 100.2, markPrice: 100.4, unrealizedPnl: 0.2, markStatus: 'two-sided quote', entryTime: '2026-12-18T12:00:00Z', expiresAt: Date.parse('2026-12-18T16:00:00Z') / 1000, entryReason: 'Fixture paper reason only.', sourceUrl: api };
  const closedTrade = { ...openTrade, id: 'P-0', status: 'closed', entryTime: '2026-12-18T08:00:00Z', exitTime: '2026-12-18T12:00:00Z', entryPrice: 99.9, exitPrice: 100.1, realizedPnlBeforeFeesFunding: 0.2, exitSourceUrl: api };
  const portfolio = { ...json('portfolio'), generatedAt: '2026-12-18T12:00:00Z', accountConnected: false, accountConnectionStatus: 'not connected; no authenticated API request was made', accountBalanceUsd: null, openPositions: [openTrade], closedTradeCount: 1, totalTradeCount: 2, winRatePct: 100, realizedPnlBeforeFeesFundingUsd: 0.2, openPnlPricedPositionsOnlyUsd: 0.2, openPnlMissingQuoteCount: 0, totalPnlBeforeFeesFundingUsd: 0.4 };
  const ledger = { ...json('ledger'), generatedAt: '2026-12-18T12:00:00Z', trades: [closedTrade, openTrade], decisions: [{ timestamp: '2026-12-18T12:00:00Z', ticker: 'KXBTCPERP', assetClass: 'crypto', category: 'entry', result: 'opened-paper-position', side: 'long', signalReturnPct: 0.6, reason: 'Fixture only; no live trade.', sourceUrl: api }] };
  for (const page of ['portfolio.html', 'ledger.html']) {
    const dom = domFor(page);
    const restore = stubDataFetch(dom, seededData({ portfolio, ledger }));
    dom.window.eval(app);
    await wait();
    const doc = dom.window.document;
    const bodyIds = page === 'portfolio.html' ? ['#open-positions-body', '#closed-trades-body'] : ['#trades-body', '#decisions-body'];
    for (const id of bodyIds) {
      const rows = [...doc.querySelectorAll(`${id} tr`)];
      assert.ok(rows.length > 0, `${page} ${id} is populated from fixture evidence`);
      for (const row of rows) assert.ok(row.querySelector('a[href^="https://external-api.demo.kalshi.co/"]'), `${page} row links the official market endpoint`);
    }
    if (page === 'portfolio.html') assert.equal(doc.querySelector('#account-balance').textContent, '—');
    assert.match(doc.body.textContent, /no account trading|not an account|not connected/i);
    restore();
    dom.window.close();
  }
});

test('every static source, verification, flag and limitation table row has an official HTTPS source', () => {
  const officialHosts = new Set(['docs.kalshi.com', 'docs.github.com', 'papers.ssrn.com', 'vercel.com', 'supabase.com', 'developers.linear.app', 'developers.notion.com', 'developers.google.com']);
  let totalRows = 0;
  for (const page of ['bot.html', 'verification.html', 'flagged.html', 'limitations.html']) {
    const dom = new JSDOM(fs.readFileSync(path.join(SITE, page), 'utf8'));
    const rows = [...dom.window.document.querySelectorAll('table tbody tr')];
    assert.ok(rows.length > 0, `${page} has a populated evidence table`);
    totalRows += rows.length;
    for (const [index, row] of rows.entries()) {
      const sources = [...row.querySelectorAll('a[href]')];
      assert.ok(sources.length > 0, `${page} row ${index + 1} has an official source`);
      assert.ok(sources.some((link) => link.protocol === 'https:' && officialHosts.has(link.hostname)), `${page} row ${index + 1} source is an official HTTPS documentation host`);
    }
    dom.window.close();
  }
  assert.equal(totalRows, 35);
});

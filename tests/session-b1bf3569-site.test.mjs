// Session b1bf3569 — the published pages render from the committed data without errors,
// say plainly that this is demo + simulated, and never show a strategy as profitable.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';

const ROOT = new URL('..', import.meta.url).pathname;
const SITE = path.join(ROOT, 'docs/session-b1bf3569');
const DATA = path.join(ROOT, 'data/session-b1bf3569');
const pages = existsSync(SITE) ? readdirSync(SITE).filter((f) => f.endsWith('.html')).sort() : [];
let JSDOM = null;
try { ({ JSDOM } = await import('jsdom')); } catch { /* optional: only installed where `npm ci` ran */ }

test('static: every page has the basics, the full navigation and safe external links', { skip: !pages.length }, () => {
  assert.ok(pages.length >= 17, `expected at least 17 pages, found ${pages.length}`);
  for (const f of pages) {
    const html = readFileSync(path.join(SITE, f), 'utf8');
    assert.match(html, /<html lang="en">/, f); assert.match(html, /<meta name="viewport"/, f); assert.match(html, /<title>[^<]{5,}<\/title>/, f);
    assert.match(html, /<main id="main">/, f); assert.match(html, /class="skip"/, f);
    assert.equal((html.match(/<nav class="tabs"[\s\S]*?<\/nav>/)[0].match(/<a /g) || []).length, 16, `${f}: navigation links`);
    assert.match(html, /aria-current="page"/, `${f}: current page is marked`);
    assert.ok(!/href="http:\/\//.test(html), `${f}: no plain-http link`);
    for (const m of html.matchAll(/<a [^>]*target="_blank"[^>]*>/g)) assert.match(m[0], /rel="noopener noreferrer"/, `${f}: ${m[0]}`);
    assert.match(html, /Kalshi <b>demo<\/b> exchange/, `${f}: footer says demo`);
    assert.match(html, /simulated paper trades/, `${f}: footer says simulated`);
    assert.ok(!/guaranteed|risk-free|proven profitable/i.test(html), `${f}: no promotional claim`);
  }
});

test('static: summary, limitations and flagged pages state the blockers and verdicts that the data supports', { skip: !pages.length }, () => {
  const R = JSON.parse(readFileSync(path.join(DATA, 'research/results.json'), 'utf8'));
  const supported = Object.values(R.results).filter((r) => r.published_verdict === 'SUPPORTED_ON_DEMO').length;
  const sum = readFileSync(path.join(SITE, 'executive-summary.html'), 'utf8');
  assert.match(sum, new RegExp(`${supported} of 5 rules passed the frozen gates`));
  assert.match(sum, /No order on the demo account/); assert.match(sum, /KALSHI_DEMO_KEY_ROTATED/);
  if (supported === 0) assert.match(sum, /No strategy is profitable on this evidence/);
  for (const [id, r] of Object.entries(R.results)) assert.ok(sum.includes(`<b>${id}</b>`) && sum.includes(`chip ${r.published_verdict}`), `${id} verdict is in the summary`);
  const lim = readFileSync(path.join(SITE, 'limitations.html'), 'utf8');
  for (const needle of ['Demo, not a market', 'No authenticated call has been made', 'Fee rate is assumed', 'Funding direction is assumed', 'The clock is irregular']) assert.ok(lim.includes(needle), needle);
  const flg = readFileSync(path.join(SITE, 'flagged.html'), 'utf8');
  for (const needle of ['F-b1bf-01', 'F-b1bf-08', 'KXLINKPERP1', 're-denominat', 'github-terms-for-additional-products-and-features']) assert.ok(flg.includes(needle), needle);
});

test('source register: every document is official, hashed and (if pinned) present', { skip: !existsSync(path.join(DATA, 'sources.json')) }, () => {
  const S = JSON.parse(readFileSync(path.join(DATA, 'sources.json'), 'utf8'));
  assert.ok(S.documents.length >= 20);
  for (const d of S.documents) {
    assert.match(d.url, /^https:\/\/docs\.kalshi\.com\//, d.id); assert.match(d.sha256, /^[0-9a-f]{64}$/, d.id); assert.equal(d.http_status, 200, d.id);
    if (d.pinned) assert.ok(existsSync(path.join(ROOT, d.pinned)), `${d.id}: ${d.pinned}`);
  }
  for (const e of S.endpoints) { assert.match(e.path, /^\/(margin|account|portfolio)\//); if (e.evidence) assert.ok(existsSync(path.join(ROOT, e.evidence)), e.evidence); }
  assert.ok(S.endpoints.filter((e) => e.auth).every((e) => /not yet called/.test(e.used_by)), 'signed endpoints are marked as not yet called');
  for (const o of S.other) assert.match(o.url, /^https:\/\/(docs\.github\.com|external-api\.demo\.kalshi\.co)\//);
});

// ---------------------------------------------------------------------------
// Rendering in jsdom with a fetch shim: data files from disk, the Kalshi API from pinned samples.
// ---------------------------------------------------------------------------
function shim(apiMode) {
  const probe = (name) => JSON.parse(readFileSync(path.join(DATA, 'probe', name), 'utf8'));
  return async (url) => {
    const u = String(url);
    const reply = (obj) => ({ ok: true, status: 200, json: async () => obj });
    const miss = { ok: false, status: 404, json: async () => ({}) };
    if (u.startsWith('https://external-api.demo.kalshi.co/')) {
      if (apiMode === 'down') throw new Error('network down');
      if (u.includes('/candlesticks')) return reply(probe('api-margin-candles-btc-1h-30d.json'));
      if (u.includes('/funding_rates/historical')) return reply(probe('api-margin-funding-hist-btc.json'));
      if (u.includes('/funding_rates/estimate')) return reply(probe('api-margin-funding-estimate-btc.json'));
      if (u.includes('/orderbook')) return reply(probe('api-margin-orderbook-aapl.json'));
      if (u.includes('/margin/markets/')) return reply(probe('api-margin-market-btc.json'));
      return miss;
    }
    const rel = u.split('?')[0].replace(/^.*data\/session-b1bf3569\//, '');
    const file = path.join(DATA, rel);
    if (!existsSync(file)) return miss;
    return reply(JSON.parse(readFileSync(file, 'utf8')));
  };
}
const open = [];
async function render(file, { query = '', apiMode = 'ok', ready = null } = {}) {
  const errors = []; const draws = {}; const texts = [];
  const { VirtualConsole } = await import('jsdom');
  const vc = new VirtualConsole();
  vc.on('jsdomError', (e) => { if (!/Not implemented: HTMLCanvasElement/.test(String(e.message))) errors.push(String(e.message)); });
  const dom = await JSDOM.fromFile(path.join(SITE, file), {
    runScripts: 'dangerously', resources: 'usable', pretendToBeVisual: true, virtualConsole: vc,
    url: `file://${path.join(SITE, file)}${query}`,
    beforeParse(w) {
      w.fetch = shim(apiMode); w.addEventListener('error', (e) => errors.push(String(e.message))); w.addEventListener('unhandledrejection', (e) => errors.push(`unhandled: ${e.reason}`));
      // jsdom has no canvas: record the 2D calls so the chart code paths really execute
      w.HTMLCanvasElement.prototype.getContext = function getContext() {
        const ctx = new Proxy({}, { get: (t, k) => (k in t ? t[k] : (...args) => { draws[k] = (draws[k] || 0) + 1; if (k === 'fillText') texts.push(String(args[0])); }), set: (t, k, v) => { t[k] = v; return true; } });
        return ctx;
      };
      Object.defineProperty(w.HTMLElement.prototype, 'clientWidth', { get() { return 900; } });
    },
  });
  open.push(dom);
  const doc = dom.window.document;
  // wait until the page has drawn (scripts load asynchronously from disk), at most 6 s
  for (let i = 0; i < 60; i += 1) {
    await new Promise((r) => setTimeout(r, 100));
    if (ready ? ready(doc) : (i >= 8 && !doc.querySelector('.empty') && dom.window.XA)) break;
  }
  await new Promise((r) => setTimeout(r, 150));
  return { doc, errors, draws, texts, text: (sel) => (doc.querySelector(sel)?.textContent || ''), rows: (sel) => Array.from(doc.querySelectorAll(`${sel} tbody tr`)).filter((tr) => !tr.querySelector('td.empty')).length };
}
test.after(() => { for (const d of open) d.window.close(); });
const live = existsSync(path.join(DATA, 'live/status.json'));

test('render: dashboard, categories, trades, strategies, robustness, account and sources fill from committed data', { skip: !JSDOM || !pages.length || !live }, async () => {
  const d = await render('index.html', { ready: (doc) => doc.querySelectorAll('#kpis .kpi').length && doc.querySelector('#latest table') && doc.querySelector('#verdicts table') });
  assert.deepEqual(d.errors, []);
  assert.equal(d.doc.querySelectorAll('#kpis .kpi').length, 6);
  assert.match(d.text('#kpis'), /BLOCKED|READ-ONLY|ON/);
  assert.equal(d.doc.querySelectorAll('#cats a.tile').length, 6);
  assert.equal(d.rows('#verdicts'), 6);
  assert.ok(d.rows('#movers') > 0 && d.rows('#active') > 0);
  assert.ok(d.draws.stroke > 5 && d.draws.lineTo >= 0 && d.texts.length > 3, 'equity chart was drawn');
  assert.match(d.text('#xa-status'), /bot (live|stale|switched off)/);
  assert.match(d.text('#xa-status'), /demo orders: (blocked|read-only|on)/);

  for (const c of ['stocks', 'commodities', 'futures', 'crypto', 'macro', 'perps']) {
    const p = await render(`${c}.html`, { ready: (doc) => doc.querySelector('#cat-table table') && doc.querySelector('#cat-backtest table') && doc.querySelector('#cat-positions table') });
    assert.deepEqual(p.errors, [], c);
    assert.ok(p.rows('#cat-table') >= (c === 'futures' ? 5 : 6), `${c}: market rows`);
    assert.equal(p.doc.querySelectorAll('#cat-kpis .kpi').length, 6, c);
    assert.equal(p.rows('#cat-backtest'), 5, c);
  }
  const SN = JSON.parse(readFileSync(path.join(DATA, 'live/snapshot.json'), 'utf8'));
  const st = await render('stocks.html', { ready: (doc) => doc.querySelector('#cat-table table') });
  assert.equal(st.rows('#cat-table'), SN.markets.filter((m) => m.cats.includes('stocks')).length, 'stocks = Equities + Indices');

  const t = await render('trades.html', { ready: (doc) => doc.querySelector('#tr-feed table') && doc.querySelector('#tr-cats dl') });
  assert.deepEqual(t.errors, []);
  assert.ok(t.rows('#tr-feed') > 0); assert.ok(t.doc.querySelectorAll('#tr-feed details').length > 0, 'reasons are expandable');
  assert.ok(t.doc.querySelectorAll('#tr-cats dt').length >= 7, 'category legend');

  const s = await render('strategies.html', { ready: (doc) => doc.querySelectorAll('#st-list section').length >= 6 });
  assert.deepEqual(s.errors, []);
  assert.equal(s.doc.querySelectorAll('#st-list section').length, 6);
  assert.ok(s.draws.lineTo > 5 * 100, 'five history curves were drawn point by point');
  assert.ok(!/supported on demo/i.test(s.text('#st-list')) || JSON.parse(readFileSync(path.join(DATA, 'research/results.json'), 'utf8')).results['XA-H1'], 'verdict chips come from results');

  const r = await render('robustness.html', { ready: (doc) => doc.querySelector('#rb-universe dl') });
  assert.deepEqual(r.errors, []);
  assert.equal(r.rows('#rb-gates'), 10); assert.equal(r.rows('#rb-verdicts'), 5); assert.equal(r.rows('#rb-conc'), 5); assert.equal(r.rows('#rb-a1'), 4);
  assert.ok(r.rows('#rb-sens') >= 15);

  const a = await render('account.html', { ready: (doc) => doc.querySelector('#ac-events table') });
  assert.deepEqual(a.errors, []);
  assert.equal(a.rows('#ac-flags'), 5);
  const A = JSON.parse(readFileSync(path.join(DATA, 'live/account.json'), 'utf8'));
  if (A.executor.mode === 'off') { assert.match(a.text('#ac-mode'), /BLOCKED/); assert.match(a.text('#ac-account'), /No authenticated account data/); }

  const so = await render('sources.html', { ready: (doc) => doc.querySelector('#src-other table') });
  assert.deepEqual(so.errors, []);
  assert.ok(so.rows('#src-docs') >= 20 && so.rows('#src-endpoints') >= 15 && so.rows('#src-other') >= 4);
});

test('render: market page draws from the public API and falls back to the saved copy when the API is unreachable', { skip: !JSDOM || !pages.length || !live }, async () => {
  const m = await render('market.html', { query: '?t=KXBTCPERP1', ready: (doc) => doc.querySelector('#mk-events table') && doc.querySelector('#mk-book .book') && doc.querySelectorAll('#mk-quote .kpi').length });
  assert.deepEqual(m.errors, []);
  assert.equal(m.text('#mk-title'), 'KXBTCPERP1');
  assert.match(m.text('#mk-src'), /live from the official public API\. 720 bars/);
  assert.equal(m.doc.querySelectorAll('#mk-quote .kpi').length, 4);
  assert.ok(m.draws.fillRect >= 700, `one body per candle (${m.draws.fillRect})`);
  assert.ok(m.draws.arc > 5, 'event markers were drawn');
  assert.ok(m.texts.some((x) => /reference index/.test(x)), 'reference index line is labelled');
  assert.ok(m.rows('#mk-events') > 5, 'funding events are listed with their source');
  assert.ok(Array.from(m.doc.querySelectorAll('#mk-events a')).some((x) => x.href.startsWith('https://external-api.demo.kalshi.co/')), 'event rows link to the official endpoint');
  assert.ok(m.doc.querySelectorAll('#mk-book .book div div').length >= 10);
  const down = await render('market.html', { query: '?t=KXBTCPERP1', apiMode: 'down', ready: (doc) => doc.querySelector('#mk-events table') && /did not answer/.test(doc.querySelector('#mk-quote').textContent) });
  assert.deepEqual(down.errors, []);
  assert.match(down.text('#mk-src'), /saved hourly copy written by the bot/);
  assert.match(down.text('#mk-quote'), /did not answer/);
  const odd = await render('market.html', { query: '?t=%3Cscript%3Ealert(1)%3C/script%3E', apiMode: 'down', ready: (doc) => doc.querySelector('#mk-events table') });
  assert.deepEqual(odd.errors, []);
  assert.equal(odd.doc.querySelectorAll('#main script').length, 0, 'ticker parameter is never inserted as HTML');
  assert.match(odd.text('#mk-title'), /^[A-Z0-9-]*$/);
});

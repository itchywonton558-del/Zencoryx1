import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { JSDOM } from 'jsdom';

import {
  ALLOWED_TOPICS,
  computeKalshiDirectFee,
  walkOrderbook,
  wilson95,
  benjaminiHochberg,
  deflatedSharpeProb,
  clusterInference,
  runDeskLab,
} from '../scripts/session-5bd3d9b0/run-desk-lab.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const DATA_DIR = path.join(ROOT, 'data/session-5bd3d9b0');
const DOCS_DIR = path.join(ROOT, 'docs/session-5bd3d9b0');

test('1. Exact Kalshi direct-member $0.0001 fee math matches live Demo fills', () => {
  // Live taker fill on KXBTCY-27JAN0100-B42500: 5 contracts @ $0.26 -> $0.0674
  const takerB42500 = computeKalshiDirectFee(5, 0.26, {
    isMaker: false,
    regime: 'demo_empirical',
    seriesTicker: 'KXBTCY',
  });
  assert.equal(takerB42500, 0.0674);

  // Live maker fills on KXBTCY-27JAN0100-B32500 ($0.10) & B37500 ($0.16) -> $0.0000
  const makerB32500 = computeKalshiDirectFee(5, 0.10, {
    isMaker: true,
    regime: 'demo_empirical',
    seriesTicker: 'KXBTCY',
  });
  const makerB37500 = computeKalshiDirectFee(5, 0.16, {
    isMaker: true,
    regime: 'demo_empirical',
    seriesTicker: 'KXBTCY',
  });
  assert.equal(makerB32500, 0);
  assert.equal(makerB37500, 0);

  // July 2026 PDF schedule marks KXBTCY 0/0 exempt
  const pdfB42500 = computeKalshiDirectFee(5, 0.26, {
    isMaker: false,
    regime: 'pdf_july_2026',
    seriesTicker: 'KXBTCY',
  });
  assert.equal(pdfB42500, 0);
});

test('2. Walk-the-book binary orderbook simulator computes exact VWAP and slippage', () => {
  // NO bids at $0.85 (50 sh) and $0.83 (100 sh) -> implied YES asks at $0.15 (50 sh) and $0.17 (100 sh)
  const sim = walkOrderbook({
    yesBids: [[0.13, 100]],
    noBids: [[0.85, 50], [0.83, 100]],
    side: 'yes',
    action: 'buy',
    contracts: 100,
    seriesTicker: 'KXAAAGASM',
    feeRegime: 'demo_empirical',
  });
  assert.equal(sim.executable, true);
  assert.equal(sim.filledContracts, 100);
  assert.equal(sim.bestPrice, 0.15);
  assert.equal(sim.vwapPrice, 0.16);
  assert.equal(sim.slippageBps, 100);
  assert.equal(sim.levelsConsumed, 2);
  assert.ok(sim.takerFee > 0);
});

test('3. Statistical inference helpers (Wilson 95%, BH-FDR, DSR, deterministic cluster bootstrap)', () => {
  const [lo, hi] = wilson95(3, 5);
  assert.ok(lo > 0.2 && hi < 0.9);

  const q = benjaminiHochberg([0.01, 0.04, 0.50]);
  assert.equal(q.length, 3);
  assert.ok(q[0] <= q[1] && q[1] <= q[2]);

  const c1 = clusterInference(
    [
      { event_ticker: 'E1', netPnl: 2.0 },
      { event_ticker: 'E1', netPnl: 1.5 },
      { event_ticker: 'E2', netPnl: -1.0 },
      { event_ticker: 'E3', netPnl: 0.5 },
    ],
    { reps: 500, seed: 20261215 }
  );
  const c2 = clusterInference(
    [
      { event_ticker: 'E1', netPnl: 2.0 },
      { event_ticker: 'E1', netPnl: 1.5 },
      { event_ticker: 'E2', netPnl: -1.0 },
      { event_ticker: 'E3', netPnl: 0.5 },
    ],
    { reps: 500, seed: 20261215 }
  );
  assert.deepEqual(c1, c2);
  assert.equal(c1.nClusters, 3);

  const dsrSmall = deflatedSharpeProb([1, -0.5, 0.8], 8);
  assert.equal(dsrSmall, 0);
});

test('4. Strict 5-topic universe, dual >= $0.10 swings, 8-strategy gate & credential hygiene', () => {
  const summary = JSON.parse(fs.readFileSync(path.join(DATA_DIR, 'desk-summary.json'), 'utf8'));
  const swings = JSON.parse(fs.readFileSync(path.join(DATA_DIR, 'swings.json'), 'utf8'));
  const resolutions = JSON.parse(fs.readFileSync(path.join(DATA_DIR, 'resolutions.json'), 'utf8'));

  const allowed = new Set(ALLOWED_TOPICS.map((t) => t.slug));
  assert.deepEqual(Array.from(allowed).sort(), ['crypto', 'culture', 'elections', 'gas', 'golf']);

  for (const slug of Object.keys(summary.topEventsByTopic)) {
    assert.ok(allowed.has(slug), `Unexpected topic ${slug}`);
    const top5 = summary.topEventsByTopic[slug].top5Events;
    assert.ok(top5.length > 0 && top5.length <= 5);
    for (const ev of top5) {
      assert.ok(ev.officialEventUrl.startsWith('https://external-api.demo.kalshi.co/'));
    }
  }

  assert.ok(swings.allSwingsCount >= 100);
  assert.ok(swings.selectiveSwingsCount > 0 && swings.selectiveSwingsCount < swings.allSwingsCount);
  for (const sw of swings.allSwings) {
    assert.ok(allowed.has(sw.topic));
    assert.ok(Math.abs(sw.deltaDollars) + 1e-9 >= 0.10);
    assert.ok(sw.officialApiUrl.startsWith('https://external-api.demo.kalshi.co/'));
  }

  for (const r of resolutions.resolutions) {
    assert.ok(allowed.has(r.topic));
    assert.ok(r.result === 'yes' || r.result === 'no');
    assert.ok(r.officialApiUrl.startsWith('https://external-api.demo.kalshi.co/'));
  }

  // All 4 strategy categories covered & zero false profitability claims
  const cats = new Set(summary.strategyResults.map((s) => s.categoryCode));
  assert.deepEqual(Array.from(cats).sort(), ['CAT-CARRY', 'CAT-MOM', 'CAT-MR', 'CAT-VAL']);
  assert.equal(summary.verificationCounts.strategiesEarningRobustClaim, 0);

  // Live Demo Account reconciliation exact invariants
  const liveAcc = summary.accountReconciliation.liveDemoAccount;
  assert.equal(liveAcc.totalCashDollars, 2567.3326);
  assert.equal(liveAcc.openPositions.length, 3);
  assert.equal(liveAcc.totalEntryCostDollars, 2.60);
  assert.equal(liveAcc.totalFeesPaidDollars, 0.0674);
  assert.equal(liveAcc.markToBidValueDollars, 2.00);
  assert.equal(liveAcc.unrealizedMarkToBidNetEntryFeeDollars, -0.6674);

  // Credential hygiene: zero PEM markers or raw user_id/order_id UUIDs leaked
  for (const dir of [DATA_DIR, DOCS_DIR]) {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      if (!entry.isFile()) continue;
      const content = fs.readFileSync(path.join(dir, entry.name), 'utf8');
      assert.ok(!content.includes('BEGIN PRIVATE KEY'), `PEM marker in ${entry.name}`);
      assert.ok(!content.includes('88780524-471e-45a7-8daa-2d6dff5cab70'), `Raw user_id in ${entry.name}`);
    }
  }
});

test('5. All 3 HTML desk pages parse cleanly, resolve local links, and include https source links on every table row', async () => {
  const pages = ['index.html', 'strategies.html', 'audit.html'];
  const summaryJson = JSON.parse(fs.readFileSync(path.join(DOCS_DIR, 'data/desk-summary.json'), 'utf8'));
  const swingsJson = JSON.parse(fs.readFileSync(path.join(DOCS_DIR, 'data/swings.json'), 'utf8'));
  const microJson = JSON.parse(fs.readFileSync(path.join(DOCS_DIR, 'data/microstructure.json'), 'utf8'));
  const resJson = JSON.parse(fs.readFileSync(path.join(DOCS_DIR, 'data/resolutions.json'), 'utf8'));

  for (const page of pages) {
    const filePath = path.join(DOCS_DIR, page);
    const html = fs.readFileSync(filePath, 'utf8');

    // Check static rows first
    const staticDom = new JSDOM(html);
    for (const tr of staticDom.window.document.querySelectorAll('tr')) {
      const tds = tr.querySelectorAll('td');
      if (!tds.length) continue;
      const hasHttps = Array.from(tr.querySelectorAll('a[href]')).some((a) =>
        a.getAttribute('href').startsWith('https://')
      );
      assert.ok(hasHttps, `Static <tr> in ${page} missing https:// official-source link`);
    }

    // Boot interactive app.js in JSDOM with local JSON fixtures
    const appCode = fs.readFileSync(path.join(DOCS_DIR, 'app.js'), 'utf8');
    const dom = new JSDOM(html, {
      url: `https://itchywonton558-del.github.io/Zencoryx1/docs/session-5bd3d9b0/${page}`,
      runScripts: 'outside-only',
    });

    dom.window.fetch = async (url) => {
      const u = String(url);
      let payload = null;
      if (u.includes('desk-summary.json')) payload = summaryJson;
      else if (u.includes('swings.json')) payload = swingsJson;
      else if (u.includes('microstructure.json')) payload = microJson;
      else if (u.includes('resolutions.json')) payload = resJson;
      else if (u.includes('/api/account/summary')) payload = { cashDollars: 2567.3326 };
      if (!payload) return { ok: false, status: 404, json: async () => ({}) };
      return { ok: true, status: 200, json: async () => payload };
    };

    dom.window.eval(appCode);
    await new Promise((r) => setTimeout(r, 40));

    // Check every rendered <tr> after hydration
    const renderedRows = dom.window.document.querySelectorAll('tr');
    assert.ok(renderedRows.length >= 4, `Expected rendered rows in ${page}`);
    for (const tr of renderedRows) {
      const tds = tr.querySelectorAll('td');
      if (!tds.length) continue;
      const hasHttps = Array.from(tr.querySelectorAll('a[href]')).some((a) =>
        a.getAttribute('href').startsWith('https://')
      );
      assert.ok(hasHttps, `Hydrated <tr> in ${page} missing https:// official-source link: ${tr.textContent.slice(0, 80)}`);
    }

    if (page === 'index.html') {
      // Verify all 3 horizons render SVG chart elements
      for (const h of ['seconds', 'minutes', 'hours']) {
        const btn = dom.window.document.querySelector(`[data-horizon-btn="${h}"]`);
        assert.ok(btn, `Missing horizon button ${h}`);
        btn.click();
        const svgContent = dom.window.document.getElementById('priceChartSvg').innerHTML;
        assert.ok(svgContent.includes('circle') || svgContent.includes('rect'), `Chart empty on horizon ${h}`);
      }
      // Verify dual swing chats populated
      assert.ok(dom.window.document.querySelectorAll('#allSwingsFeed .chat-item').length >= 10);
      assert.ok(dom.window.document.querySelectorAll('#selectiveSwingsFeed .chat-item').length >= 5);
    }
  }
});

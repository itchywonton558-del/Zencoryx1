// Session 3fbef4a3 — forward paper loop tests (fixture-driven, no network).
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, writeFileSync, copyFileSync, rmSync, existsSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { evaluateEntry, openTrade, settleTrade, summarizeLedger, runOnce, RULE } from '../scripts/session-3fbef4a3/paper-run.mjs';
import { takerFee } from '../scripts/session-3fbef4a3/fees.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const FIX = path.join(ROOT, 'data/session-3fbef4a3/fixtures/paper');
const NOW = 1797600000000; // pinned clock (matches fixtures)
const ENV_KEYS = ['FL_DATA_DIR', 'FL_SITE_DIR', 'FL_FIXTURES', 'FL_PAPER_NOW'];
function pickEnv() {
  return Object.fromEntries(ENV_KEYS.map((k) => [k, process.env[k]]));
}
function restoreEnv(prev) {
  for (const k of ENV_KEYS) {
    if (prev[k] === undefined) delete process.env[k];
    else process.env[k] = prev[k];
  }
}

function fixtureDir(run) {
  const dir = mkdtempSync(path.join(os.tmpdir(), 'fl-paper-'));
  copyFileSync(path.join(FIX, `markets-run${run}.json`), path.join(dir, 'markets.json'));
  copyFileSync(path.join(FIX, 'resolutions.json'), path.join(dir, 'resolutions.json'));
  return dir;
}

test('evaluateEntry applies the frozen qualifiers in order', () => {
  const base = { ticker: 'X', yes_bid: 0.9, yes_ask: 0.92, status: 'active', result: '', close_time: new Date(NOW + 7200000).toISOString() };
  const ok = evaluateEntry(base, NOW);
  assert.equal(ok.qualify, true);
  assert.equal(ok.side, 'yes');
  assert.equal(ok.entry, 0.92);
  assert.equal(ok.qty, Math.max(1, Math.floor(10 / 0.92)));
  assert.equal(ok.fee, takerFee(0.92, ok.qty, { seriesTicker: 'X' }));
  assert.equal(ok.reason.category, RULE.category);
  assert.equal(ok.reason.rule, 'H4-FL');
  assert.ok(ok.reason.favoriteMid >= 0.85);
  assert.ok(ok.reason.spread <= 0.06);
  assert.ok(ok.reason.minutesToClose >= 30);

  assert.equal(evaluateEntry({ ...base, result: 'yes' }, NOW).why, 'already_resolved');
  assert.equal(evaluateEntry({ ...base, status: 'settled' }, NOW).why, 'already_resolved');
  assert.equal(evaluateEntry({ ...base, yes_bid: 0, yes_ask: 1 }, NOW).why, 'no_valid_quote');
  assert.equal(evaluateEntry({ ...base, close_time: new Date(NOW + 600000).toISOString() }, NOW).why, 'too_close_to_close');
  assert.equal(evaluateEntry({ ...base, close_time: new Date(NOW + 72 * 3600000).toISOString() }, NOW).why, 'outside_window');
  assert.equal(evaluateEntry({ ...base, yes_bid: 0.6, yes_ask: 0.62 }, NOW).why, 'favorite_mid_below_threshold');
  assert.equal(evaluateEntry({ ...base, yes_bid: 0.85, yes_ask: 0.93 }, NOW).why, 'spread_too_wide');
  // NO-side favorite: mid 0.10 → buy NO at 1 - yes_bid
  const noFav = evaluateEntry({ ...base, yes_bid: 0.08, yes_ask: 0.12 }, NOW);
  assert.equal(noFav.qualify, true);
  assert.equal(noFav.side, 'no');
  assert.equal(noFav.entry, 0.92);
});

test('settleTrade pays $1/$0 and applies recorded result only', () => {
  const ev = evaluateEntry({ ticker: 'X', yes_bid: 0.9, yes_ask: 0.92, status: 'active', result: '', close_time: new Date(NOW + 7200000).toISOString() }, NOW);
  const t = openTrade(ev, { ticker: 'X', event_ticker: 'E', topic: 'culture', title: 't', api_url: 'https://external-api.demo.kalshi.co/trade-api/v2/markets/X', kalshi_url: 'https://kalshi.com/events/E' }, NOW);
  assert.ok(t);
  assert.equal(t.mode, 'paper');
  assert.equal(t.status, 'open');
  assert.ok(t.sources.market.startsWith('https://'));
  assert.ok(t.sources.hypothesis.endsWith('HYPOTHESIS.md'));
  const lost = settleTrade(t, 'no', NOW + 3600000, NOW + 3600000);
  assert.equal(lost.status, 'settled');
  assert.equal(lost.result, 'no');
  assert.equal(lost.payout, 0);
  assert.equal(lost.pnl, Math.round((0 - t.entry * t.contracts - t.fee) * 10000) / 10000);
  const won = settleTrade(t, 'yes', NOW + 3600000, NOW + 3600000);
  assert.equal(won.payout, t.contracts);
  assert.ok(won.pnl > 0);
  // unknown result leaves the trade untouched
  assert.equal(settleTrade(t, null, null, NOW).status, 'open');
});

test('runOnce (fixtures): opens only qualifying markets with full reason logging', async () => {
  const dataDir = mkdtempSync(path.join(os.tmpdir(), 'fl-data-'));
  const siteDir = mkdtempSync(path.join(os.tmpdir(), 'fl-site-'));
  const fix = fixtureDir(1);
  const prev = pickEnv();
  try {
    process.env.FL_DATA_DIR = dataDir;
    process.env.FL_SITE_DIR = siteDir;
    process.env.FL_FIXTURES = fix;
    process.env.FL_PAPER_NOW = String(NOW);
    const summary = await runOnce({ offline: true });
    const ledger = JSON.parse(readFileSync(path.join(dataDir, 'paper-ledger.json'), 'utf8'));
    const tickers = ledger.trades.map((t) => t.ticker).sort();
    assert.deepEqual(tickers, ['KXFL-QUAL', 'KXFL-SETTLE']);
    assert.equal(summary.openedThisRun, 2);
    for (const t of ledger.trades) {
      assert.equal(t.category, 'favorite-carry');
      assert.equal(t.tradeType, 'favorite_carry');
      assert.ok(t.reason && t.reason.rule === 'H4-FL');
      assert.ok(t.reason.favoriteMid >= 0.85 && t.reason.spread <= 0.06);
      assert.ok(Number.isFinite(t.reason.minutesToClose));
      assert.match(t.sources.market, /^https:\/\//);
      assert.match(t.sources.docs_market, /^https:\/\/docs\.kalshi\.com\//);
      assert.equal(t.status, 'open');
    }
    // rejected fixtures never appear
    for (const bad of ['KXFL-SPREAD', 'KXFL-LOW', 'KXFL-RESOLVED', 'KXFL-NOQ', 'KXFL-FAR', 'KXFL-CLOSE']) {
      assert.ok(!tickers.includes(bad), `${bad} must not be opened`);
    }
    // summary is categorized
    assert.equal(summary.byCategory['favorite-carry'].n, 2);
    assert.equal(summary.total, 2);
    assert.ok(summary.sources.fee_schedule.startsWith('https://'));
    // site copy written (redirected to the temp site dir)
    assert.ok(existsSync(path.join(siteDir, 'paper-ledger.json')));
    assert.ok(existsSync(path.join(siteDir, 'paper-summary.json')));
  } finally {
    restoreEnv(prev);
    rmSync(dataDir, { recursive: true, force: true });
    rmSync(siteDir, { recursive: true, force: true });
    rmSync(fix, { recursive: true, force: true });
  }
});

test('runOnce (fixtures): dedups tickers, settles only on recorded result', async () => {
  const dataDir = mkdtempSync(path.join(os.tmpdir(), 'fl-data-'));
  const siteDir = mkdtempSync(path.join(os.tmpdir(), 'fl-site-'));
  const fix1 = fixtureDir(1);
  const fix2 = fixtureDir(2);
  const prev = pickEnv();
  try {
    process.env.FL_DATA_DIR = dataDir;
    process.env.FL_SITE_DIR = siteDir;
    process.env.FL_PAPER_NOW = String(NOW);
    process.env.FL_FIXTURES = fix1;
    await runOnce({ offline: true });
    // run 2: same snapshot → no duplicate entries
    const s2 = await runOnce({ offline: true });
    assert.equal(s2.openedThisRun, 0);
    assert.ok(s2.skippedDedup >= 2);
    assert.equal(s2.total, 2);
    // run 3: KXFL-SETTLE now carries a recorded result → settles, KXFL-QUAL stays open
    process.env.FL_FIXTURES = fix2;
    const s3 = await runOnce({ offline: true });
    assert.equal(s3.settledThisRun, 1);
    assert.equal(s3.openedThisRun, 0);
    const ledger = JSON.parse(readFileSync(path.join(dataDir, 'paper-ledger.json'), 'utf8'));
    const settled = ledger.trades.find((t) => t.ticker === 'KXFL-SETTLE');
    const open = ledger.trades.find((t) => t.ticker === 'KXFL-QUAL');
    assert.equal(settled.status, 'settled');
    assert.equal(settled.result, 'no');
    assert.ok(settled.pnl < 0, 'favorite entry losing on recorded no-result');
    assert.equal(open.status, 'open');
    assert.equal(open.pnl, null, 'open trades carry no fabricated PnL');
    assert.equal(s3.realizedPnl, settled.pnl);
  } finally {
    restoreEnv(prev);
    rmSync(dataDir, { recursive: true, force: true });
    rmSync(siteDir, { recursive: true, force: true });
    rmSync(fix1, { recursive: true, force: true });
    rmSync(fix2, { recursive: true, force: true });
  }
});

test('summarizeLedger categorizes by category/topic/side without inventing values', () => {
  const trades = [
    { category: 'favorite-carry', topic: 'culture', side: 'yes', status: 'settled', pnl: 1.5, fee: 0.06 },
    { category: 'favorite-carry', topic: 'gas', side: 'no', status: 'open', pnl: null, fee: 0.06 },
    { category: 'longshot-contrast', topic: 'culture', side: 'no', status: 'settled', pnl: -2, fee: 0.5 },
  ];
  const s = summarizeLedger(trades);
  assert.equal(s.total, 3);
  assert.equal(s.settled, 2);
  assert.equal(s.open, 1);
  assert.equal(s.realizedPnl, -0.5);
  assert.equal(s.byCategory['favorite-carry'].n, 2);
  assert.equal(s.byCategory['favorite-carry'].settled, 1);
  assert.equal(s.byTopic.culture.n, 2);
  assert.equal(s.bySide.no.n, 2);
});

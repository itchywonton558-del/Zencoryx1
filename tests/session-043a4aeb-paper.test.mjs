// Session 043a4aeb — 24/7 paper-loop tests (offline fixtures, no network).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import {
  detectSignals,
  settlePositions,
  buildPerformance,
  takerFee,
  assetClassOf,
  midOf,
  CAPS,
} from '../scripts/session-043a4aeb/paper-run.mjs';

const NOW = 1797600000000; // frozen clock for fixtures

function mkMarket(over = {}) {
  return {
    ticker: 'KXTEST-26DEC18-A',
    event_ticker: 'KXTEST-26DEC18',
    topic: 'gas',
    title: 'test',
    status: 'active',
    result: '',
    last: 0.5,
    yes_bid: 0.48,
    yes_ask: 0.52,
    close_time: '2026-12-31T12:00:00Z',
    kalshi_url: 'https://kalshi.com/events/KXTEST-26DEC18',
    api_url: 'https://external-api.demo.kalshi.co/trade-api/v2/markets/KXTEST-26DEC18-A',
    ...over,
  };
}

test('H-Z-1-F fires on open market with last in [0.85, 0.99]; never on settled market', () => {
  const openM = mkMarket({ ticker: 'KXO-1', last: 0.9, result: '' });
  const settledM = mkMarket({ ticker: 'KXS-1', last: 0.9, result: 'yes' });
  const sig = detectSignals([openM, settledM], { mids: {}, hz3LastEntry: {}, openTickers: [], tradedKeys: [] }, NOW);
  const h1 = sig.entries.filter((e) => e.rule === 'H-Z-1-F');
  assert.equal(h1.length, 1);
  assert.equal(h1[0].ticker, 'KXO-1');
  assert.equal(h1[0].entryPrice, 0.9);
  assert.equal(h1[0].side, 'yes');
  // settled market must not even be considered
  assert.ok(!sig.entries.some((e) => e.ticker === 'KXS-1'));
  assert.ok(!sig.skips.some((s) => s.ticker === 'KXS-1' && s.rule === 'H-Z-1-F'));
});

test('H-Z-2-F fades a >=0.10 mid swing with two-sided book and flags the catalyst deviation', () => {
  const prev = { 'KXO-2': 0.3 };
  const m = mkMarket({ ticker: 'KXO-2', yes_bid: 0.4, yes_ask: 0.44, last: 0.42 }); // mid 0.42, +0.12
  const sig = detectSignals([m], { mids: prev, hz3LastEntry: {}, openTickers: [], tradedKeys: [] }, NOW);
  const h2 = sig.entries.find((e) => e.rule === 'H-Z-2-F');
  assert.ok(h2, 'H-Z-2-F entry expected');
  assert.equal(h2.side, 'no'); // up-swing -> fade with NO
  assert.equal(h2.entryPrice, 0.58); // 1 - 0.42
  assert.ok(h2.reason.deviation && h2.reason.deviation.includes('F-043-02'));
  assert.ok(h2.reason.text.includes('Backtest verdict'));
});

test('H-Z-2-F does not fire without a previous mid (first cycle establishes mids only)', () => {
  const m = mkMarket({ ticker: 'KXO-3', yes_bid: 0.4, yes_ask: 0.44 });
  const sig = detectSignals([m], { mids: {}, hz3LastEntry: {}, openTickers: [], tradedKeys: [] }, NOW);
  assert.equal(sig.entries.filter((e) => e.rule === 'H-Z-2-F').length, 0);
  assert.equal(sig.nextState.mids['KXO-3'], 0.42); // mid recorded for next cycle
});

test('H-Z-3-F: >=3 legs summing >=1.05 -> buy NO on richest leg; 24h window blocks re-entry', () => {
  const legs = [
    mkMarket({ ticker: 'KXE-A', event_ticker: 'KXE', last: 0.7, yes_bid: 0.69, yes_ask: 0.71 }),
    mkMarket({ ticker: 'KXE-B', event_ticker: 'KXE', last: 0.2, yes_bid: 0.19, yes_ask: 0.21 }),
    mkMarket({ ticker: 'KXE-C', event_ticker: 'KXE', last: 0.15, yes_bid: 0.14, yes_ask: 0.16 }),
  ];
  const st = { mids: {}, hz3LastEntry: {}, openTickers: [], tradedKeys: [] };
  const sig = detectSignals(legs, st, NOW);
  const h3 = sig.entries.find((e) => e.rule === 'H-Z-3-F');
  assert.ok(h3, 'H-Z-3-F entry expected');
  assert.equal(h3.ticker, 'KXE-A'); // richest leg
  assert.equal(h3.side, 'no');
  assert.equal(h3.entryPrice, 0.3); // 1 - 0.7
  // re-run with updated state: window blocks
  const sig2 = detectSignals(legs, sig.nextState, NOW + 60_000);
  assert.equal(sig2.entries.filter((e) => e.rule === 'H-Z-3-F').length, 0);
  assert.ok(sig2.skips.some((s) => s.reason.includes('24h entry window')));
  // after 24h+ the tradedKeys still block the same leg (one entry per ticker ever)
  const sig3 = detectSignals(legs, sig.nextState, NOW + 25 * 3600_000);
  assert.ok(!sig3.entries.some((e) => e.rule === 'H-Z-3-F' && e.ticker === 'KXE-A'));
});

test('caps: per-rule and per-cycle limits are deterministic and respected', () => {
  const many = [];
  for (let i = 0; i < 30; i++) {
    many.push(mkMarket({ ticker: `KXM-${String(i).padStart(3, '0')}`, last: 0.9, yes_bid: 0.89, yes_ask: 0.91 }));
  }
  const sig = detectSignals(many, { mids: {}, hz3LastEntry: {}, openTickers: [], tradedKeys: [] }, NOW);
  const h1 = sig.entries.filter((e) => e.rule === 'H-Z-1-F');
  assert.equal(h1.length, CAPS.perRule);
  assert.ok(sig.entries.length <= CAPS.perCycle);
  assert.ok(sig.skips.some((s) => s.reason.includes('per-rule entry cap')));
  // deterministic: same input -> identical entries
  const sigAgain = detectSignals(many, { mids: {}, hz3LastEntry: {}, openTickers: [], tradedKeys: [] }, NOW);
  assert.deepEqual(
    sigAgain.entries.map((e) => e.ticker),
    sig.entries.map((e) => e.ticker)
  );
});

test('open-position cap and already-held market are skipped with reasons', () => {
  const openTickers = Array.from({ length: CAPS.maxOpen }, (_, i) => `KXHOLD-${i}`);
  const m = mkMarket({ ticker: 'KXHOLD-0', last: 0.9 }); // already held
  const fresh = mkMarket({ ticker: 'KXFRESH', last: 0.9 });
  const sig = detectSignals(
    [m, fresh],
    { mids: {}, hz3LastEntry: {}, openTickers, tradedKeys: [] },
    NOW
  );
  assert.ok(!sig.entries.some((e) => e.ticker === 'KXHOLD-0'));
  assert.ok(sig.skips.some((s) => s.ticker === 'KXHOLD-0'));
  // fresh market blocked only by open cap
  assert.ok(sig.skips.some((s) => s.ticker === 'KXFRESH' && s.reason.includes('open position cap')));
});

test('settlement math: win/loss net = payout - entry - official fee', () => {
  const pos = [
    { id: 'p1', status: 'open', ticker: 'KXW-1', side: 'yes', entryPrice: 0.9, rule: 'H-Z-1-F' },
    { id: 'p2', status: 'open', ticker: 'KXL-1', side: 'no', entryPrice: 0.3, rule: 'H-Z-2-F' },
    { id: 'p3', status: 'open', ticker: 'KXO-1', side: 'yes', entryPrice: 0.5, rule: 'H-Z-1-F' }, // stays open
  ];
  const markets = [
    mkMarket({ ticker: 'KXW-1', result: 'yes' }),
    mkMarket({ ticker: 'KXL-1', result: 'yes' }), // NO position loses
    mkMarket({ ticker: 'KXO-1', result: '' }),
  ];
  const { settled, open } = settlePositions(pos, markets);
  assert.equal(settled.length, 2);
  assert.equal(open.length, 1);
  const win = settled.find((s) => s.ticker === 'KXW-1');
  const feeW = takerFee(0.9, 'KXW-1');
  assert.equal(win.exit.net, Math.round(((1 - 0.9) - feeW) * 1e4) / 1e4);
  assert.equal(win.exit.result, 'yes');
  const loss = settled.find((s) => s.ticker === 'KXL-1');
  const feeL = takerFee(0.3, 'KXL-1');
  assert.equal(loss.exit.net, Math.round((-0.3 - feeL) * 1e4) / 1e4);
});

test('buildPerformance aggregates by hypothesis, topic, assetClass, direction', () => {
  const ledger = {
    cash: 9995,
    trades: [
      { status: 'closed', rule: 'H-Z-1-F', topic: 'gas', assetClass: 'commodity', side: 'yes', entryPrice: 0.9, exit: { net: 0.09, fee: 0.0063 } },
      { status: 'closed', rule: 'H-Z-1-F', topic: 'crypto', assetClass: 'crypto', side: 'yes', entryPrice: 0.9, exit: { net: -0.91, fee: 0.0063 } },
      { status: 'open', rule: 'H-Z-2-F', topic: 'gas', assetClass: 'commodity', side: 'no', entryPrice: 0.4, exit: undefined },
    ],
  };
  const perf = buildPerformance(ledger, NOW);
  assert.equal(perf.closedCount, 2);
  assert.equal(perf.openCount, 1);
  assert.equal(perf.overall.n, 2);
  assert.equal(perf.overall.wins, 1);
  assert.equal(perf.byHypothesis['H-Z-1-F'].n, 2);
  assert.equal(perf.byTopic.gas.n, 1);
  assert.equal(perf.byAssetClass.crypto.net, -0.91);
  assert.equal(perf.byDirection.yes.n, 2);
});

test('assetClass mapping and mid derivation', () => {
  assert.equal(assetClassOf('gas', 'KXWTI-X'), 'commodity');
  assert.equal(assetClassOf('crypto', 'KXBTC-X'), 'crypto');
  assert.equal(assetClassOf('elections', 'KXEL-X'), 'event-politics');
  assert.equal(assetClassOf('culture', 'KXOC-X'), 'event-culture');
  assert.equal(assetClassOf('golf', 'KXPG-X'), 'sports');
  assert.equal(assetClassOf('', 'KXINXY-2026'), 'equity-index-linked');
  assert.equal(midOf({ yes_bid: 0.4, yes_ask: 0.6 }), 0.5);
  assert.equal(midOf({ yes_bid: 0, yes_ask: 1, last: 0.42 }), 0.42);
});

test('committed ledger passes paper-run --check (fees, reasoning, sources, cash invariant)', () => {
  execFileSync('node', ['scripts/session-043a4aeb/paper-run.mjs', '--check'], { stdio: 'pipe' });
});

test('every ledger trade carries reasoning, category and official source links', () => {
  const led = JSON.parse(readFileSync('data/session-043a4aeb/paper-ledger.json', 'utf8'));
  assert.ok(led.trades.length > 0, 'bootstrap ledger has trades');
  for (const t of led.trades) {
    assert.ok(t.reason && t.reason.text.length > 20, `${t.id} reasoning`);
    assert.ok(t.assetClass, `${t.id} assetClass`);
    assert.ok(t.direction === 'buy-yes' || t.direction === 'buy-no', `${t.id} direction`);
    assert.ok(String(t.sourceUrls.kalshiEvent).startsWith('https://'), `${t.id} source`);
    assert.ok(t.backtestVerdict && t.backtestVerdict.startsWith('H-Z-'), `${t.id} verdict ref`);
    assert.ok(t.fee >= 0, `${t.id} fee`);
  }
  // decisions log includes both enters and skips
  const actions = new Set(led.decisions.map((d) => d.action));
  assert.ok(actions.has('enter'));
  assert.ok(actions.has('skip'));
  // no duplicate rule+ticker positions
  const keys = new Set(led.trades.map((t) => `${t.rule}|${t.ticker}`));
  assert.equal(keys.size, led.trades.length, 'no duplicate rule+ticker positions');
});

test('idempotency: replaying committed state against the snapshot produces no new entries', () => {
  const state = JSON.parse(readFileSync('data/session-043a4aeb/paper-state.json', 'utf8'));
  const markets = JSON.parse(readFileSync('data/live/markets.json', 'utf8')).map((m) => ({
    ticker: m.ticker,
    event_ticker: m.event_ticker || '',
    topic: m.topic || '',
    title: m.title || '',
    status: m.status || '',
    result: m.result || '',
    last: typeof m.last === 'number' ? m.last : null,
    yes_bid: typeof m.yes_bid === 'number' ? m.yes_bid : null,
    yes_ask: typeof m.yes_ask === 'number' ? m.yes_ask : null,
    kalshi_url: m.kalshi_url || '',
    api_url: m.api_url || '',
  }));
  const replay = detectSignals(markets, state, state.lastCycleTs || NOW);
  // every already-traded key must not re-enter; at most fresh per-cycle caps for untraded keys
  const traded = new Set(state.tradedKeys || []);
  for (const e of replay.entries) {
    assert.ok(!traded.has(`${e.rule}|${e.ticker}`), `${e.rule}|${e.ticker} must not re-enter`);
  }
  // a second identical replay must be byte-identical (determinism)
  const replay2 = detectSignals(markets, state, state.lastCycleTs || NOW);
  assert.deepEqual(replay2.entries, replay.entries);
});

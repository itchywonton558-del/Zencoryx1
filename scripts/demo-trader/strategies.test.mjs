#!/usr/bin/env node
/**
 * Offline unit tests for scripts/demo-trader/strategies.mjs (session 6c13b7ea).
 * Deterministic fixtures only — no network, no clock dependence (nowSec fixed).
 */
import assert from 'node:assert';
import { generateCandidates, PARAMS } from './strategies.mjs';
import demoExec from '../../api/demo-exec.js';

const { buildOrderPayload } = demoExec;

const NOW = 1797319153; // matches snapshot era; fixtures are relative to this.

const markets = [
  { ticker: 'T-UP', event_ticker: 'T-UP-E', topic: 'crypto', title: 'Up market', status: 'active', yes_bid: 0.55, yes_ask: 0.58, no_bid: 0.40, no_ask: 0.45, kalshi_url: 'https://kalshi.com/events/T-UP-E', api_url: 'https://external-api.demo.kalshi.co/trade-api/v2/markets/T-UP' },
  { ticker: 'T-DOWN', event_ticker: 'T-DOWN-E', topic: 'gas', title: 'Down market', status: 'active', yes_bid: 0.30, yes_ask: 0.35, no_bid: 0.60, no_ask: 0.65, kalshi_url: 'https://kalshi.com/events/T-DOWN-E', api_url: 'https://external-api.demo.kalshi.co/trade-api/v2/markets/T-DOWN' },
  { ticker: 'T-ILLIQ', event_ticker: 'T-ILLIQ-E', topic: 'golf', title: 'Illiquid', status: 'active', yes_bid: 0, yes_ask: 1, no_bid: 0, no_ask: 1, kalshi_url: 'https://kalshi.com/events/T-ILLIQ-E', api_url: 'https://external-api.demo.kalshi.co/trade-api/v2/markets/T-ILLIQ' },
  { ticker: 'T-RESOLVED', event_ticker: 'T-RESOLVED-E', topic: 'culture', title: 'Resolved', status: 'resolved', result: 'yes', yes_bid: 1, yes_ask: 1, no_bid: 0, no_ask: 0, kalshi_url: 'https://kalshi.com/events/T-RESOLVED-E', api_url: 'https://external-api.demo.kalshi.co/trade-api/v2/markets/T-RESOLVED' },
  { ticker: 'T-TRADED', event_ticker: 'T-TRADED-E', topic: 'elections', title: 'Already traded', status: 'active', yes_bid: 0.5, yes_ask: 0.52, no_bid: 0.45, no_ask: 0.48, kalshi_url: 'https://kalshi.com/events/T-TRADED-E', api_url: 'https://external-api.demo.kalshi.co/trade-api/v2/markets/T-TRADED' },
];

const alerts = [
  { id: 'a1', ts: NOW - 600, iso: 'x', ticker: 'T-UP', event_ticker: 'T-UP-E', topic: 'crypto', title: 'Up market', basis: 'last_price', from: 0.40, to: 0.55, delta: 0.15, direction: 'up', model: { side: 'no', modelProb: 0.60, price: 0.45, edge: 0.15 } },
  { id: 'a2', ts: NOW - 900, iso: 'x', ticker: 'T-DOWN', event_ticker: 'T-DOWN-E', topic: 'gas', title: 'Down market', basis: 'last_price', from: 0.55, to: 0.35, delta: -0.20, direction: 'down', model: { side: 'no', modelProb: 0.8, price: 0.65, edge: 0.15 } },
  { id: 'a3', ts: NOW - 100, iso: 'x', ticker: 'T-ILLIQ', event_ticker: 'T-ILLIQ-E', topic: 'golf', title: 'Illiquid', basis: 'last_price', from: 0.5, to: 0.7, delta: 0.2, direction: 'up', model: null },
  { id: 'a4', ts: NOW - 100, iso: 'x', ticker: 'T-RESOLVED', event_ticker: 'T-RESOLVED-E', topic: 'culture', title: 'Resolved', basis: 'last_price', from: 0.4, to: 0.6, delta: 0.2, direction: 'up', model: null },
  { id: 'a5', ts: NOW - 100, iso: 'x', ticker: 'T-TRADED', event_ticker: 'T-TRADED-E', topic: 'elections', title: 'Already traded', basis: 'last_price', from: 0.4, to: 0.6, delta: 0.2, direction: 'up', model: null },
  { id: 'a6', ts: NOW - 99999, iso: 'x', ticker: 'T-UP', event_ticker: 'T-UP-E', topic: 'crypto', title: 'Stale alert', basis: 'last_price', from: 0.2, to: 0.4, delta: 0.2, direction: 'up', model: null },
  { id: 'a7', ts: NOW - 100, iso: 'x', ticker: 'T-UP', event_ticker: 'T-UP-E', topic: 'crypto', title: 'Tiny move', basis: 'last_price', from: 0.5, to: 0.55, delta: 0.05, direction: 'up', model: null },
];

const journal = { trades: [{ id: 'j1', ticker: 'T-TRADED', strategy: 'swing-reversion' }] };

let passed = 0;
function check(name, fn) {
  try { fn(); passed += 1; console.log(`ok - ${name}`); }
  catch (e) { console.error(`FAIL - ${name}: ${e.message}`); process.exitCode = 1; }
}

const out = generateCandidates({ markets, alerts, journal, nowSec: NOW });

check('S1 fades an upswing by buying NO', () => {
  const c = out.candidates.find((x) => x.strategy === 'swing-reversion' && x.ticker === 'T-UP');
  assert.ok(c, 'candidate exists');
  assert.strictEqual(c.side, 'no');
  assert.strictEqual(c.price, 0.45);
  assert.strictEqual(c.count, PARAMS.s1.count);
  assert.strictEqual(c.hypothesis, 'H1');
});

check('S1 fades a downswing by buying YES', () => {
  const c = out.candidates.find((x) => x.strategy === 'swing-reversion' && x.ticker === 'T-DOWN');
  assert.ok(c);
  assert.strictEqual(c.side, 'yes');
  assert.strictEqual(c.price, 0.35);
});

check('S3 contrast arm trades WITH the move on the same trigger', () => {
  const c = out.candidates.find((x) => x.strategy === 'momentum-confirm' && x.ticker === 'T-UP');
  assert.ok(c);
  assert.strictEqual(c.side, 'yes');
  assert.strictEqual(c.hypothesis, 'H3');
});

check('S2 executes model edge when ask is cheap', () => {
  const c = out.candidates.find((x) => x.strategy === 'model-high-roi' && x.ticker === 'T-UP');
  assert.ok(c);
  assert.strictEqual(c.side, 'no');
  assert.strictEqual(c.price, 0.45);
  assert.strictEqual(c.hypothesis, 'H2');
});

check('S2 skips when the model side ask is above the cheap-ask cap', () => {
  const c = out.candidates.find((x) => x.strategy === 'model-high-roi' && x.ticker === 'T-DOWN');
  assert.ok(!c, 'T-DOWN model side (no @ 0.65) must be skipped');
});

check('illiquid book (ask 1.0) is skipped with reason, never filled', () => {
  assert.ok(!out.candidates.some((x) => x.ticker === 'T-ILLIQ'));
  assert.ok(out.skips.some((s) => s.ticker === 'T-ILLIQ' && /no_tradeable/.test(s.reason)));
});

check('resolved market is skipped', () => {
  assert.ok(!out.candidates.some((x) => x.ticker === 'T-RESOLVED'));
  assert.ok(out.skips.some((s) => s.ticker === 'T-RESOLVED' && /market_status_resolved/.test(s.reason)));
});

check('journal dedupe blocks re-entry', () => {
  assert.ok(!out.candidates.some((x) => x.ticker === 'T-TRADED'));
  assert.ok(out.skips.some((s) => s.ticker === 'T-TRADED' && /journal_dedupe/.test(s.reason)));
});

check('stale and sub-threshold alerts are excluded', () => {
  assert.ok(!out.candidates.some((x) => x.title === 'Stale alert'));
  assert.ok(!out.candidates.some((x) => x.title === 'Tiny move'));
});

check('every candidate carries reason and source links', () => {
  for (const c of out.candidates) {
    assert.ok(c.reason && c.reason.length > 10);
    assert.ok(c.kalshiUrl.startsWith('https://kalshi.com/'));
    assert.ok(c.apiUrl.includes('external-api.demo.kalshi.co'));
    assert.ok(c.price * c.count <= 5, 'notional cap');
  }
});

check('determinism: same input, same output', () => {
  const again = generateCandidates({ markets, alerts, journal, nowSec: NOW });
  assert.deepStrictEqual(again.candidates, out.candidates);
});

check('V2 mapping: buy YES -> side bid at ask price', () => {
  const p = buildOrderPayload({ ticker: 'X-1', side: 'yes', price: 0.45, count: 2, strategy: 'swing-reversion' });
  assert.strictEqual(p.side, 'bid');
  assert.strictEqual(p.price, '0.4500');
  assert.strictEqual(p.count, '2.00');
  assert.strictEqual(p.semantic.side, 'yes');
  assert.ok(p.client_order_id.startsWith('z6c13-swing-reversion-'));
});

check('V2 mapping: buy NO -> side ask at 1 minus NO ask', () => {
  const p = buildOrderPayload({ ticker: 'X-2', side: 'no', price: 0.45, count: 2, strategy: 'model-high-roi' });
  assert.strictEqual(p.side, 'ask');
  assert.strictEqual(p.price, '0.5500');
  assert.strictEqual(p.semantic.side, 'no');
});

check('V2 mapping: caps enforced (count, price, notional)', () => {
  assert.throws(() => buildOrderPayload({ ticker: 'X-3', side: 'yes', price: 0.4, count: 11 }), /count_out_of_range/);
  assert.throws(() => buildOrderPayload({ ticker: 'X-3', side: 'yes', price: 1.2, count: 1 }), /price_out_of_range/);
  assert.throws(() => buildOrderPayload({ ticker: 'X-3', side: 'yes', price: 0.9, count: 10 }), /notional_cap_exceeded/);
});

console.log(`\nstrategies.test: ${passed}/14 passed`);

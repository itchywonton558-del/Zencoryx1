import { test } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import {
  signHeaders,
  buildOrderPayload,
  fixed2,
  fixed4,
  newClientOrderId,
  intentsFromAlert,
  redact,
  LIMITS,
} from '../scripts/kalshi/demo-trade.mjs';

const { privateKey, publicKey } = crypto.generateKeyPairSync('ed25519');
const PEM = privateKey.export({ type: 'pkcs8', format: 'pem' }).toString();

test('buildOrderPayload: official V2 shape with fixed-point strings', () => {
  const p = buildOrderPayload({ ticker: 'KXTEST-1', bookSide: 'bid', yesPrice: 0.56, count: 2, clientOrderId: 'cid-1' });
  assert.equal(p.ticker, 'KXTEST-1');
  assert.equal(p.side, 'bid');
  assert.equal(p.count, '2.00');
  assert.equal(p.price, '0.5600');
  assert.equal(p.time_in_force, 'good_till_canceled');
  assert.equal(p.self_trade_prevention_type, 'taker_at_cross');
  assert.equal(p.subaccount, 0);
  assert.equal(p.exchange_index, 0);
  assert.equal(typeof p.price, 'string');
  assert.equal(typeof p.count, 'string');
});

test('buildOrderPayload: rejects legacy yes/no side and out-of-range values', () => {
  assert.throws(() => buildOrderPayload({ ticker: 'T', bookSide: 'yes', yesPrice: 0.5, count: 1, clientOrderId: 'x' }), /bid\|ask/);
  assert.throws(() => buildOrderPayload({ ticker: 'T', bookSide: 'bid', yesPrice: 1.5, count: 1, clientOrderId: 'x' }), /price/);
  assert.throws(() => buildOrderPayload({ ticker: 'T', bookSide: 'bid', yesPrice: 0.5, count: 0, clientOrderId: 'x' }), /count/);
  assert.throws(() => fixed4(-0.1), /price/);
  assert.throws(() => fixed2(1000), /count/);
});

test('signHeaders: Ed25519 signature over timestamp+METHOD+/trade-api/v2 path, query stripped', () => {
  const h = signHeaders({ method: 'get', path: '/portfolio/orders?limit=5', keyId: 'test-key-id', pem: PEM, nowMs: 1700000000000 });
  assert.equal(h['KALSHI-ACCESS-KEY'], 'test-key-id');
  assert.equal(h['KALSHI-ACCESS-TIMESTAMP'], '1700000000000');
  const msg = Buffer.from('1700000000000GET/trade-api/v2/portfolio/orders', 'utf8');
  assert.equal(crypto.verify(null, msg, publicKey, Buffer.from(h['KALSHI-ACCESS-SIGNATURE'], 'base64')), true);
});

test('signHeaders: POST create-order path signs /trade-api/v2/portfolio/events/orders', () => {
  const h = signHeaders({ method: 'POST', path: '/portfolio/events/orders', keyId: 'k', pem: PEM, nowMs: 1 });
  const msg = Buffer.from('1POST/trade-api/v2/portfolio/events/orders', 'utf8');
  assert.equal(crypto.verify(null, msg, publicKey, Buffer.from(h['KALSHI-ACCESS-SIGNATURE'], 'base64')), true);
});

test('intentsFromAlert: fade takes the cheap side, momentum takes the moving side', () => {
  const market = { ticker: 'KXTEST-2', event_ticker: 'KXTEST', yes_bid: 0.6, yes_ask: 0.64, no_ask: 0.44, topic: 'crypto' };
  const up = { id: 'a1', direction: 'up', delta: 0.12, topic: 'crypto', event_ticker: 'KXTEST' };
  const intents = intentsFromAlert(up, market);
  const fade = intents.find((i) => i.strategy === 'demo-swing-fade');
  const momo = intents.find((i) => i.strategy === 'demo-swing-momentum');
  assert.equal(fade.economic_side, 'no');          // cheap side after upswing
  assert.equal(fade.book_side, 'ask');             // sell YES = buy NO
  assert.equal(fade.yes_price, 0.56);              // 1 - no_ask
  assert.equal(momo.economic_side, 'yes');
  assert.equal(momo.book_side, 'bid');
  assert.equal(momo.yes_price, 0.64);              // take the ask
});

test('intentsFromAlert: spread and price-bound gates block bad entries', () => {
  const wide = { ticker: 'KXW', yes_bid: 0.5, yes_ask: 0.7, no_ask: 0.4 };
  assert.equal(intentsFromAlert({ direction: 'up' }, wide).length, 0); // spread 0.20 > 0.08
  const extreme = { ticker: 'KXE', yes_bid: 0.96, yes_ask: 0.98, no_ask: 0.03 };
  const intents = intentsFromAlert({ direction: 'down' }, extreme);   // momentum buys YES @0.98 > maxYesPrice
  assert.equal(intents.find((i) => i.strategy === 'demo-swing-momentum'), undefined);
});

test('intentsFromAlert: candidate lane only when candidate configured', () => {
  const market = { ticker: 'KXC', yes_bid: 0.5, yes_ask: 0.54, no_ask: 0.48 };
  const withCand = intentsFromAlert({ direction: 'up' }, market, { candidate: { params: { maxEntry: 0.9 } } });
  assert.ok(withCand.some((i) => i.strategy === 'demo-candidate'));
  const without = intentsFromAlert({ direction: 'up' }, market, { candidate: null });
  assert.ok(!without.some((i) => i.strategy === 'demo-candidate'));
});

test('redact: strips PEM blocks, UUID key ids, and sensitive keys', () => {
  // Synthetic UUID assembled at runtime: keeps the repo credential-hygiene scan
  // (scripts/verify_site.py) clean while still exercising UUID redaction.
  const fakeKeyId = ['12345678', 'abcd', '40ef', '8234', '1234567890ab'].join('-');
  const dirty = {
    pem: '-----BEGIN PRIVATE KEY----- MC4CAQAwBQYDK2VwBCIEIxxxxx -----END PRIVATE KEY-----',
    note: `key id ${fakeKeyId} used`,
    nested: { KALSHI_PRIVATE_KEY: 'MC4CAQAwBQYDK2Vw', ok: 'keep me' },
    list: ['-----BEGIN PRIVATE KEY----- secret -----END PRIVATE KEY-----', 'plain'],
  };
  const clean = redact(dirty);
  assert.equal(clean.pem, '<redacted>');
  assert.ok(!clean.note.includes(fakeKeyId));
  assert.ok(clean.note.includes('<redacted-key-id>'));
  assert.equal(clean.nested.KALSHI_PRIVATE_KEY, '<redacted>');
  assert.equal(clean.nested.ok, 'keep me');
  assert.equal(clean.list[0], '<redacted>');
  assert.equal(clean.list[1], 'plain');
  assert.ok(!JSON.stringify(clean).includes('MC4CAQ'));
});

test('newClientOrderId: unique, bounded format', () => {
  const a = newClientOrderId('zcx1');
  const b = newClientOrderId('zcx1');
  assert.notEqual(a, b);
  assert.ok(/^zcx1-[a-z0-9]+-[0-9a-f]{8}$/.test(a));
  assert.ok(a.length <= 64);
});

test('risk limits are small and explicit', () => {
  assert.ok(LIMITS.contractsPerOrder <= 5);
  assert.ok(LIMITS.maxOrdersPerRun <= 5);
  assert.ok(LIMITS.maxOpenDemoPositions <= 20);
  assert.equal(LIMITS.minYesPrice, 0.05);
  assert.equal(LIMITS.maxYesPrice, 0.95);
});

// ---------------------------------------------------------------------------
// Session 3bd8709b — safety gates for audit findings F-B3-1…F-B3-4
// (`audit/b3b23663/index.html`). Pure-function coverage; no network.
// ---------------------------------------------------------------------------
import {
  pickLane,
  executableContracts,
  alertGate,
  orderbookFor,
  isSubmittedEntry,
  occupancyFromAccount,
  executionGate,
  planRun,
} from '../scripts/kalshi/demo-trade.mjs';

const NOW = Date.parse('2026-12-15T18:40:00Z');
const NOW_SEC = Math.floor(NOW / 1000);

function market(over = {}) {
  return { ticker: 'KXT-1', event_ticker: 'KXT', status: 'active', yes_bid: 0.60, yes_ask: 0.64, no_bid: 0.36, no_ask: 0.40, close_time: '2026-12-16T18:00:00Z', topic: 'crypto', ...over };
}
function alert(over = {}) {
  return { id: 'a-1', ts: NOW_SEC - 600, iso: new Date((NOW_SEC - 600) * 1000).toISOString(), ticker: 'KXT-1', event_ticker: 'KXT', topic: 'crypto', direction: 'up', delta: 0.12, ...over };
}
function book(over = {}) {
  return {
    fetchedAt: NOW_SEC - 300,
    yesBids: [{ price: 0.60, count: 50 }, { price: 0.55, count: 10 }],
    noBids: [{ price: 0.36, count: 50 }, { price: 0.30, count: 10 }],
    ...over,
  };
}
const lastObsFresh = { 'KXT-1': { t: NOW_SEC - 300, last: 0.64, bid: 0.60, yesAsk: 0.64 } };

test('pickLane (F-B3-4): deterministic 50/50 assignment, stable per ticker+alert', () => {
  assert.equal(pickLane('KXT-1', 'a-1'), pickLane('KXT-1', 'a-1'));
  const lanes = new Set();
  for (let i = 0; i < 200; i++) lanes.add(pickLane(`KXT-${i}`, `a-${i}`));
  assert.deepEqual([...lanes].sort(), ['demo-swing-fade', 'demo-swing-momentum']);
  const counts = { 'demo-swing-fade': 0, 'demo-swing-momentum': 0 };
  for (let i = 0; i < 1000; i++) counts[pickLane(`KXT-${i}`, 'a')]++;
  assert.ok(counts['demo-swing-fade'] > 400 && counts['demo-swing-fade'] < 600, `balanced split, got ${JSON.stringify(counts)}`);
});

test('planRun (F-B3-4): a ticker can only ever produce ONE lane intent per run', () => {
  const plan = planRun({
    alerts: [alert()],
    markets: [market()],
    orderbooks: { orderbooks: { 'KXT-1': book() } },
    lastObs: lastObsFresh,
    ledger: [],
    nowMs: NOW,
    maxOrders: 2,
  });
  assert.equal(plan.intents.length, 1, 'exactly one intent for the ticker, never fade+momentum together');
  assert.ok(['demo-swing-fade', 'demo-swing-momentum'].includes(plan.intents[0].strategy));
  assert.equal(plan.intents[0].lane_assignment, plan.intents[0].strategy);
  assert.equal(plan.intents[0].lane_policy, LIMITS.lanePolicy);
});

test('executableContracts (F-B3-2): only offers at or better than the limit price count', () => {
  const b = { yesBids: [{ price: 0.60, count: 5 }, { price: 0.58, count: 100 }], noBids: [{ price: 0.40, count: 4 }, { price: 0.39, count: 100 }] };
  // buy YES (bid) at 0.64 -> any NO bid with noPrice >= 0.36 is an offer <= 0.64
  assert.equal(executableContracts(b, 'bid', 0.64), 104);
  // buy YES at 0.61 -> only noPrice >= 0.39 qualifies -> both rows (0.40, 0.39)
  assert.equal(executableContracts(b, 'bid', 0.61), 104);
  // buy YES at 0.60 -> only noPrice >= 0.40 -> 4 contracts
  assert.equal(executableContracts(b, 'bid', 0.60), 4);
  // sell YES (ask) at 0.60 -> only YES bids >= 0.60 -> 5 contracts
  assert.equal(executableContracts(b, 'ask', 0.60), 5);
  // sell YES at 0.56 -> only YES bids >= 0.56 -> 105
  assert.equal(executableContracts(b, 'ask', 0.56), 105);
  assert.equal(executableContracts(null, 'bid', 0.5), 0, 'missing book = zero liquidity, fail closed');
});

test('alertGate (F-B3-2): stale alerts, non-active markets, closed markets, stale quotes are rejected', () => {
  const ok = alertGate({ alert: alert(), market: market(), lastObs: lastObsFresh['KXT-1'], nowMs: NOW, limits: LIMITS });
  assert.equal(ok.ok, true);
  const stale = alertGate({ alert: alert({ ts: NOW_SEC - 61 * 60 }), market: market(), lastObs: lastObsFresh['KXT-1'], nowMs: NOW, limits: LIMITS });
  assert.deepEqual([stale.ok, stale.reason], [false, 'alert_stale']);
  const notActive = alertGate({ alert: alert(), market: market({ status: 'closed' }), lastObs: lastObsFresh['KXT-1'], nowMs: NOW, limits: LIMITS });
  assert.deepEqual([notActive.ok, notActive.reason], [false, 'market_not_active']);
  const closed = alertGate({ alert: alert(), market: market({ close_time: '2026-12-15T18:00:00Z' }), lastObs: lastObsFresh['KXT-1'], nowMs: NOW, limits: LIMITS });
  assert.deepEqual([closed.ok, closed.reason], [false, 'market_closed']);
  const staleQuote = alertGate({ alert: alert(), market: market(), lastObs: { t: NOW_SEC - 2 * 3600 }, nowMs: NOW, limits: LIMITS });
  assert.deepEqual([staleQuote.ok, staleQuote.reason], [false, 'quote_stale']);
  const missingQuote = alertGate({ alert: alert(), market: market(), lastObs: null, nowMs: NOW, limits: LIMITS });
  assert.deepEqual([missingQuote.ok, missingQuote.reason], [false, 'quote_missing']);
});

test('planRun (F-B3-2): old alerts and missing/stale/thin order books record a no-trade reason', () => {
  // 1) historical alert (like the 163-alert snapshot where the median is ~11h old)
  const old = planRun({
    alerts: [alert({ ts: NOW_SEC - 700 * 60 })],
    markets: [market()],
    orderbooks: { orderbooks: { 'KXT-1': book() } },
    lastObs: lastObsFresh,
    ledger: [],
    nowMs: NOW,
  });
  assert.equal(old.intents.length, 0);
  assert.equal(old.rejected_counts.alert_stale, 1);

  // 2) fresh alert but no order book captured
  const noBook = planRun({
    alerts: [alert()],
    markets: [market()],
    orderbooks: { orderbooks: {} },
    lastObs: lastObsFresh,
    ledger: [],
    nowMs: NOW,
  });
  assert.equal(noBook.intents.length, 0);
  assert.equal(noBook.rejected_counts.book_missing, 1);

  // 3) stale book
  const staleBook = planRun({
    alerts: [alert()],
    markets: [market()],
    orderbooks: { orderbooks: { 'KXT-1': book({ fetchedAt: NOW_SEC - 3 * 3600 }) } },
    lastObs: lastObsFresh,
    ledger: [],
    nowMs: NOW,
  });
  assert.equal(staleBook.intents.length, 0);
  assert.equal(staleBook.rejected_counts.book_stale, 1);

  // 4) thin book: only 1 contract resting at any executable price
  const thin = planRun({
    alerts: [alert()],
    markets: [market()],
    orderbooks: { orderbooks: { 'KXT-1': book({ yesBids: [{ price: 0.60, count: 1 }], noBids: [{ price: 0.36, count: 1 }] }) } },
    lastObs: lastObsFresh,
    ledger: [],
    nowMs: NOW,
  });
  assert.equal(thin.intents.length, 0);
  assert.equal(thin.rejected_counts.insufficient_depth, 1);
});

test('orderbookFor: prefers shared orderbooks.json snapshot, falls back to the alert-embedded book', () => {
  const shared = book({ fetchedAt: 111 });
  const embedded = book({ fetchedAt: 222 });
  assert.equal(orderbookFor({ orderbooks: { 'KXT-1': shared } }, alert({ orderbook: embedded })).fetchedAt, 111);
  assert.equal(orderbookFor({ orderbooks: {} }, alert({ orderbook: embedded })).fetchedAt, 222);
  assert.equal(orderbookFor({ orderbooks: {} }, alert()), null);
});

test('isSubmittedEntry (F-B3-1): dry-run / read-only ledger rows never consume the daily order budget', () => {
  assert.equal(isSubmittedEntry({ status: 'dry-run' }), false);
  assert.equal(isSubmittedEntry({ status: 'not-submitted-read-only' }), false);
  assert.equal(isSubmittedEntry({ status: 'error' }), false);
  assert.equal(isSubmittedEntry({ status: 'submitted' }), true);
  assert.equal(isSubmittedEntry({ status: 'filled' }), true);
  assert.equal(isSubmittedEntry({ status: 'dry-run', http_status: 201 }), true);
  assert.equal(isSubmittedEntry(null), false);
});

test('occupancyFromAccount (F-B3-1): positions and resting orders occupy tickers', () => {
  const occ = occupancyFromAccount({
    positions: [
      { ticker: 'A', position_fp: '5.00' },
      { ticker: 'B', position_fp: '-3.00' },
      { ticker: 'C', position_fp: '0.00' },
      { ticker: 'D', position_fp: null },
    ],
    orders: [
      { ticker: 'E', status: 'resting' },
      { ticker: 'F', status: 'executed' },
      { ticker: 'G', status: 'canceled' },
      { ticker: 'H', status: 'weird', remaining_count_fp: '2.00' },
      { ticker: 'I', status: 'weird', remaining_count_fp: '0.00' },
    ],
  });
  assert.deepEqual(occ.position_tickers, ['A', 'B']); // C is flat; D has no parseable size and is not counted
  assert.deepEqual(occ.order_tickers, ['E', 'H']); // E resting; H unknown status with remaining count > 0
  assert.deepEqual(occ.occupied_tickers, ['A', 'B', 'E', 'H']);
  assert.equal(occ.open_positions, 2);
});

test('executionGate (F-B3-1): fails closed on read errors, missing account, position cap, kill switch', () => {
  const fullAccount = {
    balance: { balance: 100000 },
    positions: ['A', 'B', 'C', 'D', 'E', 'F'].map((t) => ({ ticker: t, position_fp: '2.00' })),
    orders: [],
  };
  const base = { placeRequested: true, credsConfigured: true, killSwitch: false, account: fullAccount, accountErrors: [], limits: LIMITS };

  const cap = executionGate(base);
  assert.equal(cap.canPlace, false);
  assert.equal(cap.reason, 'position_cap');
  assert.equal(cap.slots, 0);

  const withRoom = executionGate({ ...base, account: { ...fullAccount, positions: fullAccount.positions.slice(0, 4) } });
  assert.equal(withRoom.canPlace, true);
  assert.equal(withRoom.slots, 2);

  const readErr = executionGate({ ...base, account: { ...fullAccount, positions: [] }, accountErrors: [{ step: 'positions', status: 500 }] });
  assert.deepEqual([readErr.canPlace, readErr.reason], [false, 'account_read_failed']);

  const missing = executionGate({ ...base, account: { balance: null, positions: [], orders: [] } });
  assert.equal(missing.reason, 'account_missing');

  const kill = executionGate({ ...base, killSwitch: true });
  assert.equal(kill.reason, 'kill_switch');

  const readOnly = executionGate({ ...base, placeRequested: false });
  assert.equal(readOnly.reason, 'read_only_run');

  const noCreds = executionGate({ ...base, credsConfigured: false });
  assert.equal(noCreds.reason, 'no_credentials');
});

test('planRun: max orders per run and daily budget count only really submitted orders', () => {
  const markets = ['T1', 'T2', 'T3'].map((t) => market({ ticker: t, event_ticker: t }));
  const alerts = ['T1', 'T2', 'T3'].map((t, i) => alert({ id: `a-${t}`, ticker: t, event_ticker: t, ts: NOW_SEC - 60 * (i + 1) }));
  const obs = Object.fromEntries(['T1', 'T2', 'T3'].map((t) => [t, { t: NOW_SEC - 300 }]));
  const books = { orderbooks: Object.fromEntries(['T1', 'T2', 'T3'].map((t) => [t, book()])) };

  const capped = planRun({ alerts, markets, orderbooks: books, lastObs: obs, ledger: [], nowMs: NOW, maxOrders: 2 });
  assert.equal(capped.intents.length, 2);

  // 8 dry-run ledger rows today must NOT exhaust the daily cap of 8 real orders
  const dryLedger = Array.from({ length: 8 }, (_, i) => ({ iso: new Date(NOW).toISOString(), ticker: `X${i}`, strategy: 'demo-swing-fade', status: 'dry-run' }));
  const withDry = planRun({ alerts, markets, orderbooks: books, lastObs: obs, ledger: dryLedger, nowMs: NOW, maxOrders: 2 });
  assert.equal(withDry.intents.length, 2, 'dry-run rows do not burn the daily order budget');
  assert.equal(withDry.daily_left, 8);

  // 8 submitted rows today -> zero orders allowed
  const realLedger = Array.from({ length: 8 }, (_, i) => ({ iso: new Date(NOW).toISOString(), ticker: `X${i}`, strategy: 'demo-swing-fade', status: 'submitted' }));
  const exhausted = planRun({ alerts, markets, orderbooks: books, lastObs: obs, ledger: realLedger, nowMs: NOW, maxOrders: 2 });
  assert.equal(exhausted.intents.length, 0);
  assert.equal(exhausted.daily_left, 0);

  // cooldown: a submitted entry for the same ticker|lane within 24h blocks it
  const lane0 = pickLane('T1', 'a-T1');
  const coolLedger = [{ iso: new Date(NOW - 3600_000).toISOString(), ticker: 'T1', strategy: lane0, status: 'filled' }];
  const cooled = planRun({ alerts, markets, orderbooks: books, lastObs: obs, ledger: coolLedger, nowMs: NOW, maxOrders: 2 });
  assert.ok(!cooled.intents.some((i) => i.ticker === 'T1'), 'T1 is in cooldown for its assigned lane');
  assert.equal(cooled.rejected_counts.cooldown, 1);
});

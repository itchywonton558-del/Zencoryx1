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
  assert.equal(fade.outcome_price, 0.44);          // economic NO ask
  assert.equal(fade.yes_price, 0.56);              // V2 YES price = 1 - no_ask
  assert.equal(buildOrderPayload({ ticker: fade.ticker, bookSide: fade.book_side, yesPrice: fade.yes_price, count: fade.count, clientOrderId: 'fade-1' }).price, '0.5600');
  assert.equal(momo.economic_side, 'yes');
  assert.equal(momo.book_side, 'bid');
  assert.equal(momo.outcome_price, 0.64);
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

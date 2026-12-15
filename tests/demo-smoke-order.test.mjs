// Offline unit tests for tools/demo_smoke_trade.mjs buildV2OrderPayload().
// Pinned to the official Kalshi Create Order (V2) request-body reference:
//   https://docs.kalshi.com/api-reference/orders/create-order-v2
//   body: ticker, side ("bid"|"ask"), count ("10.00"), price ("0.5600"),
//         time_in_force, self_trade_prevention_type, client_order_id (optional)
// The `_fp` / `_dollars` suffixes appear in RESPONSES (fill_count_fp, etc.),
// never in this request body. No network call, no key material is used.
import test from 'node:test';
import assert from 'node:assert/strict';
import { buildV2OrderPayload } from '../tools/demo_smoke_trade.mjs';

test('builds the official V2 body field names count/price (not count_fp/price_dollars)', () => {
  const body = buildV2OrderPayload({ ticker: 'KXBTCY-27JAN0100-B42500', side: 'bid', priceDollars: 0.26, count: 1 });
  assert.equal(body.count, '1.00');
  assert.equal(body.price, '0.2600');
  assert.equal(body.time_in_force, 'good_till_canceled');
  assert.equal(body.self_trade_prevention_type, 'taker_at_cross');
  assert.equal('count_fp' in body, false);
  assert.equal('price_dollars' in body, false);
  assert.deepEqual(Object.keys(body).sort(), [
    'client_order_id',
    'count',
    'price',
    'self_trade_prevention_type',
    'side',
    'ticker',
    'time_in_force',
  ]);
});

test('accepts both V2 single-book sides (bid|ask) and rejects yes/no', () => {
  const ask = buildV2OrderPayload({ ticker: 'KXTEST-1', side: 'ask', priceDollars: 0.65, count: 3 });
  assert.equal(ask.side, 'ask');
  assert.equal(ask.count, '3.00');
  assert.equal(ask.price, '0.6500');
  assert.throws(() => buildV2OrderPayload({ ticker: 'KXTEST-1', side: 'yes', priceDollars: 0.4, count: 1 }), /bid.*ask/);
  assert.throws(() => buildV2OrderPayload({ ticker: 'KXTEST-1', side: 'no', priceDollars: 0.4, count: 1 }), /bid.*ask/);
});

test('enforces the smoke-tool guardrails (count 1..10, price 0.01..0.99, notional <= $5.00)', () => {
  assert.throws(() => buildV2OrderPayload({ ticker: 'KXTEST-1', side: 'bid', priceDollars: 0.5, count: 0 }), /1\.\.10/);
  assert.throws(() => buildV2OrderPayload({ ticker: 'KXTEST-1', side: 'bid', priceDollars: 0.5, count: 11 }), /1\.\.10/);
  assert.throws(() => buildV2OrderPayload({ ticker: 'KXTEST-1', side: 'bid', priceDollars: 0.5, count: 1.5 }), /1\.\.10/);
  assert.throws(() => buildV2OrderPayload({ ticker: 'KXTEST-1', side: 'bid', priceDollars: 0, count: 1 }), /between 0\.01 and 0\.99/);
  assert.throws(() => buildV2OrderPayload({ ticker: 'KXTEST-1', side: 'bid', priceDollars: 1, count: 1 }), /between 0\.01 and 0\.99/);
  assert.throws(() => buildV2OrderPayload({ ticker: 'KXTEST-1', side: 'bid', priceDollars: 0.6, count: 10 }), /\$5\.00 max/);
  assert.throws(() => buildV2OrderPayload({ ticker: '', side: 'bid', priceDollars: 0.5, count: 1 }), /ticker is required/);
});

test('client_order_id obeys the documented alphabet and 64-character limit', () => {
  const ok = buildV2OrderPayload({ ticker: 'KXTEST-1', side: 'bid', priceDollars: 0.5, count: 1, clientOrderId: 'aZ09_:-+=/ok' });
  assert.equal(ok.client_order_id, 'aZ09_:-+=/ok');
  const auto = buildV2OrderPayload({ ticker: 'KXTEST-1', side: 'bid', priceDollars: 0.5, count: 1 });
  assert.match(auto.client_order_id, /^zencoryx-smoke-[0-9a-f-]{36}$/);
  assert.ok(auto.client_order_id.length <= 64);
  assert.throws(() => buildV2OrderPayload({ ticker: 'KXTEST-1', side: 'bid', priceDollars: 0.5, count: 1, clientOrderId: 'has space' }), /64 characters/);
  assert.throws(() => buildV2OrderPayload({ ticker: 'KXTEST-1', side: 'bid', priceDollars: 0.5, count: 1, clientOrderId: 'x'.repeat(65) }), /64 characters/);
});

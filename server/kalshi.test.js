/**
 * Unit test: generate a throwaway Ed25519 key, sign requests, verify signatures
 * and V2 order payload normalization.
 * Run: node server/kalshi.test.js  (no network, no real credentials)
 */
const assert = require('assert');
const crypto = require('crypto');
const { signRequest } = require('./kalshi');
const { signedPathFor, signedHeaders } = require('../api/a9-signing');
const { buildV2OrderPayload } = require('../api/a9-order');

const { privateKey, publicKey } = crypto.generateKeyPairSync('ed25519');
const timestamp = String(Date.now());
const method = 'GET';
const path = '/trade-api/v2/portfolio/balance';
const sig = signRequest(privateKey, timestamp, method, path);
const message = Buffer.from(`${timestamp}${method}${path}`, 'utf-8');
const ok = crypto.verify(null, message, publicKey, Buffer.from(sig, 'base64'));
assert.strictEqual(ok, true, 'Ed25519 signature must verify');
console.log('PASS: Ed25519 signature verifies');

// Query-string stripping: signing with ?limit=5 must equal signing without it.
const sigQ = signRequest(privateKey, timestamp, method, path + '?limit=5');
assert.strictEqual(sig, sigQ, 'query string must be stripped before signing');
console.log('PASS: query string stripped before signing');

// api/a9-signing: must always include /trade-api/v2 prefix and strip query strings.
const demoBase = 'https://external-api.demo.kalshi.co/trade-api/v2';
assert.strictEqual(signedPathFor(demoBase, '/portfolio/balance'), '/trade-api/v2/portfolio/balance');
assert.strictEqual(signedPathFor(demoBase, '/portfolio/orders?limit=5'), '/trade-api/v2/portfolio/orders');
assert.strictEqual(signedPathFor(demoBase, '/trade-api/v2/portfolio/events/orders?x=1'), '/trade-api/v2/portfolio/events/orders');
const pem = privateKey.export({ type: 'pkcs8', format: 'pem' });
const hdrs = signedHeaders('POST', '/portfolio/events/orders?foo=bar', {
  keyId: 'test-key-id',
  privateKeyPem: pem,
  base: demoBase,
  configured: true,
});
const a9Msg = Buffer.from(`${hdrs['KALSHI-ACCESS-TIMESTAMP']}POST/trade-api/v2/portfolio/events/orders`, 'utf8');
assert.strictEqual(crypto.verify(null, a9Msg, publicKey, Buffer.from(hdrs['KALSHI-ACCESS-SIGNATURE'], 'base64')), true, 'a9 signing must sign /trade-api/v2 path without query');
console.log('PASS: api/a9-signing includes /trade-api/v2 prefix and strips query');

// api/a9-order: V2 single-book bid/ask normalization and fixed-point strings.
const pYes = buildV2OrderPayload({ ticker: 'KXTEST-1', side: 'yes', action: 'buy', count: 2, price: 0.4 });
assert.strictEqual(pYes.side, 'bid');
assert.strictEqual(pYes.count, '2.00');
assert.strictEqual(pYes.price, '0.4000');
const pNo = buildV2OrderPayload({ ticker: 'KXTEST-1', side: 'no', action: 'buy', count: 3, price: 0.35 });
assert.strictEqual(pNo.side, 'ask');
assert.strictEqual(pNo.count, '3.00');
assert.strictEqual(pNo.price, '0.6500');
const pBid = buildV2OrderPayload({ ticker: 'KXTEST-1', side: 'bid', count: 5, price: 0.56 });
assert.strictEqual(pBid.side, 'bid');
assert.strictEqual(pBid.count, '5.00');
assert.strictEqual(pBid.price, '0.5600');
assert.strictEqual(buildV2OrderPayload({ ticker: 'KXTEST-1', side: 'invalid', count: 1, price: 0.5 }), null);
console.log('PASS: api/a9-order V2 single-book normalization verified');

console.log('All kalshi signing tests passed.');

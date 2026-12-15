import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import {
  ApiError,
  DEMO_BASE_URL,
  assertTicker,
  demoBaseUrl,
  kalshiRequest,
  loadPrivateKey,
  signRequest,
} from '../backend/lib/kalshi.mjs';

test('demoBaseUrl accepts only official demo Trade API roots', () => {
  assert.equal(demoBaseUrl(''), DEMO_BASE_URL);
  assert.equal(demoBaseUrl('https://demo-api.kalshi.co/trade-api/v2/'), 'https://demo-api.kalshi.co/trade-api/v2');
  for (const hostile of [
    'https://external-api.kalshi.com/trade-api/v2',
    'https://example.com/trade-api/v2',
    'http://external-api.demo.kalshi.co/trade-api/v2',
  ]) {
    assert.throws(() => demoBaseUrl(hostile), (error) => error instanceof ApiError && error.code === 'demo_host_required');
  }
});

test('Ed25519 signature verifies and excludes query parameters', () => {
  const { privateKey, publicKey } = crypto.generateKeyPairSync('ed25519');
  const timestamp = '1797290000000';
  const signature = signRequest(privateKey, timestamp, 'get', '/trade-api/v2/portfolio/balance?limit=5');
  const message = Buffer.from(`${timestamp}GET/trade-api/v2/portfolio/balance`);
  assert.equal(crypto.verify(null, message, publicKey, Buffer.from(signature, 'base64')), true);
  assert.notEqual(signature, signRequest(privateKey, timestamp, 'POST', '/trade-api/v2/portfolio/balance'));
});

test('PEM loader accepts escaped newlines and rejects unsupported keys', () => {
  const { privateKey } = crypto.generateKeyPairSync('ed25519');
  const pem = privateKey.export({ type: 'pkcs8', format: 'pem' });
  assert.equal(loadPrivateKey(pem.replace(/\n/g, '\\n')).asymmetricKeyType, 'ed25519');
  const ec = crypto.generateKeyPairSync('ec', { namedCurve: 'prime256v1' }).privateKey;
  assert.throws(() => loadPrivateKey(ec.export({ type: 'pkcs8', format: 'pem' })), /Ed25519 or RSA/);
});

test('kalshiRequest signs full API path, omits query in signature, and parses JSON', async () => {
  const { privateKey, publicKey } = crypto.generateKeyPairSync('ed25519');
  process.env.KALSHI_KEY_ID = 'test-key-id';
  process.env.KALSHI_PRIVATE_KEY = privateKey.export({ type: 'pkcs8', format: 'pem' });
  let observed;
  const result = await kalshiRequest('/portfolio/balance?limit=5', {
    signed: true,
    fetchImpl: async (url, init) => {
      observed = { url: String(url), init };
      return new Response(JSON.stringify({ balance: 10000 }), { status: 200, headers: { 'Content-Type': 'application/json' } });
    },
  });
  assert.equal(result.data.balance, 10000);
  assert.equal(observed.url, `${DEMO_BASE_URL}/portfolio/balance?limit=5`);
  const headers = observed.init.headers;
  const message = Buffer.from(`${headers['KALSHI-ACCESS-TIMESTAMP']}GET/trade-api/v2/portfolio/balance`);
  assert.equal(crypto.verify(null, message, publicKey, Buffer.from(headers['KALSHI-ACCESS-SIGNATURE'], 'base64')), true);
  delete process.env.KALSHI_KEY_ID;
  delete process.env.KALSHI_PRIVATE_KEY;
});

test('ticker validation blocks path traversal and unexpected characters', () => {
  assert.equal(assertTicker('kxbtc-26dec14'), 'KXBTC-26DEC14');
  assert.equal(assertTicker('KXAAAGASM-26DEC31-3.10'), 'KXAAAGASM-26DEC31-3.10');
  assert.throws(() => assertTicker('A..B'), /Invalid ticker/);
  for (const bad of ['', '../balance', 'ABC/DEF', 'ABC?x=1', 'A B']) {
    assert.throws(() => assertTicker(bad), /Invalid ticker/);
  }
});

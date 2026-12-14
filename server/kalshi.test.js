/**
 * Unit test: generate a throwaway Ed25519 key, sign a request, verify signature.
 * Run: node server/kalshi.test.js  (no network, no real credentials)
 */
const crypto = require('crypto');
const { signRequest } = require('./kalshi');

const { privateKey, publicKey } = crypto.generateKeyPairSync('ed25519');
const timestamp = String(Date.now());
const method = 'GET';
const path = '/trade-api/v2/portfolio/balance';
const sig = signRequest(privateKey, timestamp, method, path);
const message = Buffer.from(`${timestamp}${method}${path}`, 'utf-8');
const ok = crypto.verify(null, message, publicKey, Buffer.from(sig, 'base64'));
console.log(ok ? 'PASS: Ed25519 signature verifies' : 'FAIL: signature does not verify');
if (!ok) process.exit(1);

// Query-string stripping: signing with ?limit=5 must equal signing without it.
const sigQ = signRequest(privateKey, timestamp, method, path + '?limit=5');
console.log(sig === sigQ ? 'PASS: query string stripped before signing' : 'FAIL: query string not stripped');
if (sig !== sigQ) process.exit(1);
console.log('All kalshi signing tests passed.');

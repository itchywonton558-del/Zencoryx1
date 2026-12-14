/**
 * Kalshi demo API client — Ed25519 signing per official docs.
 * Source: https://docs.kalshi.com/getting_started/quick_start_authenticated_requests
 * - Headers: KALSHI-ACCESS-KEY, KALSHI-ACCESS-TIMESTAMP (ms), KALSHI-ACCESS-SIGNATURE (base64)
 * - Signature input: timestamp + METHOD + path (path WITHOUT query string)
 * - Ed25519 signs directly; RSA uses RSA-PSS/SHA-256.
 * - Timestamp must be within 30s of Kalshi clock.
 * NEVER hardcode the private key here. Read from env: KALSHI_KEY_ID, KALSHI_PRIVATE_KEY.
 */
const crypto = require('crypto');

const BASE_URL = process.env.KALSHI_BASE_URL || 'https://external-api.demo.kalshi.co/trade-api/v2';

function loadPrivateKey(pem) {
  if (!pem) return null;
  const normalized = pem.includes('\\n') ? pem.replace(/\\n/g, '\n') : pem;
  return crypto.createPrivateKey(normalized);
}

function signRequest(privateKey, timestamp, method, path) {
  const pathWithoutQuery = String(path).split('?')[0];
  const message = Buffer.from(`${timestamp}${method}${pathWithoutQuery}`, 'utf-8');
  const type = privateKey.asymmetricKeyType; // 'ed25519' or 'rsa'
  let signature;
  if (type === 'ed25519') {
    signature = crypto.sign(null, message, privateKey);
  } else if (type === 'rsa') {
    signature = crypto.sign('sha256', message, {
      key: privateKey,
      padding: crypto.constants.RSA_PKCS1_PSS_PADDING,
      saltLength: crypto.constants.RSA_PSS_SALTLEN_DIGEST,
    });
  } else {
    throw new Error(`Unsupported key type: ${type}`);
  }
  return signature.toString('base64');
}

function authHeaders(keyId, privateKey, method, fullPath) {
  const timestamp = String(Date.now());
  const signature = signRequest(privateKey, timestamp, method, fullPath);
  return {
    'KALSHI-ACCESS-KEY': keyId,
    'KALSHI-ACCESS-TIMESTAMP': timestamp,
    'KALSHI-ACCESS-SIGNATURE': signature,
    'Content-Type': 'application/json',
  };
}

async function kalshiFetch(path, { method = 'GET', body = null, keyId, privateKey } = {}) {
  const url = new URL(BASE_URL.replace(/\/$/, '') + path);
  const fullPath = url.pathname; // sign path WITHOUT query string (official spec)
  const headers = keyId && privateKey ? authHeaders(keyId, privateKey, method, fullPath) : { 'Content-Type': 'application/json' };
  const res = await fetch(url.toString(), {
    method,
    headers,
    body: body ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  let json = null;
  try { json = text ? JSON.parse(text) : null; } catch { json = { raw: text }; }
  return { status: res.status, ok: res.ok, json };
}

module.exports = { BASE_URL, loadPrivateKey, signRequest, authHeaders, kalshiFetch };

// Shared server-side signing helper. Never import this into browser code.
// Official docs: https://docs.kalshi.com/getting_started/quick_start_authenticated_requests
const crypto = require('crypto');

function signingConfig() {
  const keyId = process.env.KALSHI_KEY_ID || process.env.KALSHI_API_KEY_ID;
  let privateKeyPem = process.env.KALSHI_PRIVATE_KEY_PEM || process.env.KALSHI_PRIVATE_KEY || '';
  if (privateKeyPem.includes('\\n')) privateKeyPem = privateKeyPem.replace(/\\n/g, '\n');
  const base = (process.env.KALSHI_BASE_URL || 'https://external-api.demo.kalshi.co/trade-api/v2').replace(/\/+$/, '');
  return { keyId, privateKeyPem, base, configured: Boolean(keyId && privateKeyPem) };
}

function signPathFor(base, path) {
  // Official spec: sign full URL path from API root (e.g. /trade-api/v2/portfolio/balance), without query string.
  const raw = String(path || '');
  if (raw.startsWith('/trade-api/')) return raw.split('?')[0];
  const rel = raw.startsWith('/') ? raw : '/' + raw;
  return new URL(String(base).replace(/\/+$/, '') + rel).pathname;
}
const signedPathFor = signPathFor;

function signedHeaders(method, path, overrides) {
  const cfg = overrides || signingConfig();
  if (!cfg.configured) throw new Error('Kalshi signing credentials are not configured');
  const key = crypto.createPrivateKey(cfg.privateKeyPem);
  const timestamp = String(Date.now());
  const signPath = signPathFor(cfg.base, path);
  const message = Buffer.from(timestamp + method.toUpperCase() + signPath, 'utf8');
  let signature;
  if (key.asymmetricKeyType === 'ed25519') {
    signature = crypto.sign(null, message, key).toString('base64');
  } else {
    signature = crypto.sign('sha256', message, {
      key,
      padding: crypto.constants.RSA_PKCS1_PSS_PADDING,
      saltLength: crypto.constants.RSA_PSS_SALTLEN_DIGEST
    }).toString('base64');
  }
  return {
    'KALSHI-ACCESS-KEY': cfg.keyId,
    'KALSHI-ACCESS-TIMESTAMP': timestamp,
    'KALSHI-ACCESS-SIGNATURE': signature,
    'Content-Type': 'application/json'
  };
}

async function signedFetch(method, path, body) {
  const cfg = signingConfig();
  if (!cfg.configured) return null;
  const r = await fetch(cfg.base + path, {
    method,
    headers: signedHeaders(method, path),
    body: body == null ? undefined : JSON.stringify(body)
  });
  return { status: r.status, body: await r.text() };
}

module.exports = { signingConfig, signPathFor, signedPathFor, signedHeaders, signedFetch };

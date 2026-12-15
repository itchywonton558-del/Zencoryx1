import crypto from 'node:crypto';

// Official environment reference:
// https://docs.kalshi.com/getting_started/api_environments
export const DEMO_BASE_URL = 'https://external-api.demo.kalshi.co/trade-api/v2';
export const DEMO_BASE_URLS = new Set([
  DEMO_BASE_URL,
  'https://demo-api.kalshi.co/trade-api/v2',
]);

export class ApiError extends Error {
  constructor(status, code, message, details) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

export function demoBaseUrl(value = process.env.KALSHI_BASE_URL) {
  const candidate = String(value || DEMO_BASE_URL).replace(/\/+$/, '');
  if (!DEMO_BASE_URLS.has(candidate)) {
    throw new ApiError(500, 'demo_host_required', 'Only official Kalshi demo REST hosts are permitted.');
  }
  return candidate;
}

export function loadPrivateKey(pem = process.env.KALSHI_PRIVATE_KEY || process.env.KALSHI_PRIVATE_KEY_PEM) {
  if (!pem) return null;
  const normalized = String(pem).includes('\\n') ? String(pem).replace(/\\n/g, '\n') : String(pem);
  const key = crypto.createPrivateKey(normalized);
  if (!['ed25519', 'rsa'].includes(key.asymmetricKeyType)) {
    throw new ApiError(500, 'unsupported_key_type', 'Kalshi signing requires an Ed25519 or RSA private key.');
  }
  return key;
}

// Official signing reference:
// https://docs.kalshi.com/getting_started/quick_start_authenticated_requests
export function signRequest(privateKey, timestamp, method, requestPath) {
  const pathWithoutQuery = String(requestPath).split('?')[0];
  const message = Buffer.from(`${timestamp}${String(method).toUpperCase()}${pathWithoutQuery}`, 'utf8');
  let signature;
  if (privateKey.asymmetricKeyType === 'ed25519') {
    signature = crypto.sign(null, message, privateKey);
  } else if (privateKey.asymmetricKeyType === 'rsa') {
    signature = crypto.sign('sha256', message, {
      key: privateKey,
      padding: crypto.constants.RSA_PKCS1_PSS_PADDING,
      saltLength: crypto.constants.RSA_PSS_SALTLEN_DIGEST,
    });
  } else {
    throw new ApiError(500, 'unsupported_key_type', 'Unsupported signing key.');
  }
  return signature.toString('base64');
}

export function signedHeaders({ keyId, privateKey, method, path, now = Date.now() }) {
  if (!keyId || !privateKey) {
    throw new ApiError(503, 'auth_not_configured', 'Kalshi demo credentials are not configured on the server.');
  }
  const timestamp = String(now);
  return {
    Accept: 'application/json',
    'KALSHI-ACCESS-KEY': keyId,
    'KALSHI-ACCESS-TIMESTAMP': timestamp,
    'KALSHI-ACCESS-SIGNATURE': signRequest(privateKey, timestamp, method, path),
  };
}

export function assertTicker(value, name = 'ticker') {
  const ticker = String(value || '');
  if (!/^[A-Z0-9][A-Z0-9._-]{0,127}$/i.test(ticker) || ticker.includes('..')) {
    throw new ApiError(400, 'invalid_ticker', `Invalid ${name}.`);
  }
  return ticker.toUpperCase();
}

export function pickQuery(query, allowed) {
  const params = new URLSearchParams();
  for (const key of allowed) {
    const raw = query?.[key];
    const value = Array.isArray(raw) ? raw[0] : raw;
    if (value !== undefined && value !== null && String(value).length <= 4096) {
      params.set(key, String(value));
    }
  }
  return params;
}

export async function kalshiRequest(route, {
  method = 'GET',
  body,
  signed = false,
  timeoutMs = 12_000,
  fetchImpl = fetch,
} = {}) {
  if (!String(route).startsWith('/') || String(route).startsWith('//')) {
    throw new ApiError(400, 'invalid_route', 'Invalid API route.');
  }
  const base = demoBaseUrl();
  const url = new URL(base + route);
  // Re-check after URL parsing; credentials must never be sent to another host.
  const parsedBase = new URL(base);
  if (url.origin !== parsedBase.origin || !/^\/trade-api\/v2(?:\/|$)/.test(url.pathname) || url.username || url.password) {
    throw new ApiError(400, 'demo_host_required', 'Upstream host validation failed.');
  }
  const headers = { Accept: 'application/json' };
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  if (signed) {
    Object.assign(headers, signedHeaders({
      keyId: process.env.KALSHI_KEY_ID,
      privateKey: loadPrivateKey(),
      method,
      path: url.pathname,
    }));
  }
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await fetchImpl(url, {
      method,
      headers,
      body: body === undefined ? undefined : JSON.stringify(body),
      signal: controller.signal,
      cache: 'no-store',
    });
    const text = await response.text();
    let data;
    try {
      data = text ? JSON.parse(text) : {};
    } catch {
      throw new ApiError(502, 'upstream_non_json', 'Kalshi returned a non-JSON response.');
    }
    if (!response.ok) {
      throw new ApiError(
        response.status,
        data?.code || 'kalshi_error',
        data?.message || `Kalshi returned HTTP ${response.status}.`,
        data?.details,
      );
    }
    return { data, source: url.toString(), status: response.status };
  } catch (error) {
    if (error instanceof ApiError) throw error;
    if (error?.name === 'AbortError') {
      throw new ApiError(504, 'kalshi_timeout', 'Kalshi demo API did not respond before the timeout.');
    }
    throw new ApiError(502, 'kalshi_unreachable', 'Unable to reach the Kalshi demo API.');
  } finally {
    clearTimeout(timer);
  }
}

const memoryCache = new Map();
export async function cached(key, ttlMs, loader) {
  const now = Date.now();
  const hit = memoryCache.get(key);
  if (hit && now - hit.at < ttlMs) return { ...hit.value, cached: true };
  if (hit?.promise) return hit.promise;
  const promise = Promise.resolve().then(loader).then((value) => {
    memoryCache.set(key, { at: Date.now(), value });
    return value;
  }).catch((error) => {
    memoryCache.delete(key);
    throw error;
  });
  memoryCache.set(key, { at: now, value: hit?.value, promise });
  const value = await promise;
  return { ...value, cached: false };
}

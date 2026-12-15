import { ApiError } from './kalshi.mjs';

const DEFAULT_ORIGINS = [
  'https://itchywonton558-del.github.io',
  'https://zencoryx-kalshi-demo.vercel.app',
  'http://localhost:3000',
  'http://127.0.0.1:3000',
];

export function allowedOrigin(origin, env = process.env) {
  if (!origin) return null;
  const configured = String(env.ALLOWED_ORIGINS || '').split(',').map((item) => item.trim()).filter(Boolean);
  const origins = new Set([...DEFAULT_ORIGINS, ...configured]);
  if (origins.has(origin)) return origin;
  try {
    const url = new URL(origin);
    if (url.protocol === 'https:' && (url.hostname.endsWith('.e2b.app') || url.hostname.endsWith('.vercel.app'))) {
      return origin;
    }
  } catch {
    return null;
  }
  return null;
}

export function applyCors(req, res) {
  const origin = allowedOrigin(req.headers.origin);
  if (origin) {
    res.setHeader('Access-Control-Allow-Origin', origin);
    res.setHeader('Vary', 'Origin');
  }
  res.setHeader('Access-Control-Allow-Methods', 'GET,POST,OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type,Authorization,X-Desk-Collector-Key');
  res.setHeader('Access-Control-Max-Age', '600');
  if (req.headers.origin && !origin) {
    throw new ApiError(403, 'origin_not_allowed', 'This browser origin is not permitted.');
  }
}

export function sendJson(res, status, payload) {
  res.statusCode = status;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store');
  res.end(JSON.stringify(payload));
}

export function sendError(res, error) {
  const status = Number.isInteger(error?.status) ? error.status : 500;
  sendJson(res, status, {
    error: {
      code: error?.code || 'internal_error',
      message: status >= 500 && !(error instanceof ApiError) ? 'Unexpected server error.' : error.message,
      ...(error?.details ? { details: error.details } : {}),
    },
  });
}

export function requireMethod(req, methods) {
  if (!methods.includes(req.method)) {
    throw new ApiError(405, 'method_not_allowed', `Use ${methods.join(' or ')}.`);
  }
}

export async function readJsonBody(req, maxBytes = 16_384) {
  if (req.body && typeof req.body === 'object') return req.body;
  const chunks = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > maxBytes) throw new ApiError(413, 'body_too_large', 'Request body is too large.');
    chunks.push(chunk);
  }
  if (!chunks.length) return {};
  try {
    return JSON.parse(Buffer.concat(chunks).toString('utf8'));
  } catch {
    throw new ApiError(400, 'invalid_json', 'Request body must be valid JSON.');
  }
}

export function withMeta(result, extra = {}) {
  return {
    ...result.data,
    meta: {
      demo: true,
      source: result.source,
      fetched_at: new Date().toISOString(),
      cached: Boolean(result.cached),
      ...extra,
    },
  };
}

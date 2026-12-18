import { collectCursorPages, deduplicateBy, PaginationError } from './pagination.mjs';

export const EVENT_DEMO_ORIGINS = Object.freeze([
  'https://external-api.demo.kalshi.co',
  'https://demo-api.kalshi.co',
]);
export const PERPS_DEMO_ORIGINS = Object.freeze(['https://external-api.demo.kalshi.co']);
export const API_BASE_PATH = '/trade-api/v2';

export class PublicClientError extends Error {
  constructor(code, message) {
    super(message);
    this.name = 'PublicClientError';
    this.code = code;
  }
}

function assertTicker(ticker) {
  if (typeof ticker !== 'string' || !/^[A-Za-z0-9._-]{1,200}$/.test(ticker)) {
    throw new PublicClientError('INVALID_TICKER', 'ticker must be 1-200 letters, digits, dot, underscore, or hyphen');
  }
  return encodeURIComponent(ticker);
}

function assertOrigin(origin, allowed) {
  if (!allowed.includes(origin)) {
    throw new PublicClientError('ORIGIN_NOT_ALLOWED', `origin is not in the official demo allowlist: ${origin}`);
  }
  const parsed = new URL(origin);
  if (parsed.protocol !== 'https:' || parsed.username || parsed.password || parsed.pathname !== '/' || parsed.search || parsed.hash) {
    throw new PublicClientError('ORIGIN_NOT_ALLOWED', 'origin must be a bare HTTPS origin');
  }
  return parsed.origin;
}

function queryEntries(filters, allowed) {
  if (!filters || typeof filters !== 'object' || Array.isArray(filters)) {
    throw new PublicClientError('INVALID_QUERY', 'filters must be an object');
  }
  for (const key of Object.keys(filters)) {
    if (!allowed.includes(key)) throw new PublicClientError('QUERY_NOT_ALLOWED', `query parameter is not allowlisted: ${key}`);
  }
  return Object.entries(filters).filter(([, value]) => value !== undefined && value !== null && value !== '');
}

function assertDepth(depth, maximum = null) {
  if (!Number.isSafeInteger(depth) || depth < 0 || (maximum !== null && depth > maximum)) {
    throw new PublicClientError('INVALID_DEPTH', maximum === null ? 'depth must be a non-negative safe integer' : `depth must be an integer from 0 to ${maximum}`);
  }
}

function requiredObject(payload, key) {
  if (!payload || typeof payload !== 'object' || !payload[key] || typeof payload[key] !== 'object' || Array.isArray(payload[key])) {
    throw new PublicClientError('INVALID_RESPONSE', `response lacks ${key} object`);
  }
  return payload[key];
}

/**
 * Public, unauthenticated, demo-only GET client. There are deliberately no private
 * account methods, signing helpers, POST/PUT/DELETE methods, or redirect-following paths.
 * fetchImpl is injectable so the complete test suite can run without network access.
 */
export function createPublicDemoClient({
  product = 'event',
  origin,
  fetchImpl = globalThis.fetch,
  timeoutMs = 10_000,
  maxResponseBytes = 2_000_000,
  maxPages = 100,
} = {}) {
  if (!['event', 'perps'].includes(product)) throw new PublicClientError('INVALID_PRODUCT', 'product must be event or perps');
  const allowedOrigins = product === 'event' ? EVENT_DEMO_ORIGINS : PERPS_DEMO_ORIGINS;
  const selectedOrigin = assertOrigin(origin || allowedOrigins[0], allowedOrigins);
  if (typeof fetchImpl !== 'function') throw new PublicClientError('FETCH_REQUIRED', 'fetchImpl is required');
  if (!Number.isSafeInteger(timeoutMs) || timeoutMs < 1 || !Number.isSafeInteger(maxResponseBytes) || maxResponseBytes < 1) {
    throw new PublicClientError('INVALID_CLIENT_LIMIT', 'timeoutMs and maxResponseBytes must be positive safe integers');
  }

  async function get(path, filters = {}, allowedQuery = []) {
    const url = new URL(`${API_BASE_PATH}${path}`, `${selectedOrigin}/`);
    for (const [key, value] of queryEntries(filters, allowedQuery)) {
      if (!['string', 'number', 'boolean'].includes(typeof value)) {
        throw new PublicClientError('INVALID_QUERY', `query ${key} must be a scalar`);
      }
      url.searchParams.set(key, String(value));
    }
    if (url.origin !== selectedOrigin || url.username || url.password) {
      throw new PublicClientError('ORIGIN_NOT_ALLOWED', 'request origin changed unexpectedly');
    }
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      let response;
      try {
        response = await fetchImpl(url.href, {
          method: 'GET',
          headers: { accept: 'application/json' },
          redirect: 'error',
          credentials: 'omit',
          signal: controller.signal,
        });
      } catch (error) {
        if (controller.signal.aborted) throw new PublicClientError('TIMEOUT', `GET ${path} timed out`);
        throw new PublicClientError('FETCH_FAILED', `GET ${path} failed: ${error?.message || 'unknown error'}`);
      }
      if (!response || response.status !== 200 || response.redirected === true) {
        throw new PublicClientError('HTTP_REJECTED', `GET ${path} did not return a direct HTTP 200 response`);
      }
      const declaredLength = Number(response.headers?.get?.('content-length') || 0);
      if (declaredLength > maxResponseBytes) throw new PublicClientError('RESPONSE_TOO_LARGE', `GET ${path} exceeded response byte limit`);
      let bytes;
      try {
        bytes = await response.arrayBuffer();
      } catch (error) {
        if (controller.signal.aborted) throw new PublicClientError('TIMEOUT', `GET ${path} body timed out`);
        throw new PublicClientError('RESPONSE_READ_FAILED', `GET ${path} body could not be read: ${error?.message || 'unknown error'}`);
      }
      if (bytes.byteLength > maxResponseBytes) throw new PublicClientError('RESPONSE_TOO_LARGE', `GET ${path} exceeded response byte limit`);
      let payload;
      try {
        const text = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
        payload = JSON.parse(text);
      } catch {
        throw new PublicClientError('INVALID_JSON', `GET ${path} did not return valid UTF-8 JSON`);
      }
      if (!payload || typeof payload !== 'object' || Array.isArray(payload)) {
        throw new PublicClientError('INVALID_RESPONSE', `GET ${path} did not return a JSON object`);
      }
      if (controller.signal.aborted) throw new PublicClientError('TIMEOUT', `GET ${path} timed out`);
      return payload;
    } finally {
      clearTimeout(timer);
    }
  }

  const eventListQuery = [
    'limit', 'status', 'event_ticker', 'series_ticker', 'tickers', 'mve_filter',
    'min_created_ts', 'max_created_ts', 'min_updated_ts', 'max_updated_ts',
    'min_close_ts', 'max_close_ts', 'min_settled_ts', 'max_settled_ts',
  ];

  return Object.freeze({
    product,
    origin: selectedOrigin,
    capabilities: Object.freeze({ publicGetOnly: true, authenticatedAccountReads: false, orderWrites: false, redirects: false }),

    async listEventMarkets(filters = {}) {
      if (product !== 'event') throw new PublicClientError('WRONG_PRODUCT', 'event method called on perps client');
      const { limit = 100, ...rest } = filters;
      if (Object.hasOwn(filters, 'cursor')) throw new PublicClientError('QUERY_NOT_ALLOWED', 'cursor is managed internally; pass filters only');
      if (!Number.isSafeInteger(limit) || limit < 0 || limit > 1000) throw new PublicClientError('INVALID_LIMIT', 'event market limit must be from 0 to 1000');
      const result = await collectCursorPages({
        maxPages,
        collectionKey: 'markets',
        idKey: 'ticker',
        duplicatePolicy: 'keep-first',
        fetchPage: (cursor) => get('/markets', { ...rest, limit, cursor: cursor || undefined }, [...eventListQuery, 'cursor']),
      });
      const { items, ...metadata } = result;
      return { markets: items, ...metadata };
    },

    async getEventMarket(ticker) {
      if (product !== 'event') throw new PublicClientError('WRONG_PRODUCT', 'event method called on perps client');
      const payload = await get(`/markets/${assertTicker(ticker)}`);
      requiredObject(payload, 'market');
      return payload;
    },

    async getEventOrderbook(ticker, depth = 0) {
      if (product !== 'event') throw new PublicClientError('WRONG_PRODUCT', 'event method called on perps client');
      assertDepth(depth, 100);
      const payload = await get(`/markets/${assertTicker(ticker)}/orderbook`, { depth }, ['depth']);
      requiredObject(payload, 'orderbook_fp');
      return payload;
    },

    async listMarginMarkets(filters = {}) {
      if (product !== 'perps') throw new PublicClientError('WRONG_PRODUCT', 'perps method called on event client');
      if (filters.status !== undefined && !['active', 'inactive', 'finalized'].includes(filters.status)) {
        throw new PublicClientError('INVALID_QUERY', 'invalid margin market status');
      }
      if (filters.tickers !== undefined) {
        if (typeof filters.tickers !== 'string' || !filters.tickers) throw new PublicClientError('INVALID_QUERY', 'tickers must be a comma-separated string');
        const tickers = filters.tickers.split(',');
        if (tickers.length > 100) throw new PublicClientError('INVALID_QUERY', 'at most 100 margin tickers may be requested');
        tickers.forEach(assertTicker);
      }
      const payload = await get('/margin/markets', filters, ['status', 'tickers']);
      if (!Array.isArray(payload.markets)) throw new PublicClientError('INVALID_RESPONSE', 'margin response lacks markets array');
      // The endpoint-specific schema has no cursor. Never invent a pagination loop for it.
      if (payload.cursor) throw new PublicClientError('UNEXPECTED_PAGINATION', 'margin get-markets returned an undocumented non-empty cursor; manual schema review required');
      const deduped = deduplicateBy(payload.markets, 'ticker', 'keep-first');
      return {
        markets: deduped.items,
        pages: 1,
        duplicates: deduped.duplicates,
        complete: true,
        snapshotConsistent: deduped.duplicates.length === 0,
        cursor: null,
        paginationDocumented: false,
      };
    },

    async getMarginMarket(ticker) {
      if (product !== 'perps') throw new PublicClientError('WRONG_PRODUCT', 'perps method called on event client');
      const payload = await get(`/margin/markets/${assertTicker(ticker)}`);
      requiredObject(payload, 'market');
      return payload;
    },

    async getMarginOrderbook(ticker, depth = 0) {
      if (product !== 'perps') throw new PublicClientError('WRONG_PRODUCT', 'perps method called on event client');
      assertDepth(depth);
      const payload = await get(`/margin/markets/${assertTicker(ticker)}/orderbook`, { depth }, ['depth']);
      requiredObject(payload, 'orderbook');
      return payload;
    },
  });
}

export { PaginationError };

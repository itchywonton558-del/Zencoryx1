import test from 'node:test';
import assert from 'node:assert/strict';
import { collectCursorPages, deduplicateBy, PaginationError } from '../scripts/session-f3a8adaa/pagination.mjs';
import { createPublicDemoClient, PublicClientError } from '../scripts/session-f3a8adaa/public-client.mjs';

const throwsCode = async (fn, code) => assert.rejects(fn, (error) => {
  assert.equal(error instanceof PaginationError || error instanceof PublicClientError, true);
  assert.equal(error.code, code);
  return true;
});

function jsonResponse(payload, options = {}) {
  const body = options.raw || JSON.stringify(payload);
  return {
    status: options.status ?? 200,
    redirected: options.redirected ?? false,
    headers: new Headers(options.headers || { 'content-type': 'application/json' }),
    arrayBuffer: async () => new TextEncoder().encode(body).buffer,
  };
}

test('cursor pagination deduplicates by ticker and preserves exact cursors', async () => {
  const cursors = [];
  const result = await collectCursorPages({
    collectionKey: 'markets',
    fetchPage: async (cursor) => {
      cursors.push(cursor);
      if (cursor === null) return { markets: [{ ticker: 'A', value: 1 }], cursor: 'next / + cursor' };
      assert.equal(cursor, 'next / + cursor');
      return { markets: [{ ticker: 'A', value: 1 }, { ticker: 'B', value: 2 }], cursor: '' };
    },
  });
  assert.deepEqual(cursors, [null, 'next / + cursor']);
  assert.deepEqual(result.items.map((row) => row.ticker), ['A', 'B']);
  assert.equal(result.pages, 2);
  assert.equal(result.complete, true);
  assert.equal(result.duplicates.length, 1);
  assert.equal(result.duplicates[0].conflicting, false);
  assert.equal(result.snapshotConsistent, false);
});

test('pagination records conflicting duplicates and can fail closed', async () => {
  const pages = [
    { markets: [{ ticker: 'A', nested: { x: 1, y: 2 } }], cursor: 'p2' },
    { markets: [{ ticker: 'A', nested: { y: 2, x: 1 } }, { ticker: 'A', nested: { x: 9, y: 2 } }], cursor: '' },
  ];
  let index = 0;
  const input = () => collectCursorPages({ collectionKey: 'markets', fetchPage: async () => pages[index++] });
  const result = await input();
  assert.equal(result.items.length, 1);
  assert.equal(result.items[0].nested.x, 1);
  assert.equal(result.duplicates.length, 2);
  assert.equal(result.duplicates[0].conflicting, false);
  assert.equal(result.duplicates[1].conflicting, true);
  index = 0;
  await throwsCode(() => collectCursorPages({ collectionKey: 'markets', duplicatePolicy: 'error', fetchPage: async () => pages[index++] }), 'DUPLICATE_ITEM');
  assert.equal(deduplicateBy([{ ticker: 'A' }, { ticker: 'A' }]).items.length, 1);
});

test('pagination rejects repeated cursors, cycles, malformed pages, and page-limit loops', async () => {
  await throwsCode(() => collectCursorPages({
    collectionKey: 'markets',
    fetchPage: async () => ({ markets: [], cursor: 'same' }),
  }), 'REPEATED_CURSOR');
  const cycle = { a: { markets: [], cursor: 'b' }, b: { markets: [], cursor: 'a' } };
  await throwsCode(() => collectCursorPages({
    collectionKey: 'markets',
    fetchPage: async (cursor) => cycle[cursor || 'a'],
  }), 'REPEATED_CURSOR');
  await throwsCode(() => collectCursorPages({
    collectionKey: 'markets', maxPages: 1,
    fetchPage: async (cursor) => ({ markets: [], cursor: cursor ? '' : 'next' }),
  }), 'PAGINATION_LIMIT');
  await throwsCode(() => collectCursorPages({
    collectionKey: 'markets', fetchPage: async () => ({ markets: [] }),
  }), 'INVALID_CURSOR');
  await throwsCode(() => collectCursorPages({
    collectionKey: 'markets', fetchPage: async () => ({ markets: [{ value: 1 }], cursor: '' }),
  }), 'INVALID_ITEM_ID');
});

test('public event client uses GET only, preserves filters, and never sends credentials', async () => {
  const calls = [];
  const client = createPublicDemoClient({
    fetchImpl: async (url, options) => {
      calls.push({ url: new URL(url), options });
      if (calls.length === 1) return jsonResponse({ markets: [{ ticker: 'A' }], cursor: 'next / + cursor' });
      return jsonResponse({ markets: [{ ticker: 'A' }, { ticker: 'B' }], cursor: '' });
    },
  });
  const result = await client.listEventMarkets({ status: 'open', series_ticker: 'KXFIXTURE', limit: 2 });
  assert.equal(calls.length, 2);
  for (const [index, call] of calls.entries()) {
    assert.equal(call.url.origin, 'https://external-api.demo.kalshi.co');
    assert.equal(call.url.pathname, '/trade-api/v2/markets');
    assert.equal(call.url.searchParams.get('status'), 'open');
    assert.equal(call.url.searchParams.get('series_ticker'), 'KXFIXTURE');
    assert.equal(call.url.searchParams.get('limit'), '2');
    assert.equal(call.url.searchParams.get('cursor'), index === 0 ? null : 'next / + cursor');
    assert.equal(call.options.method, 'GET');
    assert.equal(call.options.redirect, 'error');
    assert.equal(call.options.credentials, 'omit');
    assert.deepEqual(call.options.headers, { accept: 'application/json' });
  }
  assert.deepEqual(result.markets.map((row) => row.ticker), ['A', 'B']);
  assert.equal(result.complete, true);
  assert.equal(client.capabilities.orderWrites, false);
  assert.equal(client.capabilities.authenticatedAccountReads, false);
  assert.equal(client.placeOrder, undefined);
  assert.equal(client.getBalance, undefined);
});

test('client rejects unapproved origins, query parameters, caller cursors, and ticker injection', async () => {
  const fetchImpl = async () => { throw new Error('transport must not be called'); };
  assert.throws(() => createPublicDemoClient({ origin: 'https://example.com', fetchImpl }), /allowlist/);
  assert.throws(() => createPublicDemoClient({ product: 'perps', origin: 'https://demo-api.kalshi.co', fetchImpl }), /allowlist/);
  const client = createPublicDemoClient({ fetchImpl });
  await throwsCode(() => client.listEventMarkets({ cursor: 'caller' }), 'QUERY_NOT_ALLOWED');
  await throwsCode(() => client.listEventMarkets({ unknown: 'x' }), 'QUERY_NOT_ALLOWED');
  await throwsCode(() => client.getEventOrderbook('../secret'), 'INVALID_TICKER');
  await throwsCode(() => client.getEventOrderbook('A', 101), 'INVALID_DEPTH');
  await throwsCode(() => client.listMarginMarkets(), 'WRONG_PRODUCT');
  const perps = createPublicDemoClient({ product: 'perps', fetchImpl });
  await throwsCode(() => perps.listEventMarkets(), 'WRONG_PRODUCT');
  await throwsCode(() => perps.listMarginMarkets({ status: 'open' }), 'INVALID_QUERY');
  await throwsCode(() => perps.listMarginMarkets({ tickers: Array.from({ length: 101 }, (_, i) => `T${i}`).join(',') }), 'INVALID_QUERY');
});

test('client rejects redirects, non-200 responses, invalid JSON, and oversized bodies', async () => {
  const cases = [
    [jsonResponse({}, { redirected: true }), 'HTTP_REJECTED'],
    [jsonResponse({}, { status: 201 }), 'HTTP_REJECTED'],
    [jsonResponse({}, { raw: '{not-json' }), 'INVALID_JSON'],
    [jsonResponse({}, { headers: { 'content-length': '2000001' } }), 'RESPONSE_TOO_LARGE'],
  ];
  for (const [response, code] of cases) {
    const client = createPublicDemoClient({ fetchImpl: async () => response });
    await throwsCode(() => client.getEventMarket('A'), code);
  }
  const client = createPublicDemoClient({ maxResponseBytes: 2, fetchImpl: async () => jsonResponse({ market: {} }) });
  await throwsCode(() => client.getEventMarket('A'), 'RESPONSE_TOO_LARGE');
});

test('margin list follows only its endpoint-specific schema and flags undocumented cursors', async () => {
  const client = createPublicDemoClient({
    product: 'perps',
    fetchImpl: async () => jsonResponse({ markets: [{ ticker: 'KXFIXTUREPERP' }] }),
  });
  const result = await client.listMarginMarkets({ status: 'active' });
  assert.equal(result.pages, 1);
  assert.equal(result.paginationDocumented, false);
  assert.equal(result.cursor, null);
  assert.equal(result.markets.length, 1);
  const looping = createPublicDemoClient({
    product: 'perps',
    fetchImpl: async () => jsonResponse({ markets: [], cursor: 'unexpected' }),
  });
  await throwsCode(() => looping.listMarginMarkets(), 'UNEXPECTED_PAGINATION');
});

test('client timeout aborts the injected transport', async () => {
  const client = createPublicDemoClient({
    timeoutMs: 5,
    fetchImpl: async (_url, options) => new Promise((resolve, reject) => {
      options.signal.addEventListener('abort', () => reject(new Error('aborted')), { once: true });
    }),
  });
  await throwsCode(() => client.getEventMarket('A'), 'TIMEOUT');
});

test('client timeout also covers a slow response body', async () => {
  const client = createPublicDemoClient({
    timeoutMs: 5,
    fetchImpl: async (_url, options) => ({
      status: 200,
      redirected: false,
      headers: new Headers(),
      arrayBuffer: () => new Promise((resolve, reject) => {
        options.signal.addEventListener('abort', () => reject(new Error('aborted body')), { once: true });
      }),
    }),
  });
  await throwsCode(() => client.getEventMarket('A'), 'TIMEOUT');
});

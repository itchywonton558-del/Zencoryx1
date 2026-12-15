// Regression: z7_swing_state bulk upsert must use one uniform row shape (session b9015610).
// Live evidence 2026-12-15T18:39:49Z–18:47Z: z7_jobs.quotes last_error =
// "Supabase POST z7_swing_state failed: All object keys must match" (PostgREST PGRST102).
// Cause: the "no swing" branch spread the row read from PostgREST ({ ...state }), which
// carried `updated_at`, while the new-row and swing branches did not. A single batch that
// mixed an update and an insert was rejected by PostgREST.
import test from 'node:test';
import assert from 'node:assert/strict';
import { collectQuotes } from '../backend/edge/desk-api-entry.mjs';

function market(ticker, last) {
  return {
    ticker, event_ticker: 'EV', series_ticker: 'SER', market_type: 'binary', status: 'active', title: 'T',
    yes_bid_dollars: '0.40', yes_ask_dollars: '0.42', last_price_dollars: last, previous_price_dollars: '0.41',
    volume_24h_fp: '500', volume_fp: '1000', open_interest_fp: '100', notional_value_dollars: '1.00',
    close_time: '2030-01-01T00:00:00Z', fee_multiplier: 1,
  };
}

test('collectQuotes sends one uniform z7_swing_state key set for mixed inserts and updates', async () => {
  const originalFetch = globalThis.fetch;
  const priorEnv = { url: process.env.SUPABASE_URL, key: process.env.SUPABASE_SERVICE_ROLE_KEY };
  process.env.SUPABASE_URL = 'https://example.supabase.co';
  process.env.SUPABASE_SERVICE_ROLE_KEY = 'fixture';
  const tracked = [
    { ticker: 'AAA-1', event_ticker: 'EV', series_ticker: 'SER', last_price_dollars: '0.41', yes_bid_dollars: '0.40', yes_ask_dollars: '0.42', mark_dollars: '0.41', volume_24h_fp: '500', status: 'active' },
    { ticker: 'BBB-2', event_ticker: 'EV', series_ticker: 'SER', last_price_dollars: '0.30', yes_bid_dollars: '0.40', yes_ask_dollars: '0.42', mark_dollars: '0.41', volume_24h_fp: '500', status: 'active' },
  ];
  // Existing row as returned by PostgREST select=* (includes updated_at).
  const existingState = [{ ticker: 'AAA-1', anchor_price_ticks: 4100, anchor_at: '2026-12-15T18:35:04.131+00:00', last_seen_trade_ticks: 4100, last_alert_at: null, updated_at: '2026-12-15T18:35:05.767+00:00' }];
  let stateBatch = null;
  globalThis.fetch = async (input, init = {}) => {
    const url = String(input);
    const method = init.method || 'GET';
    if (url.includes('/rpc/z7_')) return Response.json(url.includes('claim') ? true : {});
    if (url.includes('/rest/v1/z7_markets') && method === 'GET') return Response.json(tracked);
    if (url.includes('/rest/v1/z7_events')) return Response.json([{ event_ticker: 'EV', series_ticker: 'SER', topic: 'crypto', title: 'T', website_url: 'https://demo.kalshi.co/', source_url: 'https://external-api.demo.kalshi.co/x' }]);
    if (url.includes('/rest/v1/z7_series')) return Response.json([{ ticker: 'SER' }]);
    if (url.includes('/rest/v1/z7_swing_state') && method === 'GET') return Response.json(existingState);
    if (url.includes('/rest/v1/z7_sim_trades')) return Response.json([]);
    if (url.includes('/markets?tickers=')) return Response.json({ markets: [market('AAA-1', '0.42'), market('BBB-2', '0.31')] });
    if (url.includes('/markets/trades')) return Response.json({ trades: [] });
    if (method !== 'GET') {
      if (url.includes('z7_swing_state')) {
        stateBatch = JSON.parse(init.body);
        const keysets = stateBatch.map((row) => Object.keys(row).sort().join(','));
        if (new Set(keysets).size > 1) return new Response(JSON.stringify({ message: 'All object keys must match' }), { status: 400 });
      }
      return new Response('', { status: 201 });
    }
    throw new Error(`Unexpected fetch ${method} ${url}`);
  };
  try {
    const result = await collectQuotes();
    assert.equal(result.mode, 'quotes');
    assert.ok(Array.isArray(stateBatch) && stateBatch.length === 2, 'both an updated and a new state row were sent');
    const keysets = new Set(stateBatch.map((row) => Object.keys(row).sort().join(',')));
    assert.equal(keysets.size, 1, `one uniform key set expected, got ${[...keysets].join(' | ')}`);
    const keys = Object.keys(stateBatch[0]).sort();
    assert.deepEqual(keys, ['anchor_at', 'anchor_price_ticks', 'last_alert_at', 'last_seen_trade_ticks', 'ticker', 'updated_at']);
    const updated = stateBatch.find((row) => row.ticker === 'AAA-1');
    const inserted = stateBatch.find((row) => row.ticker === 'BBB-2');
    assert.equal(updated.last_seen_trade_ticks, 4200, 'existing row tracks the new last trade');
    assert.equal(inserted.last_alert_at, null);
  } finally {
    globalThis.fetch = originalFetch;
    if (priorEnv.url === undefined) delete process.env.SUPABASE_URL; else process.env.SUPABASE_URL = priorEnv.url;
    if (priorEnv.key === undefined) delete process.env.SUPABASE_SERVICE_ROLE_KEY; else process.env.SUPABASE_SERVICE_ROLE_KEY = priorEnv.key;
  }
});

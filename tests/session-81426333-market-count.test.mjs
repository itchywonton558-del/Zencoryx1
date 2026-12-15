import test from 'node:test';
import assert from 'node:assert/strict';
import { eventRow, validateActionsSnapshot } from '../backend/edge/desk-api-entry.mjs';

// Session 81426333: the deployed desk-api discovery insert writes
// z7_events.market_count, but the column was missing from the table, so every
// discover run failed with PGRST204 ("Could not find the 'market_count' column
// of 'z7_events'") and z7_events/z7_markets/z7_ticks stayed empty. The column
// is added by supabase/migrations/20261215_z7_events_market_count.sql and the
// edge eventRow now always emits the field (never undefined, so PostgREST
// cannot reject the payload for an unknown column again).

const markets = [
  {
    ticker: 'KXTEST-26DEC15-A', event_ticker: 'KXTEST-26DEC15', series_ticker: 'KXTEST', topic: 'crypto',
    market_type: 'binary', status: 'active', result: null,
    volume_24h_fp: '10.00', volume_fp: '20.00', open_interest_fp: '5.00',
    notional_value_dollars: '1.0000', last_price_dollars: '0.5000',
    yes_bid_dollars: '0.4900', yes_ask_dollars: '0.5100',
    source_url: 'https://external-api.demo.kalshi.co/trade-api/v2/markets/KXTEST-26DEC15-A',
    website_url: 'https://demo.kalshi.co/markets/kxtest',
  },
  {
    ticker: 'KXTEST-26DEC15-B', event_ticker: 'KXTEST-26DEC15', series_ticker: 'KXTEST', topic: 'crypto',
    market_type: 'binary', status: 'active', result: null,
    volume_24h_fp: '3.00', volume_fp: '4.00', open_interest_fp: '1.00',
    notional_value_dollars: '1.0000', last_price_dollars: '0.2000',
    source_url: 'https://external-api.demo.kalshi.co/trade-api/v2/markets/KXTEST-26DEC15-B',
    website_url: 'https://demo.kalshi.co/markets/kxtest',
  },
];

test('eventRow emits market_count equal to the number of child markets', () => {
  const event = { event_ticker: 'KXTEST-26DEC15', series_ticker: 'KXTEST', title: 'Fixture event', _topic: 'crypto' };
  const row = eventRow(event, markets, 1, true, null, '2026-12-15T18:35:00.000Z');
  assert.equal(row.market_count, 2);
  assert.equal(row.topic, 'crypto');
  assert.equal(row.topic_rank, 1);
  assert.equal(row.is_tracked, true);
  assert.equal(JSON.stringify(row).includes('"market_count":undefined'), false);
});

test('eventRow market_count is 0 for an empty markets array (never undefined)', () => {
  const event = { event_ticker: 'KXTEST-EMPTY', series_ticker: 'KXTEST', title: 'No markets', _topic: 'gas' };
  const row = eventRow(event, [], 2, false, null, '2026-12-15T18:35:00.000Z');
  assert.equal(row.market_count, 0);
  assert.equal('market_count' in row, true);
});

test('the published Actions leader event with market_count still validates', () => {
  const snapshot = {
    schema_version: 1,
    meta: { complete_scan: true, generated_at: '2026-12-15T18:22:59.000Z' },
    events: [{
      event_ticker: 'KXTEST-26DEC15', series_ticker: 'KXTEST', topic: 'crypto', title: 'Fixture event',
      topic_rank: 1, market_count: 1, dollar_volume_24h: 10, lifetime_dollar_volume: 20,
      volume_24h_fp: 10, is_tracked: true,
      source_url: 'https://external-api.demo.kalshi.co/trade-api/v2/events/KXTEST-26DEC15?with_nested_markets=true',
      website_url: 'https://demo.kalshi.co/markets/kxtest',
    }],
    markets: [{ ticker: 'KXTEST-26DEC15-A' }],
    series: [{
      ticker: 'KXTEST', topic: 'crypto',
      source_url: 'https://external-api.demo.kalshi.co/trade-api/v2/series/KXTEST',
    }],
  };
  const contractPayload = { complete_scan: true, contracts: { 'KXTEST-26DEC15': [{ ...markets[0], is_quote_tracked: true }] } };
  const validated = validateActionsSnapshot(snapshot, contractPayload, Date.parse('2026-12-15T18:24:00.000Z'));
  assert.equal(validated.eventMap.get('KXTEST-26DEC15').market_count, 1);
  assert.equal(validated.allRows.length, 1);
  assert.equal(validated.quoteTickers.has('KXTEST-26DEC15-A'), true);
});

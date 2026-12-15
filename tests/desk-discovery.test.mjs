import test from 'node:test';
import assert from 'node:assert/strict';
import { evaluateEventUniverse, scanNestedOpenEvents } from '../backend/edge/desk-api-entry.mjs';

function makeUniverse(count = 47) {
  const seriesMap = new Map([
    ['KXTESTCRYPTO', { series: { ticker: 'KXTESTCRYPTO' }, classification: { topic: 'crypto', method: 'test', evidence: 'fixture' } }],
    ['KXTESTGAS', { series: { ticker: 'KXTESTGAS' }, classification: { topic: 'gas', method: 'test', evidence: 'fixture' } }],
  ]);
  const eventMap = new Map();
  const all = [];
  for (let index = 0; index < count; index++) {
    const id = `KXTESTCRYPTO-${String(index).padStart(3, '0')}`;
    const event = { event_ticker: id, series_ticker: 'KXTESTCRYPTO', title: `Event ${index}`, _topic: 'crypto', _seriesEntry: seriesMap.get('KXTESTCRYPTO') };
    eventMap.set(id, event); all.push(event);
  }
  const gas = { event_ticker: 'KXTESTGAS-1', series_ticker: 'KXTESTGAS', title: 'Gas', _topic: 'gas', _seriesEntry: seriesMap.get('KXTESTGAS') };
  eventMap.set(gas.event_ticker, gas); all.push(gas);
  const prior = { event_ticker: 'KXTESTGAS-CLOSED', series_ticker: 'KXTESTGAS', topic: 'gas', title: 'Prior closed', is_tracked: true, all_finalized_at: null };
  all.push(prior);
  return { seriesMap, eventMap, prior, all };
}

function nestedResponse(event, index, omit = false) {
  if (omit) return null;
  const finalized = event.event_ticker.endsWith('CLOSED');
  return {
    ...event,
    markets: [{
      ticker: `${event.event_ticker}-M`, event_ticker: event.event_ticker, market_type: 'binary',
      status: finalized ? 'finalized' : 'active', result: finalized ? 'yes' : '',
      volume_24h_fp: finalized ? '0' : String(index), volume_fp: String(index * 2), open_interest_fp: '10',
      notional_value_dollars: '1.0000', last_price_dollars: '0.5000',
    }],
  };
}

test('scoped discovery evaluates every event in batches and retains only true leaders plus unresolved watchlist', async () => {
  const { seriesMap, eventMap, prior, all } = makeUniverse();
  const originalFetch = globalThis.fetch;
  let requests = 0;
  globalThis.fetch = async (input) => {
    requests += 1;
    const tickers = new URL(String(input)).searchParams.get('tickers').split(',');
    const events = tickers.map((ticker) => {
      const index = all.findIndex((event) => event.event_ticker === ticker);
      return nestedResponse(all[index], index);
    });
    return Response.json({ events, cursor: '' });
  };
  try {
    const result = await evaluateEventUniverse(eventMap, [prior], seriesMap, Date.now() + 10000);
    assert.equal(result.enrichedCount, all.length);
    assert.equal(result.batchCount, 3);
    assert.equal(requests, 3);
    assert.equal(result.ranked.crypto.length, 5);
    assert.deepEqual(result.ranked.crypto.map(({ event }) => event.event_ticker), [
      'KXTESTCRYPTO-046', 'KXTESTCRYPTO-045', 'KXTESTCRYPTO-044', 'KXTESTCRYPTO-043', 'KXTESTCRYPTO-042',
    ]);
    assert.equal(result.ranked.crypto[0].activity.dollar_volume_24h, 46);
    assert.equal(result.ranked.gas.length, 1);
    assert.equal(result.retained.has(prior.event_ticker), true);
    assert.equal(result.retained.size, 7);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('nested open-event stream paginates once, drops out-of-scope volume and follows closed prior leaders', async () => {
  const { seriesMap, prior } = makeUniverse(22);
  const openCrypto = Array.from({ length: 22 }, (_, index) => ({
    event_ticker: `KXTESTCRYPTO-${String(index).padStart(3, '0')}`, series_ticker: 'KXTESTCRYPTO', title: `Event ${index}`,
  }));
  const gas = { event_ticker: 'KXTESTGAS-1', series_ticker: 'KXTESTGAS', title: 'Gas' };
  const decoy = { event_ticker: 'KXOTHER-1', series_ticker: 'KXOTHER', title: 'Out of scope' };
  const originalFetch = globalThis.fetch;
  const requests = [];
  globalThis.fetch = async (input) => {
    const url = new URL(String(input)); requests.push(url);
    if (url.searchParams.get('tickers')) {
      const tickers = url.searchParams.get('tickers').split(',');
      return Response.json({ events: tickers.map((id) => nestedResponse(prior, 0)), cursor: '' });
    }
    assert.equal(url.searchParams.get('with_nested_markets'), 'true');
    assert.equal(url.searchParams.get('status'), 'open');
    if (url.searchParams.get('cursor') === 'page2') {
      return Response.json({ events: openCrypto.slice(10).map((event) => nestedResponse(event, Number(event.event_ticker.slice(-3)))), cursor: '' });
    }
    const first = [...openCrypto.slice(0, 10), decoy, gas];
    return Response.json({ events: first.map((event) => nestedResponse(event, event === decoy ? 999999 : event === gas ? 2 : Number(event.event_ticker.slice(-3)))), cursor: 'page2' });
  };
  try {
    const result = await scanNestedOpenEvents(seriesMap, [prior], Date.now() + 10000);
    assert.equal(requests.length, 3);
    assert.ok(requests.every((url) => !url.pathname.endsWith('/markets')));
    assert.equal(result.openEventsScanned, 24);
    assert.equal(result.inScopeOpenEvents, 23);
    assert.equal(result.closedFollowupBatches, 1);
    assert.equal(result.ranked.crypto[0].activity.dollar_volume_24h, 21);
    assert.equal(result.ranked.crypto.length, 5);
    assert.equal(result.retained.has(decoy.event_ticker), false);
    assert.equal(result.retained.has(prior.event_ticker), true);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('scoped discovery fails closed when an expected open event is omitted', async () => {
  const { seriesMap, eventMap, prior, all } = makeUniverse(3);
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async (input) => {
    const tickers = new URL(String(input)).searchParams.get('tickers').split(',');
    const events = tickers.map((ticker) => {
      const index = all.findIndex((event) => event.event_ticker === ticker);
      return nestedResponse(all[index], index, ticker === 'KXTESTCRYPTO-002');
    }).filter(Boolean);
    return Response.json({ events, cursor: '' });
  };
  try {
    await assert.rejects(
      () => evaluateEventUniverse(eventMap, [prior], seriesMap, Date.now() + 10000),
      (error) => error.code === 'discovery_incomplete' && /partial rankings were discarded/.test(error.message),
    );
  } finally {
    globalThis.fetch = originalFetch;
  }
});

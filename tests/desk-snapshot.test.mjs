import test from 'node:test';
import assert from 'node:assert/strict';
import { buildTerminalSnapshot, eventsCsv } from '../lib/desk-snapshot.mjs';

const series = [
  { ticker: 'KXCR', title: 'Crypto', category: 'Crypto', categories: ['Crypto'] },
  { ticker: 'KXAAAGASM', title: 'US gas price', category: 'Economics', categories: ['Economics'] },
  { ticker: 'KXWTI', title: 'WTI crude oil', category: 'Economics', categories: ['Economics', 'Commodities'] },
  { ticker: 'KXNGAS', title: 'Natural gas price peak', category: 'Economics', categories: ['Economics'] },
  { ticker: 'KXGASBAN', title: 'Gas stove ban', category: 'Politics', categories: ['Politics'] },
  { ticker: 'KXEL', title: 'Election', category: 'Elections', categories: ['Elections', 'Politics'] },
  { ticker: 'KXTV', title: 'Show', category: 'Entertainment', categories: ['Entertainment'] },
  { ticker: 'KXGOLF', title: 'PGA Golf', category: 'Sports', categories: ['Sports'] },
  { ticker: 'KXNFL', title: 'Football', category: 'Sports', categories: ['Sports'] },
];
function market(ticker, event, volume, status = 'active', last = '.5000') {
  return {
    ticker, event_ticker: event, market_type: 'binary', status, result: status === 'finalized' ? 'yes' : '',
    volume_24h_fp: String(volume), volume_fp: String(volume * 2), open_interest_fp: '10', notional_value_dollars: '1.0000',
    last_price_dollars: last, previous_price_dollars: '.4000', yes_bid_dollars: '.4900', yes_ask_dollars: '.5100',
    no_bid_dollars: '.4900', no_ask_dollars: '.5100', close_time: '2026-12-31T00:00:00Z',
  };
}
function event(ticker, seriesTicker, volume, extra = []) {
  return { event_ticker: ticker, series_ticker: seriesTicker, title: ticker, markets: [market(`${ticker}-M`, ticker, volume), ...extra] };
}

test('Actions adapter ranks true event 24h activity, preserves contracts and excludes lookalikes', () => {
  const volumes = [0, 5, 100, 50, 25, 10, 1];
  const rawEvents = volumes.map((volume, index) => {
    const id = `KXCR-${index}`;
    if (index === 2) return event(id, 'KXCR', volume, [market(`${id}-SETTLED`, id, 25, 'finalized', '.8000'), market(`${id}-THIRD`, id, 1)]);
    return event(id, 'KXCR', volume);
  });
  rawEvents.push(
    event('KXAAAGASM-1', 'KXAAAGASM', 200),
    event('KXWTI-1', 'KXWTI', 999999),
    event('KXNGAS-1', 'KXNGAS', 999999),
    event('KXGASBAN-1', 'KXGASBAN', 999999),
    event('KXEL-1', 'KXEL', 10),
    event('KXTV-1', 'KXTV', 20),
    event('KXGOLF-1', 'KXGOLF', 30),
    event('KXNFL-1', 'KXNFL', 999999),
  );
  const observedAt = '2026-12-15T00:30:00.000Z';
  const { snapshot, contracts, report } = buildTerminalSnapshot({ rawSeries: series, rawEvents, observedAt, sweep: { pages: 2, globalOpenEvents: rawEvents.length } });
  const crypto = snapshot.events.filter((row) => row.topic === 'crypto');
  assert.deepEqual(crypto.map((row) => row.event_ticker), ['KXCR-2', 'KXCR-3', 'KXCR-4', 'KXCR-5', 'KXCR-1']);
  assert.equal(crypto[0].dollar_volume_24h, 126);
  assert.equal(crypto[0].estimated_turnover_24h, 70.5);
  assert.equal(contracts.contracts['KXCR-2'].length, 3);
  assert.equal(contracts.contracts['KXCR-2'].filter((row) => row.is_quote_tracked).length, 2, 'settled child is not quote tracked');
  assert.equal(snapshot.events.length, 9);
  for (const decoy of ['KXWTI-1', 'KXNGAS-1', 'KXGASBAN-1', 'KXNFL-1']) assert.equal(snapshot.events.some((row) => row.event_ticker === decoy), false);
  assert.ok(snapshot.markets.every((row) => row.source_url.startsWith('https://external-api.demo.kalshi.co/')));
  assert.equal(report.complete_scan, true);
  const csv = eventsCsv(snapshot.events);
  assert.equal(csv.trim().split('\r\n').length, 10);
  for (const line of csv.trim().split('\r\n').slice(1)) assert.ok(line.includes('https://external-api.demo.kalshi.co/trade-api/v2/events/'));
});

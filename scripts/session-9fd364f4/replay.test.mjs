import assert from 'node:assert/strict';
import { test } from 'node:test';
import { signal, replay } from './replay.mjs';

test('volume regime flips side; future volume cannot change the signal', () => {
  const bars = Array.from({ length: 6 }, (_, t) => ({ t, v: 10, c: 0.4 }));
  const bar = { t: 6, v: 20, c: 0.48, bid: 0.46, ask: 0.49 };
  bars.push(bar, { t: 7, v: 90000 });
  const ctx = { bar, bars, barIndex: 6, hoursToClose: 1 };
  assert.equal(signal(ctx).side, 'yes');
  bars[7].v = 0;
  assert.equal(signal(ctx).side, 'yes');
  bar.v = 19;
  assert.equal(signal(ctx).side, 'no');
  bar.bid = 0;
  assert.equal(signal(ctx), null);
});
test('fails closed on non-demo input and empty samples', () => {
  assert.throws(() => replay({ environment: 'production' }), /demo/);
  assert.equal(replay({ environment: 'demo', apiBase: 'https://external-api.demo.kalshi.co/trade-api/v2', markets: [] }).passesScreen, false);
});

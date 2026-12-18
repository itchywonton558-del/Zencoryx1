import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';

function inspect(base) {
  const env = { ...process.env, KALSHI_API_BASE: base };
  for (const name of ['KALSHI_API_KEY_ID', 'KALSHI_KEY_ID', 'KALSHI_PRIVATE_KEY_PEM', 'KALSHI_PRIVATE_KEY', 'KALSHI_PRIVATE_KEY_FILE']) delete env[name];
  const result = spawnSync(process.execPath, ['scripts/kalshi/demo-reconcile.mjs'], { env, encoding: 'utf8' });
  assert.equal(result.status, 0, result.stderr);
  return result.stdout;
}

test('only exact documented HTTPS demo API bases pass, with no network or credentials', () => {
  for (const base of ['https://external-api.demo.kalshi.co/trade-api/v2', 'https://demo-api.kalshi.co/trade-api/v2/']) {
    assert.match(inspect(base), /base_is_demo: true/);
  }
  for (const base of [
    'https://example.com/demo.kalshi.co',
    'https://external-api.demo.kalshi.co.example.com/trade-api/v2',
    'https://external-api.demo.kalshi.co@example.com/trade-api/v2',
    'http://external-api.demo.kalshi.co/trade-api/v2',
    'https://external-api.demo.kalshi.co:8443/trade-api/v2',
    'https://external-api.demo.kalshi.co/trade-api/v2?redirect=1',
    'https://external-api.demo.kalshi.co/other',
    'not a URL'
  ]) assert.match(inspect(base), /base_is_demo: false/, base);
});

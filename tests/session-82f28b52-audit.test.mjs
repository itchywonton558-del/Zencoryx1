import test from 'node:test';
import assert from 'node:assert/strict';
import { audit } from '../scripts/session-82f28b52/audit.mjs';

test('offline audit locks private routes without a token and uses a network stub', async () => {
  const result = await audit();
  assert.equal(result.locked_without_token, true);
  assert.equal(result.network_calls, 0);
  for (const key of ['non_demo_base_reached', 'repeated_get_submitted_twice', 'repeated_get_new_order_ids', 'upstream_failure_reported_outer_ok']) {
    assert.equal(typeof result[key], 'boolean');
  }
});

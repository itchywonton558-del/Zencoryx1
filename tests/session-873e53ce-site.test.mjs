import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFileSync, existsSync, readdirSync } from 'node:fs';
import path from 'node:path';

const root = process.cwd();
const site = path.join(root, 'docs/session-873e53ce');
const read = (file) => readFileSync(path.join(site, file), 'utf8');

test('site builder emits source-linked category pages and preserves zero values', () => {
  execFileSync(process.execPath, ['scripts/session-873e53ce/build-site.mjs'], { cwd: root, stdio: 'pipe' });
  const index = read('index.html');
  assert.match(index, /Curated market rows/);
  assert.match(index, /12/);
  assert.equal((index.match(/Demo market ↗/g) || []).length, 12);
  const strategy = read('strategy.html');
  assert.match(strategy, /<td>24<\/td><td>0<\/td><td>0<\/td><td>0<\/td>/);
  assert.match(strategy, /INSUFFICIENT_SAMPLE/);
  assert.match(strategy, /H-EED-1/);
  assert.match(strategy, /LOW_N/);
  assert.match(strategy, /H-EED-2/);
  assert.match(strategy, /REJECTED/);
  for (const file of ['stocks.html', 'crypto.html', 'metals.html', 'energy-futures.html']) {
    assert.ok(existsSync(path.join(site, file)), file);
    assert.match(read(file), /style\.css/);
  }
  assert.equal(readdirSync(path.join(site, 'data')).some((f) => f.endsWith('.html')), false);
});

test('energy expiration and account values stay blank and flagged', () => {
  execFileSync(process.execPath, ['scripts/session-873e53ce/build-site.mjs'], { cwd: root, stdio: 'pipe' });
  const energy = read('energy-futures.html');
  assert.match(energy, /future-name-expiration-unverified/);
  assert.match(energy, /<td>—<\/td>/);
  const portfolio = read('portfolio.html');
  assert.match(portfolio, /orders submitted: 0/);
  assert.match(portfolio, /not configured/);
  assert.match(portfolio, /Paper positions are simulated entries, not account fills/);
  const flagged = read('flagged.html');
  assert.match(flagged, /Bid-low|bid-low/);
  assert.match(flagged, /Account performance is not configured or verified/);
  const verification = read('verification.html');
  assert.match(verification, /<tbody><tr><td>Session engine tests<\/td><td><code>/);
  assert.doesNotMatch(verification, /<tbody>Session engine tests/);
});

test('published session data contains no private-key material or credential assignment', () => {
  const files = readdirSync(path.join(site, 'data')).filter((f) => f.endsWith('.json'));
  for (const file of files) {
    const text = readFileSync(path.join(site, 'data', file), 'utf8');
    assert.ok(!/BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY/.test(text), file);
    assert.ok(!/KALSHI_DEMO_PRIVATE_KEY\s*=\s*\S/.test(text), file);
  }
});

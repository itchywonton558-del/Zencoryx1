// Session 6820540e — offline checks for the F-45-01 Supabase edge closure artifacts.
// No network, no credentials. Run by .github/workflows/session-6820540e-edge-closure.yml.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (p) => fs.readFileSync(path.join(root, p), 'utf8');

test('gated kalshi edge bundle is current and contains the fail-closed gate', () => {
  execFileSync(process.execPath, ['scripts/build-kalshi-edge.mjs', '--check'], { cwd: root, stdio: 'pipe' });
  const bundle = read('supabase/functions/kalshi/bundle.js');
  assert.match(bundle, /DESK_ACCESS_TOKEN/, 'bundle must read DESK_ACCESS_TOKEN');
  assert.match(bundle, /private_routes_locked/, 'bundle must answer private_routes_locked when the token is unset');
  assert.match(bundle, /invalid_desk_token/, 'bundle must reject a wrong token');
  assert.ok(!/-----BEGIN PRIVATE KEY-----[A-Za-z0-9+/=\n]{40,}/.test(bundle), 'bundle must not embed a private key');
});

test('kalshi source gate stays fail-closed when the secret is absent', () => {
  const src = read('supabase/functions/kalshi/index.ts');
  assert.match(src, /if \(!DESK_TOKEN\) return json\(403, PRIVATE_LOCKED\)/);
  // /portfolio and /order both require the token before any upstream call.
  const portfolio = src.slice(src.indexOf('if (p === "/portfolio")'), src.indexOf('if (p === "/order"'));
  assert.match(portfolio, /!DESK_TOKEN/);
  assert.match(portfolio, /privateAllowed\(req\)/);
  const order = src.slice(src.indexOf('if (p === "/order"'));
  assert.match(order, /!DESK_TOKEN/);
  assert.match(order, /privateAllowed\(req\)/);
});

test('closure evidence JSON records 12/12 probes and no signed-account identifiers', () => {
  const ev = JSON.parse(read('data/session-6820540e/edge-closure.json'));
  assert.equal(ev.session, '6820540e');
  assert.equal(ev.summary.probes, 12);
  assert.equal(ev.summary.failed.length, 0);
  assert.equal(ev.summary.passed, 12);
  const ids = new Set(ev.results.map((r) => r.id));
  for (const id of ['kalshi-portfolio', 'desk-api-selftest', 'engine-account', 'kalshi-public-proxy-private-path']) {
    assert.ok(ids.has(id), `missing probe ${id}`);
  }
  const raw = JSON.stringify(ev);
  assert.ok(!raw.includes('88780524'), 'user_id must not appear in evidence');
  assert.ok(!/"balance_dollars"\s*:/.test(raw), 'raw balance field must not appear in evidence');
  for (const r of ev.results) {
    if (r.kind === 'signed-account' && r.id !== 'kalshi-public-proxy-private-path') {
      assert.ok([403, 410].includes(r.status), `${r.id} must be locked, got ${r.status}`);
    }
  }
});

test('session report page exists and links the evidence and live endpoints', () => {
  const page = read('docs/session-6820540e/index.html');
  assert.match(page, /data\/session-6820540e\/edge-closure\.json|blob\/main\/data\/session-6820540e\/edge-closure\.json/);
  assert.match(page, /functions\/v1\/kalshi\/health/);
  assert.match(page, /functions\/v1\/desk-api\/health/);
  assert.ok(!page.includes('88780524'), 'report must not contain raw user_id');
});

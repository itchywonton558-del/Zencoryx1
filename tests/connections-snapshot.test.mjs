import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');

function readJson(rel) {
  return JSON.parse(readFileSync(join(ROOT, rel), 'utf8'));
}

const SNAPSHOT_PATH = 'data/connections/snapshot.json';

test('connections snapshot exists and parses', () => {
  assert.ok(existsSync(SNAPSHOT_PATH), `${SNAPSHOT_PATH} must exist`);
  const snap = readJson(SNAPSHOT_PATH);
  assert.equal(typeof snap, 'object');
  assert.equal(snap.session, 'c7588391');
  assert.match(snap.generatedAt, /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z$/);
});

test('snapshot covers the full connected-tools suite', () => {
  const snap = readJson(SNAPSHOT_PATH);
  const names = snap.connectors.map((c) => c.connector).sort();
  assert.deepEqual(names, [
    'github',
    'google_docs',
    'google_drive',
    'google_sheets',
    'google_slides',
    'linear',
    'notion',
    'supabase',
    'vercel',
  ]);
  for (const c of snap.connectors) {
    assert.ok(['enabled', 'unsupported', 'error'].includes(c.status), `bad status for ${c.connector}`);
    assert.ok(c.verifiedBy && c.verifiedBy.length > 10, `${c.connector} must record how it was verified`);
    assert.ok(c.limitation && c.limitation.length > 10, `${c.connector} must record a manual-review limitation`);
  }
});

test('no credential material in the snapshot', () => {
  const raw = readFileSync(join(ROOT, SNAPSHOT_PATH), 'utf8');
  assert.ok(!raw.includes('PRIVATE KEY'), 'no PEM private-key markers');
  assert.ok(!/-----BEGIN [A-Z ]*PRIVATE KEY-----/.test(raw), 'no key blocks');
  // The Vercel KALSHI_BASE_URL value is fine; sensitive values must stay redacted.
  assert.ok(!/KALSHI_DEMO_PRIVATE_KEY"\s*:\s*"[A-Za-z0-9+/=]{40,}/.test(raw), 'no private-key values');
  // No Kalshi credential identifier: the scanner flags key-id context plus a UUID on one line.
  const keyIdLine = /(?:key\s*id|KALSHI_KEY_ID|KALSHI-ACCESS-KEY)[^0-9a-f]{0,100}[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i;
  assert.ok(!keyIdLine.test(raw), 'no Kalshi credential identifier stored');
});

test('supabase write evidence recorded', () => {
  const snap = readJson(SNAPSHOT_PATH);
  const supa = snap.connectors.find((c) => c.connector === 'supabase');
  assert.equal(supa.projectRef, 'feaxzaenefobyfiuyyur');
  assert.equal(supa.writeEvidence.table, 'public.arena_c7588391_connections');
  assert.equal(supa.writeEvidence.rowsInserted, 9);
  assert.match(supa.writeEvidence.rls, /fail-closed/);
});

test('vercel inventory records five projects with read-only handling', () => {
  const snap = readJson(SNAPSHOT_PATH);
  const vercel = snap.connectors.find((c) => c.connector === 'vercel');
  assert.equal(vercel.projects.length, 5);
  const server = vercel.projects.find((p) => p.name === 'server');
  assert.ok(server, 'server project recorded with ERROR state');
  assert.equal(server.production, 'ERROR (build failing on main 1c23443)');
  for (const p of vercel.projects) {
    for (const label of p.envKeysObserved || []) {
      if (label.includes('sensitive')) {
        assert.ok(label.includes('redacted'), `sensitive env labels must state redaction: ${label}`);
      }
    }
  }
});

test('connections page links every connector and the snapshot', () => {
  const html = readFileSync(join(ROOT, 'docs/connections.html'), 'utf8');
  for (const name of ['GitHub', 'Vercel', 'Supabase', 'Linear', 'Notion', 'Google Docs', 'Google Sheets', 'Google Drive', 'Google Slides']) {
    assert.ok(html.includes(name), `connections page must mention ${name}`);
  }
  assert.ok(html.includes('data/connections/snapshot.json'), 'page must reference the machine-readable snapshot');
  assert.ok(html.includes('Limitations'), 'page must carry the manual-review limitations section');
  assert.ok(!/-----BEGIN [A-Z ]*PRIVATE KEY-----/.test(html), 'no key blocks on the page');
});

test('limitations addendum appended to LIMITATIONS.md', () => {
  const md = readFileSync(join(ROOT, 'LIMITATIONS.md'), 'utf8');
  assert.ok(md.includes('Connected-suite addendum (session c7588391'), 'addendum heading present');
  assert.ok(md.includes('arena_c7588391_connections'), 'Supabase write evidence referenced');
});

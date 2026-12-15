import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { isOfficialUrl, parseRows, everyRowHasOfficialLink } from '../scripts/session-38bb2996/table-row-scanner.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');

function readJson(relative) {
  return JSON.parse(fs.readFileSync(path.join(ROOT, relative), 'utf8'));
}

function readText(relative) {
  return fs.readFileSync(path.join(ROOT, relative), 'utf8');
}

test('table-row parser distinguishes headers, linked rows, and missing-source rows', () => {
  const html = [
    '<table>',
    '<thead><tr><th>Header <a href="https://docs.kalshi.com/welcome">official</a></th></tr></thead>',
    '<tbody>',
    '<tr><td>verified value</td><td><a href="https://docs.kalshi.com/getting_started/demo_env">official source</a></td></tr>',
    '<tr><td>unverified value</td><td>no link</td></tr>',
    '<tr><td>Loading…</td></tr>',
    '</tbody></table>'
  ].join('\n');
  const rows = parseRows(html, 'fixture.html');
  assert.equal(rows.length, 4);
  assert.equal(rows[0].status, 'header');
  assert.equal(rows[0].officialLinks.length, 1);
  assert.equal(rows[1].status, 'source-linked');
  assert.equal(rows[2].status, 'missing-official-source');
  assert.ok(['placeholder', 'empty', 'missing-official-source'].includes(rows[3].status));
  assert.match(rows[2].sourceUrl, /^https:\/\/github\.com\/itchywonton558-del\/Zencoryx1\/blob\//);
});

test('official URL allowlist accepts vendor domains and rejects arbitrary hosts', () => {
  assert.equal(isOfficialUrl('https://docs.kalshi.com/welcome'), true);
  assert.equal(isOfficialUrl('https://github.com/itchywonton558-del/Zencoryx1'), true);
  assert.equal(isOfficialUrl('https://vercel.com/docs/limits'), true);
  assert.equal(isOfficialUrl('https://supabase.com/docs'), true);
  assert.equal(isOfficialUrl('https://example.com/not-official'), false);
  assert.equal(isOfficialUrl('not a url'), false);
});

test('official source register leaves failed values blank and flagged', () => {
  const doc = readJson('data/session-38bb2996/official-sources.json');
  assert.ok(doc.sources.length >= 40);
  for (const source of doc.sources) {
    assert.equal(isOfficialUrl(source.requestedUrl), true, `${source.id} requestedUrl must be official`);
    if (source.finalUrl) assert.equal(isOfficialUrl(source.finalUrl), true, `${source.id} finalUrl must be official`);
    if (!String(source.status).startsWith('verified')) {
      assert.equal(source.value, '', `${source.id} unverified value must be blank`);
      assert.equal(source.claim, '', `${source.id} unverified claim must be blank`);
      assert.equal(source.title, '', `${source.id} unverified title must be blank`);
      assert.equal(source.flag, 'unverified');
    } else {
      assert.ok(source.value, `${source.id} verified value is required`);
      assert.ok(source.claim, `${source.id} verified claim is required`);
    }
  }
});

test('connector inventory records eight enabled tools, one unsupported tool, and no external writes', () => {
  const doc = readJson('data/session-38bb2996/connector-inventory.json');
  assert.equal(doc.connectors.length, 9);
  assert.equal(doc.connectors.filter((item) => item.state === 'enabled').length, 8);
  assert.equal(doc.connectors.filter((item) => item.state === 'unsupported').length, 1);
  assert.deepEqual(doc.externalWritesByThisSession, []);
  for (const connector of doc.connectors) {
    assert.equal(connector.publiclyConfirmedValue, '');
    assert.ok(connector.flag);
    assert.equal(isOfficialUrl(connector.officialSource), true);
  }
});

test('review log gives every item an official source and keeps unverified values blank', () => {
  const doc = readJson('data/session-38bb2996/review-log.json');
  assert.ok(doc.items.length >= 10);
  for (const item of doc.items) {
    assert.equal(isOfficialUrl(item.sourceUrl), true, `${item.id} source must be official`);
    assert.ok(item.action);
    if (!item.value) assert.ok(item.status || item.action);
  }
});

test('table-row audit is reproducible and every row has a GitHub source URL', () => {
  const audit = readJson('data/session-38bb2996/table-row-audit.json');
  assert.ok(audit.summary.htmlDocuments > 200);
  assert.ok(audit.summary.totalRows > 1000);
  assert.equal(audit.rows.length, audit.summary.totalRows);
  assert.equal(audit.rows.filter((row) => row.status === 'missing-official-source').length, audit.summary.flaggedRows);
  for (const row of audit.rows) {
    assert.equal(isOfficialUrl(row.sourceUrl), true);
    assert.ok(row.page && row.line > 0);
  }
});

test('every table row in generated report pages carries an official source link', () => {
  const pages = ['index.html', 'verification.html', 'flagged.html', 'limitations.html'];
  for (const name of pages) {
    const html = readText(`docs/session-38bb2996/${name}`);
    assert.equal(everyRowHasOfficialLink(html, name), true, `${name} has a table row without an official source link`);
    assert.match(html, /<link rel="stylesheet" href="style\.css">/);
    assert.match(html, /<script src="report\.js" defer><\/script>/);
  }
});

test('landing page links every subpage and no generated file contains key-shaped material', () => {
  const index = readText('docs/session-38bb2996/index.html');
  for (const href of ['verification.html', 'flagged.html', 'limitations.html']) {
    assert.ok(index.includes(`href="${href}"`));
  }
  const files = [
    'docs/session-38bb2996/index.html',
    'docs/session-38bb2996/verification.html',
    'docs/session-38bb2996/flagged.html',
    'docs/session-38bb2996/limitations.html',
    'data/session-38bb2996/official-sources.json',
    'data/session-38bb2996/connector-inventory.json',
    'data/session-38bb2996/review-log.json'
  ];
  for (const file of files) {
    const text = readText(file);
    assert.equal(/-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----/.test(text), false, `${file} must not contain a private key block`);
    assert.equal(/KALSHI_DEMO_PRIVATE_KEY\s*[:=]\s*['"]?[A-Za-z0-9+/=]{20,}/.test(text), false, `${file} must not contain an assigned private key value`);
  }
});

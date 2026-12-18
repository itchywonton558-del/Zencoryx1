// Session 3fbef4a3 — published-site tests: source links on every table row,
// blank+flagged handling, credential hygiene, verdict consistency, page wiring.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SITE = path.join(ROOT, 'docs/session-3fbef4a3');
const PAGES = ['index.html', 'strategy.html', 'paper.html', 'verification.html', 'limitations.html', 'flagged.html'];

function read(page) {
  return readFileSync(path.join(SITE, page), 'utf8');
}

function tbodyRows(html) {
  const rows = [];
  const tbodyRe = /<tbody>([\s\S]*?)<\/tbody>/g;
  let m;
  while ((m = tbodyRe.exec(html))) {
    const trRe = /<tr\b[^>]*>([\s\S]*?)<\/tr>/g;
    let r;
    while ((r = trRe.exec(m[1]))) rows.push(r[0]);
  }
  return rows;
}

test('all six pages and the stylesheet exist', () => {
  for (const p of [...PAGES, 'style.css']) {
    assert.ok(existsSync(path.join(SITE, p)), `${p} must exist`);
  }
});

test('every table row on every page carries an https source link', () => {
  for (const p of PAGES) {
    const html = read(p);
    const rows = tbodyRows(html);
    assert.ok(rows.length > 0, `${p} must publish data tables`);
    rows.forEach((row, i) => {
      assert.match(row, /href="https:\/\//, `${p} row ${i + 1} must contain an https source link:\n${row.slice(0, 240)}`);
    });
  }
});

test('verification page leaves unconfirmable values blank and flags them', () => {
  const html = read('verification.html');
  const rows = tbodyRows(html);
  const blankRows = rows.filter((r) => r.includes('— left blank'));
  assert.ok(blankRows.length >= 3, 'expected at least 3 blank+unverified rows');
  for (const r of blankRows) {
    assert.match(r, /⚠ unverified \(blank\)/, 'blank rows must be marked unverified');
    assert.match(r, /class="unverified"/, 'blank value cell must be class=unverified');
    assert.match(r, /href="https:\/\//, 'even blank rows keep their source link');
  }
  // verified rows must never be blank
  for (const r of rows.filter((x) => x.includes('✅ verified'))) {
    assert.ok(!r.includes('— left blank'), 'verified rows must carry a value');
  }
});

test('flagged page publishes every F-3F flag with a source', () => {
  const html = read('flagged.html');
  for (const id of ['f-3f-01', 'f-3f-02', 'f-3f-03', 'f-3f-04', 'f-3f-05', 'f-3f-06', 'f-3f-07', 'f-3f-08', 'f-3f-09']) {
    assert.ok(html.includes(`id="${id}"`), `missing flag anchor ${id}`);
  }
  for (const row of tbodyRows(html)) {
    assert.match(row, /href="https:\/\//, 'flagged rows need sources');
  }
});

test('dashboard verdict matches the committed lab output', () => {
  const lab = JSON.parse(readFileSync(path.join(ROOT, 'data/session-3fbef4a3/fl-lab.json'), 'utf8'));
  const html = read('index.html');
  assert.ok(html.includes(lab.verdict.replace(/&/g, '&amp;')) || html.includes(lab.verdict), 'verdict text must appear on dashboard');
  const strat = read('strategy.html');
  assert.ok(strat.includes(String(lab.selectedVariant)), 'selected variant must appear on strategy page');
});

test('strategy page trade rows match committed fl-trades.json (selected variant)', () => {
  const lab = JSON.parse(readFileSync(path.join(ROOT, 'data/session-3fbef4a3/fl-lab.json'), 'utf8'));
  const doc = JSON.parse(readFileSync(path.join(ROOT, 'data/session-3fbef4a3/fl-trades.json'), 'utf8'));
  const expected = doc.trades.filter((t) => t.variant === lab.selectedVariant && t.category === 'favorite-carry').length;
  const html = read('strategy.html');
  const rows = tbodyRows(html);
  // last table on the page is the trade table; count rows containing kalshi event links
  const tradeRows = rows.filter((r) => r.includes('href="https://kalshi.com/events/'));
  assert.equal(tradeRows.length, expected, `expected ${expected} trade rows with event links`);
});

test('paper page ledger rows match the committed ledger', () => {
  const ledger = JSON.parse(readFileSync(path.join(ROOT, 'data/session-3fbef4a3/paper-ledger.json'), 'utf8'));
  const html = read('paper.html');
  for (const t of ledger.trades) {
    assert.ok(html.includes(t.ticker), `ledger ticker ${t.ticker} must render`);
    assert.ok(html.includes(t.reason.rule), 'reason rule must render');
  }
});

test('no credential material anywhere in the session outputs', () => {
  const roots = [path.join(SITE), path.join(ROOT, 'data/session-3fbef4a3'), path.join(ROOT, 'scripts/session-3fbef4a3')];
  const pemRe = /BEGIN [A-Z ]*PRIVATE KEY/;
  const keyIdRe = /6a77cab2-a10a-41ff-a364-14c9a32fee8d/;
  function walk(dir) {
    for (const e of readdirSync(dir, { withFileTypes: true })) {
      const p = path.join(dir, e.name);
      if (e.isDirectory()) { walk(p); continue; }
      if (!/\.(html|json|mjs|css|md|yml)$/.test(e.name)) continue;
      const txt = readFileSync(p, 'utf8');
      assert.ok(!pemRe.test(txt), `PEM material found in ${p}`);
      assert.ok(!keyIdRe.test(txt), `API key id found in ${p}`);
    }
  }
  for (const r of roots) walk(r);
});

test('nav wiring: every page links back to the root site and siblings', () => {
  for (const p of PAGES) {
    const html = read(p);
    assert.ok(html.includes('href="../../index.html"'), `${p} must link the root site`);
    for (const [href] of PAGES.map((x) => [x])) {
      if (href === p) continue;
      assert.ok(html.includes(`href="${href}"`), `${p} must link ${href}`);
    }
    assert.ok(html.includes('href="style.css"'), `${p} must link the stylesheet`);
  }
});

test('live/interactive suggestions section is published on the dashboard', () => {
  const html = read('index.html');
  assert.ok(html.includes('Suggestions — make the site more live and interactive'));
  assert.ok(html.includes('https://docs.kalshi.com/api-reference/websocket/get-ws-v2'), 'must cite official WS docs');
});

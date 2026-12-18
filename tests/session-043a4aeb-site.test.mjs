// Session 043a4aeb — site tests: generated pages must match committed data,
// and every outbound URL must be an official/expected host (no guessed links).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { execFileSync } from 'node:child_process';

const SITE = 'docs/session-043a4aeb';

test('build-site --check: published pages byte-match committed JSON', () => {
  execFileSync('node', ['scripts/session-043a4aeb/build-site.mjs', '--check'], { stdio: 'pipe' });
});

test('every expected page exists with nav + no-strategy-claimed banner', () => {
  const pages = [
    'index.html',
    'executive-summary.html',
    'analysis.html',
    'portfolio.html',
    'flagged.html',
    'limitations.html',
    'interactivity.html',
    'verification.html',
  ];
  for (const p of pages) {
    const html = readFileSync(`${SITE}/${p}`, 'utf8');
    assert.match(html, /<nav class="pages">/, `${p} has nav`);
    assert.match(html, /style\.css/, `${p} has stylesheet`);
    if (p === 'index.html') {
      assert.match(html, /No strategy is claimed profitable/);
    }
  }
  // style.css + app.js + data copies present
  assert.ok(readdirSync(`${SITE}/data`).includes('lab-results.json'));
  assert.ok(readdirSync(`${SITE}/data`).includes('paper-ledger.json'));
  assert.ok(readdirSync(`${SITE}/data`).includes('performance.json'));
});

test('all lab trades appear as sourced rows in analysis.html', () => {
  const lab = JSON.parse(readFileSync('data/session-043a4aeb/lab-results.json', 'utf8'));
  const html = readFileSync(`${SITE}/analysis.html`, 'utf8');
  let rows = 0;
  for (const h of lab.hypotheses) {
    for (const t of h.trades) {
      assert.ok(html.includes(`>${t.ticker}<`), `analysis.html row for ${t.ticker}`);
      assert.ok(html.includes(t.kalshiUrl), `kalshiUrl for ${t.ticker}`);
      assert.ok(html.includes(t.apiUrl), `apiUrl for ${t.ticker}`);
      rows++;
    }
    assert.ok(html.includes(h.verdict), `${h.id} verdict published`);
  }
  assert.equal(rows, lab.hypotheses.reduce((a, h) => a + h.n, 0));
});

test('every open ledger position appears in portfolio.html with reasoning', () => {
  const led = JSON.parse(readFileSync('data/session-043a4aeb/paper-ledger.json', 'utf8'));
  const html = readFileSync(`${SITE}/portfolio.html`, 'utf8');
  const open = led.trades.filter((t) => t.status === 'open');
  for (const t of open) {
    assert.ok(html.includes(`>${t.ticker}<`), `portfolio row for ${t.ticker}`);
    assert.ok(html.includes(t.sourceUrls.kalshiEvent), `event source for ${t.ticker}`);
  }
});

test('outbound URLs restricted to official/expected hosts', () => {
  const allowed = [
    /^https:\/\/kalshi\.com\//,
    /^https:\/\/docs\.kalshi\.com\//,
    /^https:\/\/external-api\.demo\.kalshi\.co\//,
    /^https:\/\/demo-api\.kalshi\.co\//,
    /^https:\/\/zencoryx1-kalshi-relay\.vercel\.app\//,
    /^https:\/\/github\.com\/itchywonton558-del\/Zencoryx1/,
    /^https:\/\/docs\.github\.com\//,
    /^https:\/\/itchywonton558-del\.github\.io\/Zencoryx1\//,
    /^https:\/\/pypi\.org\//, // only if ever linked; harmless
  ];
  const files = readdirSync(SITE).filter((f) => f.endsWith('.html'));
  const offenders = [];
  for (const f of files) {
    const html = readFileSync(`${SITE}/${f}`, 'utf8');
    const re = /href="(https?:\/\/[^"]+)"/g;
    let m;
    while ((m = re.exec(html))) {
      const url = m[1];
      if (!allowed.some((rx) => rx.test(url))) offenders.push(`${f}: ${url}`);
      assert.ok(!url.includes('localhost') && !url.includes('127.0.0.1'), `${f}: ${url}`);
    }
  }
  assert.deepEqual(offenders, [], 'unexpected outbound hosts');
});

test('flagged page lists every blank-field policy and F-043 flags', () => {
  const html = readFileSync(`${SITE}/flagged.html`, 'utf8');
  for (const id of ['F-01', 'F-043-01', 'F-043-02', 'F-043-03', 'F-043-04', 'F-043-05', 'F-043-06', 'F-043-07', 'F-043-08']) {
    assert.ok(html.includes(id), `flag ${id} listed`);
  }
});

test('executive summary publishes verdicts verbatim from lab-results.json', () => {
  const lab = JSON.parse(readFileSync('data/session-043a4aeb/lab-results.json', 'utf8'));
  const html = readFileSync(`${SITE}/executive-summary.html`, 'utf8');
  assert.ok(html.includes(lab.executiveFinding.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')) ||
            html.includes(lab.executiveFinding.slice(0, 120)), 'executive finding present');
  for (const h of lab.hypotheses) {
    assert.ok(html.includes(h.verdict), `${h.id} verdict`);
    assert.ok(html.includes(String(h.n)), `${h.id} n`);
  }
});

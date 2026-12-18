import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import crypto from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { JSDOM } from 'jsdom';

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
const DATA = path.join(ROOT, 'data/session-8e42d440');
const SITE = path.join(ROOT, 'docs/session-8e42d440');
const readJson = (file) => JSON.parse(fs.readFileSync(file, 'utf8'));
const results = readJson(path.join(DATA, 'frozen/results.json'));
const verification = readJson(path.join(DATA, 'verification.json'));
const rows = readJson(path.join(DATA, 'rows.json')).rows;

function dom(file) { return new JSDOM(fs.readFileSync(file, 'utf8'), { url: `https://example.test/docs/session-8e42d440/${path.basename(file)}` }); }

test('frozen replay and offline audit retain the recorded acceptance results', () => {
  const h1 = results.hypotheses.find((h) => h.id === 'H-EED-1');
  const h2 = results.hypotheses.find((h) => h.id === 'H-EED-2');
  assert.equal(h1.base.n, 30); assert.equal(h1.base.net, 8.9508); assert.equal(h1.verdict, 'LOW_N'); assert.equal(h1.gates.topicBreadth, false);
  assert.equal(h2.base.n, 35); assert.equal(h2.base.net, -1.3037); assert.equal(h2.verdict, 'REJECTED');
  assert.equal(rows.length, 65); assert.equal(verification.summary.checks, 1175); assert.equal(verification.summary.failedChecks, 0);
  assert.equal(verification.summary.inputFailures, 0); assert.equal(verification.summary.spotResolutionMatches, 6); assert.equal(verification.summary.spotPayoutMatches, 6);
  for (const input of verification.inputs) {
    assert.ok(input.snapshotPath.startsWith('data/session-8e42d440/frozen/inputs/'), 'audit must use the immutable session input copy');
    const bytes = fs.readFileSync(path.join(ROOT, input.snapshotPath));
    assert.equal(crypto.createHash('sha256').update(bytes).digest('hex'), input.actualSha256);
    assert.equal(bytes.length, input.actualBytes);
  }
  assert.ok(verification.spotChecks.every((x) => x.resolutionMatchesReplay && !x.historicalEntryQuoteVerified && !x.accountFillVerified));
});

test('all static pages and local evidence links resolve without javascript URLs', () => {
  const pages = fs.readdirSync(SITE).filter((name) => name.endsWith('.html'));
  assert.equal(pages.length, 18);
  for (const name of pages) {
    const document = dom(path.join(SITE, name)).window.document;
    assert.ok(!/Loading report|undefined|NaN/.test(document.body.textContent), `${name} contains an unresolved placeholder`);
    for (const anchor of document.querySelectorAll('a[href]')) {
      const href = anchor.getAttribute('href');
      assert.ok(!/^javascript:/i.test(href), `${name}: javascript URL`);
      if (/^https?:\/\//i.test(href) || href.startsWith('#') || href.startsWith('mailto:')) continue;
      const clean = href.split('#')[0].split('?')[0];
      if (!clean) continue;
      const target = path.resolve(SITE, clean);
      assert.ok(fs.existsSync(target), `${name}: missing ${href}`);
    }
  }
});

test('trade table has every source-linked row and account values stay blank', () => {
  const trades = dom(path.join(SITE, 'trades.html')).window.document;
  const bodyRows = [...trades.querySelectorAll('tbody tr')];
  assert.equal(bodyRows.length, 65);
  for (const row of bodyRows) assert.ok(row.querySelector('a[href^="https://external-api.demo.kalshi.co/"]'), 'each replay row has an official market source');
  const account = dom(path.join(SITE, 'account.html')).window.document;
  for (const label of ['Balance', 'Portfolio value', 'Positions', 'Fills', 'Orders', 'Actual realized P&L', 'Strategy profitability']) {
    const row = [...account.querySelectorAll('tbody tr')].find((candidate) => candidate.cells[0]?.textContent.includes(label));
    assert.ok(row, label); assert.equal(row.cells[1].textContent.trim(), '—', `${label} must remain blank`);
  }
  assert.match(account.body.textContent, /No credentials were used in this session/);
});

test('category, asset-coverage, and manual-review pages are present and honest', () => {
  for (const name of ['gas', 'elections', 'culture', 'crypto', 'golf', 'stocks', 'perps', 'futures', 'commodities']) assert.ok(fs.existsSync(path.join(SITE, `${name}.html`)), name);
  const elections = dom(path.join(SITE, 'elections.html')).window.document;
  assert.match(elections.body.textContent, /No frozen replay rows/);
  const coverage = dom(path.join(SITE, 'coverage.html')).window.document;
  assert.match(coverage.body.textContent, /Blank cells mean not verified/);
  assert.match(coverage.body.textContent, /separate/);
  const flagged = dom(path.join(SITE, 'flagged.html')).window.document;
  for (let i = 1; i <= 9; i++) assert.ok(flagged.getElementById(`F-0${i}`), `F-0${i}`);
  assert.match(flagged.body.textContent, /Do not enable orders/);
});

test('site generation is reproducible in an isolated output directory', () => {
  const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'zencoryx-8e42d440-site-'));
  const run = spawnSync(process.execPath, ['scripts/session-8e42d440/build-site.mjs'], { cwd: ROOT, env: { ...process.env, SITE_OUT: temp }, encoding: 'utf8' });
  assert.equal(run.status, 0, run.stderr);
  const expected = fs.readdirSync(SITE).filter((name) => name.endsWith('.html') || name === 'style.css' || name === 'README.md').sort();
  const actual = fs.readdirSync(temp).sort();
  assert.deepEqual(actual, expected);
  for (const name of expected) assert.equal(fs.readFileSync(path.join(temp, name), 'utf8'), fs.readFileSync(path.join(SITE, name), 'utf8'), name);
  fs.rmSync(temp, { recursive: true, force: true });
});

test('workflow keeps scheduled account reads behind an explicit opt-in and runs acceptance tests', () => {
  const workflow = fs.readFileSync(path.join(ROOT, '.github/workflows/strategy-lab-82e871ee.yml'), 'utf8');
  assert.match(workflow, /KALSHI_LAB_SCHEDULED_ACCOUNT_READS == '1'/);
  assert.match(workflow, /github\.event\.inputs\.account_reads/);
  assert.match(workflow, /tests\/session-8e42d440-acceptance\.test\.mjs/);
  assert.match(workflow, /KALSHI_LAB_ALLOW_DEMO_ORDERS/);
  assert.doesNotMatch(workflow, /if \[ "\$\{\{ github\.ref == 'refs\/heads\/main' && success\(\) \}\}" = 'true' \]; then args\+=\(--account-reads\)/);
});

test('new session artifacts contain no PEM key material or order-submission endpoint', () => {
  const files = [];
  for (const directory of ['scripts/session-8e42d440', 'data/session-8e42d440', 'docs/session-8e42d440']) {
    for (const name of fs.readdirSync(path.join(ROOT, directory))) {
      const file = path.join(ROOT, directory, name);
      if (fs.statSync(file).isFile()) files.push(file);
    }
  }
  files.push(path.join(ROOT, 'tests/session-8e42d440-acceptance.test.mjs'));
  for (const file of files) {
    const content = fs.readFileSync(file, 'utf8');
    assert.doesNotMatch(content, /BEGIN [A-Z ]*PRIVATE KEY/, file);
    assert.doesNotMatch(content, /portfolio\/events\/orders/, file);
  }
});

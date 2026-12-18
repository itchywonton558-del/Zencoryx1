import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, existsSync } from 'node:fs';
import path from 'node:path';
import { buildSite, SITE_DIR } from '../scripts/session-65cd7724/site.mjs';

const ROOT = process.cwd();

test('site generator writes all 9 pages and they exist on disk', () => {
  const out = buildSite();
  assert.equal(out.pages.length, 9);
  for (const p of out.pages) assert.ok(existsSync(path.join(SITE_DIR, p)), p);
});

test('every HTML page in the sub-site has the disclaimer, nav and at least one official https source link', () => {
  const files = readdirSync(SITE_DIR).filter((f) => f.endsWith('.html'));
  assert.ok(files.length >= 9);
  for (const f of files) {
    const html = readFileSync(path.join(SITE_DIR, f), 'utf8');
    assert.match(html, /not financial advice/i, `${f}: disclaimer`);
    assert.match(html, /https:\/\/docs\.kalshi\.com|https:\/\/kalshi\.com|https:\/\/vercel\.com|https:\/\/docs\.github\.com/, `${f}: official source link`);
    assert.match(html, /<nav class="top"/, `${f}: nav`);
  }
});

test('the lab page renders gate results and never claims ROBUST for the committed fragile verdict', () => {
  const html = readFileSync(path.join(SITE_DIR, 'lab.html'), 'utf8');
  assert.match(html, /NOT ROBUST/);
  assert.match(html, /G4 walk-forward/);
  assert.match(html, /KXAAAGASW-26MAY25-4\.530/); // a known row from the frozen replay
  assert.doesNotMatch(html, /class="verdict ROBUST"/);
});

test('no credential-like material appears anywhere in the generated site or data', () => {
  const dirs = [SITE_DIR, path.join(ROOT, 'data/session-65cd7724')];
  for (const dir of dirs) {
    for (const f of readdirSync(dir)) {
      const full = path.join(dir, f);
      if (!/\.(html|js|css|json|md)$/.test(f)) continue;
      const txt = readFileSync(full, 'utf8');
      assert.doesNotMatch(txt, /BEGIN [A-Z ]*PRIVATE KEY/, `${f}: PEM material`);
      assert.doesNotMatch(txt, /MC4CAQAwBQYDK2VwBCIEI[A-Za-z0-9+/]{20,}/, `${f}: raw key body`);
      assert.doesNotMatch(txt, /KALSHI-ACCESS-SIGNATURE/i, `${f}: signing header`);
    }
  }
});

test('flagged page lists the exposed-key owner action and the walk-forward caveat', () => {
  const html = readFileSync(path.join(SITE_DIR, 'flagged.html'), 'utf8');
  assert.match(html, /rotate/i);
  assert.match(html, /F-65CD-01/);
  assert.match(html, /walk-forward/i);
  assert.match(html, /data-informed/i);
});

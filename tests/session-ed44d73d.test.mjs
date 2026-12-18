import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { JSDOM } from 'jsdom';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const pagePath = path.join(root, 'docs/session-ed44d73d/index.html');
const html = readFileSync(pagePath, 'utf8');

function decodeHtml(value) {
  return value
    .replaceAll('&amp;', '&')
    .replaceAll('&quot;', '"')
    .replaceAll('&#39;', "'")
    .replaceAll('&lt;', '<')
    .replaceAll('&gt;', '>');
}

function rowsOfTable(markup) {
  const table = markup.match(/<table\b[\s\S]*?<tbody>([\s\S]*?)<\/tbody>/i)?.[1] || '';
  return [...table.matchAll(/<tr\b([^>]*)>([\s\S]*?)<\/tr>/gi)].map((match) => ({ attrs: match[1], body: match[2] }));
}

test('evidence library has required sections and accessible interactive filters', () => {
  assert.match(html, /<h1[^>]*>Research &amp; Review Library<\/h1>/);
  assert.match(html, /aria-label="Executive summary"/);
  assert.match(html, /id="review-heading"/);
  assert.match(html, /id="library-search"/);
  assert.match(html, /id="category-filter"/);
  assert.match(html, /aria-live="polite"/);
  assert.match(html, /<script src="app\.js" defer><\/script>/);
});

test('library search and category controls filter rows and announce the visible count', () => {
  const dom = new JSDOM(html, { runScripts: 'outside-only' });
  const app = readFileSync(path.join(root, 'docs/session-ed44d73d/app.js'), 'utf8');
  dom.window.eval(app);
  const { document, Event } = dom.window;
  const search = document.getElementById('library-search');
  const category = document.getElementById('category-filter');
  const rows = [...document.querySelectorAll('#evidence-table tbody tr')];
  const count = document.getElementById('result-count');
  const noResults = document.getElementById('no-results');

  assert.equal(count.textContent, `Showing ${rows.length} of ${rows.length} entries`);
  category.value = 'strategy';
  category.dispatchEvent(new Event('change'));
  assert.equal(rows.filter((row) => !row.hidden).length, 3);
  assert.equal(count.textContent, `Showing 3 of ${rows.length} entries`);

  category.value = 'all';
  category.dispatchEvent(new Event('change'));
  search.value = 'favorite';
  search.dispatchEvent(new Event('input'));
  assert.equal(rows.filter((row) => !row.hidden).length, 1);
  assert.match(count.textContent, /Showing 1 of/);

  search.value = 'no-such-library-entry';
  search.dispatchEvent(new Event('input'));
  assert.ok(noResults.hidden === false, 'empty state becomes visible when nothing matches');
  assert.equal(rows.filter((row) => !row.hidden).length, 0);
  dom.window.close();
});

test('every evidence row has a category, site destination, and GitHub source link', () => {
  const rows = rowsOfTable(html);
  assert.ok(rows.length >= 8, `expected a useful evidence library, found ${rows.length} rows`);
  for (const [index, row] of rows.entries()) {
    assert.match(row.attrs, /data-category="(operations|markets|strategy|account|review)"/, `row ${index + 1} has no known category`);
    assert.match(row.body, /<td[^>]*>\s*<a\s+href="(?:\.\.?\/|\.\.?\/\.\.?\/)[^"]+"/i, `row ${index + 1} has no internal destination`);
    assert.match(row.body, /class="source-link"\s+href="https:\/\/github\.com\/itchywonton558-del\/Zencoryx1\/(?:blob|tree)\/main\//, `row ${index + 1} has no source link to the repository`);
  }
});

test('all local page and asset references resolve inside the repository', () => {
  const links = [...html.matchAll(/\b(?:href|src)="([^"]+)"/gi)].map((match) => decodeHtml(match[1]));
  const missing = [];
  for (const href of links) {
    if (!href || href.startsWith('#') || /^(?:https?:|mailto:|tel:|data:|javascript:)/i.test(href)) continue;
    const targetPath = href.split(/[?#]/, 1)[0];
    if (!targetPath) continue;
    const resolved = path.resolve(path.dirname(pagePath), targetPath);
    if (!resolved.startsWith(root + path.sep) || !existsSync(resolved)) missing.push(href);
  }
  assert.deepEqual(missing, [], `missing or out-of-repository targets: ${missing.join(', ')}`);
});

test('review copy distinguishes context from causality and paper from account data', () => {
  assert.match(html, /not proof of causation/i);
  assert.match(html, /Simulated portfolio results, Kalshi demo-account reads and actual fills are separate evidence classes/);
  assert.match(html, /does not assert a current balance, position, fill or account return/i);
  assert.match(html, /External connectors were not queried in this GitHub-only session/i);
});

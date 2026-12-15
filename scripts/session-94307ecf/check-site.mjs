#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { JSDOM } from 'jsdom';
import { pages } from './build-site.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const dir = path.join(root, 'docs/session-94307ecf');
const failures = [];
const assert = (condition, message) => { if (!condition) failures.push(message); };
const read = p => fs.readFileSync(path.join(root, p), 'utf8');
const files = Object.keys(pages);
let links = 0, rows = 0;
for (const name of files) {
  const target = path.join(dir, name), html = fs.existsSync(target) ? fs.readFileSync(target, 'utf8') : '';
  assert(html === pages[name] + '\n', `${name}: generated HTML is stale; run node scripts/session-94307ecf/build-site.mjs`);
  const dom = new JSDOM(html); const doc = dom.window.document;
  for (const el of doc.querySelectorAll('[href],[src]')) {
    const value = el.getAttribute('href') || el.getAttribute('src'); if (!value || /^(https?:|mailto:|#|data:|javascript:|\/\/)/.test(value)) continue;
    links++; const clean = value.split('#')[0].split('?')[0]; assert(fs.existsSync(path.resolve(dir, clean)), `${name}: broken relative link ${value}`);
  }
  for (const tr of doc.querySelectorAll('tbody tr')) { rows++; assert(Boolean(tr.querySelector('a[href^="https://"]')), `${name}: static table row lacks an official HTTPS source`); }
  dom.window.close();
}
const sourceFiles = {
  '../kalshi-live/data/portfolio.json': 'data/live/portfolio.json',
  '../kalshi-live/data/alerts.json': 'data/live/alerts.json',
  '../kalshi-live/data/ticks.json': 'docs/kalshi-live/data/ticks.json',
  '../kalshi-live/data/markets.json': 'data/live/markets.json',
  '../kalshi-live/data/orderbooks.json': 'data/live/orderbooks.json',
  '../kalshi-live/data/events.json': 'data/live/events.json',
  '../kalshi-live/data/resolutions.json': 'data/live/resolutions.json',
  'data/demo.json': 'docs/session-94307ecf/data/demo.json',
};
async function render(name) {
  const dom = new JSDOM(read(`docs/session-94307ecf/${name}`), { url: `https://itchywonton558-del.github.io/Zencoryx1/docs/session-94307ecf/${name}`, runScripts: 'outside-only' });
  dom.window.fetch = async url => {
    if (String(url).startsWith('https://')) throw new Error('offline harness: direct public API intentionally unavailable');
    const file = sourceFiles[String(url)]; if (!file) throw new Error(`unexpected ${url}`);
    return new Response(read(file), { status: 200, headers: { 'Content-Type': 'application/json' } });
  };
  dom.window.eval(read('docs/session-94307ecf/analytics.js'));
  dom.window.eval(read('docs/session-94307ecf/app.js'));
  await new Promise(resolve => setTimeout(resolve, 80));
  return dom;
}
for (const name of ['index.html', 'strategies.html', 'portfolio.html', 'executive-summary.html']) {
  const dom = await render(name), doc = dom.window.document;
  if (name === 'index.html') {
    assert(doc.querySelector('#strategyRows tbody tr'), 'overview: strategy rows did not render');
    assert(doc.querySelector('#eventRows tbody tr'), 'overview: event rows did not render');
    assert(doc.querySelector('#allFeed li'), 'overview: all-alert feed did not render');
    assert(doc.querySelector('#modelFeed li'), 'overview: selective feed did not render');
    assert(doc.querySelector('#evidenceTime').textContent.includes('Published paper snapshot'), 'overview: paper timestamp did not render');
    assert(doc.querySelectorAll('#rankingRows tbody tr').length === 15, 'overview: highest-dollar ranking did not render three events per topic');
    assert(doc.querySelectorAll('#resolutionRows tbody tr').length >= 1, 'overview: official resolutions did not render');
    assert(doc.querySelector('#resolutionRows').textContent.includes('YES') || doc.querySelector('#resolutionRows').textContent.includes('NO'), 'overview: published YES/NO resolution missing');
    assert(doc.querySelector('[data-window="30"]'), 'overview: seconds-scale chart control missing');
    const topic = doc.querySelector('#topicFilter'); topic.value = 'gas'; topic.dispatchEvent(new dom.window.Event('input', { bubbles: true }));
    assert(doc.querySelectorAll('#rankingRows tbody tr').length === 3, 'overview: topic filter must restrict ranking to gas');
    assert(!doc.querySelector('#rankingRows').textContent.includes('Elections'), 'overview: topic filter leaked elections into gas ranking');
    const windowButton = doc.querySelector('[data-window="30"]'); windowButton.click(); assert(windowButton.getAttribute('aria-pressed') === 'true', 'overview: time window did not respond');
    await new Promise(resolve => setTimeout(resolve, 30));
  }
  if (name === 'strategies.html') { assert(doc.querySelectorAll('#gateTable tbody tr').length === 7, 'strategies: evidence gates did not render'); assert(doc.querySelectorAll('#fixtureTable tbody tr').length === 6, 'strategies: synthetic replay rows did not render'); }
  if (name === 'portfolio.html') { const status = JSON.parse(read('docs/session-94307ecf/data/demo.json')); const text = doc.querySelector('#demoStatus').textContent; assert(status.status === 'not_run' ? text.includes('No account request') : status.status === 'missing_credentials' ? text.includes('Fresh GitHub-managed demo credentials are not available') : Boolean(text.trim()), 'portfolio: baseline must not imply account access'); assert(status.balance === null ? doc.querySelector('#demoCash').textContent === '—' : true, 'portfolio: unavailable balance must stay blank'); }
  if (name === 'executive-summary.html') { assert(doc.querySelector('#summaryEvidence').textContent.includes('closed paper trades'), 'executive: paper summary did not render'); }
  for (const tr of doc.querySelectorAll('tbody tr')) assert(Boolean(tr.querySelector('a[href^="https://"]')), `${name}: rendered table row lacks an official HTTPS source`);
  dom.window.close();
}
if (failures.length) { console.error(failures.join('\n')); process.exit(1); }
console.log(`Strategy lab site: ${files.length} generated pages, ${links} relative links, ${rows} static table rows; 4 runtime renders passed; 0 failures.`);

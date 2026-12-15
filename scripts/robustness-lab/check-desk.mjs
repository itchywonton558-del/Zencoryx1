// Session 3bd8709b — jsdom render harness for docs/session-3bd8709b/*.html.
// Stubbed fetch reads docs/session-3bd8709b/data/snapshot.json from disk (no
// network). Asserts no runtime errors and that key panels render content.
// Usage: node scripts/robustness-lab/check-desk.mjs
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { JSDOM } from 'jsdom';
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const dir = path.join(root, 'docs/session-3bd8709b');
const snapshot = fs.readFileSync(path.join(dir, 'data/snapshot.json'), 'utf8');
const scriptSrc = fs.readFileSync(path.join(dir, 'data.js'), 'utf8');
const pages = ['index.html','topics.html','charts.html','resolutions.html','portfolio.html','strategies.html','demo.html','connections.html','flagged.html',
  'topics/gas.html','topics/elections.html','topics/culture.html','topics/crypto.html','topics/golf.html'];
let failures = 0;
const check = (ok, msg) => { if (!ok) { failures++; console.error('  FAIL', msg); } else console.log('  ok  ', msg); };
for (const page of pages) {
  const file = path.join(dir, page);
  const html = fs.readFileSync(file, 'utf8').replace(/<script src="(\.\.\/)?data\.js"><\/script>/, '');
  const errors = [];
  const dom = new JSDOM(html, { url: `https://example.test/docs/session-3bd8709b/${page}`, runScripts: 'dangerously', pretendToBeVisual: true });
  const { window } = dom;
  window.HTMLCanvasElement.prototype.getContext = () => new Proxy({}, { get: (_t, p) => p === 'canvas' ? { width: 900, height: 300 } : () => {}, set: () => true });
  window.fetch = async (url) => {
    const s = String(url);
    if (s.includes('snapshot.json')) return { ok: true, status: 200, json: async () => JSON.parse(snapshot), text: async () => snapshot };
    return { ok: false, status: 502, json: async () => null, text: async () => '' };
  };
  window.console.error = (...a) => errors.push(a.join(' '));
  window.addEventListener('error', (e) => errors.push(String(e.message || e)));
  window.addEventListener('unhandledrejection', (e) => errors.push(String((e.reason && e.reason.message) || e.reason)));
  const sc = window.document.createElement('script'); sc.textContent = scriptSrc; window.document.body.appendChild(sc);
  await new Promise((r) => setTimeout(r, 300));
  const text = (window.document.body.textContent || '').replace(/\s+/g, ' ');
  console.log(page);
  check(errors.length === 0, `no runtime errors${errors.length ? ' :: ' + errors.slice(0, 2).join(' | ') : ''}`);
  if (page === 'index.html') {
    check(window.document.querySelectorAll('#chatAll .msg').length > 0, `all-events chat rendered ${window.document.querySelectorAll('#chatAll .msg').length} msgs`);
    check(window.document.querySelectorAll('#chatRoi .msg').length > 0, `high-ROI chat rendered ${window.document.querySelectorAll('#chatRoi .msg').length} msgs`);
    check(window.document.querySelectorAll('#marketRows tr').length > 10, `markets table rows ${window.document.querySelectorAll('#marketRows tr').length}`);
    check(window.document.querySelectorAll('#resRows tr').length > 5, `resolutions rows ${window.document.querySelectorAll('#resRows tr').length}`);
    check(window.document.querySelectorAll('#labVerdicts tr').length >= 3, 'lab verdict rows');
    check(window.document.querySelectorAll('#demoGates tr').length > 5, 'demo gate rows');
    check(/NOT SUPPORTED/.test(text), 'verdict text present');
    check(/accountStateOk/.test(text), 'main runner execution gate fields present');
    check(window.document.querySelectorAll('#ladder .lrow').length > 0 || /No order book snapshot/.test(text), 'liquidity ladder or empty state');
  }
  if (page.startsWith('topics/')) {
    check(window.document.querySelectorAll('#topicAlerts .msg').length > 0 || /No alerts for/.test(text), 'topic alert chat');
    check(window.document.querySelectorAll('#topicMarkets tr').length > 0, 'topic markets rows');
  }
}
console.log(failures ? `FAILURES=${failures}` : 'ALL OK');
process.exit(failures ? 1 : 0);

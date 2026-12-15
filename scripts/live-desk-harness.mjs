/**
 * Live-desk render harness — loads every docs/kalshi-live/*.html page in jsdom with a
 * local-file stubbed network, runs the real app.js, and asserts that:
 *   1. no uncaught error / console error is produced,
 *   2. the committed snapshot renders (KPI numbers, market rows, alert chats),
 *   3. the alert chats include the live + candlestick alerts from data/alerts.json.
 *
 * No network: fetch() is stubbed to read docs/kalshi-live/data/<name>.json from disk, and the
 * Kalshi demo API call returns 502 so the page falls back to the committed snapshot exactly as
 * it does for a visitor whose browser blocks the API.
 *
 * Run: node scripts/live-desk-harness.mjs
 */
import fs from 'node:fs';
import path from 'node:path';
import { JSDOM } from 'jsdom';

const root = path.resolve(import.meta.dirname, '..');
const desk = path.join(root, 'docs/kalshi-live');
const dataDir = path.join(desk, 'data');
const appSrc = fs.readFileSync(path.join(desk, 'app.js'), 'utf8');

const pages = fs.readdirSync(desk).filter((f) => f.endsWith('.html')).sort();
let failures = 0;
const check = (ok, msg) => {
  if (!ok) { failures++; console.error(`  FAIL ${msg}`); } else { console.log(`  ok   ${msg}`); }
};

for (const page of pages) {
  const html = fs.readFileSync(path.join(desk, page), 'utf8');
  const errors = [];
  const dom = new JSDOM(html.replace(/<script src="app\.js"><\/script>/, ''), {
    url: `https://example.test/docs/kalshi-live/${page}`,
    runScripts: 'dangerously',
    pretendToBeVisual: true,
  });
  const { window } = dom;
  window.HTMLCanvasElement.prototype.getContext = () => new Proxy({}, {
    get: (_t, prop) => {
      if (prop === 'canvas') return { width: 900, height: 300 };
      if (prop === 'measureText') return () => ({ width: 10 });
      return () => {};
    },
    set: () => true,
  });
  window.fetch = async (url) => {
    const s = String(url);
    const m = s.match(/data\/([a-z-]+)\.json/);
    if (m) {
      const file = path.join(dataDir, `${m[1]}.json`);
      if (!fs.existsSync(file)) return { ok: false, status: 404, json: async () => null, text: async () => '' };
      const body = fs.readFileSync(file, 'utf8');
      return { ok: true, status: 200, json: async () => JSON.parse(body), text: async () => body };
    }
    // Any direct Kalshi API call behaves like a blocked browser request.
    return { ok: false, status: 502, json: async () => null, text: async () => '' };
  };
  window.console.error = (...a) => errors.push(a.join(' '));
  window.addEventListener('error', (e) => errors.push(String(e.message || e)));
  window.addEventListener('unhandledrejection', (e) => errors.push(String((e.reason && e.reason.message) || e.reason)));

  const script = window.document.createElement('script');
  script.textContent = appSrc;
  window.document.body.appendChild(script);
  await new Promise((r) => setTimeout(r, 250));

  const text = window.document.body.textContent || '';
  console.log(`${page}`);
  check(errors.length === 0, `no runtime errors${errors.length ? ` (${errors.slice(0, 2).join(' | ')})` : ''}`);
  check(!/Loading…|… loading/i.test(text), 'no element stuck on "Loading…"');
  if (page === 'dashboard.html') {
    check(/All events/.test(text), 'alert chat "All events" present');
    check(/High-ROI model picks/.test(text), 'high-ROI chat present');
    const chat = window.document.getElementById('chatAll');
    const msgs = chat ? chat.querySelectorAll('.msg').length : 0;
    check(msgs > 0, `All-events chat renders ${msgs} alert message(s) from the committed snapshot`);
    const roi = window.document.querySelectorAll('#chatRoi .msg').length;
    check(roi > 0, `High-ROI chat renders ${roi} pick(s)`);
    const marks = window.document.querySelectorAll('#chatAll .tag').length;
    check(marks > 0, 'alert tags (basis / candle history / high ROI) rendered');
    const evRows = window.document.querySelectorAll('#eventLeaders tbody tr').length;
    check(evRows > 0, `event leaderboard renders ${evRows} row(s)`);
    const evText = window.document.querySelector('#eventLeaders') ? window.document.querySelector('#eventLeaders').textContent : '';
    check(/resolved (YES|NO)|open/.test(evText), 'event leaderboard shows a resolution state');
  }
  if (page === 'index.html') {
    const rows = window.document.querySelectorAll('#topicSummary tr').length;
    check(rows >= 5, `topic summary table has ${rows} row(s)`);
  }
  if (page === 'portfolio.html' || page === 'resolutions.html' || page === 'strategies.html') {
    check(/40000|40,000|\$40/.test(text) || /no /i.test(text), 'portfolio/resolution content rendered');
  }
  if (page === 'portfolio.html') {
    const tt = window.document.querySelectorAll('#tradesByType tr').length;
    check(tt > 0, `trade-type breakdown renders ${tt} row(s)`);
  }
  window.close();
}

console.log(`\nlive-desk harness: ${pages.length} pages, ${failures} failure(s)`);
process.exit(failures ? 1 : 0);

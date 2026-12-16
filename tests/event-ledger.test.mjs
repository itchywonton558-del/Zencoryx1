// Event-ledger render test — exercises the real app.js in jsdom against the committed
// docs/kalshi-live/data snapshots (no network, no order placement).
//
// Run: node --test tests/event-ledger.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { JSDOM } from 'jsdom';

const root = path.resolve(import.meta.dirname, '..');
const desk = path.join(root, 'docs/kalshi-live');
const dataDir = path.join(desk, 'data');
const appSrc = fs.readFileSync(path.join(desk, 'app.js'), 'utf8');
const opened = [];
test.afterEach(() => { while (opened.length) opened.pop().close(); });
const html = fs.readFileSync(path.join(desk, 'event-ledger.html'), 'utf8');

async function renderLedger() {
  const dom = new JSDOM(html.replace(/<script src="app\.js"><\/script>/, ''), {
    url: 'https://example.test/docs/kalshi-live/event-ledger.html',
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
    const m = String(url).match(/data\/([a-z-]+)\.json/);
    if (m) {
      const file = path.join(dataDir, `${m[1]}.json`);
      if (!fs.existsSync(file)) return { ok: false, status: 404, json: async () => null };
      const body = fs.readFileSync(file, 'utf8');
      return { ok: true, status: 200, json: async () => JSON.parse(body) };
    }
    return { ok: false, status: 502, json: async () => null };
  };
  const errors = [];
  window.console.error = (...a) => errors.push(a.join(' '));
  window.addEventListener('error', (e) => errors.push(String(e.message || e)));
  const script = window.document.createElement('script');
  script.textContent = appSrc;
  window.document.body.appendChild(script);
  await new Promise((r) => setTimeout(r, 300));
  opened.push(window);
  return { window, errors };
}

const rows = (win) => Array.from(win.document.querySelectorAll('tr.ledger-row'));

function snapshotResolutionKinds() {
  const alerts = JSON.parse(fs.readFileSync(path.join(dataDir, 'alerts.json'), 'utf8')).alerts;
  const resolutions = JSON.parse(fs.readFileSync(path.join(dataDir, 'resolutions.json'), 'utf8')).resolutions;
  const eventTickers = new Set();
  const byEvent = new Map();
  for (const alert of alerts) if (alert.event_ticker) eventTickers.add(alert.event_ticker);
  for (const resolution of resolutions) {
    if (!resolution.event_ticker) continue;
    eventTickers.add(resolution.event_ticker);
    if (!byEvent.has(resolution.event_ticker)) byEvent.set(resolution.event_ticker, []);
    byEvent.get(resolution.event_ticker).push(resolution);
  }
  return new Map([...eventTickers].map((ticker) => {
    const settled = byEvent.get(ticker) || [];
    const yes = settled.filter((row) => row.result === 'yes').length;
    const no = settled.filter((row) => row.result === 'no').length;
    const kind = !settled.length ? 'open' : yes && no ? 'mixed' : yes ? 'yes' : no ? 'no' : 'unknown';
    return [ticker, kind];
  }));
}

test('event ledger renders the joined alert/resolution universe', async () => {
  const { window, errors } = await renderLedger();
  const doc = window.document;
  assert.deepEqual(errors, []);
  assert.ok(!/Loading…|… loading/i.test(doc.body.textContent), 'no element stuck on "Loading…"');
  const alerts = JSON.parse(fs.readFileSync(path.join(dataDir, 'alerts.json'), 'utf8')).alerts;
  const resolutions = JSON.parse(fs.readFileSync(path.join(dataDir, 'resolutions.json'), 'utf8')).resolutions;
  const expected = new Set();
  alerts.forEach((a) => expected.add(a.event_ticker));
  resolutions.forEach((r) => expected.add(r.event_ticker));
  const list = rows(window);
  assert.equal(list.length, expected.size, `expected ${expected.size} joined events`);
  assert.ok(doc.getElementById('ledgerCount').textContent.includes(String(expected.size)));
  assert.ok(doc.getElementById('ledgerKpis').textContent.includes(String(expected.size)), 'KPI total matches the joined set');
});

test('resolution labels separate YES / NO / mixed / open', async () => {
  const { window } = await renderLedger();
  const doc = window.document;
  const byTicker = new Map(rows(window).map((tr) => [tr.getAttribute('data-ledger'), tr]));
  const kinds = snapshotResolutionKinds();
  for (const kind of ['no', 'yes', 'mixed', 'open']) {
    const ticker = [...kinds].find(([, actualKind]) => actualKind === kind)?.[0];
    assert.ok(ticker, `the committed snapshot includes a ${kind} event`);
    const row = byTicker.get(ticker);
    assert.ok(row, `${ticker} is rendered in the ledger`);
    assert.match(row.children[5].textContent, kind === 'yes' ? /YES/ : kind === 'no' ? /NO/ : new RegExp(kind), `${ticker} is labelled ${kind}`);
  }
  assert.ok(doc.body.textContent.includes('settled before first tracked'), 'early-settled markets are flagged');
});

test('opening a row reveals per-swing detail and candidate headlines', async () => {
  const { window } = await renderLedger();
  const doc = window.document;
  const tr = rows(window).find((r) => r.getAttribute('data-ledger') === 'KXBTCD-26DEC1503');
  assert.ok(tr, 'target event row exists');
  tr.click();
  const detail = tr.nextElementSibling;
  assert.ok(detail && !detail.hidden, 'detail row opens');
  assert.match(detail.textContent, /swing/i);
  assert.match(detail.textContent, /Candidate headline|no candidate headline/i);
  assert.match(detail.textContent, /BTC price at 2 AM/i, 'stored candidate headline is rendered with its source');
  assert.ok(detail.querySelector('a[href^="https://news.google.com/"]'), 'candidate headline keeps its outbound link');
  // reopening closes it again
  tr.click();
  assert.ok(detail.hidden, 'detail row closes');
});

test('topic, status, search and sort filters change the view', async () => {
  const { window } = await renderLedger();
  const doc = window.document;
  doc.getElementById('ledgerTopic').value = 'crypto';
  doc.getElementById('ledgerTopic').dispatchEvent(new window.Event('change'));
  const crypto = rows(window);
  assert.ok(crypto.length > 0 && crypto.every((tr) => tr.textContent.includes('Crypto')), 'topic filter keeps only crypto events');
  doc.getElementById('ledgerTopic').value = 'all';
  doc.getElementById('ledgerTopic').dispatchEvent(new window.Event('change'));

  doc.getElementById('ledgerStatus').value = 'mixed';
  doc.getElementById('ledgerStatus').dispatchEvent(new window.Event('change'));
  const mixed = rows(window);
  const expectedMixed = [...snapshotResolutionKinds()].filter(([, kind]) => kind === 'mixed').map(([ticker]) => ticker).sort();
  const actualMixed = mixed.map((tr) => tr.getAttribute('data-ledger')).sort();
  assert.deepEqual(actualMixed, expectedMixed, 'mixed filter returns every event with both YES and NO settlements in the committed snapshot');
  assert.ok(mixed.every((tr) => tr.textContent.includes('mixed')));
  doc.getElementById('ledgerStatus').value = 'all';
  doc.getElementById('ledgerStatus').dispatchEvent(new window.Event('change'));

  const beforeSearch = rows(window).length;
  doc.getElementById('ledgerSearch').value = 'bitcoin';
  doc.getElementById('ledgerSearch').dispatchEvent(new window.Event('input'));
  const searched = rows(window);
  assert.ok(searched.length > 0 && searched.length < beforeSearch, 'search narrows the ledger');
  doc.getElementById('ledgerSearch').value = '';
  doc.getElementById('ledgerSearch').dispatchEvent(new window.Event('input'));

  doc.getElementById('ledgerSort').value = 'biggest';
  doc.getElementById('ledgerSort').dispatchEvent(new window.Event('change'));
  const alerts = JSON.parse(fs.readFileSync(path.join(dataDir, 'alerts.json'), 'utf8')).alerts;
  const maxSwing = Math.max(...alerts.map((alert) => Math.abs(Number(alert.delta) || 0)));
  const maxEvents = new Set(alerts.filter((alert) => Math.abs(Number(alert.delta) || 0) === maxSwing).map((alert) => alert.event_ticker));
  const firstTicker = rows(window)[0]?.getAttribute('data-ledger');
  assert.ok(maxEvents.has(firstTicker), 'largest-swing sort puts an event with the snapshot maximum first');
});

test('every row carries an official Kalshi event link', async () => {
  const { window } = await renderLedger();
  for (const tr of rows(window)) {
    const links = Array.from(tr.querySelectorAll('a')).map((a) => a.getAttribute('href'));
    assert.ok(links.some((h) => /^https:\/\/kalshi\.com\/events\//.test(h)), `row ${tr.getAttribute('data-ledger')} links to the Kalshi event page`);
    assert.ok(links.some((h) => h.startsWith('https://external-api.demo.kalshi.co/trade-api/v2/events/')), `row ${tr.getAttribute('data-ledger')} links to the demo API event endpoint`);
  }
});

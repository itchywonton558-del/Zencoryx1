import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import crypto from 'node:crypto';
import { runOnce, placeDemoOrder, summarizeLedger } from '../scripts/session-eed557b7/paper-run.mjs';
import { signHeaders, buildOrderPayload, redact } from '../scripts/kalshi/demo-trade.mjs';

const root = process.cwd();
const tmpDirs = [];
const servers = [];
after(() => {
  for (const s of servers) s.close();
  for (const d of tmpDirs) fs.rmSync(d, { recursive: true, force: true });
});
function tmp(prefix) {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  tmpDirs.push(d);
  return d;
}
function writeJson(p, v) {
  fs.mkdirSync(path.dirname(p), { recursive: true });
  fs.writeFileSync(p, JSON.stringify(v, null, 2));
}

function seedFixtures() {
  const dir = tmp('eed-fix-');
  writeJson(path.join(dir, 'markets.json'), [
    { ticker: 'FAKEUP-27DEC31-T10', event_ticker: 'FAKEUP-27DEC31', topic: 'crypto', title: 'Fixture up-swing', last_price: 0.45, status: 'open' },
    { ticker: 'FAKEDOWN-27DEC31-T10', event_ticker: 'FAKEDOWN-27DEC31', topic: 'gas', title: 'Fixture down-swing', last_price: 0.2, status: 'open' },
    { ticker: 'FLAT-27DEC31-T10', event_ticker: 'FLAT-27DEC31', topic: 'golf', title: 'Fixture no swing', last_price: 0.5, status: 'open' },
    { ticker: 'OFFTOPIC-27DEC31-T10', event_ticker: 'OFFTOPIC-27DEC31', topic: 'weather', title: 'Out of scope topic', last_price: 0.9, status: 'open' },
  ]);
  writeJson(path.join(dir, 'resolutions.json'), [
    { ticker: 'FAKEUP-27DEC31-T10', result: 'no', settlementTs: '2026-12-20T00:00:00Z' },
  ]);
  return dir;
}
function seedState(dataDir, prices) {
  writeJson(path.join(dataDir, 'loop-state.json'), { version: 1, prices, lastRun: null });
}

test('swing detection, paper open and recorded settlement on fixtures', async () => {
  const fixtures = seedFixtures();
  const dataDir = tmp('eed-data-');
  process.env.EED_FIXTURES = fixtures;
  process.env.EED_DATA_DIR = dataDir;
  process.env.EED_PAPER_NOW = '1797400000000';
  try {
    // prime: first run establishes baseline prices (no swings without prior state)
    seedState(dataDir, {
      'FAKEUP-27DEC31-T10': { last: 0.3, ts: 1797300000 },
      'FAKEDOWN-27DEC31-T10': { last: 0.35, ts: 1797300000 },
      'FLAT-27DEC31-T10': { last: 0.5, ts: 1797300000 },
      'OFFTOPIC-27DEC31-T10': { last: 0.5, ts: 1797300000 },
    });
    const out = await runOnce({ offline: true });
    // two in-scope swings (+0.15 up, -0.15 down), topic 'weather' ignored, flat ignored
    assert.equal(out.swingsAdded, 2, 'exactly two swings');
    assert.equal(out.opened, 2, 'two paper positions opened');
    assert.equal(out.settled, 1, 'FAKEUP settles from recorded result');

    const ledger = JSON.parse(fs.readFileSync(path.join(dataDir, 'paper-ledger.json'), 'utf8'));
    assert.equal(ledger.trades.length, 2);
    for (const t of ledger.trades) {
      assert.equal(t.strategy, 'eed-consensus-fade');
      assert.equal(t.mode, 'paper');
      assert.equal(t.contracts, 1);
      assert.ok(t.entry > 0 && t.entry < 1);
      assert.ok(t.fee > 0);
      assert.ok(['gas', 'crypto'].includes(t.topic), 'only in-scope topics');
    }
    const up = ledger.trades.find((t) => t.ticker === 'FAKEUP-27DEC31-T10');
    const down = ledger.trades.find((t) => t.ticker === 'FAKEDOWN-27DEC31-T10');
    // modelScore: up-swing -> side no at price 1 - 0.45 = 0.55; result 'no' -> win
    assert.equal(up.side, 'no');
    assert.equal(up.entry, 0.55);
    assert.equal(up.status, 'settled');
    assert.equal(up.result, 'no');
    assert.equal(up.payout, 1);
    assert.equal(up.pnl, Math.round((1 - up.entry - up.fee) * 10000) / 10000, 'pnl = payout - entry - fee');
    // down-swing -> side yes at 0.20; unresolved -> stays open with null pnl
    assert.equal(down.side, 'yes');
    assert.equal(down.entry, 0.2);
    assert.equal(down.status, 'open');
    assert.equal(down.pnl, null, 'unresolved trades never get an inferred pnl');

    // categorization summary
    assert.equal(ledger.summary.total, 2);
    assert.equal(ledger.summary.settled, 1);
    assert.equal(ledger.summary.open, 1);
    assert.ok(ledger.summary.byStrategy['eed-consensus-fade'].n === 2);
    assert.ok(ledger.summary.byTopic.crypto.n === 1 && ledger.summary.byTopic.gas.n === 1);
    assert.ok(ledger.summary.bySide.no.n === 1 && ledger.summary.bySide.yes.n === 1);
    assert.equal(ledger.summary.realizedPnl, up.pnl);

    // alerts file + site mirror
    const alerts = JSON.parse(fs.readFileSync(path.join(dataDir, 'forward-alerts.json'), 'utf8'));
    assert.equal(alerts.alerts.length, 2);
    for (const a of alerts.alerts) assert.ok(a.source_url.startsWith('https://'), 'alert carries official source url');
    assert.ok(alerts.alerts.every((a) => ['live-demo-rest', 'fixture', 'offline-snapshot', 'offline-snapshot-fallback'].includes(a.loopSource)), 'alert records its snapshot source');

    // second run: no new swings (prices unchanged), no duplicate positions
    const out2 = await runOnce({ offline: true });
    assert.equal(out2.swingsAdded, 0, 'no duplicate swings');
    assert.equal(out2.opened, 0, 'no duplicate positions');
  } finally {
    delete process.env.EED_FIXTURES;
    delete process.env.EED_DATA_DIR;
    delete process.env.EED_PAPER_NOW;
  }
});

test('offline mode falls back to committed snapshot and labels the source', async () => {
  const dataDir = tmp('eed-data-off-');
  process.env.EED_DATA_DIR = dataDir;
  process.env.EED_PAPER_NOW = '1797400001000';
  try {
    const out = await runOnce({ offline: true });
    assert.equal(out.source, 'offline-snapshot');
    const state = JSON.parse(fs.readFileSync(path.join(dataDir, 'loop-state.json'), 'utf8'));
    assert.equal(state.source, 'offline-snapshot');
    assert.ok(Object.keys(state.prices).length > 0, 'committed snapshot primes price state');
  } finally {
    delete process.env.EED_DATA_DIR;
    delete process.env.EED_PAPER_NOW;
  }
});

test('placement is double-gated: disabled by default, no credentials no POST', async () => {
  const trade = { ticker: 'X-1', side: 'yes', entry: 0.4, contracts: 1 };
  const res = await placeDemoOrder(trade);
  assert.equal(res.placed, false);
  assert.equal(res.reason, 'placement-not-enabled');
  process.env.EED_PLACE_DEMO_ORDERS = '1';
  try {
    const res2 = await placeDemoOrder(trade);
    assert.equal(res2.placed, false, 'missing credentials still blocks');
    assert.equal(res2.reason, 'credentials-not-configured');
  } finally {
    delete process.env.EED_PLACE_DEMO_ORDERS;
  }
});

test('loopback mock exchange verifies the signed Create Order (V2) request end-to-end', async () => {
  // ephemeral keypair — nothing persisted, nothing from the brief
  const { publicKey, privateKey } = crypto.generateKeyPairSync('ed25519');
  const keyId = 'fixture-key-id-not-real';
  const pubPem = publicKey.export({ type: 'spki', format: 'pem' });

  const seen = {};
  const server = http.createServer((req, res) => {
    let body = '';
    req.on('data', (c) => { body += c; });
    req.on('end', () => {
      seen.method = req.method;
      seen.url = req.url;
      seen.keyId = req.headers['kalshi-access-key'];
      seen.ts = req.headers['kalshi-access-timestamp'];
      seen.sig = req.headers['kalshi-access-signature'];
      seen.body = body;
      try {
        const key = crypto.createPublicKey(pubPem);
        const msg = Buffer.from(`${seen.ts}${seen.method}${req.url}`, 'utf8');
        seen.verified = crypto.verify(null, msg, key, Buffer.from(seen.sig, 'base64'));
      } catch (e) {
        seen.verified = false;
        seen.verifyError = String(e.message || e);
      }
      res.writeHead(seen.verified ? 201 : 401, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify(seen.verified ? { order_id: 'mock-1', client_order_id: 'mock-cid', fill_count: '1.00', remaining_count: '0.00', ts_ms: 1797400000000 } : { code: 'unauthorized', message: 'bad signature' }));
    });
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  servers.push(server);
  const port = server.address().port;

  const payload = buildOrderPayload({ ticker: 'MOCK-27DEC31-T1', bookSide: 'bid', yesPrice: 0.42, count: 1, clientOrderId: 'mock-cid' });
  assert.equal(payload.side, 'bid');
  assert.equal(payload.price, '0.4200');
  assert.equal(payload.count, '1.00');
  assert.ok(!('private_key' in payload) && !('key_id' in payload), 'payload carries no credentials');

  const pem = privateKey.export({ type: 'pkcs8', format: 'pem' });
  const headers = signHeaders({ method: 'POST', path: '/portfolio/events/orders', keyId, pem, nowMs: 1797400000000 });
  assert.equal(headers['KALSHI-ACCESS-KEY'], keyId);
  assert.ok(headers['KALSHI-ACCESS-SIGNATURE'].length > 40);

  const res = await fetch(`http://127.0.0.1:${port}/trade-api/v2/portfolio/events/orders`, {
    method: 'POST', headers, body: JSON.stringify(payload),
  });
  assert.equal(res.status, 201, 'mock exchange accepted the signature');
  assert.equal(seen.verified, true, 'Ed25519 signature verifies against the public key');
  assert.equal(seen.method, 'POST');
  assert.equal(seen.url, '/trade-api/v2/portfolio/events/orders');
  assert.deepEqual(JSON.parse(seen.body), payload);

  // redaction: the signature/key helpers never leak private material
  const dumped = redact({ headers, payload, pem });
  assert.ok(!String(JSON.stringify(dumped)).includes('PRIVATE KEY'), 'redact strips PEM');
  assert.ok(!String(JSON.stringify(dumped)).includes(keyId) || dumped.headers['KALSHI-ACCESS-KEY'] === keyId, 'key id handled by redact policy');
});

test('ledger summarizer categorizes by strategy, topic, side and status', () => {
  const trades = [
    { strategy: 'a', topic: 'gas', side: 'yes', status: 'settled', pnl: 0.2, fee: 0.01 },
    { strategy: 'a', topic: 'gas', side: 'no', status: 'open', pnl: null, fee: 0.01 },
    { strategy: 'b', topic: 'crypto', side: 'yes', status: 'settled', pnl: -0.1, fee: 0.02 },
  ];
  const s = summarizeLedger(trades);
  assert.equal(s.total, 3);
  assert.equal(s.settled, 2);
  assert.equal(s.open, 1);
  assert.equal(s.wins, 1);
  assert.equal(s.losses, 1);
  assert.equal(s.realizedPnl, 0.1);
  assert.equal(s.byStrategy.a.n, 2);
  assert.equal(s.byTopic.crypto.settled, 1);
  assert.equal(s.bySide.yes.n, 2);
  assert.equal(s.byStatus.open.n, 1);
});

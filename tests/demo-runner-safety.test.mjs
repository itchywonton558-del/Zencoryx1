// Offline safety tests for the Kalshi DEMO forward-test runner (issue #118).
// Every gate added in scripts/kalshi/demo-trade.mjs is exercised here without
// network access. Official references:
//   positions https://docs.kalshi.com/api-reference/portfolio/get-positions
//   orders    https://docs.kalshi.com/api-reference/orders/get-orders
//   orderbook https://docs.kalshi.com/api-reference/market/get-market-orderbook
import { test } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFile, execFileSync } from 'node:child_process';
import { promisify } from 'node:util';
import { fileURLToPath } from 'node:url';
import {
  LIMITS,
  hasOpenPosition,
  isRestingOrder,
  evaluateAccountState,
  limitRoom,
  signalFreshness,
  quoteFreshness,
  availableSize,
  marketTradable,
} from '../scripts/kalshi/demo-trade.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const SCRIPT = path.resolve(HERE, '../scripts/kalshi/demo-trade.mjs');

test('limits keep the freshness gates defined and small', () => {
  assert.ok(LIMITS.maxSignalAgeSeconds > 0 && LIMITS.maxSignalAgeSeconds <= 3600);
  assert.ok(LIMITS.maxQuoteAgeSeconds > 0 && LIMITS.maxQuoteAgeSeconds <= 600);
  assert.ok(LIMITS.maxAccountPages >= 1 && LIMITS.maxAccountPages <= 20);
});

test('hasOpenPosition / isRestingOrder fail closed on odd shapes', () => {
  assert.equal(hasOpenPosition({ position_fp: '5.00' }), true);
  assert.equal(hasOpenPosition({ position: -3 }), true);
  assert.equal(hasOpenPosition({ position_fp: '0.00' }), false);
  assert.equal(hasOpenPosition(null), false);
  assert.equal(hasOpenPosition({}), false);
  assert.equal(isRestingOrder({ status: 'resting' }), true);
  assert.equal(isRestingOrder({ status: 'open', remaining_count_fp: '2.00' }), true);
  assert.equal(isRestingOrder({ status: 'executed' }), false);
  assert.equal(isRestingOrder({ status: 'canceled' }), false);
  assert.equal(isRestingOrder({ status: 'whatever', remaining_count_fp: '1.00' }), true);
  assert.equal(isRestingOrder({ status: '' }), false);
});

test('evaluateAccountState is fail-closed when any read is missing or failed', () => {
  const good = evaluateAccountState({
    reads: { balance: true, positions: true, orders: true },
    balance: { balance: 256733, balance_dollars: '2567.33' },
    positions: [{ position_fp: '5.00' }, { position_fp: '0.00' }],
    orders: [{ status: 'executed' }, { status: 'resting' }],
  });
  assert.equal(good.ok, true);
  assert.equal(good.openPositions.length, 1);
  assert.equal(good.restingOrders.length, 1);

  const failedOrders = evaluateAccountState({
    reads: { balance: true, positions: true, orders: false },
    balance: { balance: 100 },
    positions: [],
    orders: [],
  });
  assert.equal(failedOrders.ok, false);
  assert.deepEqual(failedOrders.errors, ['orders']);

  const missingBalance = evaluateAccountState({ reads: { balance: true, positions: true, orders: true }, balance: null, positions: [], orders: [] });
  assert.equal(missingBalance.ok, false);
  assert.ok(missingBalance.errors.includes('balance'));

  const notArrays = evaluateAccountState({ reads: { balance: true, positions: true, orders: true }, balance: { balance: 1 }, positions: null, orders: 'x' });
  assert.equal(notArrays.ok, false);
  assert.deepEqual(notArrays.errors, ['positions', 'orders']);

  const nothing = evaluateAccountState();
  assert.equal(nothing.ok, false);
  assert.deepEqual(nothing.errors, ['balance', 'positions', 'orders']);
});

test('limitRoom: open positions AND resting orders consume the cap; daily cap applies', () => {
  assert.equal(limitRoom({ openPositionCount: 0, restingOrderCount: 0, dailyOrders: 0 }).room, LIMITS.maxOrdersPerRun);
  const nearlyFull = limitRoom({ openPositionCount: LIMITS.maxOpenDemoPositions - 1, restingOrderCount: 0, dailyOrders: 0 });
  assert.equal(nearlyFull.room, 1);
  const withResting = limitRoom({ openPositionCount: LIMITS.maxOpenDemoPositions - 2, restingOrderCount: 2, dailyOrders: 0 });
  assert.equal(withResting.room, 0);
  assert.equal(withResting.positionRoom, 0);
  const atCap = limitRoom({ openPositionCount: LIMITS.maxOpenDemoPositions + 5, restingOrderCount: 0, dailyOrders: 0 });
  assert.equal(atCap.room, 0);
  assert.equal(atCap.positionRoom, 0);
  const daily = limitRoom({ openPositionCount: 0, restingOrderCount: 0, dailyOrders: LIMITS.maxDailyOrders - 1 });
  assert.equal(daily.room, 1);
  assert.equal(daily.dailyRoom, 1);
  const dailyFull = limitRoom({ openPositionCount: 0, restingOrderCount: 0, dailyOrders: LIMITS.maxDailyOrders });
  assert.equal(dailyFull.room, 0);
  const negative = limitRoom({ openPositionCount: -5, restingOrderCount: -1, dailyOrders: -2 });
  assert.equal(negative.room, LIMITS.maxOrdersPerRun);
});

test('signalFreshness rejects old, missing and future alerts', () => {
  const now = Date.now();
  const fresh = signalFreshness({ ts: Math.floor(now / 1000) - 10 }, { nowMs: now });
  assert.equal(fresh.ok, true);
  assert.ok(fresh.ageSeconds >= 9 && fresh.ageSeconds <= 12);

  const stale = signalFreshness({ ts: Math.floor((now - (LIMITS.maxSignalAgeSeconds + 60) * 1000) / 1000) }, { nowMs: now });
  assert.equal(stale.ok, false);
  assert.deepEqual(stale.reasons, ['alert-stale']);

  const missing = signalFreshness({}, { nowMs: now });
  assert.equal(missing.ok, false);
  assert.deepEqual(missing.reasons, ['alert-ts-missing']);

  const future = signalFreshness({ ts: now + 600000 }, { nowMs: now });
  assert.equal(future.ok, false);
  assert.deepEqual(future.reasons, ['alert-future']);

  // A saved historical alert from the committed collector snapshot is stale.
  const saved = signalFreshness({ ts: 1797318453 }, { nowMs: now });
  assert.equal(saved.ok, false);
  assert.ok(saved.reasons.includes('alert-stale'));
});

test('quoteFreshness rejects missing and stale order books', () => {
  const now = Date.now();
  const freshBook = { fetchedAt: Math.floor(now / 1000) - 5, bestYesBid: 0.5, bestNoBid: 0.48, yesBids: [], noBids: [] };
  assert.equal(quoteFreshness({ book: freshBook, nowMs: now }).ok, true);

  const staleBook = { fetchedAt: Math.floor((now - 3600_000) / 1000) };
  const stale = quoteFreshness({ book: staleBook, nowMs: now });
  assert.equal(stale.ok, false);
  assert.deepEqual(stale.reasons, ['quote-stale']);

  assert.deepEqual(quoteFreshness({ book: null, nowMs: now }).reasons, ['orderbook-missing']);
  assert.deepEqual(quoteFreshness({ book: {}, nowMs: now }).reasons, ['quote-ts-missing']);
});

test('availableSize reads executable depth on both sides', () => {
  const book = {
    bestYesBid: 0.6,
    bestNoBid: 0.38,
    yesBids: [{ price: 0.6, count: 120.5 }, { price: 0.59, count: 40 }, { price: 0.6, count: 4.5 }],
    noBids: [{ price: 0.38, count: 9 }, { price: 0.37, count: 500 }],
  };
  assert.equal(availableSize(book, 'no'), 125);   // buying NO crosses YES bids at best YES bid
  assert.equal(availableSize(book, 'yes'), 9);    // buying YES crosses NO bids at best NO bid
  assert.equal(availableSize(null, 'yes'), null);
  assert.equal(availableSize({ bestYesBid: 0.6 }, 'no'), null);
  assert.equal(availableSize(book, 'other'), null);
});

test('marketTradable only allows active/open markets', () => {
  assert.equal(marketTradable({ status: 'active' }), true);
  assert.equal(marketTradable({ status: 'open' }), true);
  assert.equal(marketTradable({ status: 'finalized' }), false);
  assert.equal(marketTradable({ status: 'settled' }), false);
  assert.equal(marketTradable({}), false);
  assert.equal(marketTradable(null), false);
});

// ---------------------------------------------------------------------------
// CLI tests against a temporary fixture tree (no repo data/, no network orders)
// ---------------------------------------------------------------------------
function makeFixture({ alertTs, bookFetchedAt, book, baseUrl = null }) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'zcx-safety-'));
  fs.mkdirSync(path.join(dir, 'scripts/kalshi'), { recursive: true });
  fs.mkdirSync(path.join(dir, 'data/live'), { recursive: true });
  fs.mkdirSync(path.join(dir, 'data/strategy-lab'), { recursive: true });
  const copiedScript = path.join(dir, 'scripts/kalshi/demo-trade.mjs');
  if (baseUrl) {
    // Test-only copy: preserve the production file's hard-coded demo host while
    // directing this fixture to an asynchronous loopback mock exchange.
    const source = fs.readFileSync(SCRIPT, 'utf8');
    const needle = "const DEMO_BASE = 'https://external-api.demo.kalshi.co/trade-api/v2';";
    assert.ok(source.includes(needle), 'fixture must replace the exact demo base');
    fs.writeFileSync(copiedScript, source.replace(needle, `const DEMO_BASE = ${JSON.stringify(baseUrl)};`));
  } else {
    fs.copyFileSync(SCRIPT, copiedScript);
  }
  const ticker = 'KXSAFE-26DEC31-T50';
  const market = {
    ticker, event_ticker: 'KXSAFE-26DEC31', topic: 'crypto', title: 'Safety fixture market',
    status: 'active', yes_bid: 0.60, yes_ask: 0.62, no_bid: 0.38, no_ask: 0.40,
  };
  const alert = {
    id: `${ticker}|quote_mid|${alertTs}`, ts: alertTs, ticker, event_ticker: 'KXSAFE-26DEC31',
    topic: 'crypto', basis: 'quote_mid', direction: 'up', delta: 0.12,
    orderbook: book ? { ...book, fetchedAt: bookFetchedAt } : undefined,
  };
  fs.writeFileSync(path.join(dir, 'data/live/alerts.json'), JSON.stringify({ alerts: [alert] }));
  fs.writeFileSync(path.join(dir, 'data/live/markets.json'), JSON.stringify([market]));
  fs.writeFileSync(path.join(dir, 'data/live/orderbooks.json'), JSON.stringify({ orderbooks: book ? { [ticker]: { ...book, fetchedAt: bookFetchedAt } } : {} }));
  fs.writeFileSync(path.join(dir, 'data/strategy-lab/candidate.json'), JSON.stringify({ candidates: [] }));
  fs.writeFileSync(path.join(dir, 'data/live/demo-trades.json'), JSON.stringify({ ledger: [] }));
  fs.writeFileSync(path.join(dir, 'data/live/demo-account.json'), JSON.stringify({}));
  return dir;
}

const nowSec = () => Math.floor(Date.now() / 1000);
const goodBook = { bestYesBid: 0.6, bestNoBid: 0.38, yesBids: [{ price: 0.6, count: 100 }], noBids: [{ price: 0.38, count: 100 }] };

function runCli(dir, args, env = {}) {
  const clean = { PATH: process.env.PATH, HOME: process.env.HOME, ...env };
  return execFileSync(process.execPath, [path.join(dir, 'scripts/kalshi/demo-trade.mjs'), ...args], { env: clean, encoding: 'utf8' });
}

const execFileAsync = promisify(execFile);
function runCliAsync(dir, args, env = {}) {
  const clean = { PATH: process.env.PATH, HOME: process.env.HOME, ...env };
  return execFileAsync(process.execPath, [path.join(dir, 'scripts/kalshi/demo-trade.mjs'), ...args], { env: clean, encoding: 'utf8' });
}

async function startMockExchange({ publicKey, failAccount = false, receivedOrders = [] }) {
  const http = await import('node:http');
  const server = http.createServer((req, res) => {
    let raw = '';
    req.on('data', (chunk) => { raw += chunk; });
    req.on('end', () => {
      const url = new URL(req.url, 'http://127.0.0.1');
      const ts = req.headers['kalshi-access-timestamp'];
      const sig = req.headers['kalshi-access-signature'];
      const message = Buffer.from(`${ts}${req.method}${url.pathname}`, 'utf8');
      const verified = sig && crypto.verify(null, message, publicKey, Buffer.from(sig, 'base64'));
      res.setHeader('Content-Type', 'application/json');
      if (!verified) { res.writeHead(401); res.end(JSON.stringify({ code: 'bad_sig' })); return; }
      if (failAccount && url.pathname === '/trade-api/v2/portfolio/balance') {
        res.writeHead(500); res.end(JSON.stringify({ code: 'mock_account_unavailable' })); return;
      }
      if (req.method === 'GET' && url.pathname === '/trade-api/v2/portfolio/balance') {
        res.end(JSON.stringify({ balance: 150000, balance_dollars: '1500.0000' })); return;
      }
      if (req.method === 'GET' && url.pathname === '/trade-api/v2/portfolio/positions') {
        res.end(JSON.stringify({ market_positions: [] })); return;
      }
      if (req.method === 'GET' && url.pathname === '/trade-api/v2/portfolio/orders') {
        res.end(JSON.stringify({ orders: [] })); return;
      }
      if (req.method === 'POST' && url.pathname === '/trade-api/v2/portfolio/events/orders') {
        const body = JSON.parse(raw);
        receivedOrders.push(body);
        res.writeHead(201);
        res.end(JSON.stringify({ order_id: 'mock-order-1', client_order_id: body.client_order_id, fill_count: '0.00', remaining_count: body.count, ts_ms: Date.now() }));
        return;
      }
      res.writeHead(404); res.end(JSON.stringify({ code: 'not_found' }));
    });
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const baseUrl = `http://127.0.0.1:${server.address().port}/trade-api/v2`;
  return { server, baseUrl, close: () => new Promise((resolve) => server.close(resolve)) };
}

test('CLI dry-run: fresh alert with fresh two-sided book records one lane only, re-priced at the implied ask', () => {
  const dir = makeFixture({ alertTs: nowSec() - 10, bookFetchedAt: nowSec() - 5, book: goodBook });
  const out = runCli(dir, ['--dry-run']);
  assert.match(out, /mode=dry-run/);
  const ledger = JSON.parse(fs.readFileSync(path.join(dir, 'data/live/demo-trades.json'), 'utf8'));
  assert.equal(ledger.ledger.length, 1, 'one lane per ticker per run');
  const e = ledger.ledger[0];
  assert.equal(e.strategy, 'demo-swing-fade');
  assert.equal(e.status, 'dry-run');
  // Up-swing fade buys NO at 1 - bestYesBid = 0.40. V2 sells YES at
  // the complementary 0.60; the economic and book prices must not be conflated.
  assert.equal(e.economic_side, 'no');
  assert.equal(e.outcome_price, 0.4);
  assert.equal(e.yes_price, 0.6);
  assert.equal(e.v2_payload.side, 'ask');
  assert.equal(e.v2_payload.price, '0.6000');
  assert.ok(e.quote.available >= e.count);
  assert.ok(ledger.blocked.some((b) => b.reasons.includes('opposing-lane-skipped')), 'momentum lane recorded as skipped');
  assert.equal(ledger.execution.requested, 'read-only');
});

test('CLI dry-run: stale alert produces zero intents and a recorded blocked reason', () => {
  const dir = makeFixture({ alertTs: nowSec() - 7200, bookFetchedAt: nowSec() - 5, book: goodBook });
  runCli(dir, ['--dry-run']);
  const ledger = JSON.parse(fs.readFileSync(path.join(dir, 'data/live/demo-trades.json'), 'utf8'));
  assert.equal(ledger.ledger.length, 0);
  assert.ok(ledger.blocked.some((b) => b.reasons.includes('alert-stale')));
});

test('CLI dry-run: fresh alert but stale order book produces zero intents', () => {
  const dir = makeFixture({ alertTs: nowSec() - 10, bookFetchedAt: nowSec() - 3600, book: goodBook });
  runCli(dir, ['--dry-run']);
  const ledger = JSON.parse(fs.readFileSync(path.join(dir, 'data/live/demo-trades.json'), 'utf8'));
  assert.equal(ledger.ledger.length, 0);
  assert.ok(ledger.blocked.some((b) => b.reasons.includes('quote-stale')));
});

test('CLI dry-run: fresh alert with no order book produces zero intents', () => {
  const dir = makeFixture({ alertTs: nowSec() - 10, bookFetchedAt: nowSec(), book: null });
  runCli(dir, ['--dry-run']);
  const ledger = JSON.parse(fs.readFileSync(path.join(dir, 'data/live/demo-trades.json'), 'utf8'));
  assert.equal(ledger.ledger.length, 0);
  assert.ok(ledger.blocked.some((b) => b.reasons.includes('orderbook-missing')));
});

test('CLI dry-run: thin book blocks both lanes (insufficient depth)', () => {
  const thin = { bestYesBid: 0.6, bestNoBid: 0.38, yesBids: [{ price: 0.6, count: 1 }], noBids: [{ price: 0.38, count: 1 }] };
  const dir = makeFixture({ alertTs: nowSec() - 10, bookFetchedAt: nowSec() - 5, book: thin });
  runCli(dir, ['--dry-run']);
  const ledger = JSON.parse(fs.readFileSync(path.join(dir, 'data/live/demo-trades.json'), 'utf8'));
  assert.equal(ledger.ledger.length, 0);
  assert.ok(ledger.blocked.some((b) => b.reasons.includes('insufficient-depth') && b.strategy === 'demo-swing-fade'));
  assert.ok(ledger.blocked.some((b) => b.reasons.includes('insufficient-depth') && b.strategy === 'demo-swing-momentum'));
});

test('CLI dry-run: one thin side still allows the other lane once (fallback within the same ticker)', () => {
  const thinNo = { bestYesBid: 0.6, bestNoBid: 0.38, yesBids: [{ price: 0.6, count: 1 }], noBids: [{ price: 0.38, count: 100 }] };
  const dir = makeFixture({ alertTs: nowSec() - 10, bookFetchedAt: nowSec() - 5, book: thinNo });
  runCli(dir, ['--dry-run']);
  const ledger = JSON.parse(fs.readFileSync(path.join(dir, 'data/live/demo-trades.json'), 'utf8'));
  assert.equal(ledger.ledger.length, 1);
  assert.equal(ledger.ledger[0].strategy, 'demo-swing-momentum');
  assert.equal(ledger.ledger[0].economic_side, 'yes');
  assert.equal(ledger.ledger[0].outcome_price, 0.62);
  assert.equal(ledger.ledger[0].yes_price, 0.62); // 1 - bestNoBid 0.38
  assert.equal(ledger.ledger[0].v2_payload.side, 'bid');
  assert.equal(ledger.ledger[0].v2_payload.price, '0.6200');
  assert.ok(ledger.blocked.some((b) => b.strategy === 'demo-swing-fade' && b.reasons.includes('insufficient-depth')));
});

test('CLI: --place WITHOUT KALSHI_ALLOW_DEMO_ORDERS=1 never submits (double opt-in)', () => {
  const dir = makeFixture({ alertTs: nowSec() - 10, bookFetchedAt: nowSec() - 5, book: goodBook });
  const out = runCli(dir, ['--place']);
  assert.match(out, /mode=dry-run/);
  const ledger = JSON.parse(fs.readFileSync(path.join(dir, 'data/live/demo-trades.json'), 'utf8'));
  assert.equal(ledger.ledger.length, 1);
  assert.equal(ledger.ledger[0].status, 'dry-run');
  assert.equal(ledger.ledger[0].order_id, null);
});

test('CLI: loopback V2 POST uses complementary YES price for economic NO', async () => {
  const { privateKey, publicKey } = crypto.generateKeyPairSync('ed25519');
  const pem = privateKey.export({ type: 'pkcs8', format: 'pem' }).toString();
  const receivedOrders = [];
  const mock = await startMockExchange({ publicKey, receivedOrders });
  try {
    const dir = makeFixture({ alertTs: nowSec() - 10, bookFetchedAt: nowSec() - 5, book: goodBook, baseUrl: mock.baseUrl });
    await runCliAsync(dir, ['--place'], {
      KALSHI_DEMO_KEY_ID: 'ephemeral-loopback-key',
      KALSHI_DEMO_PRIVATE_KEY: pem,
      KALSHI_ALLOW_DEMO_ORDERS: '1',
    });
    assert.equal(receivedOrders.length, 1, 'exactly one mock order, no external request');
    assert.equal(receivedOrders[0].side, 'ask');
    assert.equal(receivedOrders[0].price, '0.6000');
    assert.equal(receivedOrders[0].count, '2.00');
    const ledger = JSON.parse(fs.readFileSync(path.join(dir, 'data/live/demo-trades.json'), 'utf8'));
    assert.equal(ledger.ledger[0].outcome_price, 0.4);
    assert.equal(ledger.ledger[0].yes_price, 0.6);
    assert.deepEqual(ledger.ledger[0].v2_payload, receivedOrders[0]);
    assert.equal(ledger.ledger[0].status, 'submitted');
  } finally {
    await mock.close();
  }
});

test('CLI: loopback account failure fails closed with zero POST', async () => {
  const { privateKey, publicKey } = crypto.generateKeyPairSync('ed25519');
  const pem = privateKey.export({ type: 'pkcs8', format: 'pem' }).toString();
  const receivedOrders = [];
  const mock = await startMockExchange({ publicKey, failAccount: true, receivedOrders });
  try {
    const dir = makeFixture({ alertTs: nowSec() - 10, bookFetchedAt: nowSec() - 5, book: goodBook, baseUrl: mock.baseUrl });
    await runCliAsync(dir, ['--place'], {
      KALSHI_DEMO_KEY_ID: 'ephemeral-loopback-key',
      KALSHI_DEMO_PRIVATE_KEY: pem,
      KALSHI_ALLOW_DEMO_ORDERS: '1',
    });
    assert.equal(receivedOrders.length, 0);
    const ledger = JSON.parse(fs.readFileSync(path.join(dir, 'data/live/demo-trades.json'), 'utf8'));
    assert.equal(ledger.ledger.length, 1, 'intent recorded');
    const e = ledger.ledger[0];
    assert.equal(e.status, 'blocked-by-gate');
    assert.equal(e.order_id, null);
    assert.match(ledger.execution.blocked || '', /^account-read-incomplete/);
    assert.equal(ledger.execution.accountStateOk, false);
    assert.equal(ledger.mode, 'read-only');
    const account = JSON.parse(fs.readFileSync(path.join(dir, 'data/live/demo-account.json'), 'utf8'));
    assert.equal(account.execution.accountStateOk, false);
    assert.equal(account.reads.balance, false);
    for (const f of ['data/live/demo-trades.json', 'data/live/demo-account.json']) {
      assert.ok(!fs.readFileSync(path.join(dir, f), 'utf8').includes('BEGIN PRIVATE KEY'));
    }
  } finally {
    await mock.close();
  }
});

test('workflow: execution is opt-in (no schedule trigger, place_orders defaults false, vars-gated)', () => {
  const wf = fs.readFileSync(path.resolve(HERE, '../.github/workflows/kalshi-demo-trading.yml'), 'utf8');
  // No schedule trigger may exist in the `on:` block.
  const onBlock = wf.slice(wf.indexOf('\non:'), wf.indexOf('\npermissions:'));
  assert.ok(!/^\s*schedule:/m.test(onBlock), 'schedule trigger removed');
  assert.ok(/workflow_dispatch:/.test(onBlock), 'manual dispatch only');
  assert.ok(/place_orders:[\s\S]*?default:\s*'false'/.test(onBlock), 'orders default off');
  assert.ok(/vars\.KALSHI_DEMO_EXECUTION == '1'/.test(wf), 'repo variable gate for execution');
  assert.ok(/vars\.KALSHI_DEMO_KEY_ROTATED == '1'/.test(wf), 'rotated-key gate for credentials');
  assert.ok(/github\.event\.inputs\.place_orders == 'true'/.test(wf), 'explicit true required');
  assert.ok(/tests\/demo-runner-safety\.test\.mjs/.test(wf), 'new safety tests run in CI');
  assert.ok(!/secrets\.KALSHI_DEMO_KEY_ID \}\}\s*$/.test(wf.split('\n').filter((l) => l.includes('KALSHI_DEMO_KEY_ID:')).join('\n')), 'secrets are vars-gated');
});

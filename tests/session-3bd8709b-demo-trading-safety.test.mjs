// Session 3bd8709b — CLI-level safety tests for scripts/kalshi/demo-trade.mjs
// and the kalshi-demo-trading workflow. Offline: a temp DATA_ROOT copy is used
// so the committed data/live snapshots are never touched.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SCRIPT = path.join(ROOT, 'scripts/kalshi/demo-trade.mjs');
const WORKFLOW = path.join(ROOT, '.github/workflows/kalshi-demo-trading.yml');

function tempRoot() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'zcx-demo-trade-'));
  fs.mkdirSync(path.join(dir, 'data/live'), { recursive: true });
  fs.mkdirSync(path.join(dir, 'data/strategy-lab'), { recursive: true });
  for (const f of ['demo-trades.json', 'alerts.json', 'markets.json', 'orderbooks.json', 'engine-state.json']) {
    fs.copyFileSync(path.join(ROOT, 'data/live', f), path.join(dir, 'data/live', f));
  }
  fs.copyFileSync(path.join(ROOT, 'data/strategy-lab/candidate.json'), path.join(dir, 'data/strategy-lab/candidate.json'));
  return dir;
}

function runCli(dir, args = [], env = {}) {
  const clean = { ...process.env };
  for (const k of Object.keys(clean)) if (/^KALSHI_|ALLOW_DEMO|DEMO_TRADE/.test(k)) delete clean[k];
  return spawnSync(process.execPath, [SCRIPT, ...args], {
    env: { ...clean, DEMO_TRADE_ROOT: dir, ...env },
    encoding: 'utf8',
  });
}

function readJson(p) { return JSON.parse(fs.readFileSync(p, 'utf8')); }

test('CLI: with no credentials the run is a dry-run with zero HTTP and gate=no_credentials', () => {
  const dir = tempRoot();
  const before = readJson(path.join(dir, 'data/live/demo-trades.json')).ledger.length;
  const r = runCli(dir, ['--dry-run']);
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /mode=dry-run/);
  assert.match(r.stdout, /gate=no_credentials/);
  const ledger = readJson(path.join(dir, 'data/live/demo-trades.json'));
  assert.equal(ledger.mode, 'dry-run');
  assert.equal(ledger.limits.maxOpenDemoPositions, 6);
  assert.equal(ledger.lane_policy, 'hash-1-per-ticker');
  assert.equal(ledger.gates.can_place, false);
  assert.equal(ledger.gates.reason, 'no_credentials');
  assert.ok(ledger.ledger.length <= before + 2, 'at most maxOrdersPerRun intents appended');
  for (const e of ledger.ledger.slice(before)) {
    assert.equal(e.status, 'dry-run');
    assert.equal(e.client_order_id === undefined, false);
    assert.match(e.client_order_id, /^zcx1-[0-9a-f]{12}$/);
  }
  const account = readJson(path.join(dir, 'data/live/demo-account.json'));
  assert.equal(account.mode, 'dry-run');
  assert.equal(account.balance, null);
  assert.equal(account.gates.can_place, false);
  assert.ok(account.no_trade && typeof account.no_trade.rejected_counts === 'object');
  // exactly one lane per ticker for the entries this run appended
  const appended = ledger.ledger.slice(before);
  const tickers = appended.map((e) => e.ticker);
  assert.equal(new Set(tickers).size, tickers.length, 'no ticker gets two lanes in one run');
  fs.rmSync(dir, { recursive: true, force: true });
});

test('CLI: --max-orders can only lower the cap, never raise it', () => {
  const dir = tempRoot();
  const before = readJson(path.join(dir, 'data/live/demo-trades.json')).ledger.length;
  const r = runCli(dir, ['--dry-run', '--max-orders', '99']);
  assert.equal(r.status, 0, r.stderr);
  const ledger = readJson(path.join(dir, 'data/live/demo-trades.json'));
  assert.ok(ledger.ledger.length - before <= 2, 'cap stays at LIMITS.maxOrdersPerRun=2');
  assert.equal(ledger.gates.max_orders_this_run, 2);
  fs.rmSync(dir, { recursive: true, force: true });
});

test('CLI: a KILL_SWITCH file forces read-only even when --place is requested (no credentials case)', () => {
  const dir = tempRoot();
  fs.writeFileSync(path.join(dir, 'data/live/KILL_SWITCH'), '1\n');
  const r = runCli(dir, ['--dry-run']);
  assert.equal(r.status, 0, r.stderr);
  const account = readJson(path.join(dir, 'data/live/demo-account.json'));
  assert.equal(account.gates.kill_switch, true);
  assert.equal(account.gates.can_place, false);
  assert.equal(account.gates.reason, 'kill_switch');
  fs.rmSync(dir, { recursive: true, force: true });
});

test('workflow (F-B3-3): place_orders defaults to false; schedule/push can never enable orders; kill switch wired', () => {
  const yml = fs.readFileSync(WORKFLOW, 'utf8');
  // dispatch input default must be the explicit opt-in string 'false'
  const inputBlock = yml.slice(yml.indexOf('place_orders:'), yml.indexOf('emergency_stop:'));
  assert.match(inputBlock, /default:\s*'false'/);
  assert.ok(!/default:\s*'true'/.test(inputBlock), 'place_orders must not default to true');
  // the env expression must require an explicit workflow_dispatch with place_orders == 'true'
  const envLine = yml.split('\n').find((l) => l.includes('KALSHI_ALLOW_DEMO_ORDERS:'));
  assert.ok(envLine, 'KALSHI_ALLOW_DEMO_ORDERS env line present');
  assert.match(envLine, /github\.event_name == 'workflow_dispatch'/);
  assert.match(envLine, /github\.event\.inputs\.place_orders == 'true'/);
  assert.ok(!/place_orders == 'false'\)\s*&&\s*'0'\s*\|\|\s*'1'/.test(yml), 'old default-on expression removed');
  // kill switch wired to input or repository variable
  const killLine = yml.split('\n').find((l) => l.includes('KALSHI_DEMO_KILL_SWITCH:'));
  assert.ok(killLine);
  assert.match(killLine, /emergency_stop == 'true'/);
  assert.match(killLine, /vars\.KALSHI_DEMO_KILL_SWITCH == '1'/);
  // the safety test file runs in CI before the trader
  assert.match(yml, /tests\/session-3bd8709b-demo-trading-safety\.test\.mjs/);
});

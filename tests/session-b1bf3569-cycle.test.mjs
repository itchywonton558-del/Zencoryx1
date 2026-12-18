// Session b1bf3569 — whole bot cycles, offline: the real bot.mjs runs against the committed
// research dataset through a mocked network and a fixed clock, into a temporary directory.
import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

const ROOT = new URL('..', import.meta.url).pathname;
const have = existsSync(path.join(ROOT, 'data/session-b1bf3569/research/dataset.json.gz')) && existsSync(path.join(ROOT, 'data/session-b1bf3569/probe/api-margin-markets-active.json'));
const utc = (y, m, d, h, min) => Math.floor(Date.UTC(y, m - 1, d, h, min) / 1000);
const sha = (p) => (existsSync(p) ? createHash('sha256').update(readFileSync(p)).digest('hex') : null);

test('bot: seven cycles with gaps — rules fire, gaps are logged, nothing is signed, nothing leaks', { skip: !have, timeout: 120000 }, () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'b1bf-cycle-'));
  const committed = path.join(ROOT, 'data/session-b1bf3569/live/status.json');
  const before = sha(committed);
  const cycle = (now, extraEnv = {}) => {
    const out = execFileSync(process.execPath, ['--import', './tests/fixtures/session-b1bf3569-mock-net.mjs', 'scripts/session-b1bf3569/bot.mjs'], {
      cwd: ROOT, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'],
      env: { PATH: process.env.PATH, B1BF_FAKE_NOW: String(now), B1BF_LIVE_DIR: dir, B1BF_MIN_GAP_MS: '0', B1BF_MOCK_REPORT: '1', ...extraEnv },
    });
    return JSON.parse(out.trim().split('\n').pop());
  };
  try {
    const c1 = cycle(utc(2026, 12, 17, 13, 5));
    assert.equal(c1.cycle, 1); assert.equal(c1.hourly.ran, true); assert.equal(c1.errors, 0); assert.equal(c1.executor, 'off');
    assert.ok(c1.by_category.ENTRY > 0, 'funding rules open positions on the 13:00 prints');
    const c2 = cycle(utc(2026, 12, 17, 13, 20));
    assert.equal(c2.hourly.ran, false, 'same hour is decided once');
    const c3 = cycle(utc(2026, 12, 17, 17, 5)); // 14:00, 15:00 and 16:00 were missed
    assert.equal(c3.errors, 0); assert.ok(c3.by_category.DATA >= 1 && c3.by_category.SKIP >= 1 && c3.by_category.ENTRY > 20);
    cycle(utc(2026, 12, 17, 18, 3)); cycle(utc(2026, 12, 17, 21, 6)); cycle(utc(2026, 12, 18, 5, 4));
    const c7 = cycle(utc(2026, 12, 18, 7, 2));
    assert.equal(c7.cycle, 7); assert.equal(c7.errors, 0);

    const J = (f) => JSON.parse(readFileSync(path.join(dir, f), 'utf8'));
    const dec = J('decisions.json').events; const trades = J('trades.json').trades; const st = J('status.json'); const pos = J('positions.json').positions;
    const missed = dec.filter((e) => e.code === 'DATA_HOURS_MISSED');
    assert.deepEqual(missed.map((e) => e.inputs.hours), [3, 2, 7, 1]); assert.equal(st.schedule.missed_hours_total, 13);
    const late = dec.filter((e) => e.hyp === 'XA-H3' && e.category === 'ENTRY');
    assert.ok(late.length > 0 && late.every((e) => e.inputs.decided_late_by_hours === 2), 'the daily rule is caught up and marked late');
    const cap = dec.filter((e) => e.code === 'SKIP_MAX_OPEN_POSITIONS');
    assert.ok(cap.length >= 1 && cap.every((e) => e.inputs.skipped >= 1 && e.inputs.limit === 40 && /further signal/.test(e.text)), 'cap skips are one row per sleeve');
    assert.ok(pos.filter((p) => p.hyp === 'XA-H3').length <= 40);
    for (const id of ['XA-H1', 'XA-H2', 'XA-H3', 'XA-H4', 'XA-H5']) assert.ok(dec.some((e) => e.hyp === id && e.category === 'ENTRY'), `${id} traded`);
    assert.ok(dec.some((e) => e.category === 'FUNDING' && e.inputs.prints >= 1));
    assert.ok(trades.length >= 5 && trades.every((t) => t.text_in.length > 20 && t.text_out.length > 10 && Math.abs(t.net - (t.price_pnl + t.funding_pnl - t.fees)) < 1e-5));
    assert.ok(trades.filter((t) => t.code_out === 'EXIT_TIME_STOP').every((t) => t.hold_hours >= 4), 'time stops are never early');
    for (const e of dec) { assert.ok(['ENTRY', 'EXIT', 'SKIP', 'RISK', 'FUNDING', 'DATA', 'EXEC'].includes(e.category)); assert.ok(e.text && e.text !== e.code, e.code); }
    // sleeve equity equals realised + open values
    const sum = Object.values(st.sleeves).reduce((s, x) => s + x.equity, 0);
    assert.ok(Math.abs(sum - st.totals.equity) < 1e-3);
    const eq = J('equity.json'); assert.equal(eq.rows.length, 7); assert.ok(Math.abs(eq.rows[6][eq.columns.indexOf('total')] - st.totals.equity) < 1e-3);
    // light cycles rewrite a small state file; hourly material sits in cache.json
    assert.ok(readFileSync(path.join(dir, 'state.json'), 'utf8').length < 60000 && !('cache' in J('state.json')));
    assert.ok(Object.keys(J('cache.json').derived).length > 100);
    // account file: blocked, with instructions, and no identifier
    const acc = J('account.json');
    assert.equal(acc.executor.mode, 'off'); assert.equal(acc.account.available, false); assert.ok(acc.how_to_enable.length >= 3);
    // ledger is append-only JSONL with every event
    const ledger = readdirSync(path.join(dir, 'ledger')).flatMap((f) => readFileSync(path.join(dir, 'ledger', f), 'utf8').trim().split('\n').map((l) => JSON.parse(l)));
    assert.ok(ledger.length >= dec.length);
    // credentials in the environment without the rotation flag: still nothing signed, nothing written
    const fake = 'ZZ-not-a-real-key-ZZ';
    const outLeak = execFileSync(process.execPath, ['--import', './tests/fixtures/session-b1bf3569-mock-net.mjs', 'scripts/session-b1bf3569/bot.mjs'], {
      cwd: ROOT, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'],
      env: { PATH: process.env.PATH, B1BF_FAKE_NOW: String(utc(2026, 12, 18, 7, 20)), B1BF_LIVE_DIR: dir, B1BF_MIN_GAP_MS: '0', KALSHI_DEMO_KEY_ID: fake, KALSHI_DEMO_PRIVATE_KEY: `${fake}-pem`, KALSHI_DEMO_EXECUTION: '1' },
    });
    assert.match(outLeak, /"executor":"off"/);
    for (const f of readdirSync(dir).filter((x) => x.endsWith('.json'))) assert.ok(!readFileSync(path.join(dir, f), 'utf8').includes(fake), `${f} must not contain key material`);
    assert.equal(J('account.json').executor.code, 'EXEC_BLOCKED_NOT_ROTATED');
    assert.equal(sha(committed), before, 'the committed live directory is untouched by tests');
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('bot: mocked network proves the cycle is read-only and demo-only', { skip: !have, timeout: 60000 }, () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'b1bf-cycle-'));
  try {
    const r = execFileSync(process.execPath, ['--import', './tests/fixtures/session-b1bf3569-mock-net.mjs', 'scripts/session-b1bf3569/bot.mjs'], {
      cwd: ROOT, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'],
      env: { PATH: process.env.PATH, B1BF_FAKE_NOW: String(utc(2026, 12, 17, 13, 5)), B1BF_LIVE_DIR: dir, B1BF_MIN_GAP_MS: '0', B1BF_MOCK_REPORT: '1' },
    });
    assert.ok(r.includes('"cycle":1'));
  } catch (e) { assert.fail(String(e.stderr || e.message).slice(0, 400)); } finally { rmSync(dir, { recursive: true, force: true }); }
  // the mock throws on any non-GET or any host other than the demo host, so reaching here means none was attempted
});

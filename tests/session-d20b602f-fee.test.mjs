// Session d20b602f — official fee-math tests. Every expected value comes from
// the official Kalshi Fee Schedule (https://kalshi.com/docs/kalshi-fee-schedule.pdf,
// fetched 2026-12-18): "General Trading Fees Table" display columns and the
// stated rounding rule ("the fee + positionCost is rounded to a centicent").
import test from 'node:test';
import assert from 'node:assert/strict';
import { takerFee, displayFeeCents, feeMultiplierFor, round4 } from '../scripts/session-d20b602f/lib.mjs';

test('official display table: fee for 1 contract (ceil-to-cent display)', () => {
  const rows = [
    [0.01, 0.01], [0.05, 0.01], [0.10, 0.01], [0.15, 0.01], [0.20, 0.02],
    [0.25, 0.02], [0.30, 0.02], [0.35, 0.02], [0.40, 0.02], [0.45, 0.02],
    [0.50, 0.02], [0.55, 0.02], [0.60, 0.02], [0.65, 0.02], [0.70, 0.02],
    [0.75, 0.02], [0.80, 0.02], [0.85, 0.01], [0.90, 0.01], [0.95, 0.01], [0.99, 0.01],
  ];
  for (const [p, display] of rows) {
    const fee = takerFee(p, 1, 1);
    assert.equal(displayFeeCents(fee), Math.round(display * 100), `P=${p} fee=${fee}`);
  }
});

test('official display table: fee for 100 contracts', () => {
  const rows = [
    [0.01, 0.07], [0.05, 0.34], [0.10, 0.63], [0.15, 0.90], [0.20, 1.12],
    [0.25, 1.32], [0.30, 1.47], [0.35, 1.60], [0.40, 1.68], [0.45, 1.74],
    [0.50, 1.75], [0.55, 1.74], [0.60, 1.68], [0.65, 1.60], [0.70, 1.47],
    [0.75, 1.32], [0.80, 1.12], [0.85, 0.90], [0.90, 0.63], [0.95, 0.34], [0.99, 0.07],
  ];
  for (const [p, display] of rows) {
    const fee = takerFee(p, 100, 1);
    assert.equal(displayFeeCents(fee), Math.round(display * 100), `P=${p} x100 fee=${fee}`);
  }
});

test('centicent rounding rule: fee + positionCost rounds up to 1e-4', () => {
  // P=0.21 -> raw 0.011613 -> 0.21 + 0.011613 = 0.211613 -> 0.2117 -> fee 0.0117
  assert.equal(takerFee(0.21, 1, 1), 0.0117);
  // P=0.997 -> raw 0.00020879... -> 0.997 + raw = 0.997208791 -> 0.9973? no:
  // 0.07*0.997*0.003 = 0.000209361 -> 0.997209361 -> 0.9973 -> fee 0.0003
  assert.equal(takerFee(0.997, 1, 1), 0.0003);
  // exact centicent boundary: P=0.20 raw 0.0112 -> 0.2112 exact -> fee 0.0112
  assert.equal(takerFee(0.20, 1, 1), 0.0112);
});

test('fee-exempt multiplier M=0 yields zero fee (official non-standard table)', () => {
  // KXBTCY / KXETHY are listed 0/0 in the official schedule (taker multiplier 0).
  assert.equal(takerFee(0.5, 1, 0), 0);
  assert.equal(takerFee(0.997, 1, 0), 0);
});

test('multiplier sources: verified vs default-1', () => {
  assert.deepEqual(feeMultiplierFor('KXAAAGASM'), { multiplier: 1, source: 'official-schedule' });
  assert.deepEqual(feeMultiplierFor('KXBTCY'), { multiplier: 0, source: 'official-schedule' });
  assert.deepEqual(feeMultiplierFor('KXWTI'), { multiplier: 1, source: 'default-1' });
  assert.deepEqual(feeMultiplierFor(null), { multiplier: 1, source: 'default-1' });
});

test('round4 half-toward-positive-infinity stability', () => {
  assert.equal(round4(0.00005), 0.0001);
  assert.equal(round4(0.12344999), 0.1234);
  assert.equal(round4(-0.12344), -0.1234);
  assert.equal(round4(0.00004999), 0);
});

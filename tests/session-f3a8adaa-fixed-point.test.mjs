import test from 'node:test';
import assert from 'node:assert/strict';
import {
  FACTOR,
  FixedPointError,
  applyFeeRounding,
  assertPriceOnGrid,
  complementPrice,
  decimalToRatio,
  divideMicro,
  formatFeeRounding,
  formatMoney,
  formatQuantity,
  multiplyMicro,
  parseFixed,
  parseMoney,
  parseQuantity,
  priceOnGrid,
  quadraticFeeRatioMicro,
} from '../scripts/session-f3a8adaa/fixed-point.mjs';

const throwsCode = (fn, code) => assert.throws(fn, (error) => {
  assert.equal(error instanceof FixedPointError, true);
  assert.equal(error.code, code);
  return true;
});

test('fixed-point parsing is strict and exact', () => {
  assert.equal(parseMoney('0.000001'), 1n);
  assert.equal(parseMoney('-12.345678'), -12_345_678n);
  assert.equal(parseQuantity('1.55'), 1_550_000n);
  assert.equal(formatMoney(1n), '0.000001');
  assert.equal(formatQuantity(1_550_000n), '1.55');
  assert.equal(complementPrice('0.1250'), FACTOR - 125_000n);
  for (const value of [0.25, null, ' 0.25', '1e-3', '.5', '1.', 'NaN', '0.1234567']) {
    throwsCode(() => parseMoney(value), value === '0.1234567' ? 'PRECISION_EXCEEDED' : 'INVALID_FIXED_POINT');
  }
  throwsCode(() => parseQuantity('0.001'), 'PRECISION_EXCEEDED');
  throwsCode(() => parseFixed('-0.01', { field: 'price', allowNegative: false }), 'NEGATIVE_NOT_ALLOWED');
});

test('products and quotients never silently round', () => {
  assert.equal(multiplyMicro(parseMoney('0.1234'), parseQuantity('2.50')), 308_500n);
  assert.equal(formatMoney(multiplyMicro(parseMoney('0.1234'), parseQuantity('2.50'))), '0.308500');
  assert.equal(divideMicro(308_500n, parseQuantity('2.50')), 123_400n);
  throwsCode(() => multiplyMicro(1n, 1n), 'PRECISION_EXCEEDED');
  throwsCode(() => divideMicro(1n, 3n), 'PRECISION_EXCEEDED');
  throwsCode(() => divideMicro(1n, 0n), 'DIVISION_BY_ZERO');
});

test('quadratic model fee remains rational until official ceil-6 rounding', () => {
  const half = quadraticFeeRatioMicro({ price: '0.50', count: '1.00', coefficient: '0.07' });
  assert.equal(half.numerator * 2n, half.denominator * 35_000n); // 0.017500 dollars
  const actual = quadraticFeeRatioMicro({ price: '0.26', count: '5.00', coefficient: '0.07' });
  const fee = applyFeeRounding({
    signedRevenueMicro: -1_300_000n,
    modelFeeRatioMicro: actual,
    balancePrecisionMicro: 100n,
  });
  assert.equal(fee.tradeFeeMicro, 67_340n);
  assert.equal(fee.roundingFeeMicro, 60n);
  assert.equal(fee.netFeeMicro, 67_400n);
  assert.equal(fee.balanceChangeMicro, -1_367_400n);
  assert.equal(formatMoney(fee.netFeeMicro), '0.067400');
});

test('official non-direct fee-rounding worked example matches line by line', () => {
  const result = applyFeeRounding({
    signedRevenueMicro: -55_000n,
    // 0.00363825 dollars = 3638.25 microdollars = 363825/100 microdollars.
    modelFeeRatioMicro: { numerator: 363_825n, denominator: 100n },
    balancePrecisionMicro: 10_000n,
  });
  assert.equal(result.tradeFeeMicro, 3_639n);
  assert.equal(result.alignedChangeMicro, -60_000n);
  assert.equal(result.roundingFeeMicro, 1_361n);
  assert.equal(result.netFeeMicro, 5_000n);
  assert.equal(result.balanceChangeMicro, -60_000n);
  assert.equal(formatFeeRounding(result).tradeFeeMicro, '0.003639');
});

test('fee accumulator rebate carries across fills of one order', () => {
  // Three fills each add 0.004 of rounding overpayment. The third rebates 0.01.
  const precision = 10_000n;
  let accumulator = 0n;
  const rounds = [];
  for (let index = 0; index < 3; index += 1) {
    // Revenue 0 and a model fee of 0.006 produce 0.004 rounding fee at cent precision.
    const result = applyFeeRounding({
      signedRevenueMicro: 0n,
      modelFeeRatioMicro: { numerator: 6_000n, denominator: 1n },
      accumulatorMicro: accumulator,
      balancePrecisionMicro: precision,
    });
    accumulator = result.accumulatorAfterMicro;
    rounds.push(result);
  }
  assert.equal(rounds[0].roundingFeeMicro, 4_000n);
  assert.equal(rounds[0].rebateMicro, 0n);
  assert.equal(rounds[1].rebateMicro, 0n);
  assert.equal(rounds[2].rebateMicro, 10_000n);
  assert.equal(accumulator, 2_000n);
  assert.equal(rounds[2].netFeeMicro, 0n);
});

test('rebate is capped so net fee cannot become negative', () => {
  const result = applyFeeRounding({
    signedRevenueMicro: 0n,
    modelFeeRatioMicro: { numerator: 1n, denominator: 1n },
    accumulatorMicro: 50_000n,
    balancePrecisionMicro: 10_000n,
  });
  assert.equal(result.netFeeMicro >= 0n, true);
  assert.equal(result.rebateMicro <= result.tradeFeeMicro + result.roundingFeeMicro, true);
});

test('event price grid uses ranges rather than labels or tick-size guesses', () => {
  const ranges = [
    { start: '0.00', end: '0.10', step: '0.001' },
    { start: '0.10', end: '0.90', step: '0.01' },
    { start: '0.90', end: '1.00', step: '0.001' },
  ];
  assert.deepEqual(priceOnGrid('0.095', ranges), { valid: true, bandIndex: 0 });
  assert.deepEqual(priceOnGrid('0.50', ranges), { valid: true, bandIndex: 1 });
  assert.deepEqual(priceOnGrid('0.505', ranges), { valid: false, bandIndex: null });
  assert.equal(assertPriceOnGrid('0.90', ranges).valid, true);
  throwsCode(() => assertPriceOnGrid('0.505', ranges), 'OFF_GRID_PRICE');
  throwsCode(() => priceOnGrid('0.50', []), 'PRICE_GRID_MISSING');
});

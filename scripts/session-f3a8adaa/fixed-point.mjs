// Exact decimal arithmetic for Kalshi fixed-point strings.
// No Number conversion is used for prices, quantities, fees, or cash.

export const SCALE = 6;
export const FACTOR = 1_000_000n;

export class FixedPointError extends Error {
  constructor(code, message, field = 'value') {
    super(`${field}: ${message}`);
    this.name = 'FixedPointError';
    this.code = code;
    this.field = field;
  }
}

function powerOfTen(exponent) {
  if (!Number.isInteger(exponent) || exponent < 0 || exponent > 18) {
    throw new FixedPointError('INVALID_SCALE', `unsupported scale ${exponent}`);
  }
  return 10n ** BigInt(exponent);
}

export function parseFixed(value, options = {}) {
  const {
    field = 'value',
    scale = SCALE,
    maxDecimals = scale,
    allowNegative = true,
  } = options;
  const factor = powerOfTen(scale);
  if (!Number.isInteger(maxDecimals) || maxDecimals < 0 || maxDecimals > scale) {
    throw new FixedPointError('INVALID_SCALE', 'maxDecimals must be between 0 and scale', field);
  }
  if (typeof value !== 'string' || !/^-?\d+(?:\.\d+)?$/.test(value)) {
    throw new FixedPointError('INVALID_FIXED_POINT', 'expected a plain decimal string', field);
  }
  const match = value.match(/^(-?)(\d+)(?:\.(\d+))?$/);
  const [, sign, integer, fraction = ''] = match;
  if (fraction.length > maxDecimals) {
    throw new FixedPointError('PRECISION_EXCEEDED', `more than ${maxDecimals} decimal places`, field);
  }
  if (sign && !allowNegative) {
    throw new FixedPointError('NEGATIVE_NOT_ALLOWED', 'negative value is not allowed', field);
  }
  const units = BigInt(integer) * factor + BigInt((fraction + '0'.repeat(scale)).slice(0, scale) || 0);
  return sign ? -units : units;
}

export function formatFixed(value, options = {}) {
  const { scale = SCALE, decimals = scale, trim = false, field = 'value' } = options;
  if (typeof value !== 'bigint') {
    throw new FixedPointError('INVALID_FIXED_POINT', 'expected BigInt units', field);
  }
  const factor = powerOfTen(scale);
  if (decimals > scale) {
    throw new FixedPointError('INVALID_SCALE', 'decimals cannot exceed scale', field);
  }
  const outputFactor = powerOfTen(decimals);
  const reduction = factor / outputFactor;
  if (value % reduction !== 0n) {
    throw new FixedPointError('PRECISION_EXCEEDED', `cannot represent exactly with ${decimals} decimals`, field);
  }
  const reduced = value / reduction;
  const negative = reduced < 0n;
  const absolute = (negative ? -reduced : reduced).toString().padStart(decimals + 1, '0');
  let output = decimals === 0
    ? absolute
    : `${absolute.slice(0, -decimals)}.${absolute.slice(-decimals)}`;
  if (trim && output.includes('.')) output = output.replace(/0+$/, '').replace(/\.$/, '');
  return negative && reduced !== 0n ? `-${output}` : output;
}

export function parseMoney(value, field = 'money') {
  return parseFixed(value, { field, scale: 6, maxDecimals: 6 });
}

export function parseQuantity(value, field = 'quantity') {
  // Stored at micro-contract scale so it can be multiplied by micro-dollar prices.
  return parseFixed(value, { field, scale: 6, maxDecimals: 2 });
}

export function formatMoney(value) {
  return formatFixed(value, { scale: 6, decimals: 6, field: 'money' });
}

export function formatQuantity(value) {
  return formatFixed(value, { scale: 6, decimals: 2, field: 'quantity' });
}

export function multiplyMicro(left, right, field = 'product') {
  if (typeof left !== 'bigint' || typeof right !== 'bigint') {
    throw new FixedPointError('INVALID_FIXED_POINT', 'expected BigInt operands', field);
  }
  const product = left * right;
  if (product % FACTOR !== 0n) {
    throw new FixedPointError('PRECISION_EXCEEDED', 'product needs more than 6 decimal places; refusing to round', field);
  }
  return product / FACTOR;
}

export function divideMicro(numerator, denominator, field = 'quotient') {
  if (denominator === 0n) throw new FixedPointError('DIVISION_BY_ZERO', 'denominator is zero', field);
  const scaled = numerator * FACTOR;
  if (scaled % denominator !== 0n) {
    throw new FixedPointError('PRECISION_EXCEEDED', 'quotient needs more than 6 decimal places; refusing to round', field);
  }
  return scaled / denominator;
}

export function floorDiv(numerator, denominator) {
  if (typeof numerator !== 'bigint' || typeof denominator !== 'bigint' || denominator <= 0n) {
    throw new FixedPointError('INVALID_DIVISION', 'floorDiv requires BigInt numerator and positive BigInt denominator');
  }
  let quotient = numerator / denominator;
  if (numerator < 0n && numerator % denominator !== 0n) quotient -= 1n;
  return quotient;
}

export function ceilDiv(numerator, denominator) {
  return -floorDiv(-numerator, denominator);
}

export function gcd(left, right) {
  let a = left < 0n ? -left : left;
  let b = right < 0n ? -right : right;
  while (b !== 0n) [a, b] = [b, a % b];
  return a || 1n;
}

export function decimalToRatio(value, options = {}) {
  const { field = 'ratio', maxDecimals = 12, allowNegative = false } = options;
  const parsed = parseFixed(value, { field, scale: maxDecimals, maxDecimals, allowNegative });
  let numerator = parsed;
  let denominator = powerOfTen(maxDecimals);
  const divisor = gcd(numerator, denominator);
  numerator /= divisor;
  denominator /= divisor;
  return { numerator, denominator };
}

export function reduceRatio(numerator, denominator) {
  if (typeof numerator !== 'bigint' || typeof denominator !== 'bigint' || denominator <= 0n) {
    throw new FixedPointError('INVALID_RATIO', 'ratio requires BigInt numerator and positive denominator');
  }
  const divisor = gcd(numerator, denominator);
  return { numerator: numerator / divisor, denominator: denominator / divisor };
}

/**
 * Return the unrounded model fee as a rational number of microdollars.
 * coefficient is explicit: this function does not infer series, tier, or maker eligibility.
 * Formula: multiplier * coefficient * contracts * price * (1 - price).
 */
export function quadraticFeeRatioMicro({ price, count, multiplier = '1', coefficient }) {
  const p = parseFixed(price, { field: 'fee.price', scale: 6, maxDecimals: 6, allowNegative: false });
  const c = parseQuantity(count, 'fee.count');
  const m = parseFixed(multiplier, { field: 'fee.multiplier', scale: 6, maxDecimals: 6, allowNegative: false });
  const rate = decimalToRatio(coefficient, { field: 'fee.coefficient', maxDecimals: 12 });
  if (p <= 0n || p >= FACTOR) throw new FixedPointError('INVALID_PRICE', 'quadratic event fee requires 0 < price < 1', 'fee.price');
  if (c <= 0n) throw new FixedPointError('INVALID_QUANTITY', 'contract count must be positive', 'fee.count');
  const numerator = m * rate.numerator * c * p * (FACTOR - p);
  const denominator = rate.denominator * FACTOR ** 3n;
  return reduceRatio(numerator, denominator);
}

/**
 * Apply the official trade-fee / balance-alignment / accumulator mechanics.
 * signedRevenueMicro and modelFeeRatioMicro are exact; modelFeeRatioMicro is microdollars.
 * All returned *_Micro values are BigInt. balancePrecisionMicro is 100 for direct
 * members ($0.0001) and 10000 for non-direct members ($0.01).
 */
export function applyFeeRounding({
  signedRevenueMicro,
  modelFeeRatioMicro,
  accumulatorMicro = 0n,
  balancePrecisionMicro,
}) {
  if (typeof signedRevenueMicro !== 'bigint' || typeof accumulatorMicro !== 'bigint' ||
      typeof balancePrecisionMicro !== 'bigint' || balancePrecisionMicro <= 0n || accumulatorMicro < 0n) {
    throw new FixedPointError('INVALID_FEE_INPUT', 'invalid revenue, accumulator, or balance precision', 'fee');
  }
  const { numerator, denominator } = modelFeeRatioMicro || {};
  if (typeof numerator !== 'bigint' || typeof denominator !== 'bigint' || numerator < 0n || denominator <= 0n) {
    throw new FixedPointError('INVALID_FEE_INPUT', 'model fee must be a non-negative rational microdollar value', 'fee');
  }
  const tradeFeeMicro = ceilDiv(numerator, denominator);
  const unalignedChangeMicro = signedRevenueMicro - tradeFeeMicro;
  const alignedChangeMicro = floorDiv(unalignedChangeMicro, balancePrecisionMicro) * balancePrecisionMicro;
  const roundingFeeMicro = unalignedChangeMicro - alignedChangeMicro;
  const accumulatorBeforeRebateMicro = accumulatorMicro + roundingFeeMicro;
  const netFeeBeforeRebateMicro = tradeFeeMicro + roundingFeeMicro;
  const rebateUnits = [accumulatorBeforeRebateMicro, netFeeBeforeRebateMicro]
    .map((value) => floorDiv(value, balancePrecisionMicro))
    .reduce((a, b) => (a < b ? a : b));
  const rebateMicro = rebateUnits * balancePrecisionMicro;
  const accumulatorAfterMicro = accumulatorBeforeRebateMicro - rebateMicro;
  const netFeeMicro = netFeeBeforeRebateMicro - rebateMicro;
  const balanceChangeMicro = alignedChangeMicro + rebateMicro;
  if (netFeeMicro < 0n || balanceChangeMicro !== signedRevenueMicro - netFeeMicro) {
    throw new FixedPointError('FEE_INVARIANT_FAILED', 'fee rounding invariant failed', 'fee');
  }
  return {
    tradeFeeMicro,
    roundingFeeMicro,
    rebateMicro,
    netFeeMicro,
    alignedChangeMicro,
    balanceChangeMicro,
    accumulatorBeforeRebateMicro,
    accumulatorAfterMicro,
    balancePrecisionMicro,
  };
}

export function formatFeeRounding(result) {
  return Object.fromEntries(Object.entries(result).map(([key, value]) => [
    key,
    typeof value === 'bigint' ? formatMoney(value) : value,
  ]));
}

export function complementPrice(price, field = 'price') {
  const value = parseFixed(price, { field, scale: 6, maxDecimals: 6, allowNegative: false });
  if (value > FACTOR) throw new FixedPointError('INVALID_PRICE', 'binary price cannot exceed 1', field);
  return FACTOR - value;
}

/** Validate against event-market price_ranges, never against a structure name. */
export function priceOnGrid(price, priceRanges) {
  const p = parseFixed(price, { field: 'price', scale: 6, maxDecimals: 6, allowNegative: false });
  if (!Array.isArray(priceRanges) || priceRanges.length === 0) {
    throw new FixedPointError('PRICE_GRID_MISSING', 'price_ranges is required', 'price_ranges');
  }
  const bands = priceRanges.map((band, index) => {
    const start = parseFixed(band?.start, { field: `price_ranges[${index}].start`, scale: 6, maxDecimals: 6, allowNegative: false });
    const end = parseFixed(band?.end, { field: `price_ranges[${index}].end`, scale: 6, maxDecimals: 6, allowNegative: false });
    const step = parseFixed(band?.step, { field: `price_ranges[${index}].step`, scale: 6, maxDecimals: 6, allowNegative: false });
    if (start > end || step <= 0n) {
      throw new FixedPointError('PRICE_GRID_INVALID', 'invalid start/end/step', `price_ranges[${index}]`);
    }
    return { start, end, step };
  });
  const index = bands.findIndex(({ start, end, step }) => p >= start && p <= end && (p - start) % step === 0n);
  return { valid: index >= 0, bandIndex: index >= 0 ? index : null };
}

export function assertPriceOnGrid(price, priceRanges) {
  const result = priceOnGrid(price, priceRanges);
  if (!result.valid) throw new FixedPointError('OFF_GRID_PRICE', 'price is not on any documented price_ranges band', 'price');
  return result;
}

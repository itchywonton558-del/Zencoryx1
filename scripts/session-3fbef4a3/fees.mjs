/**
 * Official Kalshi taker/maker fee calculator for session 3fbef4a3.
 *
 * Derived from and kept numerically identical to the repo's verified
 * `scripts/strategy-lab/fees.mjs` (verified 2026-12-15 against the official
 * schedule), reimplemented here so this session's lab has no cross-session
 * runtime dependency. Formulas (dollars):
 *
 *   Taker: round_up(M * 0.07   * C * P * (1 - P))   default M = 1
 *   Maker: round_up(M * 0.0175 * C * P * (1 - P))   default M = 0
 *   Settlement fee: $0.00
 *
 * Sources (official):
 *   https://kalshi.com/docs/kalshi-fee-schedule.pdf  (effective July 7, 2026)
 *   https://kalshi.com/fee-schedule
 *   https://docs.kalshi.com/getting_started/fee_rounding
 *
 * Rounding: conservative ceil to the next cent ($0.01), matching the printed
 * General Trading Fees Table (examples verified against the table: $0.01 at
 * C=1,P=$0.01; $0.34 at C=100,P=$0.05; $1.60 at C=100,P=$0.35).
 */

export const FEE_SCHEDULE_URL = 'https://kalshi.com/docs/kalshi-fee-schedule.pdf';
export const FEE_PAGE_URL = 'https://docs.kalshi.com/getting_started/fee_rounding';
export const FEE_EFFECTIVE_DATE = '2026-07-07';

/**
 * Verified non-standard series multipliers from the July 7, 2026 schedule.
 * Series not listed default to taker=1, maker=0.
 */
export const SERIES_FEE_OVERRIDES = {
  KXAAAGASM: { taker: 1, maker: 1 },
  KXBTCMAX125: { taker: 1, maker: 1 },
  KXBTCMAX150: { taker: 1, maker: 1 },
  KXEMMYCACTO: { taker: 1, maker: 1 },
  KXEMMYCACTR: { taker: 1, maker: 1 },
  KXEMMYCSERIES: { taker: 1, maker: 1 },
  KXEMMYDACTO: { taker: 1, maker: 1 },
  KXEMMYDACTR: { taker: 1, maker: 1 },
  KXEMMYDSERIES: { taker: 1, maker: 1 },
  KXBTCY: { taker: 0, maker: 0 },
  KXETHY: { taker: 0, maker: 0 },
  KXCITRINI: { taker: 0, maker: 0 },
  KXELECTIRAN: { taker: 0, maker: 0 },
  KXIRANDEMOCRACY: { taker: 0, maker: 0 },
  KXGREENLAND: { taker: 0, maker: 0 },
  KXDOED: { taker: 0, maker: 0 },
  KXGAMBLINGREPEAL: { taker: 0, maker: 0 },
  KXLAYOFFSYINFO: { taker: 0, maker: 0 },
};

export function seriesMultipliers(seriesTicker) {
  const key = String(seriesTicker || '').trim().toUpperCase();
  if (key && Object.prototype.hasOwnProperty.call(SERIES_FEE_OVERRIDES, key)) {
    return { ...SERIES_FEE_OVERRIDES[key], knownOverride: true };
  }
  return { taker: 1, maker: 0, knownOverride: false };
}

function roundUpToCent(raw) {
  if (!(raw > 0)) return 0;
  return Math.ceil(raw * 100 - 1e-10) / 100;
}

/** Taker fee in dollars for buying `contracts` at `price` (0 < price < 1). */
export function takerFee(price, contracts, { seriesTicker = '', multiplier = null } = {}) {
  const p = Number(price);
  const c = Number(contracts);
  if (!Number.isFinite(p) || !Number.isFinite(c) || c <= 0 || !(p > 0) || p >= 1) return 0;
  const mults = seriesMultipliers(seriesTicker);
  const m = multiplier !== null && multiplier !== undefined ? Number(multiplier) : mults.taker;
  if (!Number.isFinite(m) || m <= 0) return 0;
  return roundUpToCent(m * 0.07 * c * p * (1 - p));
}

/** Maker fee in dollars (limit order at the quoted price). */
export function makerFee(price, contracts, { seriesTicker = '', multiplier = null } = {}) {
  const p = Number(price);
  const c = Number(contracts);
  if (!Number.isFinite(p) || !Number.isFinite(c) || c <= 0 || !(p > 0) || p >= 1) return 0;
  const mults = seriesMultipliers(seriesTicker);
  const m = multiplier !== null && multiplier !== undefined ? Number(multiplier) : mults.maker;
  if (!Number.isFinite(m) || m <= 0) return 0;
  return roundUpToCent(m * 0.0175 * c * p * (1 - p));
}

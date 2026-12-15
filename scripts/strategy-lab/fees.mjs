/**
 * Official Kalshi fee schedule calculator (verified 2026-12-15 against
 * https://kalshi.com/docs/kalshi-fee-schedule.pdf [effective July 7, 2026]
 * and https://kalshi.com/fee-schedule).
 *
 * Formulas (dollars):
 *   Taker: round_up(M * 0.07   * C * P * (1 - P))   default M = 1
 *   Maker: round_up(M * 0.0175 * C * P * (1 - P))   default M = 0
 *   Settlement fee: $0.00
 *
 * Rounding note:
 *   The July 7, 2026 fee schedule prose states "rounds up such that the fee +
 *   positionCost is rounded to a centicent" ($0.0001), while the printed
 *   General Trading Fees Table in the same PDF rounds up to the next cent
 *   ($0.01 — e.g., $0.01 at C=1, P=$0.01; $0.34 at C=100, P=$0.05; $1.60 at
 *   C=100, P=$0.35). We default to conservative `cent` rounding matching the
 *   printed table and also expose `centicent` rounding for sensitivity checks.
 */

export const FEE_SCHEDULE_URL = 'https://kalshi.com/docs/kalshi-fee-schedule.pdf';
export const FEE_PAGE_URL = 'https://kalshi.com/fee-schedule';
export const FEE_EFFECTIVE_DATE = '2026-07-07';

/**
 * Verified non-standard series multipliers from the July 7, 2026 PDF and
 * https://kalshi.com/fee-schedule. Series not listed default to taker=1, maker=0.
 * Always consult the live series page / fee schedule before production use.
 */
export const SERIES_FEE_OVERRIDES = {
  // Maker fee enabled (M_maker = 1, M_taker = 1)
  KXAAAGASM: { taker: 1, maker: 1 },
  KXBTCMAX125: { taker: 1, maker: 1 },
  KXBTCMAX150: { taker: 1, maker: 1 },
  KXEMMYCACTO: { taker: 1, maker: 1 },
  KXEMMYCACTR: { taker: 1, maker: 1 },
  KXEMMYCSERIES: { taker: 1, maker: 1 },
  KXEMMYDACTO: { taker: 1, maker: 1 },
  KXEMMYDACTR: { taker: 1, maker: 1 },
  KXEMMYDSERIES: { taker: 1, maker: 1 },
  // Zero-fee series (M_taker = 0, M_maker = 0)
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

function roundUp(raw, rounding, positionCost = 0) {
  if (!(raw > 0)) return 0;
  if (rounding === 'centicent') {
    const total = Math.ceil((positionCost + raw) * 10_000 - 1e-10) / 10_000;
    return Math.max(0, Math.round((total - positionCost) * 10_000) / 10_000);
  }
  if (rounding === 'none') return raw;
  // Default: conservative ceil to next cent ($0.01), matches printed fee table.
  return Math.ceil(raw * 100 - 1e-10) / 100;
}

export function calcFee({ price, contracts, role = 'taker', multiplier = null, seriesTicker = '', rounding = 'cent' }) {
  const p = Number(price);
  const c = Number(contracts);
  if (!Number.isFinite(p) || !Number.isFinite(c) || c <= 0 || p <= 0 || p >= 1) return 0;
  const mults = seriesMultipliers(seriesTicker);
  const m = multiplier !== null && multiplier !== undefined ? Number(multiplier) : (role === 'maker' ? mults.maker : mults.taker);
  if (!Number.isFinite(m) || m <= 0) return 0;
  const rate = role === 'maker' ? 0.0175 : 0.07;
  const raw = m * rate * c * p * (1 - p);
  return roundUp(raw, rounding, c * p);
}

export function takerFee(price, contracts, opts = {}) {
  return calcFee({ price, contracts, role: 'taker', ...opts });
}

export function makerFee(price, contracts, opts = {}) {
  return calcFee({ price, contracts, role: 'maker', ...opts });
}

/**
 * Per-contract breakeven win probability required to achieve E[PnL] = 0
 * when paying `price` plus entry fee (and optional slippage already in `price`)
 * and holding to a $1 binary settlement (no settlement fee).
 */
export function breakevenWinProb({ price, contracts = 10, role = 'taker', seriesTicker = '', multiplier = null, rounding = 'cent' }) {
  const p = Number(price);
  const c = Number(contracts);
  if (!Number.isFinite(p) || p <= 0 || p >= 1 || !(c > 0)) return null;
  const fee = calcFee({ price: p, contracts: c, role, seriesTicker, multiplier, rounding });
  return Math.min(1, p + fee / c);
}

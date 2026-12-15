/**
 * Official Kalshi Fee Schedule calculator (effective July 7, 2026).
 *
 * Official sources verified 2026-12-15:
 *  - PDF: https://kalshi.com/docs/kalshi-fee-schedule.pdf
 *  - Web: https://kalshi.com/fee-schedule
 *  - Help: https://help.kalshi.com/en/articles/13823805-fees
 *
 * Formulas from PDF:
 *   Taker: fees = round_up(M * 0.07   * C * P * (1 - P))
 *   Maker: fees = round_up(M * 0.0175 * C * P * (1 - P))   (default M = 0 unless listed)
 *
 * Rounding nuance flagged for manual review:
 *   PDF prose states "rounded to a centicent" ($0.0001), whereas the printed
 *   "General Trading Fees Table" in the same PDF rounds UP to the nearest cent
 *   ($0.01) — e.g. 100 contracts at $0.25 => raw $1.3125, table prints $1.32.
 *   We default to 'cent' (conservative, matching the printed PDF table) and
 *   expose 'centicent' so every analysis reports exact rounding sensitivity.
 */

export const FEE_SCHEDULE_VERSION = '2026-07-07';
export const FEE_SCHEDULE_PDF_URL = 'https://kalshi.com/docs/kalshi-fee-schedule.pdf';
export const FEE_SCHEDULE_WEB_URL = 'https://kalshi.com/fee-schedule';
export const TAKER_RATE = 0.07;
export const MAKER_RATE = 0.0175;

/**
 * Verified non-standard series multipliers directly from the July 7, 2026 PDF
 * (and https://kalshi.com/fee-schedule page 1). Unlisted series use default
 * { makerM: 0, takerM: 1 } and are flagged `defaultSchedule: true`.
 */
export const NON_STANDARD_SERIES_FEES = {
  KXBTCY: { makerM: 0, takerM: 0, note: 'BTC price range EOY — no fees (PDF p.4)' },
  KXETHY: { makerM: 0, takerM: 0, note: 'ETH price EOY — no fees (PDF p.5)' },
  KXAAAGASM: { makerM: 1, takerM: 1, note: 'US gas price — maker & taker M=1 (PDF p.4)' },
  KXPGATOUR: { makerM: 1, takerM: 1, note: 'PGA Tour — maker & taker M=1 (PDF p.8)' },
  KXPGARYDER: { makerM: 1, takerM: 1, note: 'Ryder Cup — maker & taker M=1 (PDF p.8)' },
  KXPGASOLHEIM: { makerM: 1, takerM: 1, note: 'Solheim Cup — maker & taker M=1 (PDF p.8)' },
  KXBTCMAX125: { makerM: 1, takerM: 1, note: 'BTC hit 125k — maker & taker M=1 (web p.1)' },
  KXBTCMAX150: { makerM: 1, takerM: 1, note: 'BTC hit 150k — maker & taker M=1 (PDF p.4)' },
  KXCITRINI: { makerM: 0, takerM: 0, note: 'Citrini scenario — no fees (PDF p.4)' },
  KXDOED: { makerM: 0, takerM: 0, note: 'DOE eliminated — no fees (PDF p.4)' },
  KXELECTIRAN: { makerM: 0, takerM: 0, note: 'Iran election — no fees (PDF p.4)' },
  KXEMMYCACTO: { makerM: 1, takerM: 1, note: 'Emmy Comedy Actor — maker & taker M=1 (PDF p.4)' },
  KXEMMYCACTR: { makerM: 1, takerM: 1, note: 'Emmy Comedy Actress — maker & taker M=1 (PDF p.4)' },
  KXEMMYCSERIES: { makerM: 1, takerM: 1, note: 'Emmy Comedy Series — maker & taker M=1 (PDF p.4)' },
  KXEMMYDACTO: { makerM: 1, takerM: 1, note: 'Emmy Drama Actor — maker & taker M=1 (PDF p.5)' },
  KXEMMYDACTR: { makerM: 1, takerM: 1, note: 'Emmy Drama Actress — maker & taker M=1 (PDF p.5)' },
  KXEMMYDSERIES: { makerM: 1, takerM: 1, note: 'Emmy Drama Series — maker & taker M=1 (PDF p.5)' },
  KXBALLONDOR: { makerM: 1, takerM: 1, note: 'Ballon d\'Or — maker & taker M=1 (PDF p.4)' },
  KXGREENLAND: { makerM: 0, takerM: 0, note: 'Greenland purchase — no fees (PDF p.5)' },
  KXIRANDEMOCRACY: { makerM: 0, takerM: 0, note: 'Iran democracy 2026 — no fees (PDF p.5)' },
  KXPAHLAVIHEAD: { makerM: 0, takerM: 0, note: 'Pahlavi lead Iran — no fees (PDF p.8)' },
  KXSUPERBOWLHEADLINE: { makerM: 1, takerM: 1, note: 'Super Bowl LX headline — maker & taker M=1 (PDF p.8)' },
};

export function seriesFromTicker(ticker) {
  return String(ticker || '').split('-')[0].toUpperCase();
}

export function getSeriesFeeConfig(ticker) {
  const series = seriesFromTicker(ticker);
  if (Object.prototype.hasOwnProperty.call(NON_STANDARD_SERIES_FEES, series)) {
    return {
      series,
      ...NON_STANDARD_SERIES_FEES[series],
      defaultSchedule: false,
      source: FEE_SCHEDULE_PDF_URL,
    };
  }
  return {
    series,
    makerM: 0,
    takerM: 1,
    note: 'Default schedule (not listed in non-standard excerpt; taker M=1, maker M=0)',
    defaultSchedule: true,
    source: FEE_SCHEDULE_PDF_URL,
  };
}

/**
 * Round up to nearest cent ($0.01) or centicent ($0.0001).
 * Small epsilon avoids floating-point overshoots such as 1.7500000000000002 -> 1.76.
 */
export function roundUpFee(amount, rounding = 'cent') {
  if (!Number.isFinite(amount) || amount <= 0) return 0;
  const scale = rounding === 'centicent' ? 10000 : 100;
  return Math.ceil(amount * scale - 1e-12) / scale;
}

/**
 * Calculate Kalshi trading fee in USD for a single order fill.
 * @param {{price:number, contracts:number, role?:'taker'|'maker', ticker?:string, rounding?:'cent'|'centicent', multiplierOverride?:number|null}} opts
 */
export function calcKalshiFee({
  price,
  contracts,
  role = 'taker',
  ticker = '',
  rounding = 'cent',
  multiplierOverride = null,
}) {
  const p = Number(price);
  const c = Number(contracts);
  if (!(p > 0 && p < 1) || !(c > 0)) {
    return { fee: 0, rawFee: 0, multiplier: 0, rate: 0, series: seriesFromTicker(ticker), rounding, defaultSchedule: true };
  }
  const cfg = getSeriesFeeConfig(ticker);
  const rate = role === 'maker' ? MAKER_RATE : TAKER_RATE;
  const multiplier = multiplierOverride != null
    ? multiplierOverride
    : (role === 'maker' ? cfg.makerM : cfg.takerM);
  const rawFee = multiplier * rate * c * p * (1 - p);
  const fee = roundUpFee(rawFee, rounding);
  return {
    fee,
    rawFee: Math.round(rawFee * 1e6) / 1e6,
    multiplier,
    rate,
    series: cfg.series,
    rounding,
    defaultSchedule: cfg.defaultSchedule,
  };
}

/**
 * Exact curve points matching the PDF General Trading Fees Table (for charts & tests).
 */
export const PDF_GENERAL_TABLE_100 = [
  { price: 0.01, fee100: 0.07 },
  { price: 0.05, fee100: 0.34 },
  { price: 0.10, fee100: 0.63 },
  { price: 0.15, fee100: 0.90 },
  { price: 0.20, fee100: 1.12 },
  { price: 0.25, fee100: 1.32 },
  { price: 0.30, fee100: 1.47 },
  { price: 0.35, fee100: 1.60 },
  { price: 0.40, fee100: 1.68 },
  { price: 0.45, fee100: 1.74 },
  { price: 0.50, fee100: 1.75 },
  { price: 0.55, fee100: 1.74 },
  { price: 0.60, fee100: 1.68 },
  { price: 0.65, fee100: 1.60 },
  { price: 0.70, fee100: 1.47 },
  { price: 0.75, fee100: 1.32 },
  { price: 0.80, fee100: 1.12 },
  { price: 0.85, fee100: 0.90 },
  { price: 0.90, fee100: 0.63 },
  { price: 0.95, fee100: 0.34 },
  { price: 0.99, fee100: 0.07 },
];

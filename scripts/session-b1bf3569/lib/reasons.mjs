// Session b1bf3569 — categorised reason ledger: every decision gets a category, a stable code,
// the exact inputs used and one plain sentence. Codes are produced by lib/engine.mjs (rules)
// and lib/paper.mjs / lib/executor.mjs (risk, data, execution).
import { DEMO_BASE } from './core.mjs';

export const CATEGORIES = Object.freeze({
  ENTRY: 'A frozen rule fired and a position was opened',
  EXIT: 'A frozen rule or a time/stop condition closed a position',
  SKIP: 'A rule fired but the order was not taken (market closed, no depth, quantity, cap)',
  RISK: 'A risk limit blocked or stopped activity',
  FUNDING: 'Funding cash was booked on open positions',
  DATA: 'A data problem prevented a decision',
  EXEC: 'Authenticated DEMO order activity or the reason it is blocked',
});

const pct = (x, dp = 3) => (x === null || x === undefined ? 'n/a' : `${(x * 100).toFixed(dp)}%`);
const n = (x, dp = 2) => (x === null || x === undefined ? 'n/a' : Number(x).toFixed(dp));

const TEXT = {
  ENTRY_FUNDING_CARRY_SHORT: (i) => `Mean of the last ${i.prints_used} funding prints is ${pct(i.mean_funding)} per period (≥ ${pct(i.enter_abs_rate)}), so the rule takes the short side, which is assumed to receive funding.`,
  ENTRY_FUNDING_CARRY_LONG: (i) => `Mean of the last ${i.prints_used} funding prints is ${pct(i.mean_funding)} per period (≤ −${pct(i.enter_abs_rate)}), so the rule takes the long side, which is assumed to receive funding.`,
  EXIT_FUNDING_FADED: (i) => `Mean funding fell to ${pct(i.mean_funding)} per period (inside ±${pct(i.exit_abs_rate)}), so there is no carry left to hold for.`,
  ENTRY_XS_FUNDING_SHORT_HIGH: (i) => `Ranked ${i.rank} of ${i.markets_ranked} crypto perps by the latest funding print (${pct(i.funding_rate)}): one of the ${i.legs_each_side} highest, so it is shorted.`,
  ENTRY_XS_FUNDING_LONG_LOW: (i) => `Ranked ${i.rank} of ${i.markets_ranked} crypto perps by the latest funding print (${pct(i.funding_rate)}): one of the ${i.legs_each_side} lowest, so it is bought.`,
  EXIT_XS_FUNDING_RANK_CHANGED: (i) => `No longer among the ${i.legs_each_side} highest or lowest of ${i.markets_ranked} crypto perps by funding, so the leg is closed.`,
  ENTRY_MOMENTUM_LONG: (i) => `24-hour return is ${pct(i.return_lookback, 2)} (≥ +${pct(i.min_abs_return, 1)}), so the rule follows it long for the next 24 hours.`,
  ENTRY_MOMENTUM_SHORT: (i) => `24-hour return is ${pct(i.return_lookback, 2)} (≤ −${pct(i.min_abs_return, 1)}), so the rule follows it short for the next 24 hours.`,
  EXIT_MOMENTUM_BELOW_THRESHOLD: (i) => `24-hour return is now ${pct(i.return_lookback, 2)}, inside ±${pct(i.min_abs_return, 1)}, so the position is closed at the daily decision.`,
  EXIT_MOMENTUM_NO_SIGNAL_DATA: () => 'No usable quote at the daily decision time or 24 hours earlier, so the rule goes flat.',
  ENTRY_REVERSAL_LONG_AFTER_DROP: (i) => `Last hour fell ${pct(i.hourly_return, 2)}, ${n(Math.abs(i.z), 1)} trailing standard deviations (σ = ${pct(i.sigma, 2)}, ${i.obs} hours), beyond ${i.k_sigma}σ, so the rule buys for a partial rebound.`,
  ENTRY_REVERSAL_SHORT_AFTER_SPIKE: (i) => `Last hour rose ${pct(i.hourly_return, 2)}, ${n(Math.abs(i.z), 1)} trailing standard deviations (σ = ${pct(i.sigma, 2)}, ${i.obs} hours), beyond ${i.k_sigma}σ, so the rule sells for a partial pull-back.`,
  EXIT_TIME_STOP: (i) => `Held for the fixed ${i.hold_bars} hours; closed regardless of result.`,
  ENTRY_PAIR_SHORT_RICH_LEG: (i) => `Pair ${i.leg_a} / ${i.leg_b}: log ratio is ${n(i.z, 2)} standard deviations from its ${i.obs}-hour mean (threshold ${i.z_enter}); this is the rich leg, so it is shorted.`,
  ENTRY_PAIR_LONG_CHEAP_LEG: (i) => `Pair ${i.leg_a} / ${i.leg_b}: log ratio is ${n(i.z, 2)} standard deviations from its ${i.obs}-hour mean (threshold ${i.z_enter}); this is the cheap leg, so it is bought.`,
  EXIT_PAIR_REVERTED: (i) => `Pair ratio is back to ${n(i.z, 2)} standard deviations (inside ±${i.z_exit}); both legs are closed.`,
  EXIT_PAIR_STOP: (i) => `Pair ratio widened to ${n(i.z, 2)} standard deviations (stop at ±${i.z_stop}); both legs are closed at a loss limit.`,
  EXIT_PAIR_TIME_STOP: (i) => `Pair held for the maximum ${i.max_hold_bars} hours without reverting; both legs are closed.`,
  ENTRY_BASIS_SHORT_PREMIUM: (i) => `Quoted mid is ${pct(Math.abs(i.premium), 2)} above the reference index (threshold +${pct(i.enter_abs_premium, 2)}), so the rule shorts for convergence.`,
  ENTRY_BASIS_LONG_DISCOUNT: (i) => `Quoted mid is ${pct(Math.abs(i.premium), 2)} below the reference index (threshold −${pct(i.enter_abs_premium, 2)}), so the rule buys for convergence.`,
  EXIT_BASIS_CONVERGED: (i) => `Premium to the reference index is now ${pct(i.premium, 2)} (inside ±${pct(i.exit_abs_premium, 2)}); closed.`,
  EXIT_BASIS_TIME_STOP: (i) => `Held ${i.max_hold_hours} hours without converging; closed.`,
  SKIP_MARKET_CLOSED: (i) => `Market is outside its trading session${i.next_open_ts ? ` (next open ${new Date(i.next_open_ts * 1000).toISOString()})` : ''}; no order.`,
  SKIP_MARKET_HALTED: (i) => `Market is halted (${(i.halt_sources || []).join(', ') || 'no source given'}); no order.`,
  SKIP_NO_USABLE_QUOTE: (i) => `No usable two-sided quote (bid ${n(i.bid, 4)}, ask ${n(i.ask, 4)}, limit ${pct(i.max_spread, 1)} spread); no order.`,
  SKIP_INSUFFICIENT_DEPTH: (i) => `Public order book cannot fill ${n(i.qty)} contracts within ${pct(i.max_slip, 1)} of the touch (fillable ${n(i.fillable)}); no order.`,
  SKIP_QTY_BELOW_MINIMUM: (i) => `${n(i.notional, 0)} USD at ${n(i.price, 4)} is below the market's minimum quantity; no order.`,
  SKIP_MAX_OPEN_POSITIONS: (i) => `Sleeve already holds ${i.open} positions (limit ${i.limit}); ${i.skipped ? `${i.skipped} further signal(s) were not taken` : 'no new entry'}.`,
  SKIP_PAIR_LEG_NOT_FILLABLE: () => 'The other leg of the pair could not be filled, so neither leg is opened.',
  SKIP_POSITION_STILL_OPEN: () => 'The previous position in this market is still being closed; no new entry.',
  EXIT_DEFERRED: (i) => `Exit could not fill this cycle (${i.why}); it is retried every cycle.`,
  RISK_DAILY_LOSS_STOP: (i) => `Sleeve is down ${n(i.day_pnl)} USD today (limit −${n(i.limit)}); no new entries until the next UTC day. Exits continue.`,
  FUNDING_APPLIED: (i) => `${i.prints} funding print(s) booked on ${i.positions} open position(s): ${n(i.cash, 4)} USD net (sign convention assumed, see limitations).`,
  DATA_NO_NEW_BAR: (i) => `No completed hourly bar for ${i.missing} of ${i.markets} markets at the decision time; those markets had no signal this hour.`,
  DATA_HOURS_MISSED: (i) => `The bot did not run for ${i.hours} completed hour(s) before this cycle (last decision ${i.last_decided}); hourly signals in that gap were not evaluated. GitHub delivers scheduled runs irregularly.`,
  DATA_CYCLE_ERROR: (i) => `Cycle step failed: ${i.message}. No decision was taken from incomplete data.`,
  EXEC_BLOCKED_NO_CREDENTIALS: () => 'No DEMO API key is configured in GitHub Actions secrets, so no authenticated order can be sent. Paper simulation continues.',
  EXEC_BLOCKED_NOT_ROTATED: () => 'DEMO credentials exist but the owner has not confirmed that the key was rotated (KALSHI_DEMO_KEY_ROTATED=1). Nothing is signed.',
  EXEC_BLOCKED_SWITCH_OFF: () => 'Authenticated reads work but order placement is switched off (KALSHI_DEMO_EXECUTION is not 1 or control.json demo_execution is false).',
  EXEC_BLOCKED_MARGIN_NOT_ENABLED: () => 'The DEMO account does not have margin (perps) trading enabled; no order was sent.',
  EXEC_ORDER_SENT: (i) => `DEMO order accepted: ${i.side} ${i.count} @ ${i.price} IOC, filled ${i.fill_count}.`,
  EXEC_ORDER_REJECTED: (i) => `DEMO order rejected by the exchange: HTTP ${i.status} ${i.code || ''}.`,
  EXEC_LIMIT_REACHED: (i) => `Executor limit reached (${i.limit}); order not sent.`,
};

export function reasonText(code, inputs = {}) {
  const f = TEXT[code];
  try { return f ? f(inputs || {}) : code; } catch { return code; }
}

export function categoryOf(code) {
  const p = String(code).split('_')[0];
  return CATEGORIES[p] ? p : 'DATA';
}

/** Official public URLs a reader can open to check the inputs of a decision. */
export function evidenceFor(ticker, code) {
  const t = encodeURIComponent(ticker);
  const out = [`${DEMO_BASE}/margin/markets/${t}`];
  if (/FUNDING/.test(code)) out.push(`${DEMO_BASE}/margin/funding_rates/historical?ticker=${t}`);
  if (/MOMENTUM|REVERSAL|PAIR|TIME_STOP/.test(code)) { const now = Math.floor(Date.now() / 1000); out.push(`${DEMO_BASE}/margin/markets/${t}/candlesticks?start_ts=${now - 5 * 86400}&end_ts=${now}&period_interval=60`); }
  if (/BASIS/.test(code)) out.push(`${DEMO_BASE}/margin/funding_rates/estimate?ticker=${t}`);
  out.push(`${DEMO_BASE}/margin/markets/${t}/orderbook`);
  return out;
}

export const REASON_CODES = Object.freeze(Object.keys(TEXT));

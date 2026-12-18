# Pre-registration — Session 3fbef4a3 strategy hypothesis (frozen before first run)

**Status:** criteria below were written to disk BEFORE the first lab run that
uses settlement outcomes (`result`). Sample-availability checks (quote validity,
window counts) were performed first and did not read the `result` field. This
file is not edited after the first outcome run; any change must be appended as a
dated amendment and the original verdict kept.

**Date frozen:** 2026-12-18 (UTC)
**Session:** `3fbef4a3` · branch `arena/3fbef4a3-zencoryx1`
**Environment:** Kalshi **DEMO** (mock funds). Official:
<https://docs.kalshi.com/getting_started/demo_env>. Nothing here is financial
advice.

---

## Meta-hypothesis

Prediction-market favorites near settlement are **underpriced relative to their
true win probability** (the favorite-longshot bias: longshots are overbet,
favorites underbet — Snowberg & Wolfers, *JPE* 2010,
<https://papers.ssrn.com/sol3/papers.cfm?abstract_id=1611497>). If the bias
exists on Kalshi demo markets, buying the **favorite side** at its ask in the
final day before settlement should clear the documented spread and taker fees,
while buying the complementary **longshot side** under identical timing should
lose money. The contrast is part of the test: a "profit" on *both* sides would
indicate a quote/staleness artifact rather than an edge.

## H4-FL — Favorite-side carry into settlement (primary)

- **Data:** `docs/strategy-lab/data/history-dataset.json` (collected by the
  public demo collector `scripts/strategy-lab/collect-history.mjs`; official
  candlesticks with `yes_bid`/`yes_ask` closes; every market carries its
  official `api_url`, `candle_url`, `kalshi_url`). Read-only input. Markets
  without a recorded `result` and `settlement_ts` are excluded as data gaps
  (counted, never inferred).
- **Quote convention:** bar `bid`/`ask` are the YES-side bid/ask at bar close
  (<https://docs.kalshi.com/api-reference/market/get-market-candlesticks>).
  `mid = (bid + ask) / 2`. A bar is *valid* iff `bid > 0 && ask < 1 && ask > bid`.
  NO-side ask = `1 − bid`, NO-side mid = `1 − mid`.
- **Window:** the LAST valid bar with `settlement_ts − 24h ≤ t ≤ settlement_ts − 30min`.
- **Side:** favorite = YES if `mid ≥ 0.5` else NO.
- **Qualifiers (primary):** favorite-side mid ≥ **0.85** AND spread
  (`ask − bid` on the YES book) ≤ **0.06**.
- **Entry:** buy the favorite side at its ask, rounded to the nearest cent.
  Notional ≈ **$10** per trade: `qty = max(1, floor(10 / entry))`. Max **10**
  concurrent open positions (later entries skipped while at the cap; skips counted).
- **Exit:** hold to settlement — payout $1 per contract if the side matches the
  recorded `result`, else $0. No stop, no time exit (this is a carry test).
- **Costs:** official taker fee on entry, `ceil(0.07 · C · P · (1−P))` to the
  next cent, series multipliers per the July 7 2026 schedule
  (<https://kalshi.com/docs/kalshi-fee-schedule.pdf>, rounding
  <https://docs.kalshi.com/getting_started/fee_rounding>); settlement fee $0.
  Fee implementation: `scripts/session-3fbef4a3/fees.mjs`.
- **Category logged per trade:** `favorite-carry` (strategy `H4-FL`), with the
  full reason (window, favorite side, favorite mid, spread, time-to-settlement,
  entry, qty, fee) stored on the trade row.

## H4-FLb — Longshot contrast (pre-registered control)

For every qualifying market, the complementary trade (buy the longshot side at
its ask, same window/qty/fee rules, category `longshot-contrast`) is computed
and reported. **Directional prior:** negative (longshots overpriced per the
bias literature, same citation above). The contrast does not get its own
support verdict; it is evidence for/against the mechanism. If the longshot
contrast is ALSO positive, the primary result is flagged as a probable
quote/staleness artifact regardless of the primary verdict.

## Pre-declared fallback activation (anti-gardening)

- If the primary variant yields **< 10** closed trades, activate **Fallback A**
  (window: final **72h**, same thresholds), then if still < 10, **Fallback B**
  (final 24h, favorite mid ≥ **0.75**, spread ≤ **0.08**), then **A+B** (final
  72h, mid ≥ 0.75, spread ≤ 0.08).
- All variants are computed and reported; the **verdict** attaches only to the
  first variant in order {primary, A, B, A+B} with ≥ 10 closed trades. If none
  reaches 10, the verdict is `NOT TESTABLE` (data gap, not a profit verdict).
- No thresholds other than the four variants above may be tried.

## Falsification battery (each scored independently; frozen thresholds)

A variant is **PROVISIONALLY SUPPORTED** only if ALL hold; otherwise
**NOT ROBUST** (positive but fragile) or **NOT SUPPORTED** (negative EV after
costs):

1. **Permutation test:** p < 0.05. Null: for each qualifying market a coin flip
   chooses between the favorite trade and the longshot trade (both precomputed);
   statistic = total realized PnL; 200 draws, seeded (mulberry32, seed 43);
   p = (1 + #{null ≥ actual}) / (1 + draws). Reference:
   <https://docs.scipy.org/doc/scipy/reference/generated/scipy.stats.permutation_test.html>.
2. **Bootstrap:** 95% percentile CI of mean per-trade realized PnL excludes 0
   on the favorable side (2,000 seeded resamples, seed 42).
3. **Walk-forward stability:** strictly positive PnL in **≥ 2 of 4** contiguous
   entry-time folds (equal time spans; a fold with no trades counts as 0, i.e.
   not positive).
4. **Cost stress:** total PnL stays positive with every entry repriced **+$0.02**
   (capped at 0.99), same qty, fees recomputed at the new price.
5. **Fee stress:** total PnL stays positive with taker fees **×1.5**.
6. **Selection-bias reporting:** Deflated-Sharpe-style context (trials = the 4
   pre-declared variants) is *reported*, not required — sample is far below the
   T the method needs; that gap is itself a recorded limitation
   (<https://papers.ssrn.com/sol3/papers.cfm?abstract_id=2460551>).

**Verdict labels:** `PROVISIONALLY SUPPORTED` (all 5 hard criteria + positive
net PnL after fees), `NOT ROBUST` (net PnL > 0 but ≥1 criterion fails),
`NOT SUPPORTED` (net PnL ≤ 0 after fees), `NOT TESTABLE` (<10 closed trades in
all four variants).

## Pre-declared auxiliary analyses (descriptive, no verdict)

- **Calibration table:** by favorite-mid bucket [0.85, 0.90), [0.90, 0.95),
  [0.95, 1.00]: n, observed favorite win rate, mean entry ask. Source: same
  dataset rows as the trades.
- **Topic breakdown** of trades and PnL (culture, gas, elections, crypto).
- **Both-sides-sum check:** mean(favorite ask + longshot ask) − 1 = effective
  spread cost paid across the pair.

## Known threats to validity (pre-declared)

- Demo environment volumes include test artifacts; sample is 379 resolved
  markets collected on demo (see dataset `stats`), not years of production data.
- Candlestick `yes_bid`/`yes_ask` closes are hourly snapshots — the actual
  fill could have been available at a better/worse price intra-hour (no
  second-level tape; F-06 in `REVIEW_LOG.md`).
- Entry is modeled at the ask (taker); no queue/partial-fill modeling.
- Multiple pre-declared variants (4) — DSR context row reports this.
- Carry-to-resolution means a single loss can be ≈ −$9 on a $10 notional trade;
  PnL is heavy-tailed at small n.

## What "profitable" means here

Positive realized PnL after documented taker fees on the recorded demo data
**and** passing all five hard criteria above, labeled provisional until
confirmed by the forward paper loop (`.github/workflows/session-3fbef4a3.yml`)
on out-of-sample demo markets.

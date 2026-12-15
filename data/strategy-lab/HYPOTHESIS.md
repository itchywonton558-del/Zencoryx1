# Strategy Hypothesis — pre-registered test plan (Zencoryx1 Strategy Lab)

**Status:** criteria below are fixed in advance of the first lab run. The runner
(`scripts/strategy/run-lab.mjs`) scores each hypothesis against exactly these
criteria and reports PASS/FAIL per criterion — it cannot change them at run time.

**Data:** recorded Kalshi **DEMO** observations collected by the
`Kalshi demo live collector` workflow (public REST snapshots + official hourly
candlesticks), stored in [`data/live/engine-state.json`](../live/engine-state.json)
and [`data/live/markets.json`](../live/markets.json). Market numbers are never
inferred; missing fields are treated as missing.

**Environment:** Kalshi demo exchange (mock funds). Official:
<https://docs.kalshi.com/getting_started/demo_env>. Nothing here is financial
advice.

---

## Meta-hypothesis

High-liquidity event contracts (gas, elections, culture, crypto, golf) are moved
by impatient order flow crossing wide spreads. A systematic that either **fades**
these dislocations (providing liquidity) or **follows** them (riding momentum),
with strict execution filters and small fixed sizing, can earn positive expected
value after Kalshi taker fees. Which of the two — reversion or momentum — is
empirical; both are tested head-to-head and the data decides.

## H1 — Swing mean reversion ("fade the move")

- **Trigger:** a >= $0.10 move in the recorded last price between consecutive
  observations (same integer-tick comparison as the live alert engine).
- **Entry:** buy the side that just got **cheaper** at its ask (NO after an
  upswing, YES after a downswing) — only when the quoted spread is <= $0.06.
- **Exit:** +$0.08 target, −$0.05 stop, 15-minute time stop, or resolution
  (payout $1/$0) when the result was publicly recorded.
- **Sizing:** $10 notional per trade, max 20 concurrent positions.

## H2 — Swing momentum ("follow the move")

- **Trigger:** same as H1.
- **Entry:** buy the side that just **moved** at its ask (YES after an upswing,
  NO after a downswing).
- **Exit:** +$0.12 target, −$0.06 stop, 30-minute time stop, or resolution.
- **Sizing:** same as H1.

## H3 — Execution-quality filtered moves (high-ROI heuristic)

- H2 entries restricted to the documented `execution-quality-v1` candidate rule
  (spread <= $0.08, >= 50 contracts 24h volume, <= 72h to close, >= 100% gross
  winning payoff). Exit +$0.15 / −$0.08 / 240 minutes / resolution.
- **Falsification extra:** per-trade expectancy must exceed H2 after costs,
  otherwise "the filter adds no value" is recorded as the finding.

## Falsification criteria (each scored independently)

A hypothesis is **PROVISIONALLY SUPPORTED** only if ALL of the following hold;
otherwise it is recorded as NOT ROBUST (positive but fragile) or NOT SUPPORTED:

1. **Permutation test:** p < 0.05 against the null that entry-side directions are
   coin flips (seeded, 200+ draws).
   Reference: <https://docs.scipy.org/doc/scipy/reference/generated/scipy.stats.permutation_test.html>
2. **Bootstrap:** the 95% percentile CI of mean per-trade realized P&L excludes
   zero on the favorable side (2,000 seeded resamples).
3. **Walk-forward stability:** positive realized P&L in >= 2 of 4 contiguous
   time folds (positions reset at fold boundaries — a conservative choice).
4. **Cost stress:** P&L stays positive with every quote worsened by $0.02 on
   both sides (adverse fills).
5. **Fee stress:** P&L stays positive with taker fees multiplied by 1.5x
   (series-specific fee terms can exceed the general schedule).
6. **Selection-bias check:** the Deflated Sharpe Ratio (Bailey & López de Prado
   2014, <https://papers.ssrn.com/sol3/papers.cfm?abstract_id=2460551>) against
   the trials actually run (the parameter grid) is reported alongside; it is
   *reported*, not required, because the sample is far below the T the method
   needs for a hard verdict — that gap is itself a recorded limitation.

## Known threats to validity (pre-declared)

- **Sample length:** days of demo data, not years. Any "profitable" verdict is
  provisional until the forward-testing loop (`.github/workflows/kalshi-demo-trading.yml`)
  accumulates real out-of-sample demo fills.
- **Demo-environment artifacts:** demo volumes include test markets and
  unrealistic open interest (see D-R7 in `REVIEW_LOG.md`).
- **Observation sparsity:** observations are ~15-minute REST snapshots merged
  with official hourly candle closes; intra-hour path is unknown (F-06: no
  verified second-level endpoint).
- **Survivorship:** only markets the collector watches have rich history.
- **Multiple testing:** the grid tries many variants; the DSR row and the
  in-hindsight-vs-WFO comparison quantify this.

## What "profitable" means here

Positive realized P&L after the documented taker-fee formula
(<https://docs.kalshi.com/getting_started/fee_rounding>) on the recorded data **and**
passing the six criteria above, with all claims labeled provisional until
forward demo-account fills confirm them.

# H4 pre-registration — Liquidity-guarded swing fade (session 98f46c26)

**Registered:** 2026-12-15T18:40Z (UTC) — **before** the first run of
`scripts/session-98f46c26/retest.mjs`. This file is committed first so the
commit timestamp evidences that the criteria below were fixed before any result
was observed. Nothing in this file may be edited after the first run; any
post-hoc change must be recorded as a separate, clearly labelled addendum.

**Environment:** Kalshi **DEMO** exchange (mock funds). Official docs:
<https://docs.kalshi.com/getting_started/demo_env>. Not financial advice.

## Hypothesis (H4)

Applying the documented **execution-quality liquidity guard** (recorded 24h
volume ≥ 50 contracts) to the pre-registered H1 swing-fade rule produces a
system with higher per-trade expectancy and/or stronger robustness than the
unfiltered H1 rule on the same recorded dataset.

**Rationale (from the lab meta-hypothesis):** dislocations in high-liquidity
event contracts are moved by impatient order flow crossing wide spreads; a fade
should only be taken where recorded liquidity shows other participants are
actually active, so the displayed quote is more likely to be real size.

## Rule (fixed now)

Identical to pre-registered H1 (`data/strategy-lab/HYPOTHESIS.md`) with exactly
one market-level restriction:

- **Trigger:** a ≥ $0.10 move in recorded last price between consecutive
  observations (same integer-tick comparison as the live alert engine).
- **Entry:** buy the side that just got cheaper at its ask (NO after an upswing,
  YES after a downswing), only when the quoted spread ≤ $0.06.
- **Exit:** +$0.08 target, −$0.05 stop, 15-minute time stop, or resolution
  (payout $1/$0) when publicly recorded.
- **Sizing:** $10 notional per trade, max 20 concurrent positions.
- **Guard (the only difference from H1):** the market's snapshot must carry a
  recorded `volume24h ≥ 50` contracts. **Missing volume is excluded** (the
  filter is never looser than the recorded data allows).

## Falsification criteria (fixed now — same battery as H1–H3)

H4 is **PROVISIONALLY SUPPORTED** only if ALL hold on the recorded dataset:

1. **Permutation test:** p < 0.05 (coin-flip entry sides, ≥ 200 seeded draws).
2. **Bootstrap:** 95% percentile CI of mean per-trade realized P&L excludes 0
   on the favorable side (2,000 seeded resamples).
3. **Walk-forward:** positive realized P&L in ≥ 2 of 4 contiguous time folds
   (positions reset at fold boundaries).
4. **Cost stress:** P&L stays positive with every quote worsened by $0.02.
5. **Fee stress:** P&L stays positive with taker fees × 1.5.
6. **Deflated Sharpe Ratio** (Bailey & López de Prado 2014,
   <https://papers.ssrn.com/sol3/papers.cfm?abstract_id=2460551>) reported
   alongside (reported, not required — sample is small).

**Guard-value claim (additional, independent):** the statement "the liquidity
guard adds value" requires H4's mean P&L per closed trade to exceed H1's on the
same dataset. If it does not, the recorded finding is **"the guard adds no
value"** regardless of H4's absolute verdict.

**Honest outcomes are allowed:** 0 qualifying trades ⇒ `NOT TESTABLE (data
gap)`, not a profit verdict.

## Dataset

`data/live/engine-state.json` + `data/live/markets.json` as recorded by the
`Kalshi demo live collector` workflow at run time (public REST snapshots +
official hourly candlesticks; sources:
<https://docs.kalshi.com/api-reference/market/get-markets>,
<https://docs.kalshi.com/api-reference/market/get-market-candlesticks>).
Fees per <https://docs.kalshi.com/getting_started/fee_rounding>.

## Known threats (pre-declared, inherited from the lab)

Days of DEMO data (not years); demo volumes include test artifacts (D-R7);
~15-minute observation sparsity (F-06); survivorship of watched markets;
multiple testing across H1–H4 (DSR row quantifies). Any positive verdict is
provisional until forward demo-account fills confirm it.

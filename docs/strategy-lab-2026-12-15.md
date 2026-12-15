# Strategy lab: a falsifiable, demo-only hypothesis

**Snapshot evaluated:** 2026-12-15 05:50:08 UTC, committed public-data artifact `data/live/` (unauthenticated demo market data). This is an engineering research note, not a recommendation or evidence of a durable edge.

## Executive summary

The repository currently simulates four strategies: swing reversion, model-high-ROI, momentum, and favorite-hold-to-resolution. The latest stored portfolio artifact reports **6 closed trades total: 1 win and 5 losses**; the sample is far too small for an inference. Within that snapshot, reversion reports 2 closed trades (1 win, +$2.50 realized), model-high-ROI 2 (0 wins, −$3.60), momentum 2 (0 wins, −$9.80), and resolution-hold 0 closed trades. These are simulator artifacts, not authenticated Kalshi-account results. The recorded portfolio is not the demo account balance.

**Current decision:** no strategy has demonstrated profitability. Keep all results labeled simulated; do not promote the heuristic score to an expected-return estimate. Continue paper observation and require out-of-sample evidence before considering even demo order automation.

## Hypothesis to test

**H1 — post-jump reversion:** after a market's executable YES price moves by at least $0.10 over a defined observation interval, a passive/marketable position in the side that has become cheaper may have positive net P&L through resolution, *conditional on sufficient displayed depth and after fees, spread, and slippage*.

This is a testable hypothesis, not a claim. The proposed mechanism is temporary overreaction; the competing explanation is that large changes incorporate new information and continue, making reversion lose. Gas, elections, culture, crypto, and golf must be evaluated separately, not pooled to conceal topic-specific failure.

## Pre-registered test design

1. **Freeze the rule before evaluation.** Log each qualifying event with timestamp, ticker, YES/NO bid and ask, last trade, size at each price, the price basis and interval used to calculate the swing, topic, market status, and source snapshot. Do not mix last-trade changes with bid/ask changes.
2. **Use executable entry prices.** Buy at the contemporaneous ask (or use a simulated limit order with explicit queue/fill assumptions). Never backfill an entry from a later candle or the last-traded price. Track both the quoted and filled price.
3. **Prevent look-ahead and duplicate exposure.** One entry per market per strategy; only use information available at decision time. Exit at official resolution for the primary analysis; separately report marked-to-market outcomes and any alternative exit rule.
4. **Use chronological partitions.** Tune only on an earlier training period, choose thresholds on a later validation period, and report once on a final untouched test period. Keep market/event families together in one partition to reduce leakage from near-duplicate contracts. A walk-forward analysis is secondary.
5. **Compare controls.** Evaluate (a) reversion, (b) momentum/follow-through, (c) no-trade baseline, and (d) matched non-triggered markets. Match or stratify by topic, spread, liquidity/depth, time to resolution, and price band. Report results both pooled and per topic.
6. **Net out costs and execution uncertainty.** Include official fee schedule, spread paid, conservative slippage, partial/no-fill treatment, and a stress case with worse fills. Record the exact fee-rule version and source used. If fee or fill details are unavailable, leave net P&L blank and label gross results clearly.
7. **Measure more than win rate.** Report number of independent events, net P&L per contract and per dollar risked, ROI on cost, Brier score/calibration only for an explicitly defined probability forecast, maximum drawdown, exposure, fill rate, and confidence intervals. Cluster uncertainty by event/market family; account for multiple strategy/topic comparisons.
8. **Minimum bar to proceed.** Set sample-size and minimum-effect thresholds before viewing holdout outcomes. Require positive net expectancy on the untouched test set, a confidence interval that does not include a materially negative result, acceptable drawdown, and no single event dominating profits. If it fails, stop or redesign and restart with a new untouched period.

## Critique of the current evidence

- The current result has six closed trades, concentrated in crypto and insufficient to estimate a stable edge; a single outcome could reverse the rankings.
- The snapshot's high-ROI selector is a heuristic. Its displayed edge/ROI thresholds are not calibrated probabilities or statistically validated expected returns.
- Paper fills at an observed quote can overstate tradability when depth is small, quotes move, or the order would not fill. Strategy comparisons need identical execution assumptions.
- Markets within one event family and rapid crypto contracts are correlated; counting each as independent exaggerates effective sample size.
- Resolution-hold currently has no closed trades in this snapshot, so its profitability is unknown. Mark-to-market valuation is not realized performance.
- Search/news links attached to alerts are candidate context only; temporal proximity does not establish that a headline caused a price move.
- The collector is public-data only. The snapshot records `authUsed: false`; no authenticated account balance or order/fill history is evidenced here. Do not describe simulator P&L as Kalshi demo-account performance.

## Safety and account boundary

The demo private key was pasted into the conversation. Treat it as compromised: revoke/rotate it through Kalshi before any authenticated test. It is intentionally not repeated or stored here. A replacement must be configured as a server-side secret; never expose it to browser code, commits, logs, or static Pages. The trading workflows must remain demo-host-only and have explicit order-cost, quantity, and exposure limits. This report does not enable live orders.

## Source and verification register

| Claim or requirement | Source | Status |
|---|---|---|
| Snapshot date, strategy results, closed-trade counts, auth flag | [`data/live/meta.json`](../data/live/meta.json), [`data/live/portfolio.json`](../data/live/portfolio.json), [`data/live/strategies.json`](../data/live/strategies.json) | Locally verified against committed artifacts; artifact values can change on later collector runs. |
| Kalshi demo vs production API environment | [Kalshi API environments](https://docs.kalshi.com/getting_started/api_environments) | Official documentation; consult before deployment. |
| Official fee schedule | [Kalshi fee schedule](https://kalshi.com/fee-schedule) | Verify applicable contract/product fee rules at test time; this note does not assert a fee amount. |
| Official market API documentation | [Kalshi API documentation](https://docs.kalshi.com/) | Reference for endpoint and market data semantics. |

## Items flagged for manual review

1. Rotate the conversation-exposed demo key, then verify revocation and new server-side secret provisioning before authenticated account tracking.
2. Establish a persisted, timestamped paper-trade ledger with quote/depth, modeled fills, fees, strategy version, and resolution source; current aggregates alone do not permit full independent replay.
3. Confirm collector schedule actually runs as expected; the strategy cannot be evaluated robustly from a single snapshot or sporadic collection.
4. Do not claim any profitable strategy until pre-registered out-of-sample criteria above are met.

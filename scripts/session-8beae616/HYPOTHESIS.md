# HYPOTHESIS — session 8beae616

**Status: FROZEN on 2026-12-18 before any session-8beae616 lab or paper-runner code was written or executed.**

This is a pre-registered robustness challenge to the repository's existing swing-fade hypothesis, not a claim of discovered alpha. The rules below may not be changed after seeing session-8beae616 outcomes. Any later change requires a new hypothesis ID and a new frozen file.

## Economic hypothesis

**H-8B-1 (primary):** some large demo-market price moves are temporary order imbalance rather than new fundamental information. If so, buying the side that became cheaper (fade) at a subsequently observed, executable implied ask and holding to the recorded settlement can have positive net expectancy after costs.

**H-8B-2 (matched control):** if the move instead reflects fundamental information, following the move (momentum) should outperform fading it. The control uses the same signals, timestamps, events, depth rules, and settlements as H-8B-1; only the purchased side changes.

The null for both is net expectancy <= 0 after modeled costs. Demo contracts are event contracts, not direct shares, perpetual swaps, futures contracts, or commodities. Demo prices and behavior may not reflect production markets.

Official context fetched 2026-12-18:

- Demo environment and mock funds: <https://docs.kalshi.com/getting_started/demo_env>
- Demo REST/WebSocket environments: <https://docs.kalshi.com/getting_started/api_environments>
- Market fields, pagination, and cache lag: <https://docs.kalshi.com/api-reference/market/get-markets>
- Bids-only books and reciprocal asks: <https://docs.kalshi.com/getting_started/orderbook_responses>
- General fee formula and examples: <https://kalshi.com/docs/kalshi-fee-schedule.pdf>
- Fee/balance rounding mechanics: <https://docs.kalshi.com/getting_started/fee_rounding>

## Prior art inspected before freezing

The existing `data/session-eed557b7/results.json` (generated 2026-12-18T02:29:16.083Z) reports H-EED-1 `LOW_N` (30 trades, +$8.9508 under its fee model) and H-EED-2 `REJECTED` (35 trades, -$1.6093). Its own critique says the H-EED-1 model/fade “agreement” filter is vacuous because `modelScore()` defines the model side as the fade side. The same report cautions that fills, queue position, and latency are not modeled. `reports/efbd.html` additionally shows event-cluster sensitivity. Earlier labs recorded in `COORDINATION.md` did not establish robust profitability.

Those outcomes motivate this challenge; they are not reused as session-8beae616 evidence. This session recomputes from the raw committed alert/resolution snapshots under the rules below.

## Frozen universe and causal selection

Inputs at each run:

1. `data/live/alerts.json` — collector-derived alerts with signal time and an attached orderbook observation.
2. `data/live/resolutions.json` — collector-recorded results and the time the collector first observed each result.
3. SHA-256 and byte count of both inputs, recorded in the output. No missing field is inferred.

Selection is performed **without using the eventual result**:

1. Require `abs(delta) >= 0.10` (inclusive), `direction` of `up` or `down`, and non-empty `ticker` and `event_ticker`.
2. Sort alerts by signal timestamp, ticker, then alert ID. For each ticker, inspect alerts in that order and select the first **matched-cohort executable** alert. An alert is matched-cohort executable only when **both** YES and NO purchases pass every quote rule below. This keeps fade and momentum on identical signals and events.
3. The attached book must have `fetchedAt >= alert.ts` and `fetchedAt <= alert.ts + 300` seconds. No book from another alert or from the future is substituted. A missing/stale book makes that alert ineligible; a later alert for the same ticker may be considered.
4. Kalshi books contain bids. For a YES purchase, entry = `1 - bestNoBid`, executable depth = count at `bestNoBid`, and spread = entry - `bestYesBid`. For a NO purchase, entry = `1 - bestYesBid`, executable depth = count at `bestYesBid`, and spread = entry - `bestNoBid`. These are the official reciprocal relationships, not midpoints.
5. For **each** side require a finite entry in `[0.01, 0.99]`, depth >= 1 contract, and spread in `[0, 0.06]` inclusive. Crossed/negative spreads, missing best bids, and missing depth are ineligible. One contract is the simulated size; available depth above one is reported but no queue or partial-fill model is claimed.
6. Sort the selected per-ticker alerts by book timestamp, ticker, then alert ID and keep only the first alert per `event_ticker`. Sibling contracts in one event therefore cannot multiply the sample. Selection occurs before joining outcomes.
7. Join resolutions only after selection. A trade is scored only when `result` is exactly `yes` or `no` **and** numeric `resolvedAt > entrybook fetchedAt`. If the result was already collector-observed at entry, mark `resolution_precedes_entry` and do not score it. Missing results remain `pending`; missing/`resolvedAt` values remain `unverified`, never inferred from `settlementTs`.

Entry time is the attached book's `fetchedAt`, not the earlier alert timestamp. Payout is 1 for a correct YES/NO side and 0 otherwise; there is no settlement fee in the general schedule. Open/pending trades contribute no realized P&L and no fabricated mark-to-market value.

## Frozen cost model — two scenarios, both required

The official sources do not provide this session with a complete per-series multiplier map or authenticated fill-level fees. Accordingly, **actual fee multiplier and actual account fee fields remain blank/unverified**. Both scenarios below are explicit simulations with contract count `C=1` and multiplier `M=1`; `M=1` is an assumption for comparability, not an asserted value for any ticker. Fee-free or non-1-multiplier series can make these estimates wrong and are flagged for review.

For entry price `P`, define `modelFee = M * 0.07 * C * P * (1-P)`.

### Scenario A — direct-member single-fill rounding, no rebate

Follow the official fee-rounding mechanics for one buy fill with signed revenue `-C*P`:

- `tradeFee = ceil_6dp(modelFee)`;
- `alignedChange = floor_0.0001(revenue - tradeFee)`;
- `roundingFee = (revenue - tradeFee) - alignedChange`;
- `netFeeA = tradeFee + roundingFee`.

No accumulated rebate is assumed. This is a single-fill scenario, not a reconstruction of account history.

### Scenario B — conservative cent-grid schedule-table scenario

`netFeeB = ceil_0.01(C*P + modelFee) - C*P`.

This scenario reproduces the general schedule's displayed examples (for example, one contract at $0.20 has a displayed $0.02 fee; 100 at $0.20 have $1.12). It is deliberately conservative where it differs from Scenario A. The relationship between the PDF's table/rounding wording and the separate direct-member rounding page is **flagged as an official-source ambiguity**, not resolved by inference.

Base P&L per settled trade is `payout - C*P - netFeeA` and `payout - C*P - netFeeB`, reported separately. Cost stress subtracts an additional $0.01 and $0.02 per contract from each scenario without recomputing the fee. A strategy must pass the gates under **both** scenarios; the more favorable scenario cannot rescue the other.

## Frozen robustness battery

All statistics use settled, event-deduplicated trades only. Seeds and replicate counts are fixed here.

1. **Sample:** at least 30 settled independent event clusters.
2. **Topic breadth:** at least three topics contribute >=3 settled trades each, and no topic contributes >60% of settled trades.
3. **Chronological holdout:** sort by entry time; first 70% is train and final 30% is test. Require >=10 test trades and positive test net in both fee scenarios. No random shuffle for this split.
4. **Event-cluster bootstrap:** 2,000 resamples, seed `8018`; resample whole event clusters with replacement. Require the 95% percentile interval for mean net/trade to be above zero in both fee scenarios. With the frozen one-trade-per-event selection, each cluster contains one trade; the implementation still groups by event rather than assuming independence from ticker count.
5. **Result-label permutation:** 2,000 seeded (`8019`) shuffles of YES/NO result labels across event clusters, preserving sides, entries, fees, and the result mix. One-sided p = `(1 + #{null mean >= actual mean}) / (2000 + 1)`. Require p < 0.05 in both fee scenarios.
6. **Leave-one-topic-out:** removing any one topic may not flip the sign of total net in either scenario.
7. **Leave-one-event-out:** removing any one event may not flip the sign of total net in either scenario.
8. **Cost stress:** total net remains positive after both +$0.01 and +$0.02 per-contract stresses in both scenarios.
9. **Matched control:** final-holdout fade net must exceed final-holdout momentum net in both scenarios. Momentum statistics are reported in full; a positive fade result that merely matches momentum is not promoted.
10. **Drawdown and coverage:** report maximum peak-to-trough drawdown of the chronological realized-P&L curve, signal-to-eligible coverage, pending/unverified counts, and exclusions by reason. These are diagnostics, not hidden gates.

### Verdict mapping (frozen)

- `NOT_TESTABLE`: no scored trades.
- `REJECTED`: either fee scenario has non-positive total or holdout net, any leave-one-out sign flip, or fade fails to beat matched momentum in the holdout.
- `INCONCLUSIVE`: sample is nonempty but bootstrap/permutation or cost-stress gates fail.
- `LOW_N`: statistical gates pass but sample, holdout, or topic-breadth gates fail.
- `HISTORICAL_GATES_PASS`: every historical gate passes under both fee scenarios. This still is **not** a profitability or deployment claim because many hypothesis families have already been tried.

## Prospective paper policy (frozen)

The scheduled runner consumes new collector snapshots, applies the identical matched-cohort and one-per-ticker/one-per-event selection, and records every opened paper trade's side, entry book time/price/depth/spread, fee scenarios, hypothesis, category, and human-readable reason with official market/book/resolution links. Excluded decisions are counted by reason; no trade is forced to create activity.

Only collector-observed results with `resolvedAt > entry time` settle paper trades. Paper and actual account records are separate. No order is placed by this hypothesis or its default workflow.

Forward evidence becomes `PAPER_ROBUST_NOT_LIVE` only after at least 50 **new prospective event clusters**, positive net in both fee scenarios, bootstrap lower bound above zero, permutation p < 0.05, and no unresolved-order/account reconciliation issue. Before that it is `FORWARD_INSUFFICIENT`; non-positive forward net is `FORWARD_REJECTED`. Even `PAPER_ROBUST_NOT_LIVE` would not verify production profitability or authorize live orders.

## Multiplicity and deployment boundary

This is at least the fifth recorded hypothesis family in the repository. Raw p-values do not include a discovery adjustment across all prior sessions; prospective confirmation is therefore mandatory. GitHub Actions schedules are best-effort automation, not a guarantee of continuous 24/7 execution. The exposed Demo key must be rotated/revoked before any authenticated use; this frozen test never uses it.

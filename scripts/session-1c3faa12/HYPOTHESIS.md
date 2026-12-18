# Frozen acceptance protocol — session 1c3faa12

**Frozen:** 2026-12-18T07:19:00Z, before the first scored run of this session's causal replay

**Status:** diagnostic historical replay plus a future paper-forward protocol; not live trading approval

## Reason for this test

The committed 379-market report reproduces exactly, but review found same-signal-bar base fills, a full future `bars` array passed to strategy callbacks, mixed candle intervals, incomplete leave-one-event-out analysis, and realized-exit rather than mark-to-market drawdown. This protocol tests whether the existing H2a rule survives a stricter executable-time interpretation. H2a was selected because it is the existing runner default and its legacy result was **FAIL / −$205.93**, not because a new positive result was sought.

## Frozen rule and null

- **Strategy:** `H2a-favorite-calibration-carry`, unchanged code and parameters from `scripts/strategy-lab/strategies.mjs`.
- **Alternative hypothesis:** buying the favored YES or NO side at an executable ask in the rule's frozen range earns positive net P&L after modeled costs.
- **Null:** mean independent-event net P&L is ≤ 0 after costs.
- **Size / cap:** 1 contract; first qualifying signal per market only; at most one filled position per `event_ticker` per scenario. An unfilled signal does not consume the event cap and is not replaced by a later signal in the same market.
- **Exit:** hold to recorded binary settlement for historical scoring only. Settlement fields are never exposed to signal evaluation. No early-exit rule is added.

## Frozen causal timeline

1. At candle `i`'s `end_period_ts`, evaluate only an immutable allowlisted market view and immutable bars `0…i`. No result, settlement value, settlement timestamp, future bar, or close-price fallback is available to the signal.
2. Record the signal and its reason before reading any later bar.
3. Base execution uses candle `i+2`'s **open** quote. Thus candle `i+1` is a full skipped candle and the execution open is at least one candle interval after the signal. An additional stress uses `i+3`.
4. YES uses `ask_o`; NO uses economic `1 − bid_o`. Both open quotes must be present, ordered, two-sided, within the frozen spread/price gates, and timestamped after the signal. Missing opens mean **unfilled**, never a fallback to that candle's close.
5. V2 evidence separately records economic outcome price and YES-book price. For NO, `side="ask"` and YES-book `price = 1 − economic NO price`.
6. Recorded settlement is used only after entry to score the historical simulation. A settlement timestamp not after execution makes the row invalid/unfilled.

## Interval and sample rules

- Minute (`period_interval=1`), hourly (`60`), and daily (`1440`) markets are separate cohorts. No pooled headline can hide a weak cohort.
- Fewer than 30 independent event clusters is `INSUFFICIENT_DATA`; 200 is the production-sample target, not a claim that 200 guarantees validity.
- The chronological 60/40 split is by first signal time per event. It is a **diagnostic split, not a pristine holdout**, because the strategy and legacy full-sample results were reviewed before this protocol was frozen.
- Topic count and positive-topic count are reported. Broad asset-class coverage is not inferred from Kalshi event topics.

## Frozen cost model and stresses

- Base uses the pinned repository `takerFee` calculation, one contract, `rounding="cent"`, and its series override map. Strategy and fee source hashes are pinned below.
- The official July 7, 2026 PDF was fetched and states the general taker formula, centicent prose, a printed cent-rounded table, and no settlement fee. The current official fee-rounding page was also fetched and describes six-decimal trade fees plus balance-precision rounding fees/rebates and an order-level accumulator.
- Consequently these outputs are **modeled costs, not an exact account-fee reconstruction**. Series-specific coverage and fill-level rounding/rebates require separate reconciliation. No exact live fee or account P&L claim is allowed.
- Frozen stresses: +$0.01 and +$0.02 adverse economic-price slippage; 1.5× and 2× modeled entry fee; one additional skipped candle. Stress fills remain simulations because candles do not prove depth or queue position.

## Robustness and verdict gates

For each interval cohort report: base net; diagnostic earlier/later split; deterministic 2,000-resample event bootstrap; deterministic 2,000-flip event sign test with BH adjustment across the three cohorts; **every** leave-one-event-out remainder; topic breadth; base and stressed net; and portfolio mark-to-market drawdown using liquidation-side candle marks plus immediate entry cost/fee.

- `FAIL`: at least 30 events and base net ≤ 0, later-split net ≤ 0, any leave-one-event-out remainder ≤ 0, or a frozen cost/delay stress ≤ 0.
- `INSUFFICIENT_DATA`: fewer than 30 events, unavailable statistical gates, or fewer than 30 independent **new forward** event clusters. A negative small-sample point estimate remains labeled as such rather than proof of the null.
- `DIAGNOSTIC_PASS`: all computable historical gates pass, but forward evidence is insufficient. This is not acceptance.
- `ACCEPTED_PAPER`: requires every historical gate, at least 30 new independent forward event clusters collected after this freeze without rule changes, positive forward net and lower event-bootstrap bound, and complete reason/source ledgers.
- `ACCEPTED_LIVE`: never emitted by this harness. It requires separate owner-approved rotated credentials, fail-closed account reconciliation, actual fills/fees/cash flows, and explicit live gates.

The site headline remains `NO_STRATEGY_PROVEN_PROFITABLE` unless `ACCEPTED_PAPER` is earned. Positive backtest P&L alone never passes.

## Forward collection contract

Only timestamped public snapshots collected after this freeze may enter the forward ledger. Each proposal records input hash/collection time, signal time, quote time, history length, economic and V2 prices, modeled fee, reason, and staleness decision. Stale or incomplete inputs produce no proposal. Paper proposals are not fills. No authenticated call or real order is part of this protocol.

## Pinned input and code hashes (SHA-256)

- `scripts/strategy-lab/strategies.mjs`: `8d43a63d214bfacee794ecbb290b45bf1c67cdfa9a9c94da6e1a6c90f51eac63`
- `scripts/strategy-lab/fees.mjs`: `28cedfec793c1f47b3b6f0c33b263218995dafdba9e803b3116a674671ae735f`
- `docs/strategy-lab/data/history-dataset.json`: `2f13c803ad6df742ea0f691605b223c3e4c1755af22eed0a2848701c44b325b0`
- `docs/strategy-lab/data/report.json`: `ec73c5458f1d1081fd8789b170ae4ffa924f01d451fb1378b80cab9bb90a07d6`

## Pre-run clarifications (still before the first scored run)

- The collector stores `bar.t = end_period_ts`; that timestamp is the signal time. For execution offset `k` (`2` base, `3` stress), execution time is `bars[i+k].t − period_interval × 60`, the open of that candle. Every intervening candle must exist and end no later than execution. Execution must be strictly after the signal, at least the required number of full intervals later, strictly before `close_ts`, and strictly before `settlement_ts`.
- Explicit finite `bid_o` and `ask_o` fields are both required. The legacy compact collector omits an open field when it equals the close, so this dataset cannot distinguish that case from a missing open. Such rows are conservatively unfilled (`open_quote_unavailable`); no close value is substituted. The report must quantify this availability loss.
- At execution the two-sided open spread must be ≤ 0.06 and the selected economic ask must remain within [$0.80, $0.96], including after adverse slippage. One-contract depth is an explicit simulation assumption, not something candles prove. Mock V2 payloads use `fill_or_kill`; YES buys map to `bid`, NO buys map to `ask` at the complementary YES price. Payloads are never sent.
- Historical gates are: ≥30 events for a computable verdict; base net > 0; later chronological-split net > 0; 95% event-bootstrap lower bound for mean event net > 0; BH-adjusted one-sided sign-flip q < 0.05 across the three cohorts; every leave-one-event-out remainder > 0; and net > 0 in every frozen stress. Earlier-split net, two-sided p, topic breadth and drawdown are reported but have no separately frozen threshold. `DIAGNOSTIC_PASS` requires every gate and ≥30 events but can remain below the 200-event production target.
- `ACCEPTED_PAPER` additionally requires ≥200 historical independent events and ≥30 new post-freeze forward independent events **in each interval cohort**, with positive forward net and a positive forward event-bootstrap lower bound in each cohort. If any required cohort is insufficient, the overall result is not accepted. `ACCEPTED_LIVE` remains impossible in this harness.
- Drawdown uses $10,000 starting cash, immediate entry cash cost/fee and the executable open liquidation bid, then liquidation-side candle-close marks while positions are open and recorded settlement cash flows. YES marks use YES bid; NO marks use `1 − YES ask`. A primary conservative series marks an unavailable liquidation bid as zero; an observed-only/last-valid sensitivity is also reported. Missing-mark counts and peak open positions are disclosed. No drawdown threshold was frozen, so drawdown is not a pass/fail gate.
- Forward signal evaluation must occur within `min(300 seconds, one candle interval)` after the signal bar ends and before the intended execution open. The first execution-orderbook observation must be at/after that open and no more than 120 seconds late, with actual one-contract depth; otherwise the opportunity is stale/unfilled. Late or revised history is flagged and blocks acceptance rather than being silently reordered. Paper proposals and public-quote simulations are not exchange fills.

Any change after the first scored run requires a dated erratum here and in `COORDINATION.md`; original outputs must be retained. Random seeds are fixed at 20261218 for bootstrap and 20261219 for sign flips, with cohort index added deterministically.

# Robustness Lab — pre-registered test plan (session `3bd8709b`)

**Status:** this file is committed **before** any result was computed (`scripts/robustness-lab/lab.mjs` had not
been run against the dataset at the time of the commit that added this file). The runner scores each
hypothesis against exactly these rules; it cannot change them at run time.

**Why a second lab:** the Strategy Lab (`scripts/strategy/run-lab.mjs`, `data/strategy-lab/HYPOTHESIS.md`)
replays *observation ticks* from `data/live/engine-state.json`. This lab uses a **different, independent
input**: official Kalshi DEMO candlesticks for settled markets, stored read-only at
`docs/strategy-lab/data/history-dataset.json` (378 settled markets, 9,433 bars; collected via
`GET /series/{series}/markets/{ticker}/candlesticks`, docs:
<https://docs.kalshi.com/api-reference/market/get-market-candlesticks>). Candlesticks are the exchange's
own OHLCV record, so this is an out-of-method re-test: if a "profitable" strategy were real it should not
depend on the tick-merge method.

**Environment:** Kalshi DEMO exchange (mock funds) — <https://docs.kalshi.com/getting_started/demo_env>.
Nothing here is financial advice.

**Data hygiene (pre-declared):**
- Only `result` ∈ {`yes`, `no`} markets are used (all 378 in the dataset are settled).
- A **valid bar** has `bid > 0`, `ask < 1`, `ask > bid` and `t <= close_ts` (the bar's `end_period_ts` is at
  or before the market's close time). A bar's `bid`/`ask` are the YES-side quote at the **end of the bar**
  (the exchange's `yes_bid.close_dollars` / `yes_ask.close_dollars`), so a quote stamped `t` is treated as
  observable at `t`; entries fill at the **ask** (a taker fill at the displayed offer) at that bar.
- NO side prices are derived from the YES leg only: `no_ask = 1 − yes_bid`, `no_bid = 1 − yes_ask`
  (single-book identity, <https://docs.kalshi.com/api-reference/orders/create-order-v2>).
- Missing fields are missing: a market with no valid bar in the required window produces no trade;
  no price is inferred or carried forward across a gap.
- **Fees:** taker fee per the official schedule calculator `scripts/strategy-lab/fees.mjs`
  (<https://kalshi.com/docs/kalshi-fee-schedule.pdf>, effective 2026-07-07; conservative cent rounding;
  series overrides for zero-fee/maker-fee series applied by series ticker). Settlement fee $0.00 per the
  same schedule. Every entry is charged a taker fee at its fill price; every discretionary exit is
  charged a taker fee at its exit price. Position size: 10 contracts per trade (same as
  `docs/strategy-lab/data/report.json` `contractsPerTrade`).
- **No look-ahead:** entries use only the bar at the signal time; resolution uses only the market's
  recorded `result`. Exits use bars strictly after the entry bar.

---

## Hypotheses

### R1 — Favorite hold to resolution (fee-aware)
A YES contract already trading at ≥ $0.70 with a tight spread close to expiry is more likely to settle
YES than its ask implies (favorite-longshot bias in event markets).

- **Entry:** the **first** valid bar with `close_ts − 24h < t <= close_ts` whose `0.70 <= yes_ask <= 0.95`
  and spread `yes_ask − yes_bid <= 0.06`. Buy YES at `yes_ask`.
- **Exit:** hold to settlement. Payout 1 per contract if `result == yes`, else 0.
- **One trade per market.**

### R2 — Hourly fade-to-resolution
An hourly mid-price move of ≥ $0.10 that is not accompanied by news reverses toward the pre-move level
by settlement.

- **Signal:** two consecutive valid bars with `0 < t_i − t_{i−1} <= 61 min` and
  `|mid_i − mid_{i−1}| >= 0.10`, where `mid = (bid + ask) / 2`.
- **Entry:** buy the side that got **cheaper** at its ask: if `mid` rose, buy NO at `no_ask = 1 − yes_bid`;
  if `mid` fell, buy YES at `yes_ask`. Entry fills at the **signal bar**'s close quote.
- **Exit:** hold to settlement.
- **One trade per market (first eligible signal chronologically).**

### R3 — Hourly momentum-to-resolution
The same hourly ≥ $0.10 move continues by settlement.

- **Signal:** identical to R2.
- **Entry:** buy the side that **moved**: if `mid` rose, buy YES at `yes_ask`; if `mid` fell, buy NO at
  `no_ask = 1 − yes_bid`.
- **Exit:** hold to settlement.
- **One trade per market (first eligible signal chronologically).**

---

## Falsification criteria (scored independently per hypothesis)

A hypothesis is **PROVISIONALLY SUPPORTED** only if **all** hold:

1. **Power gate:** ≥ 30 independent trades **and** ≥ 20 distinct `event_ticker` events. If not met the
   verdict is **NOT TESTABLE**, regardless of sign (the sign and CI are still reported).
2. **Permutation test:** p < 0.05 against the pre-declared null:
   - R2/R3: flip each trade's economic side (YES↔NO) with probability 0.5 using a seeded RNG (the null
     that the side chosen by the rule is a coin flip), 2,000 draws.
   - R1: **random-time placebo** — enter the same market at a uniformly chosen valid bar inside the same
     final-24h window (at that bar's ask, same fee rules), 2,000 draws; the null that "being in the band"
     carries no information beyond entering at a random time in the window.
   - p = (1 + #{null P&L ≥ actual P&L}) / (reps + 1).
3. **Event-clustered bootstrap:** 95% percentile CI of total P&L per trade-mean excludes zero on the
   favorable side. Resample **events** (`event_ticker`) with replacement, carrying all of an event's
     trades together (trades in one event are not independent), 2,000 seeded resamples. Gate requires
     `ci95[0] > 0`.
4. **Walk-forward stability:** positive total P&L in ≥ 2 of 4 contiguous time folds. Trades are ordered by
   `settlement_ts` and split into 4 equal-count folds; each fold is scored on its own (no re-fitting).
5. **Cost stress:** total P&L stays positive with every fill worsened by $0.02 (entry ask + $0.02 capped at
   $0.99; NO entry price + $0.02 too).
6. **Fee stress:** total P&L stays positive with every taker fee multiplied by 1.5.

**Verdict rule (pre-declared):**
- **NOT TESTABLE** if the power gate fails.
- **PROVISIONALLY SUPPORTED** if the power gate passes and criteria 2–6 all pass.
- **NOT ROBUST** if the power gate passes, total P&L > 0, but at least one of criteria 2–6 fails.
- **NOT SUPPORTED** otherwise (total P&L ≤ 0).

## Reported secondary diagnostics (not gates)
- Per-topic breakdown (gas, elections, culture, crypto, golf).
- All-signals variant (every eligible signal, not just the first per market) for R2/R3.
- Deflated Sharpe Ratio (Bailey & López de Prado 2014,
  <https://papers.ssrn.com/sol3/papers.cfm?abstract_id=2460551>) across the 3 hypotheses × 2 fee/slip
  variants tried — reported, not required (the sample is far below what the DSR needs for a hard
  verdict; that gap is itself a limitation).
- Mean per-trade P&L, win rate, average entry price, average fee, distinct events, topic concentration.

## Known threats to validity (pre-declared)
- **Hourly bars:** a 15-minute time stop (Strategy Lab H1) cannot be represented; this lab holds to
  resolution only. Bar-close quotes may differ from the executable quote at signal time.
- **Demo exchange data:** volumes and prices are mock-money; the dataset is one week of settled
  contracts (earliest settlement 2025-12-31, latest 2026-12-15) and only 102 resolutions exist in the
  live engine snapshot. Any positive result is provisional until a forward test on the demo account
  accumulates independent fills (see the gated `scripts/kalshi/demo-trade.mjs` loop).
- **Selection of markets:** the candle collector chose markets from a candidate sweep; the selection is
  the collector's, not ours, and is treated as given.
- **Sample size:** the power gate is likely to fail; the honest outcome may be "NOT TESTABLE", which is a
  finding about statistical power, not a claim of profitability.

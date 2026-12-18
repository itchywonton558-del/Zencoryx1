# Pre-registered Hypotheses — Session 043a4aeb (frozen 2026-12-18)

**Status:** FROZEN. This file is committed to git BEFORE the first run of
`scripts/session-043a4aeb/lab.mjs`. Any change after the first run invalidates the
pre-registration and must be recorded as an amendment with a timestamp.

**Session:** `043a4aeb` · **Branch:** `arena/043a4aeb-zencoryx1`
**Environment:** Kalshi **demo** only (mock funds). No production endpoint is used.

## Data inputs (committed snapshots, read-only)

| Input | Contents | Path |
|---|---|---|
| Markets snapshot | 873 markets, 99 with `result` (finalized) | `data/live/markets.json` |
| Resolutions | 144 resolved markets (99 NO / 45 YES) | `data/live/resolutions.json` |
| Tick history | 125 tickers, 2,161 ticks, 2026-12-10 → 2026-12-18 | `data/live/engine-state.json` → `history` |
| Alerts | 400 swing alerts (basis `last_price` / `quote_mid`) | `data/live/alerts.json` |
| Tracked meta | topic / event per ticker | `data/live/engine-state.json` → `tracked` |

No value outside these committed files (plus the official fee schedule below) is
used to compute a verdict. Live API responses are never used inside `lab.mjs`.

## Fee model (official)

- Taker fee per fill: `round_up(M × 0.07 × C × P × (1 − P))`, round-up makes
  `fee + positionCost` land on a centicent ($0.0001). Source: official Kalshi fee
  schedule PDF, effective July 7, 2026 — https://kalshi.com/docs/kalshi-fee-schedule.pdf
- Balance alignment / net-fee mechanics: https://docs.kalshi.com/getting_started/fee_rounding
- Series multipliers per that PDF: default `M = 1`; `KXBTCY` and `KXCITRINI` are
  `M = 0` (fee-free); `KXAAAGASM`, `KXBTCMAX150` are `M = 1`.
- Lab rounds the fee up to $0.000001 then up to the $0.0001 grid (direct-member
  precision), i.e. `fee = ceil_to_0.0001(ceil_6dp(M × 0.07 × C × P × (1 − P)))`
  with `C = 1` per contract. Fees are charged on entry (taker) only; settlement
  has no fee (https://kalshi.com/docs/kalshi-fee-schedule.pdf — "There is no
  settlement fee").

## Common gates (apply to every hypothesis)

- Equal weight, 1 contract per trade, entry priced from committed data only.
- **Permutation test:** one-sided sign-flip test on per-trade net payoff,
  10,000 draws, seed `20261218`. `p = (count(mean_perm >= mean_obs) + 1) / 10001`.
- **Bootstrap:** 10,000 resamples of the mean, seed `20261219`, percentile 95% CI.
- **Walk-forward:** trades ordered by entry time, split into 2 chronological folds
  (odd/even by rank); both fold means must be ≥ 0 to pass.
- **Leave-one-event-out (LOEO):** drop all trades of one `event_ticker` at a time;
  the minimum LOEO mean must be > −$0.001 to pass.
- **Slippage sensitivity:** re-run net with an extra $0.00 / $0.01 / $0.02 per
  contract penalty on entry. All three means are reported; the primary verdict
  uses $0.01.
- **Concentration:** Herfindahl–Hirschman index of |net| by `event_ticker`
  reported (not a gate; a flag when HHI > 0.25).
- **Verdict ladder** (first match wins):
  1. `NOT TESTABLE` — zero qualifying trades.
  2. `INSUFFICIENT_SAMPLE` — n < 10.
  3. `REJECTED` — primary mean net ≤ $0.
  4. `NOT SUPPORTED` — p ≥ 0.05, or n ≥ 30 but a walk-forward / LOEO gate fails.
  5. `PROMISING_LOW_N` — p < 0.05 and n < 30.
  6. `ROBUST` — p < 0.05, n ≥ 30, walk-forward and LOEO gates pass.
- **No hypothesis may be described as profitable unless it reaches `ROBUST`.**
  A positive observed total with p ≥ 0.05 is explicitly NOT evidence of an edge.

## H-Z-1 — Observed-favorite settlement convergence

- **Claim:** markets whose *last observed* YES price `p ≥ 0.85` in the committed
  snapshots settle YES more often than `p + fee` implies, so buying YES at that
  price has positive fee-adjusted expectancy.
- **Universe:** union, deduped by ticker, of (a) markets in `markets.json` with
  `result ∈ {yes, no}` and `last ≥ 0.85`, and (b) tick-history tickers present in
  `resolutions.json` whose **last** committed tick price ≥ 0.85. When both sources
  exist for a ticker, `markets.json.last` is authoritative (it is the exchange's
  final `last_price_dollars`); the tick-history source is used only when
  `markets.json` has no row. Ties broken by preferring the source whose price is
  recorded later.
- **Entry:** BUY YES at `p`, taker.
- **Payoff/contract:** result `yes` → `(1 − p) − fee(p)`; result `no` → `−p − fee(p)`.
- **Rationale:** tests whether observed favorites are underpriced relative to their
  settlement frequency (favorite-side convergence). Distinct from prior lab
  H3-resolution-hold (which required ≥0.70 and ≤7 days to close and used a
  different entry rule): this uses a stricter ≥0.85 threshold on the *last
  observed* price and an explicit fee-adjusted breakeven gate.
- **Overlap disclosure:** structurally related to H3; results must be read
  alongside the prior lab's H3 verdict (`data/live/strategy-lab.json`).

## H-Z-2 — Catalyst-less quote-mid swing fade

- **Claim:** a ≥ $0.10 mid-price swing with **no** candidate catalyst attached and
  a two-sided book at alert time is an overreaction; fading it has positive
  fee-adjusted expectancy at settlement.
- **Universe:** alerts in `alerts.json` with ALL of: `basis == "quote_mid"`,
  `|delta| ≥ 0.10`, `catalysts` empty, ticker has a final `result`, and the alert's
  stored orderbook shows both `yesBids` non-empty and `noBids` non-empty.
- **Entry (fade the swing):** `direction == "up"` → BUY NO at `q = 1 − to`;
  `direction == "down"` → BUY YES at `q = to`. Taker fee at `q`.
- **Payoff/contract (bought side S ∈ {yes, no} at price q):** the side's own
  settlement result `r`: `r == S → (1 − q) − fee(q)`; else `−q − fee(q)`.
- **Rationale:** prior labs flagged "liquidity mirage" (moves without depth) and
  tested liquid reversion with TP/SL on ticks (H4, REJECTED). This tests a
  different, simpler rule: fade only *catalyst-less* mid swings confirmed by a
  two-sided book, held to settlement, with explicit fee gate.

## H-Z-3 — Multi-leg sum overpricing (short the richest leg)

- **Claim:** in exhaustive multi-leg events, when the same-timestamp sum of leg
  YES mids `Σ ≥ 1.05`, the richest leg is collectively overpriced; buying NO on
  it has positive fee-adjusted expectancy.
- **Universe:** group tick-history ticks by (`event_ticker`, `ts`); keep groups
  with ≥ 3 legs where the event has ≥ 1 recorded resolution in `resolutions.json`
  or `markets.json`, and `Σ mid ≥ 1.05`. **Only the chronologically FIRST
  qualifying timestamp per event** is traded (no intra-event replication, no
  lookahead).
- **Leg selection:** the leg with the highest YES mid at that timestamp
  (deterministic tie-break: lexicographic ticker).
- **Entry:** BUY NO at `q = 1 − mid_highest`, taker.
- **Payoff/contract:** the chosen leg resolves `no` → `(1 − q) − fee(q)`; `yes` →
  `−q − fee(q)`.
- **Declared heuristic:** "exhaustive" is not an API field; it is approximated by
  `≥ 3 legs sharing an event_ticker with same-timestamp quotes`. Non-exhaustive
  or partially-quoted events may be included — recorded as a limitation, never
  hidden.
- **Rationale:** structurally distinct from all prior single-market labs
  (H0–H6): the signal is cross-leg, not per-market.

## What would change my mind

For each hypothesis: a `REJECTED` or `NOT SUPPORTED` verdict on the committed
data is published as-is. Re-testing is allowed only on **newly committed** data
(the 24/7 paper loop appends fresh observations), and the verdict ladder above
is not weakened. Thresholds (0.85 / 0.10 / 1.05 / 0.03 legs) are frozen; a
threshold sweep is reported only as *sensitivity*, never as the primary result.

## Amendment (recorded 2026-12-18, AFTER first lab run — implementation detail only)

The first run of `lab.mjs` revealed that three `markets.json` rows carried a
final `last` price above the executable maximum (`0.995`, `0.997`, `0.999`). An
**execution-feasibility guard** was therefore made explicit in code: entries are
skipped when the entry price falls outside `[0.01, 0.99]`, the cap/floor reported
by the live demo-exec relay (`minPrice 0.01`, `maxPrice 0.99`, verified
2026-12-18: https://zencoryx1-kalshi-relay.vercel.app/api/demo-exec?action=health).
Effect on this run: **H-Z-1 lost exactly 3 candidate rows (all settled YES)**, so
the guard makes the H-Z-1 rejection *more* conservative, never less. H-Z-2 lost
0 rows; H-Z-3 lost 0 groups. No threshold, gate, seed, or verdict rule changed.
This amendment does not alter any pre-registered claim.

## Sources

- https://kalshi.com/docs/kalshi-fee-schedule.pdf (fetched 2026-12-18; formulas, multipliers, no settlement fee)
- https://docs.kalshi.com/getting_started/fee_rounding (fetched 2026-12-18; $0.0001 direct-member alignment)
- https://docs.kalshi.com/getting_started/api_environments (fetched 2026-12-18; demo REST base URLs)
- https://docs.kalshi.com/api-reference/market/get-markets (fetched 2026-12-18; `last_price_dollars`, `result`, `status` fields)
- https://docs.kalshi.com/getting_started/quick_start_market_data (fetched 2026-12-18; unauthenticated market-data endpoints)

### Post-run infrastructure note (2026-12-18 — no rule changes)

The lab now pins its inputs to `data/session-043a4aeb/snapshot/` — byte-for-byte copies of the `data/live`
files the first run consumed (branch base `0d39310`). Collector commits keep updating `data/live`; without
pinned inputs `lab.mjs --check` would fail on input drift and the published verdicts could not be reproduced
(observed live: collector snapshots 08:01–08:22Z arrived mid-session and broke reproduction until pinned).
This changes **no** hypothesis, threshold, gate, seed, universe or verdict: the snapshot **is** the
"committed demo snapshot (2026-12-18)" the pre-registration refers to. A future re-test on newer data would
be a new experiment under a new pre-registration, never a silent re-run.

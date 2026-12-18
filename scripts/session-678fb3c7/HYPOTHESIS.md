# Session 678fb3c7 — pre-registered hypothesis test plan (H-678-A / H-678-B)

**Status:** criteria below are fixed **in advance** of the first runner run. The runner
(`scripts/session-678fb3c7/run-h678.mjs`) scores the hypotheses against exactly these
criteria with fixed seeds; it cannot change them at run time.

**Environment:** Kalshi **demo** exchange (mock funds). Official:
<https://docs.kalshi.com/getting_started/demo_env> and
<https://docs.kalshi.com/getting_started/api_environments>. Nothing here is financial
advice. No API key, credential, order, or account read is used; no network call is made.

## Data (frozen inputs)

| File | Role |
|---|---|
| `docs/strategy-lab/data/history-dataset.json` | 379 settled demo markets with official hourly candle history, collected `2026-12-18T05:32:17Z` by the public unauthenticated demo REST API (`authUsed: false`, `apiBase https://external-api.demo.kalshi.co/trade-api/v2`). SHA-256 pinned by the runner at run time. |
| `scripts/strategy-lab/fees.mjs` | Official Kalshi fee calculator (taker `round_up(0.07·C·P·(1−P))`, centicent/cent rounding, series overrides), verified by prior sessions against the official fee schedule PDF (effective 2026-07-07): <https://kalshi.com/docs/kalshi-fee-schedule.pdf> · <https://kalshi.com/fee-schedule> |

Bar fields used: `t` (unix ts), `c` (bar close = last traded price), `bid`, `ask`
(YES-side quote at the bar), plus market-level `result`, `settlement_value`, `close_ts`,
`series_ticker`, `topic`, `api_url`, `candle_url`. No field is inferred; missing
(`null`) values exclude the row from the universe and are counted in the accounting.

## Relationship to prior art (no duplication)

- `data/strategy-lab/report.json` H1/H2/H3: tick-level entry/exit rules (targets,
  stops, time stops) on merged REST+candle ticks — different signals, different exits.
- `data/live/strategy-lab.json` H0–H6: live paper-engine strategies incl. legacy
  favorite hold (H3-resolution-hold: *first live observation* ≥ $0.70 within 7 days) —
  different dataset (first-observation, n=10) and one-directional.
- H-EED-1/H-EED-2 (`data/session-eed557b7`): swing-fade at alert time held to
  resolution; EED-2 adds a volume-tercile filter on candle swings.
- H-678 below tests a **different quantity**: the level of the price *72 hours before
  close* (a fixed calendar horizon, not a move trigger), two-sided (YES favorite and
  NO favorite), and the bar's quote geometry (interior vs one-sided) as a separate
  microstructure signal.

## H-678-A — Fixed-horizon favorite carry ("is the cheap side cheap enough?")

**Claim.** In settled demo markets, buying the **favorite side** 72 hours before close —
YES at price `c ∈ [0.80, 0.99]` or NO at price `1−c` when `c ∈ [0.01, 0.20]` — held to
settlement, earns positive expected P&L after official taker fees. (Favorite-longshot
bias in event markets predicts the longshot side is overpriced; this test is the
two-sided, fee-aware, fixed-horizon version on 9 months of settled demo candles.)

**Universe (fixed):**
1. `result ∈ {yes, no}` and `settlement_value` present.
2. ≥ 5 bars with non-null close `c`.
3. `close_ts` present.
4. Observation bar = **last bar with `t ≤ close_ts − 72h`** (72h = 259200 s).
5. Tradeable only if `0.80 ≤ c ≤ 0.99` (side = YES, entry price `p = c`) **or**
   `0.01 ≤ c ≤ 0.20` (side = NO, entry price `p = 1 − c`).

**Execution (fixed, last-price basis, comparable to prior labs):**
- 10 contracts per trade (repo paper-sizing convention); per-contract P&L also reported.
- Entry at `p` (no fill model; slippage handled by mandatory stress below).
- Exit at settlement: payoff `$1` if `result` matches side else `$0`.
- Entry fee: official taker formula at `p`, series override by `series_ticker`,
  cent (conservative) rounding. Settlement fee: $0.00 per schedule.
- Per-trade P&L `= 10·(payoff − p) − fee_entry`.

**Falsification gates (hard; all must hold for `ROBUST`):**
- G1: `n ≥ 30` closed trades.
- G2: permutation — 2,000 draws (seed 6781); null: each trade settles YES independently
  with probability 0.5 (side-direction coin flip), P&L recomputed with actual entry
  prices and fees; `p = P(null net ≥ observed net) < 0.05`. (Sensitivity: calibrated
  null — each trade settles YES with probability `p` — reported, seed 6781b, not a gate.)
- G3: bootstrap (2,000 resamples of trades, seed 6782) 95% CI of **mean P&L per trade**
  excludes 0.
- G4: walk-forward — split trades at the median `close_ts`; **both** halves must have
  net P&L > 0 (the later half is the out-of-sample half).
- G5: slippage — net P&L > 0 when entry price is increased by +1¢ per contract
  (fees recomputed at slipped price).
- G6: fee stress — net P&L > 0 at 1.5× entry fees.

**Pre-registered flag (not a gate):** topic breadth — the share of trades in the largest
topic is reported; > 60% is flagged as a structural concentration (demo inventory is
culture-heavy) and entered in the critique, but it does not by itself fail the
hypothesis. (Fixed here before seeing results; prior labs used the same 60% figure.)

**Verdict map:** `n < 30` → `INSUFFICIENT_SAMPLE`; net ≤ 0 → `REJECTED`;
net > 0 but any of G2–G6 fails → `NOT_ROBUST (positive but fragile)`;
G1–G6 all pass → `ROBUST` (with breadth flag if triggered).

## H-678-B — Interior-quote filter (bar quote geometry)

**Claim.** On the H-678-A tradeable set, entries whose observation bar shows an
**interior YES quote** (`0 < bid < 1` and `0 < ask < 1`) have strictly higher mean
per-trade P&L (after fees) than entries on one-sided bars, and the interior subset
passes G2–G6.

**Rules (fixed):** interior as defined; one-sided = any of `bid`, `ask` missing,
`null`, or at a bound (0 or 1). Test: 2,000-label permutation (seed 6783) shuffling
interior/non-interior labels across the tradeable set; `p = P(null Δmean ≥ observed
Δmean) < 0.05`. Subset gates G2–G6 recomputed on the interior subset (seeds 6784–6788,
same definitions).

**Verdict map:** `n_interior < 30` → `LOW_N`; `p ≥ 0.05` or subset net ≤ 0 → `REJECTED`;
else `SUPPORTED` (with the same breadth flag).

## Descriptives (reported, never gates)

- Binned calibration curve over **all** 72h-eligible observation bars (10 equal-width
  buckets on `c`): mean `c` vs empirical YES frequency; Brier score; per-bin
  binomial z of (YES rate vs mean price).
- Favorite split: YES-favorite vs NO-favorite P&L of H-678-A.
- Time-to-close slice of the full eligible set: entry made ≤24h / 24–72h / >72h before
  `close_ts` (last available bar before close), mean |c − settlement_value|.
- Universe accounting: every exclusion counted (nulls, no 72h bar, gray zone, etc.).

## Multiple-comparisons honesty

This is the **fifth** independent hypothesis family in this repository. A lone
`p < 0.05` is reported as-is but **does not** constitute a discovery: promotion to any
live use requires prospective confirmation via the demo forward-test loop, which is
owner-gated (see Flagged for Review). All seeds and the exact gate list are fixed above.

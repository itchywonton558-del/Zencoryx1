# Pre-registered candidate hypotheses — session d20b602f (Zencoryx1 trade intelligence)

**Status:** the rules, seeds, gates and verdict mapping below were fixed **before**
the first scored run of `scripts/session-d20b602f/lab.mjs` on the history
dataset. The runner embeds exactly these constants and records this file's
SHA-256 in every result. Any later change must be a dated erratum here and in
`COORDINATION.md`, keeping the original results.

**Data (test set):** committed Kalshi **DEMO** history dataset
[`docs/strategy-lab/data/history-dataset.json`](../../docs/strategy-lab/data/history-dataset.json)
(379 markets, 9,077 official hourly candlestick bars with recorded results;
fields `t, c, v, bid, ask` per bar). Market numbers are never inferred; a
missing field is treated as missing and the market excluded where the rules
below require that field.

**Environment:** Kalshi demo exchange (mock funds). Official:
<https://docs.kalshi.com/getting_started/demo_env> (verified 2026-12-18).
"The price and behavior of markets in the demo environment may not be
reflective of those in real markets." — carried into the challenge log.
Nothing here is financial advice.

**Fees (frozen):** official general taker fee per contract,
`fee = round_up(M × 0.07 × C × P × (1 − P))` where "the fee + positionCost is
rounded to a centicent", P = side price, C = 1, M = per-series multiplier from
the official Non-Standard Fees table where the series is legibly listed there
(default M = 1 "unless otherwise indicated"). Official:
<https://kalshi.com/docs/kalshi-fee-schedule.pdf> (last updated July 7, 2026;
fetched 2026-12-18). Maker fees are not modeled; entries assume taker fills.

**Entry pricing (frozen):** the trigger bar's `ask` for the YES side when
`0 < ask < 1`, else the bar close `c`; the NO side enters at `1 − bid` when
`0 < bid < 1`, else `1 − c`. The basis used is recorded per trade. No
look-ahead: only bars with `t` at or before the trigger bar are consulted.

**Sizing (frozen):** 1 contract per trade. All P&L is per-contract.

**Seeds (frozen):** lab 20261218 · bootstrap 20261219 · permutation 20261220 ·
placebo 20261221.

---

## Derivation record (why these hypotheses)

The session's task is "create strategies based on the type of trade". The
unified ledger (`data/session-d20b602f/unified-ledger.json`, built **before**
this file) categorizes every committed trade. On **forward_execution** rows
only (decisions made before outcomes were known; offline replays excluded to
avoid testing on the same history family we derive from):

- best-performing category: **momentum / trend-continuation** (see
  `data/session-d20b602f/derivation.json`)
- best-performing topics: **crypto, gas**

H-D-2 below is the pre-registered formalization of that derivation. **Its
evidential value is weakened by construction** (the selection used outcome
data, however small) and the challenge log discloses this. H-D-1 is
mechanism-first and does not depend on the derivation.

## Prior art (acknowledged in advance — a different mechanism is claimed)

| ID | Rule | Verdict (committed record) |
|---|---|---|
| H1 | Swing mean reversion, +0.08/−0.05/15-min exits | NOT SUPPORTED — `data/strategy-lab/report.json` |
| H2 | Swing momentum, +0.12/−0.06/30-min exits | NOT SUPPORTED — `data/strategy-lab/report.json` |
| H3 | Execution-quality filtered momentum | NOT SUPPORTED — `data/strategy-lab/report.json` |
| H-EED-1 | Two-signal consensus fade, hold to resolution | REJECTED — `data/session-eed557b7/results.json`, rerun `data/session-ffe0fb23/` |
| H-EED-2 | Liquidity-filtered swing fade | REJECTED — `data/session-eed557b7/results.json` |
| H-79-1 | Favorite–longshot: buy YES ≥ 0.85 in final 24h, hold | in flight (session 79dbc82d) |
| H-79-2 | Opening overreaction fade (first 6h) | in flight (session 79dbc82d) |

H-D-1 is a **different mechanism from all seven**: conditional *hold-to-resolution
continuation* of a sustained drift in the **uncertain price band** near expiry.
H2 held momentum trades for 30 minutes; H-D-1 holds to resolution. H-79-1 buys
static favorites ≥ 0.85; H-D-1 only trades 0.20–0.80. H-79-2 fades opening
moves; H-D-1 follows late drifts.

---

## H-D-1 (PRIMARY) — near-expiry drift continuation

**Claim:** when the recorded price of a binary market drifts strictly
monotonically over four consecutive hourly bars in the final 24 hours before
close — while still in the uncertain band — the market **underreacts** to the
information arrival driving the drift, so taking the drift side at the trigger
bar and holding to resolution is net-positive per contract after official
taker fees.

- **Universe:** markets with `result ∈ {yes, no}`, `close_ts` present, ≥ 6 bars
  with numeric close in (0, 1).
- **Trigger window:** bars with `close_ts − 86400 ≤ t ≤ close_ts − 1800`
  (last 30 minutes excluded to stay actionable).
- **Trigger:** a run of exactly K = 4 consecutive bars (all inside the window)
  with **strictly** monotonic closes (all up or all down) and total move
  `|c_i − c_{i−3}| ≥ 0.12`, whose last close satisfies `0.20 ≤ c_i ≤ 0.80`.
  If several indices qualify, the **last** one is the entry bar.
- **Entry:** drift side — YES if the run is up, NO if down — priced as frozen
  above at the trigger bar.
- **Exit:** resolution only (payout $1 if `result` equals the side, else $0).
- **Exclusions:** missing `result`, missing `close_ts`, fewer than 6 usable
  bars, entry price outside (0, 1) after fallback.

**H-D-2 (SECONDARY) — H-D-1 restricted to topics {crypto, gas}** (exactly the
two topics named in `derivation.json` before this file was written). Identical
rules, its own gates battery. Labelled DERIVED-DATA-DEPENDENT everywhere.

## Benchmarks (reported, never gated)

Per universe: recorded `yes` base rate; always-YES and always-NO strategies at
the last qualifying pre-close bar (same pricing/fee rules).

## Falsification battery (scored independently; frozen)

Let N = settled trades, mean net = mean per-contract net after fees.

- **G1 profitability:** mean net > 0.
- **G2 permutation:** seeded 500-draw side-randomization test, p < 0.05
  (null: entry side was a coin flip at the same prices).
- **G3 fee stress:** mean net recomputed with **2×** fees is still > 0.
- **G4 split-half stability:** split settled trades by settlement date (median);
  each half's mean net > −0.02 (no single-regime dependence).
- **G5 sample size:** N ≥ 30 (else the LOW_N flag is set regardless of verdict).
- **G6 placebo:** per market, one placebo trade at a **seeded uniformly random**
  bar of the same trigger window, taking the 4-bar drift side at that bar when
  defined (else seeded random side), same pricing/fees/exit; the placebo mean
  net must be ≤ the strategy mean net.

**Verdict mapping (frozen):**
- **SUPPORTED** — G1, G2, G3, G4, G6 all pass and G5 passes.
- **NOT ROBUST** — G1 passes but at least one of G2, G3, G4, G6 fails.
- **NOT SUPPORTED** — G1 fails.
- **LOW_N** — G5 fails; recorded alongside any of the above, capping the claim
  at "not established" regardless of other gates.

The runner computes every gate from the trade rows; no verdict is hand-written.

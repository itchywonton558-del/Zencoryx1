# Pre-registered hypotheses — session 79dbc82d (Zencoryx1 strategy lab)

**Status:** the rules, seeds, gates and verdict mapping below were fixed **before**
the first scored run of `scripts/session-79dbc82d/lab.mjs`. The runner cannot
change them at run time. Any change after the first run must be recorded as a
dated erratum in this file and in `COORDINATION.md`, and the original results
kept.

**Data:** committed Kalshi **DEMO** history dataset
[`docs/strategy-lab/data/history-dataset.json`](../../docs/strategy-lab/data/history-dataset.json)
(379 markets, 9,077 official hourly candlestick bars with results, collected by
the repo's GitHub Actions workflows from the public demo REST API). Market
numbers are never inferred; missing fields are treated as missing.

**Environment:** Kalshi demo exchange (mock funds). Official:
<https://docs.kalshi.com/getting_started/demo_env>. Nothing here is financial
advice.

**Fees (frozen):** official taker fee per contract,
`round_up(0.07 × P × (1 − P))` to $0.0001 units, where P is the entry price of
the side bought. Official: <https://kalshi.com/docs/kalshi-fee-schedule.pdf>
(Kalshi Fee Schedule). Series-specific fee overrides are **not** modeled; if a
series is fee-exempt, reported costs are conservative (higher than actual).

**Entry pricing (frozen):** the triggering bar's `ask` when `0 < ask < 1`,
otherwise the bar's close `c`. The source used is recorded per trade. No
look-ahead: only bars at or before the trigger bar are used.

**Sizing (frozen):** 1 contract per trade. All P&L is per-contract.

---

## Prior art (why these hypotheses, acknowledged in advance)

Five hypotheses have already been tested on this repo's demo data and all were
rejected or underpowered:

| ID | Rule | Verdict (committed record) | Official source |
|---|---|---|---|
| H1 | Swing mean reversion ("fade the move") | NOT SUPPORTED — `data/strategy-lab/report.json` | [Kalshi market candlesticks ↗](https://docs.kalshi.com/api-reference/market/get-market-candlesticks) |
| H2 | Swing momentum ("follow the move") | NOT SUPPORTED — `data/strategy-lab/report.json` | [Kalshi market candlesticks ↗](https://docs.kalshi.com/api-reference/market/get-market-candlesticks) |
| H3 | Execution-quality filtered momentum | NOT SUPPORTED — `data/strategy-lab/report.json` | [Kalshi market candlesticks ↗](https://docs.kalshi.com/api-reference/market/get-market-candlesticks) |
| H-EED-1 | Two-signal consensus fade, hold to resolution | LOW_N (underpowered) — `data/session-eed557b7/results.json`; FFE rerun on refreshed inputs: n=7, net −$0.4978, p=0.6245, REJECTED — `data/session-ffe0fb23/` | [Kalshi market candlesticks ↗](https://docs.kalshi.com/api-reference/market/get-market-candlesticks) |
| H-EED-2 | Liquidity-filtered swing fade on settled candlesticks | REJECTED — `data/session-eed557b7/results.json` | [Kalshi market candlesticks ↗](https://docs.kalshi.com/api-reference/market/get-market-candlesticks) |

The two hypotheses below are deliberately **different mechanisms** from the
prior five: they test a *cross-sectional pricing bias* (favorite–longshot) and
an *opening-hours overreaction* effect, on the hourly-candle history dataset,
holding to resolution. They are not re-runs of H1/H2/H3/H-EED-1/H-EED-2 with
new parameters.

---

## H-79-1 (PRIMARY) — favorite–longshot bias, "late favorite hold"

**Claim:** in the final 24 hours before close, markets priced at ≥ $0.85 (the
favorite) win **more often than their price implies** after official taker
fees, because longshot contracts are systematically overbet relative to their
true probability (the favorite–longshot bias). Buying YES at ≥ $0.85 and
holding to resolution is net-positive per contract.

- **Trigger:** the last hourly bar with `t ≥ close_ts − 86400` and close
  `c ≥ 0.85`. If several bars qualify, the **last** one is the entry bar.
- **Entry:** buy YES at the entry bar's `ask` (fallback: close `c`).
- **Exit:** resolution only (payout $1 if `result == "yes"`, else $0).
- **Exclusions:** markets without a recorded `result` (`yes`/`no`), without
  `close_ts`, or without any bar in the final 24h window.

**Falsification:** the hypothesis is rejected if the base-run net per contract
is ≤ 0, or if any gate in the battery below fails.

---

## H-79-2 (SECONDARY) — opening overreaction fade

**Claim:** in the first 6 hours after a market opens, price moves of ≥ $0.15
from the first recorded bar are predominantly **overreactions** that reverse
by resolution. Fading the move (buying the side that just got cheaper) and
holding to resolution is net-positive per contract after official taker fees.

- **Trigger:** the first recorded bar is the reference (`t ≥ open_ts`,
  earliest bar). Window = bars with `t ≤ open_ts + 21600` (6h). If
  `max |c − first.c| ≥ 0.15` over the window, the bar with the largest
  absolute move is the entry bar.
- **Entry:** if the move was **up** (price rose), buy NO at `1 − ask_yes`
  (fallback `1 − c`); if **down**, buy YES at `ask_yes` (fallback `c`).
- **Exit:** resolution only.
- **Exclusions:** markets without a recorded `result`, without `open_ts`, or
  without any bar in the 6h window.

**Falsification:** same battery as H-79-1.

---

## Falsification battery (frozen; each gate scored independently)

A hypothesis is **SUPPORTED** only if ALL of the following hold **and** n ≥ 30;
otherwise it is **NOT ROBUST** (positive but fragile), **UNDERPOWERED** (n < 30),
or **REJECTED** (net ≤ 0):

1. **Permutation test:** p < 0.05 against the null that entry sides are coin
   flips (complementary side at `1 − P` with its own fee). Seeded (7901),
   2,000 reps. Reference:
   <https://docs.scipy.org/doc/scipy/reference/generated/scipy.stats.permutation_test.html>
2. **Bootstrap:** the 95% percentile CI of mean per-trade realized P&L excludes
   zero on the favorable side. Seeded (7902), 2,000 resamples.
3. **Walk-forward stability:** positive realized P&L in ≥ 2 of 4 contiguous
   settlement-time folds (positions reset at fold boundaries).
4. **Cost stress:** P&L stays positive with every entry worsened by $0.02
   (adverse fills).
5. **Fee stress:** P&L stays positive with taker fees multiplied by 1.5x.
6. **Deflated Sharpe Ratio (Bailey & López de Prado 2014):**
   <https://papers.ssrn.com/sol3/papers.cfm?abstract_id=2460551> — *reported*,
   not gated, because the sample is far below the T the method needs for a
   hard verdict. Trials = 7 (every hypothesis ever run on this repo).
7. **Project-wide multiplicity critique:** Holm-adjusted significance across
   all 7 project hypotheses (H1, H2, H3, H-EED-1, H-EED-2, H-79-1, H-79-2).
   A nominal p < 0.05 that does not survive Holm correction is recorded as
   **not significant after multiplicity correction** — the "garden of forking
   paths" check.

## Known threats to validity (pre-declared)

- **Sample length:** days of demo data, not years. Any "supported" verdict is
  provisional until forward demo-account fills confirm it.
- **Demo-environment artifacts:** demo volumes include test markets and
  unrealistic open interest.
- **Hourly bars only:** intra-hour path is unknown; entry prices are bar
  asks/closes, not executable quotes at a moment in time.
- **Survivorship:** only markets the collector stored have bars.
- **Multiple testing:** 7 hypotheses have now been run; gate 7 quantifies it.
- **No authenticated account verification this session:** the sandbox cannot
  reach Kalshi hosts and the pasted demo key is treated as exposed, so no
  live-account performance claim is made. The 24/7 loop runs via GitHub
  Actions (`.github/workflows/session-79dbc82d.yml`) on committed snapshots.

## What "profitable" means here

Positive realized P&L after the documented taker-fee formula on the recorded
data **and** passing gates 1–5 with n ≥ 30, with all claims labeled
provisional until forward demo-account fills confirm them.

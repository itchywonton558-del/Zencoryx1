# Pre-registered hypothesis — session `65cd7724` (H-65CD-1 / H-65CD-2)

**Status:** the rules, universe, seeds, gates and verdict mapping below were
frozen **before** the first scored run of `scripts/session-65cd7724/lab.mjs`.
The runner scores the hypotheses against exactly this text and cannot change
it at run time. Any change after the first run must be recorded as a dated
erratum here and in `COORDINATION.md`, with the original results kept.

**Environment:** Kalshi **DEMO** exchange (mock funds). Official:
<https://docs.kalshi.com/getting_started/demo_env> ·
<https://docs.kalshi.com/getting_started/api_environments>. Nothing here is
financial advice. All trades are paper/simulated or demo-money only.

**Data (frozen input):** committed Kalshi DEMO candlestick history
[`docs/strategy-lab/data/history-dataset.json`](../../docs/strategy-lab/data/history-dataset.json)
(collected `2026-12-18T05:32:17.581Z` via the unauthenticated public demo REST
API, `authUsed:false`; 379 settled markets, 9,077 official hourly candles),
SHA-256
`2f13c803ad6df742ea0f691605b223c3e4c1755af22eed0a2848701c44b325b0`
(**erratum 2026-12-18T07:47Z:** the scheduled upstream collector refreshed this
file at 07:42Z — 379→376 markets, 9,077→9,046 bars, newly settled 15-minute
crypto markets churning the universe — so a bare file hash cannot be a stable
contract. The frozen contract is now the **scored row set** in
`scripts/session-65cd7724/frozen-input.json`: the 37 primary + 8 control rows
captured from the original 05:32Z file. The runner recomputes the rows on the
current dataset and **aborts** if any frozen row is missing/changed or if a
new qualifying row appears; the initial SHA is still recorded for provenance.
The refreshed dataset reproduces all 45 frozen rows exactly — results
unchanged). Bar fields used: `t`
(unix ts, bar end), `c` (close), `v` (volume), `bid`, `ask` (YES-side quote at
the bar end). Official docs:
<https://docs.kalshi.com/api-reference/market/get-market-candlesticks> ·
<https://docs.kalshi.com/api-reference/market/get-markets>.

**Fees (frozen):** the official taker fee per contract
`round_up(0.07 × P × (1 − P))` **to the next cent** ($0.01) via the repo's
verified calculator `scripts/strategy-lab/fees.mjs` (`takerFee(price, 1,
{ seriesTicker, rounding: 'cent' })`), which also applies the series-override
table. Fee schedule: <https://kalshi.com/docs/kalshi-fee-schedule.pdf> ·
<https://kalshi.com/fee-schedule>. Kalshi's published rounding is to
$0.000001 (<https://docs.kalshi.com/getting_started/fee_rounding>), so **cent
rounding is conservative** (it can only overstate cost). Settlement fee $0.00
per the same schedule. The fee is recomputed at every slipped price.

**Why this file exists.** A scripted exploratory pass ("explore.mjs" /
throwaway one-liners) was run *before* this file was written, so this is a
**data-informed pre-registration**, not a blind one; that fact is stated on
the site's limitations page and in `COORDINATION.md` and is charged against
the hypotheses in the critique. To limit the multiple-comparison damage, the
specification below is fixed to the exact cells the exploratory pass
selected, with **no further parameter search**, and a same-family control arm
is scored alongside so the result is not a single cherry-picked cell.

**Relationship to prior art (no duplication).**
- `data/strategy-lab/HYPOTHESIS.md` H1–H3 and `docs/strategy-lab/data/report.json`:
  tick-level swing/target/stop rules; `scripts/strategy-lab/strategies.mjs`
  `H2b-extreme-longshot-fade` is the **favorite** side (buy NO when the
  longshot side is ≤ $0.12, i.e. favored ask ∈ [$0.88,$0.96]).
- `scripts/session-79dbc82d/HYPOTHESIS.md` H-79-1 / H-79-2: **favorites**
  ≥ $0.85 within 24 h of close, and opening-window fade.
- `scripts/session-678fb3c7/HYPOTHESIS.md` H-678-A/B: **favorites** at a
  fixed 72 h horizon, two-sided.
- `scripts/session-eed557b7/HYPOTHESIS.md` H-EED-1/H-EED-2: swing-fade at
  alert time, volume terciles.
- `data/session-eed557b7` verdicts rejected/fragile; `data/strategy-lab` H1–H3
  not robust.
- **H-65CD-1 is the opposite direction and the opposite tail**: buy the
  **cheap YES longshot** (ask ≤ $0.05) in the last 24 h before `close_ts`,
  hold to settlement — not the favorite, not a swing trigger. The nearest
  existing rule (`H5-ladder-monotonicity` / `H2b`) trades the other side.

---

## H-65CD-1 (PRIMARY) — late cheap-YES longshot, one contract per event

**Claim.** In settled demo markets, a YES contract offered at `ask ≤ $0.05`
with a live two-sided quote and non-zero volume in the **last 24 hours before
`close_ts`** — bought at the ask and held to settlement — is **underpriced**
relative to its fee-adjusted payoff: the realized YES frequency exceeds
`ask + taker fee` by a margin that survives a bootstrap over events, a
calibrated-null permutation, walk-forward folds, +1¢ slippage and 1.5× fees.
(Equivalently: the demo book over-prices very cheap YES tails. This is the
favorite–longshot bias read from the longshot side.)

**Universe (fixed).**
1. `result ∈ {yes, no}` and `close_ts` present.
2. Candidate bars = bars with `t ≤ close_ts − 3600` (at least 1 h of lead, so
   the entry is not the close bar) **and** `close_ts − t ≤ 86400` (last 24 h).
3. A **valid candidate bar** has `v > 0`, `0 < bid < ask < 1`, and
   `ask ≤ 0.05` (YES side).
4. **Entry bar** = the **last** valid candidate bar in the window (latest
   observable quote before the 1 h cut-off). Missing fields are missing: a
   market with no valid bar produces no trade; nothing is carried forward or
   inferred.
5. **One contract per event** (the primary rule): if several markets of the
   same `event_ticker` qualify, keep the one with the **highest bar volume
   `v`**, tie-broken by ticker ascending. (Exploratory data showed up to 2
   hits per event; the cluster-safe rule is 1 per event.)
6. **Sizing:** 1 contract. Entry fill price = the bar's `ask` (taker).

**Execution (frozen).**
- Entry fee = `takerFee(ask, 1, { seriesTicker, rounding:'cent' })`.
- Payout = $1 if `result == "yes"` else $0. Settlement fee $0.
- Per-trade P&L = `(result=="yes" ? 1 : 0) − ask − entry_fee`.
- NO side prices are derived from the YES leg only: `no_ask = 1 − yes_bid`
  (single book, <https://docs.kalshi.com/api-reference/orders/create-order-v2>).
- NO side of H-65CD-1 is **not** traded in the primary (see the control).

**Falsification gates (hard; ALL must hold for `ROBUST`).**
- **G1 sample:** `n ≥ 30` distinct events (primary rows are one per event).
- **G2 bootstrap:** 5,000 resamples of event P&L (seed `6501`); the 95%
  percentile CI of mean P&L per event must exclude 0 on the favorable side.
- **G3 calibrated-null permutation:** 5,000 draws (seed `6502`); null = each
  entry settles YES independently with probability equal to its entry `ask`
  (the market's own implied probability); P&L recomputed with the actual
  entry price and fee; `p = P(null net ≥ observed net) < 0.05`.
- **G4 walk-forward:** sort rows by `close_ts`, split into 4 contiguous folds
  of equal count (positions reset at each fold); **≥ 3 of 4 folds** must have
  net P&L > 0 (the last fold is the out-of-sample fold).
- **G5 slippage:** net P&L > 0 when every entry `ask` is worsened by +$0.01
  (fee recomputed at the slipped price).
- **G6 fee stress:** net P&L > 0 at 1.5× the entry fee.
- **G7 concentration (flag, not a hard gate):** report the share of net P&L
  coming from the largest single winning event and the share of rows from the
  largest topic. If the largest winning event supplies > 50% of gross positive
  P&L, the verdict is capped at `NOT ROBUST (concentrated)`.

**Verdict map:** `net ≤ 0` → `REJECTED`; `n < 30` → `UNDERPOWERED`;
`net > 0` but any of G2–G6 fails → `NOT ROBUST (positive but fragile)`;
G1–G6 all pass and G7 flag not triggered → `ROBUST`; G1–G6 pass but G7
triggered → `NOT ROBUST (concentrated)`.

---

## H-65CD-2 (CONTROL, same family) — cheap-NO tail at the other bound

**Claim (control).** The symmetric cheap-tail trade on the **NO** leg — YES
`bid ≥ 0.95` (so NO is offered at `1 − bid ≤ 0.05`) in the same last-24 h
window — earns the same positive expected P&L. It is run to show whether the
effect is specific to the YES longshot tail or is a generic "buy any 5-cent
contract" artifact. It is **not** promoted; the verdict is reported as a
control.

**Rules (fixed).** Same universe and window as H-65CD-1, with the candidate
condition `0 < bid < ask < 1`, `v > 0`, `bid ≥ 0.95`; entry fill price =
`no_ask = 1 − bid`; payout $1 if `result == "no"`; one contract per event
(highest `v`); identical gates G1–G7 with seeds `6511` (bootstrap), `6512`
(permutation, null settles NO with probability `no_ask`).

---

## Descriptives (reported, never gates)

- Binned calibration of the last valid bar's `ask` vs realized YES rate over
  the whole 24 h universe (10 equal-width buckets) and a Brier score.
- Topic / month composition of the primary rows; per-row table with official
  market URL, candle URL and quote.
- The observed per-event hit rate vs the break-even `ask + fee` at each entry
  price.
- Explicit statement of the **sample's time skew** (most settled demo markets
  in the dataset fall in 2026-11/12, where the exploratory pass saw zero
  cheap-tail wins) — walk-forward G4 is the gate that surfaces this.

## Multiple-comparisons honesty

This is at least the sixth independent hypothesis family in this repository
(see list above). A lone `p < 0.05` is reported but does **not** constitute a
discovery; promotion to any live use requires prospective confirmation by the
forward paper loop (`scripts/session-65cd7724/forward.mjs`) over ≥ 14 days and
owner review. The seed, gates and exact rule text above are fixed. The
exploratory pre-pass already inspected this cell, so nominal p-values are
optimistic and are reported as such.

---

## Forward-protocol clarifications (2026-12-18T07:50Z, **no rule change**)

Recorded after the first live Actions run so the written protocol matches the code.

1. **Sweep breadth.** The 1–24 h close window is queried in four contiguous 6 h
   sub-windows (`min_close_ts`/`max_close_ts`, `mve_filter=exclude`, `limit=1000`),
   up to 50 pages per sub-window. Coverage is reported (`coverage.complete`); an
   incomplete sweep is flagged, never silently treated as complete.
2. **Topic scope (updated 2026-12-18T07:52Z after the first live candidates).**
   The **historical scoring** above does not filter by topic (its qualifying rows
   were gas 24, culture 12, elections 1 — all inside the brief's five topics).
   The **forward paper loop** restricts *new* entries to the five brief topics
   (gas, elections, culture, crypto, golf) via the repo's topic classifier;
   out-of-topic candidates are counted and reported (`outOfTopicSkipped`), and
   markets the classifier cannot place are grouped as `other`. Rationale: the
   brief's bot covers those five topics, and the first live sweep's qualifying
   candidates were weather markets (`other`). The first paper position
   (`KXLOWTNYC-26DEC18-B32.5`, opened 07:47:25Z before this scoping was added)
   is kept and labelled `other` (F-65CD-09) rather than deleted. This is a
   **forward-protocol scoping decision**, not a change to the scored
   hypothesis, gates, seeds or verdict map.
3. **Entry selection.** Among qualifying candidates the loop takes the highest
   `volume_24h_fp` first, one per run.
4. Nothing above changes the historical scoring rules, gates, seeds or verdict
   map in the sections above.

5. **Rate limiting (2026-12-18T07:53Z, operational only).** The demo REST API
   answered some sweep pages with HTTP 429 after the first live run. `getJson`
   now retries 429/5xx with backoff (honouring `Retry-After`), pages are paced
   (150 ms), and the sweep has a wall-clock budget. An incomplete sweep is
   reported (`coverage.complete=false` + warnings, F-65CD-10), never treated as
   complete. No effect on the scored rules.

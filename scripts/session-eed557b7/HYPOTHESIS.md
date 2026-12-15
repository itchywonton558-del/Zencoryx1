# HYPOTHESIS.md — pre-registered test plan (session eed557b7)

**Status:** FROZEN on 2026-12-15 before any lab code for this session was written
or run. The runner (`scripts/session-eed557b7/lab.mjs`) scores exactly these
criteria; they cannot change at run time. This file is append-only for outcome
notes — the rules above the "Outcomes" divider are never edited after the first
run.

**Environment:** Kalshi **demo** exchange (mock funds) per
<https://docs.kalshi.com/getting_started/demo_env>. Nothing here is financial
advice. All market data below is committed, publicly sourced demo data; no
value is ever inferred — missing fields stay missing.

---

## Prior art (why these hypotheses, acknowledged in advance)

Independent sessions already tested and did **not** prove profitability on this
repo's data (all committed, all recorded in COORDINATION.md):

- `data/strategy-lab/report.json` (session b6623c9f): swing-fade on 7-day tick
  data — permutation p = 0.080, bootstrap CI includes 0, no parameter cell
  passed the walk-forward gate → NOT ROBUST.
- `research/strategy-lab-82e871ee` + `docs/strategy-lab` (sessions 635be324 /
  82e871ee): candlestick-pattern variants on ~357 settled markets → variants
  REJECTED; calibration near-random (Brier ≈ 0.66 vs 0.70 base).
- `data/live/strategy-lab.json` (session 394ddfe2): hypotheses H0–H6 on live
  observations — 4 INSUFFICIENT_SAMPLE, 2 PROMISING_LOW_N (model-high-roi,
  liquid-reversion-tp), 1 REJECTED; executive finding "zero strategies earn a
  ROBUST verdict".

So the prior is skeptical. The two hypotheses below are **new, non-duplicative
variants** that no prior session tested, pre-registered here so the test is
falsifiable in advance rather than fitted after seeing results.

---

## H-EED-1 (PRIMARY) — two-signal consensus fade ("agreement filter")

**Claim:** A ≥ $0.10 swing alert is only tradeable when the desk's embedded
model side **agrees** with the swing-fade side (buy the side that just got
cheaper). Consensus entries, held **to resolution** (settlement $1/$0), have
positive net expectancy after official Kalshi taker fees.

**Universe (frozen):**
- File: `data/live/alerts.json` (the desk alert stream, threshold ≥ $0.10).
- Dedupe: earliest alert per ticker (one position per market, ever).
- Only alerts whose ticker resolves in `data/live/resolutions.json`.
- Fade side: `direction === 'up' → no`, `direction === 'down → yes` (buy the
  side that just got cheaper).
- Agreement: `model.side === fade side`. Entry price = `model.price` (the
  observed price snapshot the model used; alert without it → excluded).
- Exit: hold to recorded resolution; payout = 1 (win) / 0 (lose).
- Fees: official taker fee per contract at entry,
  `round_up(0.07 × P × (1 − P))` in $0.0001 units (Kalshi Fee Schedule,
  <https://kalshi.com/docs/kalshi-fee-schedule.pdf>), charged on entry.
- Sizing: 1 contract per trade (unit notional), no leverage, no pyramiding.

**Null H0:** net expectancy per trade ≤ 0 after fees.

**Controls (frozen):**
- B1 — fade-only (same entries, ignore model side) → tests whether the model
  filter adds anything.
- B2 — model-only (take `model.side` regardless of agreement) → replication of
  the prior `H1-model-high-roi` idea on this deduped universe.
- B3 — seeded coin-flip side placebo (seed 5577, 2,000 draws).

**Battery (all scored, all frozen):**
1. Event-cluster bootstrap (2,000 draws, seed 5577): 95% CI of mean net
   per-trade P&L.
2. Permutation test vs B3 null (2,000 draws, seed 5578): one-sided p.
3. Walk-forward: chronological halves — out-of-sample half must be net-positive.
4. Leave-one-topic-out: no single topic may flip the sign.
5. Cost stress: +$0.01 and +$0.02 slippage per side on top of fees.
6. Topic-concentration gate: each of the 5 topics must contribute ≥ 3 resolved
   trades or the verdict caps at `LOW_N`.
7. Sample gate: N < 30 resolved trades → verdict caps at `LOW_N` regardless of
   sign (this gate exists because every prior session hit it).

**Verdict mapping (frozen):** `ROBUST` (all gates pass incl. N ≥ 30) /
`LOW_N` (positive but under-powered or topic-concentrated) / `INCONCLUSIVE`
(sign not distinguishable from 0) / `REJECTED` (net ≤ 0 after costs or
permutation p ≥ 0.05 with N ≥ 30).

**Prospective policy:** the paper-run loop (`paper-run.mjs`) keeps evaluating
this exact rule on new alerts/resolutions; results append to the ledger and the
verdict is recomputed under the same gates. No gate may be relaxed later — only
N can grow.

---

## H-EED-2 (SECONDARY) — liquidity-filtered swing fade on settled candlesticks

**Claim:** On the committed settled candlestick dataset, a ≥ $0.10 bar-to-bar
price swing is fadeable **only when bar volume is in the topic's top tercile**
(attention/liquidity filter): buy the cheaper side at the next bar's quoted ask
when the spread ≤ $0.06, hold **to resolution** (no time stop, no target/stop),
net-positive after taker fees.

**Universe (frozen):**
- File: `docs/strategy-lab/data/history-dataset.json` (378 settled markets,
  9,433 official candlestick bars; source docs recorded inside the file).
- Only markets with `topic_strict === true` and a recorded `result`.
- Swing: |mid_close(t) − mid_close(t−1)| ≥ $0.10 where mid = (bid+ask)/2,
  evaluated on bars with both quotes present; first eligible swing per market
  (one trade per market).
- Liquidity filter: bar volume ≥ topic tercile 3 threshold computed on the
  same dataset (in-sample definition, disclosed; robustness check recomputes
  terciles on folds 1–2 only and applies to fold 3 — see battery item 8).
- Entry: cheaper side at next bar's ask when ask ≤ 0.99 and spread ≤ $0.06;
  no next bar or quotes missing → no trade (excluded, counted).
- Exit: recorded settlement ($1/$0); fees as in H-EED-1.
- Sizing: 1 contract.

**Null H0:** net expectancy per trade ≤ 0 after fees.

**Controls:** B1 unfiltered fade (same trigger, no volume filter); B2
follow-the-move momentum (same trigger, opposite side).

**Battery (frozen):** items 1–7 as above (seeds 5579/5580), plus
8. Filter-definition robustness: recompute volume terciles on the first
   chronological half only, apply to the second half; sign must not flip.

**Verdict mapping:** identical frozen mapping as H-EED-1.

---

## Multiplicity note (frozen)

This is at least the fourth independent hypothesis family tested in this
repository. All p-values are reported raw and interpreted accordingly; a single
p ≈ 0.04 among ~10 recorded tests is not treated as discovery. Any `ROBUST`
verdict here would still require prospective confirmation via the paper-run
loop before anyone treats it as deployable — deployment is explicitly out of
scope for this session.

## Pre-run erratum (2026-12-15, BEFORE the first lab run; rules otherwise unchanged)

Transparency notes issued after the freeze above but **before any lab code was
executed**. Sample-size counts (no outcomes, no P&L) had been inspected while
designing the universe: 33 deduped alerted tickers, 5 of them resolved, all 33
carrying `model.side`/`model.price`. Nothing else was peeked at.

1. **Control B1 pricing basis.** The alert record carries the model's ask only
   for `model.side`. B1 (fade-only) therefore prices its entries at the alert's
   recorded last trade price, side-transformed (YES last `to`; NO last
   `1 − to` — a definitional identity on a binary book, not an inference).
   B2 (model-only) prices at `model.price` like H-EED-1, on the full deduped
   resolved universe. Because the two controls use different price bases, they
   are reported descriptively and only H-EED-1's own row is scored against the
   battery gates.
2. **Topic-breadth gate (battery item 6), revised for both hypotheses:** the
   gate is satisfied when **at least 3 topics contribute ≥ 3 resolved trades
   each and no single topic contributes > 60% of trades**. The original
   "each of the 5 topics" wording is unachievable by construction for
   H-EED-2 (the candlestick dataset contains 0 golf markets — recorded as a
   data limitation) and would silently cap H-EED-1 forever on the current
   alert stream. The anti-concentration intent is preserved.
3. **Fee note.** The frozen formula is the standard taker formula for every
   trade. The verified fee-free override for series `KXBTCY`
   (`SERIES_FEE_OVERRIDES` in `scripts/kalshi/lib.mjs`) is NOT applied by the
   frozen formula; if any universe ticker belongs to a fee-free series the
   frozen formula overstates costs, which is the conservative direction. Any
   such tickers are listed in the run report.

## Outcomes (appended after runs; never affects the rules above)

- _(filled by `lab.mjs` output; summary recorded in COORDINATION.md)_

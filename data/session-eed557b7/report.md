# Session eed557b7 — pre-registered lab report

- Generated: 2026-12-16T09:00:02.696Z (deterministic run; seeds fixed)
- Pre-registration: `scripts/session-eed557b7/HYPOTHESIS.md`
- Environment: Kalshi **demo** — https://docs.kalshi.com/getting_started/demo_env
- Fee formula: round_up(0.07 * P * (1 - P)) per contract, $0.0001 units (Kalshi Fee Schedule, July 7 2026)

## Inputs (SHA-256)

| File | SHA-256 | Bytes |
|---|---|---|
| `data/live/alerts.json` | `89e799d180a8e1114413a63ac6bb6457ab5b6380107f70ac8aa3e19cba79b984` | 594371 |
| `data/live/resolutions.json` | `c12f18aac29d21f7acfd07735bc5b198fcbb82c1ebac73a09b6ecdb390185cc6` | 61893 |
| `docs/strategy-lab/data/history-dataset.json` | `648f7c164b0938927949f81cb2789f80891589f4bb23a0fac6b9fc8fc1c5a103` | 1104742 |
| `scripts/session-eed557b7/HYPOTHESIS.md` | `f246f16b5c85be0b80061ba6dcd46ba0d1a993bdba903357ffc22937917926d3` | 8805 |

## H-EED-1 — Two-signal consensus fade (agreement filter)

**Claim:** Consensus swing-fade entries (fade side == model side), held to resolution, are net-positive after official Kalshi taker fees.

**Verdict: `LOW_N`** — n=21, net=$2.2907, mean/trade=$0.1091, win rate=0.5238 (Wilson95 0.3237–0.7166), fees=$0.2643.

Universe accounting: {"alertsTotal":338,"uniqueTickers":78,"excludedDirection":0,"excludedModel":0,"excludedPrice":0,"pendingUnresolved":57,"resolvedUniverse":21,"agreementTrades":21,"b1PricedRows":21}

| Gate | Result |
|---|---|
| sampleGate | false |
| topicBreadth | false |
| bootstrapCiAboveZero | false |
| permutationP_lt_005 | false |
| oosPositive | true |
| looNoSignFlip | true |
| survivesSlip1 | true |
| survivesSlip2 | true |

- Bootstrap (seed 5577, 2000 reps): mean $0.1049, 95% CI [$-0.1428, $0.338]
- Permutation (seed 5578, 2000 reps): actual $2.2907, null mean $-0.1819, p=0.1845
- Walk-forward halves: train n=10 net $-0.5214 → test n=11 net $2.8121 (OOS positive: true)
- Leave-one-topic-out: sign flips when removed: none
- Topic breadth: {"crypto":16,"gas":5} (max share 0.7619, ok=false)
- Cost stress: +1¢ → net $2.0807; +2¢ → net $1.8707

Controls:

- B1_fade_only: n=21 net=$2.2907 mean=$0.1091 — full deduped resolved universe, fade side, recorded-last-price basis (erratum §1)
- B2_model_only: n=21 net=$2.2907 mean=$0.1091 — full deduped resolved universe, model side at model price
- B3: coin-flip null scored by the permutation test

Agreement diagnostic: 21/21 resolved deduped alerts are consensus (1), Wilson95 [0.8454, 1].
> **Structural note:** model.side is DEFINED as the fade side by modelScore() in scripts/kalshi/lib.mjs (side = d > 0 ? no : yes), so agreement holds by construction whenever direction is up/down. The filter is vacuous on this data: H-EED-1 is effectively the plain fade rule held to resolution. Recorded as a structural finding, not evidence.

## H-EED-2 — Liquidity-filtered swing fade on settled candlesticks

**Claim:** First ≥$0.10 bar-to-bar swing with volume in the topic top tercile, fade side at next-bar ask (spread ≤ $0.06), held to resolution, is net-positive after taker fees.

**Verdict: `REJECTED`** — n=34, net=$1.903, mean/trade=$0.056, win rate=0.4118 (Wilson95 0.2637–0.5778), fees=$0.395.

Universe accounting: {"marketsTotal":376,"strictWithResult":356,"trades":34,"excluded":{"noSwing":128,"volume":172,"other":22},"datasetStats":{"totalBars":9423,"marketsStored":376,"earliestSettlementIso":"2026-01-01T06:30:28.000Z","latestSettlementIso":"2026-12-16T05:56:34.000Z"}}

| Gate | Result |
|---|---|
| sampleGate | true |
| topicBreadth | true |
| bootstrapCiAboveZero | false |
| permutationP_lt_005 | false |
| oosPositive | true |
| looNoSignFlip | true |
| survivesSlip1 | true |
| survivesSlip2 | true |
| filterRobustnessNoSignFlip | true |

- Bootstrap (seed 5579, 2000 reps): mean $0.0545, 95% CI [$-0.1263, $0.2367]
- Permutation (seed 5580, 2000 reps): actual $1.903, null mean $-0.456, p=0.2245
- Walk-forward halves: train n=17 net $-0.1865 → test n=17 net $2.0895 (OOS positive: true)
- Leave-one-topic-out: sign flips when removed: none
- Topic breadth: {"gas":13,"culture":12,"crypto":9} (max share 0.3824, ok=true)
- Cost stress: +1¢ → net $1.563; +2¢ → net $1.223
- Filter robustness (item 8): full-data OOS n=17 net $2.0895; fold-derived OOS n=36 net $2.55; signFlipped=false

Controls:

- B1_unfiltered_fade: n=111 net=$3.3705 mean=$0.0304 — same first-swing trigger, no volume filter
- B2_momentum: n=34 net=$-3.2888 mean=$-0.0967 — same trigger + filter, opposite (moved) side

## Vigorous critique

- STRUCTURAL: the "agreement filter" of H-EED-1 is vacuous — model.side is defined as the fade side in scripts/kalshi/lib.mjs modelScore() (side = d > 0 ? no : yes), so agreement holds by construction. H-EED-1 therefore tests the plain fade rule held to resolution on n deduped resolved alerts; a non-vacuous consensus test would need a side signal independent of the swing, which this repo does not produce.
- Sample sizes at run time: H-EED-1 n=21, H-EED-2 n=34; promotion gate is N>=30.
- H-EED-1 is under-powered (n=21): the frozen sample gate caps the verdict at LOW_N; a positive sign at this N proves nothing — every prior session hit the same wall.
- Multiple comparisons: this is the fourth independent hypothesis family in this repo; raw p-values are reported and a lone p<0.05 would not constitute discovery without prospective confirmation.
- Fees use the frozen standard taker formula without series overrides (erratum §3); any fee-free series present makes reported costs conservative (higher than actual).
- H-EED-1 entries are the model ask at alert time — an observed quote, but fills are assumed at that price with no queue/latency model; the ±1¢/±2¢ stress is the only slippage model.
- H-EED-1 agreement entries exist only where the model and the swing agree; the resolved universe is still tiny, so the agreement rate itself has a wide Wilson interval.
- H-EED-2 volume terciles are computed in-sample by the frozen rule; battery item 8 re-derives them on the first chronological half to check the filter definition is not overfit.
- H-EED-2 uses one swing per market (first eligible), which avoids overlapping positions but discards later swings; results do not generalize to multi-entry scaling.
- Demo-exchange prices are noisy (known F-17) and do not imply production-market behaviour; nothing here is deployable without prospective confirmation via the paper-run loop.
- Resolutions are taken only from recorded Kalshi results; unresolved candidates stay in the accounting as pending and are never scored.

## Prior art (for comparison)

- `data/strategy-lab/report.json`: swing-fade on tick data: permutation p=0.080, CI includes 0 -> NOT ROBUST
- `research/strategy-lab-82e871ee`: candlestick variants REJECTED; calibration near-random
- `data/live/strategy-lab.json`: H0-H6: 4 INSUFFICIENT_SAMPLE, 2 PROMISING_LOW_N, 1 REJECTED

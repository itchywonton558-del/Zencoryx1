# Session eed557b7 — pre-registered lab report

- Generated: 2026-12-18T07:19:42.000Z (deterministic run; seeds fixed)
- Pre-registration: `scripts/session-eed557b7/HYPOTHESIS.md`
- Environment: Kalshi **demo** — https://docs.kalshi.com/getting_started/demo_env
- Fee formula: round_up(0.07 * P * (1 - P)) per contract, $0.0001 units (Kalshi Fee Schedule, July 7 2026)

## Inputs (SHA-256)

| File | SHA-256 | Bytes |
|---|---|---|
| `data/live/alerts.json` | `208dc170eb98915d939c366bce4a87f82be7b5013a3edded6d1556a2fb80af43` | 653433 |
| `data/live/resolutions.json` | `8a7abf3d978dafdcd91d404da3b985e6d081cba4bdfe82ced7638e2126289a26` | 72149 |
| `docs/strategy-lab/data/history-dataset.json` | `2f13c803ad6df742ea0f691605b223c3e4c1755af22eed0a2848701c44b325b0` | 1073336 |
| `scripts/session-eed557b7/HYPOTHESIS.md` | `f246f16b5c85be0b80061ba6dcd46ba0d1a993bdba903357ffc22937917926d3` | 8805 |

## H-EED-1 — Two-signal consensus fade (agreement filter)

**Claim:** Consensus swing-fade entries (fade side == model side), held to resolution, are net-positive after official Kalshi taker fees.

**Verdict: `LOW_N`** — n=30, net=$8.9508, mean/trade=$0.2984, win rate=0.5667 (Wilson95 0.392–0.7262), fees=$0.2792.

Universe accounting: {"alertsTotal":400,"uniqueTickers":95,"excludedDirection":0,"excludedModel":0,"excludedPrice":0,"pendingUnresolved":65,"resolvedUniverse":30,"agreementTrades":30,"b1PricedRows":30}

| Gate | Result |
|---|---|
| sampleGate | true |
| topicBreadth | false |
| bootstrapCiAboveZero | true |
| permutationP_lt_005 | true |
| oosPositive | true |
| looNoSignFlip | true |
| survivesSlip1 | true |
| survivesSlip2 | true |

- Bootstrap (seed 5577, 2000 reps): mean $0.2967, 95% CI [$0.0884, $0.4935]
- Permutation (seed 5578, 2000 reps): actual $8.9508, null mean $-0.0772, p=0.0045
- Walk-forward halves: train n=15 net $-0.4005 → test n=15 net $9.3513 (OOS positive: true)
- Leave-one-topic-out: sign flips when removed: none
- Topic breadth: {"crypto":12,"gas":18} (max share 0.6, ok=false)
- Cost stress: +1¢ → net $8.6508; +2¢ → net $8.3508

Controls:

- B1_fade_only: n=30 net=$8.9508 mean=$0.2984 — full deduped resolved universe, fade side, recorded-last-price basis (erratum §1)
- B2_model_only: n=30 net=$8.9508 mean=$0.2984 — full deduped resolved universe, model side at model price
- B3: coin-flip null scored by the permutation test

Agreement diagnostic: 30/30 resolved deduped alerts are consensus (1), Wilson95 [0.8865, 1].
> **Structural note:** model.side is DEFINED as the fade side by modelScore() in scripts/kalshi/lib.mjs (side = d > 0 ? no : yes), so agreement holds by construction whenever direction is up/down. The filter is vacuous on this data: H-EED-1 is effectively the plain fade rule held to resolution. Recorded as a structural finding, not evidence.

## H-EED-2 — Liquidity-filtered swing fade on settled candlesticks

**Claim:** First ≥$0.10 bar-to-bar swing with volume in the topic top tercile, fade side at next-bar ask (spread ≤ $0.06), held to resolution, is net-positive after taker fees.

**Verdict: `REJECTED`** — n=35, net=$-1.3037, mean/trade=$-0.0372, win rate=0.3429 (Wilson95 0.2083–0.5085), fees=$0.4197.

Universe accounting: {"marketsTotal":379,"strictWithResult":357,"trades":35,"excluded":{"noSwing":136,"volume":170,"other":16},"datasetStats":{"totalBars":9077,"marketsStored":379,"earliestSettlementIso":"2026-01-01T06:30:28.000Z","latestSettlementIso":"2026-12-18T05:30:03.000Z"}}

| Gate | Result |
|---|---|
| sampleGate | true |
| topicBreadth | true |
| bootstrapCiAboveZero | false |
| permutationP_lt_005 | false |
| oosPositive | false |
| looNoSignFlip | false |
| survivesSlip1 | false |
| survivesSlip2 | false |
| filterRobustnessNoSignFlip | false |

- Bootstrap (seed 5579, 2000 reps): mean $-0.0374, 95% CI [$-0.2083, $0.1387]
- Permutation (seed 5580, 2000 reps): actual $-1.3037, null mean $-0.3537, p=0.6125
- Walk-forward halves: train n=17 net $-1.1039 → test n=18 net $-0.1998 (OOS positive: false)
- Leave-one-topic-out: sign flips when removed: crypto, culture, gas
- Topic breadth: {"gas":13,"culture":12,"crypto":10} (max share 0.3714, ok=true)
- Cost stress: +1¢ → net $-1.6537; +2¢ → net $-2.0037
- Filter robustness (item 8): full-data OOS n=18 net $-0.1998; fold-derived OOS n=31 net $0.6511; signFlipped=true

Controls:

- B1_unfiltered_fade: n=101 net=$1.2909 mean=$0.0128 — same first-swing trigger, no volume filter
- B2_momentum: n=35 net=$-0.1519 mean=$-0.0043 — same trigger + filter, opposite (moved) side

## Vigorous critique

- STRUCTURAL: the "agreement filter" of H-EED-1 is vacuous — model.side is defined as the fade side in scripts/kalshi/lib.mjs modelScore() (side = d > 0 ? no : yes), so agreement holds by construction. H-EED-1 therefore tests the plain fade rule held to resolution on n deduped resolved alerts; a non-vacuous consensus test would need a side signal independent of the swing, which this repo does not produce.
- Sample sizes at run time: H-EED-1 n=30, H-EED-2 n=35; promotion gate is N>=30.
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

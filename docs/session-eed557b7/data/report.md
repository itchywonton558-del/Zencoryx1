# Session eed557b7 — pre-registered lab report

- Generated: 2026-12-16T19:30:25.665Z (deterministic run; seeds fixed)
- Pre-registration: `scripts/session-eed557b7/HYPOTHESIS.md`
- Environment: Kalshi **demo** — https://docs.kalshi.com/getting_started/demo_env
- Fee formula: round_up(0.07 * P * (1 - P)) per contract, $0.0001 units (Kalshi Fee Schedule, July 7 2026)

## Inputs (SHA-256)

| File | SHA-256 | Bytes |
|---|---|---|
| `data/live/alerts.json` | `f95f7001f313c20cf81a566f35cfcdc6a260e5e81a73f83b87c3052432ae9ba2` | 628966 |
| `data/live/resolutions.json` | `f34b8407bb39314fa724f47cfd1ea5622527198e426ee7478290bfccc570b0f4` | 62844 |
| `docs/strategy-lab/data/history-dataset.json` | `12795ff6c5a6b25d3c24a6b75928ff64730683f094af9339d8b6816c8a534bbb` | 1095483 |
| `scripts/session-eed557b7/HYPOTHESIS.md` | `f246f16b5c85be0b80061ba6dcd46ba0d1a993bdba903357ffc22937917926d3` | 8805 |

## H-EED-1 — Two-signal consensus fade (agreement filter)

**Claim:** Consensus swing-fade entries (fade side == model side), held to resolution, are net-positive after official Kalshi taker fees.

**Verdict: `LOW_N`** — n=23, net=$1.3532, mean/trade=$0.0588, win rate=0.4783 (Wilson95 0.2924–0.6704), fees=$0.2868.

Universe accounting: {"alertsTotal":370,"uniqueTickers":81,"excludedDirection":0,"excludedModel":0,"excludedPrice":0,"pendingUnresolved":58,"resolvedUniverse":23,"agreementTrades":23,"b1PricedRows":23}

| Gate | Result |
|---|---|
| sampleGate | false |
| topicBreadth | false |
| bootstrapCiAboveZero | false |
| permutationP_lt_005 | false |
| oosPositive | true |
| looNoSignFlip | false |
| survivesSlip1 | true |
| survivesSlip2 | true |

- Bootstrap (seed 5577, 2000 reps): mean $0.0558, 95% CI [$-0.189, $0.2871]
- Permutation (seed 5578, 2000 reps): actual $1.3532, null mean $-0.3182, p=0.285
- Walk-forward halves: train n=11 net $-1.3038 → test n=12 net $2.657 (OOS positive: true)
- Leave-one-topic-out: sign flips when removed: crypto
- Topic breadth: {"crypto":16,"gas":7} (max share 0.6957, ok=false)
- Cost stress: +1¢ → net $1.1232; +2¢ → net $0.8932

Controls:

- B1_fade_only: n=23 net=$1.3532 mean=$0.0588 — full deduped resolved universe, fade side, recorded-last-price basis (erratum §1)
- B2_model_only: n=23 net=$1.3532 mean=$0.0588 — full deduped resolved universe, model side at model price
- B3: coin-flip null scored by the permutation test

Agreement diagnostic: 23/23 resolved deduped alerts are consensus (1), Wilson95 [0.8569, 1].
> **Structural note:** model.side is DEFINED as the fade side by modelScore() in scripts/kalshi/lib.mjs (side = d > 0 ? no : yes), so agreement holds by construction whenever direction is up/down. The filter is vacuous on this data: H-EED-1 is effectively the plain fade rule held to resolution. Recorded as a structural finding, not evidence.

## H-EED-2 — Liquidity-filtered swing fade on settled candlesticks

**Claim:** First ≥$0.10 bar-to-bar swing with volume in the topic top tercile, fade side at next-bar ask (spread ≤ $0.06), held to resolution, is net-positive after taker fees.

**Verdict: `REJECTED`** — n=41, net=$-0.9138, mean/trade=$-0.0223, win rate=0.3902 (Wilson95 0.2566–0.5427), fees=$0.5438.

Universe accounting: {"marketsTotal":376,"strictWithResult":355,"trades":41,"excluded":{"noSwing":128,"volume":164,"other":22},"datasetStats":{"totalBars":9368,"marketsStored":376,"earliestSettlementIso":"2026-01-01T06:30:28.000Z","latestSettlementIso":"2026-12-16T17:15:06.000Z"}}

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
| filterRobustnessNoSignFlip | true |

- Bootstrap (seed 5579, 2000 reps): mean $-0.0232, 95% CI [$-0.1775, $0.139]
- Permutation (seed 5580, 2000 reps): actual $-0.9138, null mean $-0.6387, p=0.5325
- Walk-forward halves: train n=20 net $0.203 → test n=21 net $-1.1168 (OOS positive: false)
- Leave-one-topic-out: sign flips when removed: crypto, culture, gas
- Topic breadth: {"gas":13,"culture":12,"crypto":16} (max share 0.3902, ok=true)
- Cost stress: +1¢ → net $-1.3238; +2¢ → net $-1.7338
- Filter robustness (item 8): full-data OOS n=21 net $-1.1168; fold-derived OOS n=35 net $-1.0252; signFlipped=false

Controls:

- B1_unfiltered_fade: n=105 net=$2.3325 mean=$0.0222 — same first-swing trigger, no volume filter
- B2_momentum: n=41 net=$-0.8594 mean=$-0.021 — same trigger + filter, opposite (moved) side

## Vigorous critique

- STRUCTURAL: the "agreement filter" of H-EED-1 is vacuous — model.side is defined as the fade side in scripts/kalshi/lib.mjs modelScore() (side = d > 0 ? no : yes), so agreement holds by construction. H-EED-1 therefore tests the plain fade rule held to resolution on n deduped resolved alerts; a non-vacuous consensus test would need a side signal independent of the swing, which this repo does not produce.
- Sample sizes at run time: H-EED-1 n=23, H-EED-2 n=41; promotion gate is N>=30.
- H-EED-1 is under-powered (n=23): the frozen sample gate caps the verdict at LOW_N; a positive sign at this N proves nothing — every prior session hit the same wall.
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

# Session eed557b7 — pre-registered lab report

- Generated: 2026-12-19T05:26:11.888Z (deterministic run; seeds fixed)
- Pre-registration: `scripts/session-eed557b7/HYPOTHESIS.md`
- Environment: Kalshi **demo** — https://docs.kalshi.com/getting_started/demo_env
- Fee formula: round_up(0.07 * P * (1 - P)) per contract, $0.0001 units (Kalshi Fee Schedule, July 7 2026)

## Inputs (SHA-256)

| File | SHA-256 | Bytes |
|---|---|---|
| `data/live/alerts.json` | `e23c50d556fc2128ec7d16f28f882103a3d8d380caa5b29cee1f97a7ef8578e3` | 654926 |
| `data/live/resolutions.json` | `67929c15fe41082b6014fbb2be4c0b25228ed3039270be71a02e00bf2f070800` | 82628 |
| `docs/strategy-lab/data/history-dataset.json` | `cf0c787783cc2cc5cb4654d5cd1ee58972bd306648ac154b8be3ae6f5e05ddf9` | 1086886 |
| `scripts/session-eed557b7/HYPOTHESIS.md` | `f246f16b5c85be0b80061ba6dcd46ba0d1a993bdba903357ffc22937917926d3` | 8805 |

## H-EED-1 — Two-signal consensus fade (agreement filter)

**Claim:** Consensus swing-fade entries (fade side == model side), held to resolution, are net-positive after official Kalshi taker fees.

**Verdict: `ROBUST`** — n=35, net=$11.6307, mean/trade=$0.3323, win rate=0.6 (Wilson95 0.4357–0.7445), fees=$0.3248.

Universe accounting: {"alertsTotal":400,"uniqueTickers":110,"excludedDirection":0,"excludedModel":0,"excludedPrice":0,"pendingUnresolved":75,"resolvedUniverse":35,"agreementTrades":35,"b1PricedRows":35}

| Gate | Result |
|---|---|
| sampleGate | true |
| topicBreadth | true |
| bootstrapCiAboveZero | true |
| permutationP_lt_005 | true |
| oosPositive | true |
| looNoSignFlip | true |
| survivesSlip1 | true |
| survivesSlip2 | true |

- Bootstrap (seed 5577, 2000 reps): mean $0.334, 95% CI [$0.1631, $0.5098]
- Permutation (seed 5578, 2000 reps): actual $11.6307, null mean $-0.2691, p=0.001
- Walk-forward halves: train n=17 net $5.1615 → test n=18 net $6.4692 (OOS positive: true)
- Leave-one-topic-out: sign flips when removed: none
- Topic breadth: {"crypto":13,"culture":3,"gas":19} (max share 0.5429, ok=true)
- Cost stress: +1¢ → net $11.2807; +2¢ → net $10.9307

Controls:

- B1_fade_only: n=35 net=$11.6307 mean=$0.3323 — full deduped resolved universe, fade side, recorded-last-price basis (erratum §1)
- B2_model_only: n=35 net=$11.6307 mean=$0.3323 — full deduped resolved universe, model side at model price
- B3: coin-flip null scored by the permutation test

Agreement diagnostic: 35/35 resolved deduped alerts are consensus (1), Wilson95 [0.9011, 1].
> **Structural note:** model.side is DEFINED as the fade side by modelScore() in scripts/kalshi/lib.mjs (side = d > 0 ? no : yes), so agreement holds by construction whenever direction is up/down. The filter is vacuous on this data: H-EED-1 is effectively the plain fade rule held to resolution. Recorded as a structural finding, not evidence.

## H-EED-2 — Liquidity-filtered swing fade on settled candlesticks

**Claim:** First ≥$0.10 bar-to-bar swing with volume in the topic top tercile, fade side at next-bar ask (spread ≤ $0.06), held to resolution, is net-positive after taker fees.

**Verdict: `REJECTED`** — n=41, net=$-1.7615, mean/trade=$-0.043, win rate=0.3171 (Wilson95 0.1956–0.4698), fees=$0.5135.

Universe accounting: {"marketsTotal":383,"strictWithResult":360,"trades":41,"excluded":{"noSwing":119,"volume":184,"other":16},"datasetStats":{"totalBars":9164,"marketsStored":383,"earliestSettlementIso":"2026-01-01T06:30:28.000Z","latestSettlementIso":"2026-12-19T05:15:02.000Z"}}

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

- Bootstrap (seed 5579, 2000 reps): mean $-0.0427, 95% CI [$-0.2008, $0.1206]
- Permutation (seed 5580, 2000 reps): actual $-1.7615, null mean $-0.4094, p=0.65
- Walk-forward halves: train n=20 net $-0.6427 → test n=21 net $-1.1188 (OOS positive: false)
- Leave-one-topic-out: sign flips when removed: crypto, culture, gas
- Topic breadth: {"culture":12,"gas":12,"crypto":17} (max share 0.4146, ok=true)
- Cost stress: +1¢ → net $-2.1715; +2¢ → net $-2.5815
- Filter robustness (item 8): full-data OOS n=21 net $-1.1188; fold-derived OOS n=36 net $-1.1742; signFlipped=false

Controls:

- B1_unfiltered_fade: n=108 net=$-0.052 mean=$-0.0005 — same first-swing trigger, no volume filter
- B2_momentum: n=41 net=$0.0273 mean=$0.0007 — same trigger + filter, opposite (moved) side

## Vigorous critique

- STRUCTURAL: the "agreement filter" of H-EED-1 is vacuous — model.side is defined as the fade side in scripts/kalshi/lib.mjs modelScore() (side = d > 0 ? no : yes), so agreement holds by construction. H-EED-1 therefore tests the plain fade rule held to resolution on n deduped resolved alerts; a non-vacuous consensus test would need a side signal independent of the swing, which this repo does not produce.
- Sample sizes at run time: H-EED-1 n=35, H-EED-2 n=41; promotion gate is N>=30.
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

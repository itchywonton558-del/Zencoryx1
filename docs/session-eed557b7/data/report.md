# Session eed557b7 — pre-registered lab report

- Generated: 2026-12-18T23:56:43.063Z (deterministic run; seeds fixed)
- Pre-registration: `scripts/session-eed557b7/HYPOTHESIS.md`
- Environment: Kalshi **demo** — https://docs.kalshi.com/getting_started/demo_env
- Fee formula: round_up(0.07 * P * (1 - P)) per contract, $0.0001 units (Kalshi Fee Schedule, July 7 2026)

## Inputs (SHA-256)

| File | SHA-256 | Bytes |
|---|---|---|
| `data/live/alerts.json` | `b1657c0c767726987adcaa6db1f036c8e53d6ecd15b10d4ad538ab575a076b2f` | 643578 |
| `data/live/resolutions.json` | `fbf0ecaadfbb069d0b6ba0c20bac0f410947f0c50a2ae9c834aaabca3d30f6d8` | 81635 |
| `docs/strategy-lab/data/history-dataset.json` | `ff34a43354a0de30c072f8b03305dc57873b563a73aeccf79a511b0a463084be` | 1073174 |
| `scripts/session-eed557b7/HYPOTHESIS.md` | `f246f16b5c85be0b80061ba6dcd46ba0d1a993bdba903357ffc22937917926d3` | 8805 |

## H-EED-1 — Two-signal consensus fade (agreement filter)

**Claim:** Consensus swing-fade entries (fade side == model side), held to resolution, are net-positive after official Kalshi taker fees.

**Verdict: `ROBUST`** — n=33, net=$11.4716, mean/trade=$0.3476, win rate=0.6061 (Wilson95 0.4368–0.7532), fees=$0.2939.

Universe accounting: {"alertsTotal":400,"uniqueTickers":108,"excludedDirection":0,"excludedModel":0,"excludedPrice":0,"pendingUnresolved":75,"resolvedUniverse":33,"agreementTrades":33,"b1PricedRows":33}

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

- Bootstrap (seed 5577, 2000 reps): mean $0.3464, 95% CI [$0.1727, $0.5234]
- Permutation (seed 5578, 2000 reps): actual $11.4716, null mean $-0.1313, p=0
- Walk-forward halves: train n=16 net $4.8654 → test n=17 net $6.6062 (OOS positive: true)
- Leave-one-topic-out: sign flips when removed: none
- Topic breadth: {"culture":3,"crypto":13,"gas":17} (max share 0.5152, ok=true)
- Cost stress: +1¢ → net $11.1416; +2¢ → net $10.8116

Controls:

- B1_fade_only: n=33 net=$11.4716 mean=$0.3476 — full deduped resolved universe, fade side, recorded-last-price basis (erratum §1)
- B2_model_only: n=33 net=$11.4716 mean=$0.3476 — full deduped resolved universe, model side at model price
- B3: coin-flip null scored by the permutation test

Agreement diagnostic: 33/33 resolved deduped alerts are consensus (1), Wilson95 [0.8957, 1].
> **Structural note:** model.side is DEFINED as the fade side by modelScore() in scripts/kalshi/lib.mjs (side = d > 0 ? no : yes), so agreement holds by construction whenever direction is up/down. The filter is vacuous on this data: H-EED-1 is effectively the plain fade rule held to resolution. Recorded as a structural finding, not evidence.

## H-EED-2 — Liquidity-filtered swing fade on settled candlesticks

**Claim:** First ≥$0.10 bar-to-bar swing with volume in the topic top tercile, fade side at next-bar ask (spread ≤ $0.06), held to resolution, is net-positive after taker fees.

**Verdict: `REJECTED`** — n=40, net=$-0.261, mean/trade=$-0.0065, win rate=0.35 (Wilson95 0.2213–0.5049), fees=$0.491.

Universe accounting: {"marketsTotal":377,"strictWithResult":354,"trades":40,"excluded":{"noSwing":130,"volume":167,"other":17},"datasetStats":{"totalBars":9039,"marketsStored":377,"earliestSettlementIso":"2026-01-01T06:30:28.000Z","latestSettlementIso":"2026-12-18T22:00:05.000Z"}}

| Gate | Result |
|---|---|
| sampleGate | true |
| topicBreadth | true |
| bootstrapCiAboveZero | false |
| permutationP_lt_005 | false |
| oosPositive | true |
| looNoSignFlip | false |
| survivesSlip1 | false |
| survivesSlip2 | false |
| filterRobustnessNoSignFlip | true |

- Bootstrap (seed 5579, 2000 reps): mean $-0.0046, 95% CI [$-0.1572, $0.1615]
- Permutation (seed 5580, 2000 reps): actual $-0.261, null mean $-0.5282, p=0.47
- Walk-forward halves: train n=20 net $-0.6427 → test n=20 net $0.3817 (OOS positive: true)
- Leave-one-topic-out: sign flips when removed: crypto, culture, gas
- Topic breadth: {"culture":12,"gas":12,"crypto":16} (max share 0.4, ok=true)
- Cost stress: +1¢ → net $-0.661; +2¢ → net $-1.061
- Filter robustness (item 8): full-data OOS n=20 net $0.3817; fold-derived OOS n=32 net $1.9054; signFlipped=false

Controls:

- B1_unfiltered_fade: n=103 net=$3.6049 mean=$0.035 — same first-swing trigger, no volume filter
- B2_momentum: n=40 net=$-1.3932 mean=$-0.0348 — same trigger + filter, opposite (moved) side

## Vigorous critique

- STRUCTURAL: the "agreement filter" of H-EED-1 is vacuous — model.side is defined as the fade side in scripts/kalshi/lib.mjs modelScore() (side = d > 0 ? no : yes), so agreement holds by construction. H-EED-1 therefore tests the plain fade rule held to resolution on n deduped resolved alerts; a non-vacuous consensus test would need a side signal independent of the swing, which this repo does not produce.
- Sample sizes at run time: H-EED-1 n=33, H-EED-2 n=40; promotion gate is N>=30.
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

# Session eed557b7 — pre-registered lab report

- Generated: 2026-12-17T14:39:47.403Z (deterministic run; seeds fixed)
- Pre-registration: `scripts/session-eed557b7/HYPOTHESIS.md`
- Environment: Kalshi **demo** — https://docs.kalshi.com/getting_started/demo_env
- Fee formula: round_up(0.07 * P * (1 - P)) per contract, $0.0001 units (Kalshi Fee Schedule, July 7 2026)

## Inputs (SHA-256)

| File | SHA-256 | Bytes |
|---|---|---|
| `data/live/alerts.json` | `eb69173d113f36c46aa0d50468efe99bdd1ccd245272d972f96f451836fc282e` | 675628 |
| `data/live/resolutions.json` | `dce6b2858c5e0d854b09c94063110faa6aa19f986132c5bacc8a2f1b7d7d2162` | 66890 |
| `docs/strategy-lab/data/history-dataset.json` | `a360d94886faa060c756eef88f9c32dce565837f7e8503b2bdbfc4a6ae30eb8d` | 1090963 |
| `scripts/session-eed557b7/HYPOTHESIS.md` | `f246f16b5c85be0b80061ba6dcd46ba0d1a993bdba903357ffc22937917926d3` | 8805 |

## H-EED-1 — Two-signal consensus fade (agreement filter)

**Claim:** Consensus swing-fade entries (fade side == model side), held to resolution, are net-positive after official Kalshi taker fees.

**Verdict: `LOW_N`** — n=29, net=$4.0545, mean/trade=$0.1398, win rate=0.4828 (Wilson95 0.3139–0.6557), fees=$0.3055.

Universe accounting: {"alertsTotal":400,"uniqueTickers":98,"excludedDirection":0,"excludedModel":0,"excludedPrice":0,"pendingUnresolved":69,"resolvedUniverse":29,"agreementTrades":29,"b1PricedRows":29}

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

- Bootstrap (seed 5577, 2000 reps): mean $0.1356, 95% CI [$-0.0824, $0.3481]
- Permutation (seed 5578, 2000 reps): actual $4.0545, null mean $-0.1574, p=0.1005
- Walk-forward halves: train n=14 net $-2.0788 → test n=15 net $6.1333 (OOS positive: true)
- Leave-one-topic-out: sign flips when removed: none
- Topic breadth: {"crypto":16,"gas":13} (max share 0.5517, ok=false)
- Cost stress: +1¢ → net $3.7645; +2¢ → net $3.4745

Controls:

- B1_fade_only: n=29 net=$4.0545 mean=$0.1398 — full deduped resolved universe, fade side, recorded-last-price basis (erratum §1)
- B2_model_only: n=29 net=$4.0545 mean=$0.1398 — full deduped resolved universe, model side at model price
- B3: coin-flip null scored by the permutation test

Agreement diagnostic: 29/29 resolved deduped alerts are consensus (1), Wilson95 [0.883, 1].
> **Structural note:** model.side is DEFINED as the fade side by modelScore() in scripts/kalshi/lib.mjs (side = d > 0 ? no : yes), so agreement holds by construction whenever direction is up/down. The filter is vacuous on this data: H-EED-1 is effectively the plain fade rule held to resolution. Recorded as a structural finding, not evidence.

## H-EED-2 — Liquidity-filtered swing fade on settled candlesticks

**Claim:** First ≥$0.10 bar-to-bar swing with volume in the topic top tercile, fade side at next-bar ask (spread ≤ $0.06), held to resolution, is net-positive after taker fees.

**Verdict: `REJECTED`** — n=41, net=$-0.2524, mean/trade=$-0.0062, win rate=0.3902 (Wilson95 0.2566–0.5427), fees=$0.5164.

Universe accounting: {"marketsTotal":372,"strictWithResult":351,"trades":41,"excluded":{"noSwing":136,"volume":152,"other":22},"datasetStats":{"totalBars":9326,"marketsStored":372,"earliestSettlementIso":"2026-01-01T06:30:28.000Z","latestSettlementIso":"2026-12-17T13:15:05.000Z"}}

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

- Bootstrap (seed 5579, 2000 reps): mean $-0.0077, 95% CI [$-0.1571, $0.1466]
- Permutation (seed 5580, 2000 reps): actual $-0.2524, null mean $-0.5395, p=0.466
- Walk-forward halves: train n=20 net $0.203 → test n=21 net $-0.4554 (OOS positive: false)
- Leave-one-topic-out: sign flips when removed: crypto, culture, gas
- Topic breadth: {"gas":13,"culture":12,"crypto":16} (max share 0.3902, ok=true)
- Cost stress: +1¢ → net $-0.6624; +2¢ → net $-1.0724
- Filter robustness (item 8): full-data OOS n=21 net $-0.4554; fold-derived OOS n=34 net $-1.3766; signFlipped=false

Controls:

- B1_unfiltered_fade: n=105 net=$1.6973 mean=$0.0162 — same first-swing trigger, no volume filter
- B2_momentum: n=41 net=$-1.4466 mean=$-0.0353 — same trigger + filter, opposite (moved) side

## Vigorous critique

- STRUCTURAL: the "agreement filter" of H-EED-1 is vacuous — model.side is defined as the fade side in scripts/kalshi/lib.mjs modelScore() (side = d > 0 ? no : yes), so agreement holds by construction. H-EED-1 therefore tests the plain fade rule held to resolution on n deduped resolved alerts; a non-vacuous consensus test would need a side signal independent of the swing, which this repo does not produce.
- Sample sizes at run time: H-EED-1 n=29, H-EED-2 n=41; promotion gate is N>=30.
- H-EED-1 is under-powered (n=29): the frozen sample gate caps the verdict at LOW_N; a positive sign at this N proves nothing — every prior session hit the same wall.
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

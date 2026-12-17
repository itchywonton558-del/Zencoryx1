# Session eed557b7 — pre-registered lab report

- Generated: 2026-12-17T07:22:56.599Z (deterministic run; seeds fixed)
- Pre-registration: `scripts/session-eed557b7/HYPOTHESIS.md`
- Environment: Kalshi **demo** — https://docs.kalshi.com/getting_started/demo_env
- Fee formula: round_up(0.07 * P * (1 - P)) per contract, $0.0001 units (Kalshi Fee Schedule, July 7 2026)

## Inputs (SHA-256)

| File | SHA-256 | Bytes |
|---|---|---|
| `data/live/alerts.json` | `968b75a765094abcf2a0c98a0e94698c048a8090cdd515e441f098e41d093636` | 669935 |
| `data/live/resolutions.json` | `5934bf5e3435953c621a5d7cfd96b0859198cd27d64640085424543a67bb12e7` | 66361 |
| `docs/strategy-lab/data/history-dataset.json` | `e4ec71c3b8ba82d7fbd90672d8ef770d3688693864f66f2cc4b07346c8406c1b` | 1095735 |
| `scripts/session-eed557b7/HYPOTHESIS.md` | `f246f16b5c85be0b80061ba6dcd46ba0d1a993bdba903357ffc22937917926d3` | 8805 |

## H-EED-1 — Two-signal consensus fade (agreement filter)

**Claim:** Consensus swing-fade entries (fade side == model side), held to resolution, are net-positive after official Kalshi taker fees.

**Verdict: `LOW_N`** — n=29, net=$4.0545, mean/trade=$0.1398, win rate=0.4828 (Wilson95 0.3139–0.6557), fees=$0.3055.

Universe accounting: {"alertsTotal":400,"uniqueTickers":96,"excludedDirection":0,"excludedModel":0,"excludedPrice":0,"pendingUnresolved":67,"resolvedUniverse":29,"agreementTrades":29,"b1PricedRows":29}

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

**Verdict: `REJECTED`** — n=34, net=$-0.2128, mean/trade=$-0.0063, win rate=0.3824 (Wilson95 0.239–0.5496), fees=$0.3898.

Universe accounting: {"marketsTotal":372,"strictWithResult":351,"trades":34,"excluded":{"noSwing":132,"volume":162,"other":23},"datasetStats":{"totalBars":9369,"marketsStored":372,"earliestSettlementIso":"2026-01-01T06:30:28.000Z","latestSettlementIso":"2026-12-17T05:45:05.000Z"}}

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

- Bootstrap (seed 5579, 2000 reps): mean $-0.0068, 95% CI [$-0.1722, $0.158]
- Permutation (seed 5580, 2000 reps): actual $-0.2128, null mean $-0.4619, p=0.4595
- Walk-forward halves: train n=17 net $-0.1865 → test n=17 net $-0.0263 (OOS positive: false)
- Leave-one-topic-out: sign flips when removed: crypto, culture, gas
- Topic breadth: {"gas":13,"culture":12,"crypto":9} (max share 0.3824, ok=true)
- Cost stress: +1¢ → net $-0.5528; +2¢ → net $-0.8928
- Filter robustness (item 8): full-data OOS n=17 net $-0.0263; fold-derived OOS n=30 net $0.1001; signFlipped=true

Controls:

- B1_unfiltered_fade: n=105 net=$0.9206 mean=$0.0088 — same first-swing trigger, no volume filter
- B2_momentum: n=34 net=$-1.1554 mean=$-0.034 — same trigger + filter, opposite (moved) side

## Vigorous critique

- STRUCTURAL: the "agreement filter" of H-EED-1 is vacuous — model.side is defined as the fade side in scripts/kalshi/lib.mjs modelScore() (side = d > 0 ? no : yes), so agreement holds by construction. H-EED-1 therefore tests the plain fade rule held to resolution on n deduped resolved alerts; a non-vacuous consensus test would need a side signal independent of the swing, which this repo does not produce.
- Sample sizes at run time: H-EED-1 n=29, H-EED-2 n=34; promotion gate is N>=30.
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

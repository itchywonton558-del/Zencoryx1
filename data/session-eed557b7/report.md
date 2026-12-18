# Session eed557b7 — pre-registered lab report

- Generated: 2026-12-18T08:53:05.206Z (deterministic run; seeds fixed)
- Pre-registration: `scripts/session-eed557b7/HYPOTHESIS.md`
- Environment: Kalshi **demo** — https://docs.kalshi.com/getting_started/demo_env
- Fee formula: round_up(0.07 * P * (1 - P)) per contract, $0.0001 units (Kalshi Fee Schedule, July 7 2026)

## Inputs (SHA-256)

| File | SHA-256 | Bytes |
|---|---|---|
| `data/live/alerts.json` | `ccad8e89e181b493812a330fda1d6c408e7f6eb446017ff3bc08979e384a9cb3` | 642079 |
| `data/live/resolutions.json` | `a1caa1d901d544f1771278141ae62ebf6c71232fc9244649819b7b1298315ac3` | 73530 |
| `docs/strategy-lab/data/history-dataset.json` | `0f6606d09a29260159293c7b6ece92352814ea29026e47c0ddffc50cd4afe5ff` | 1068732 |
| `scripts/session-eed557b7/HYPOTHESIS.md` | `f246f16b5c85be0b80061ba6dcd46ba0d1a993bdba903357ffc22937917926d3` | 8805 |

## H-EED-1 — Two-signal consensus fade (agreement filter)

**Claim:** Consensus swing-fade entries (fade side == model side), held to resolution, are net-positive after official Kalshi taker fees.

**Verdict: `LOW_N`** — n=33, net=$9.9253, mean/trade=$0.3008, win rate=0.5455 (Wilson95 0.3799–0.7016), fees=$0.2852.

Universe accounting: {"alertsTotal":400,"uniqueTickers":109,"excludedDirection":0,"excludedModel":0,"excludedPrice":0,"pendingUnresolved":76,"resolvedUniverse":33,"agreementTrades":33,"b1PricedRows":33}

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

- Bootstrap (seed 5577, 2000 reps): mean $0.2962, 95% CI [$0.1024, $0.4786]
- Permutation (seed 5578, 2000 reps): actual $9.9253, null mean $-0.1564, p=0.002
- Walk-forward halves: train n=16 net $0.4564 → test n=17 net $9.4689 (OOS positive: true)
- Leave-one-topic-out: sign flips when removed: none
- Topic breadth: {"crypto":15,"gas":18} (max share 0.5455, ok=false)
- Cost stress: +1¢ → net $9.5953; +2¢ → net $9.2653

Controls:

- B1_fade_only: n=33 net=$9.9253 mean=$0.3008 — full deduped resolved universe, fade side, recorded-last-price basis (erratum §1)
- B2_model_only: n=33 net=$9.9253 mean=$0.3008 — full deduped resolved universe, model side at model price
- B3: coin-flip null scored by the permutation test

Agreement diagnostic: 33/33 resolved deduped alerts are consensus (1), Wilson95 [0.8957, 1].
> **Structural note:** model.side is DEFINED as the fade side by modelScore() in scripts/kalshi/lib.mjs (side = d > 0 ? no : yes), so agreement holds by construction whenever direction is up/down. The filter is vacuous on this data: H-EED-1 is effectively the plain fade rule held to resolution. Recorded as a structural finding, not evidence.

## H-EED-2 — Liquidity-filtered swing fade on settled candlesticks

**Claim:** First ≥$0.10 bar-to-bar swing with volume in the topic top tercile, fade side at next-bar ask (spread ≤ $0.06), held to resolution, is net-positive after taker fees.

**Verdict: `REJECTED`** — n=35, net=$-1.197, mean/trade=$-0.0342, win rate=0.3429 (Wilson95 0.2083–0.5085), fees=$0.423.

Universe accounting: {"marketsTotal":376,"strictWithResult":354,"trades":35,"excluded":{"noSwing":141,"volume":162,"other":16},"datasetStats":{"totalBars":9046,"marketsStored":376,"earliestSettlementIso":"2026-01-01T06:30:28.000Z","latestSettlementIso":"2026-12-18T07:30:05.000Z"}}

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

- Bootstrap (seed 5579, 2000 reps): mean $-0.0337, 95% CI [$-0.2154, $0.1449]
- Permutation (seed 5580, 2000 reps): actual $-1.197, null mean $-0.3195, p=0.6065
- Walk-forward halves: train n=17 net $-1.1039 → test n=18 net $-0.0931 (OOS positive: false)
- Leave-one-topic-out: sign flips when removed: crypto, culture, gas
- Topic breadth: {"gas":13,"culture":12,"crypto":10} (max share 0.3714, ok=true)
- Cost stress: +1¢ → net $-1.547; +2¢ → net $-1.897
- Filter robustness (item 8): full-data OOS n=18 net $-0.0931; fold-derived OOS n=31 net $1.1282; signFlipped=true

Controls:

- B1_unfiltered_fade: n=101 net=$1.768 mean=$0.0175 — same first-swing trigger, no volume filter
- B2_momentum: n=35 net=$-0.2651 mean=$-0.0076 — same trigger + filter, opposite (moved) side

## Vigorous critique

- STRUCTURAL: the "agreement filter" of H-EED-1 is vacuous — model.side is defined as the fade side in scripts/kalshi/lib.mjs modelScore() (side = d > 0 ? no : yes), so agreement holds by construction. H-EED-1 therefore tests the plain fade rule held to resolution on n deduped resolved alerts; a non-vacuous consensus test would need a side signal independent of the swing, which this repo does not produce.
- Sample sizes at run time: H-EED-1 n=33, H-EED-2 n=35; promotion gate is N>=30.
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

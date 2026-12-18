# Session eed557b7 — pre-registered lab report

- Generated: 2026-12-18T20:36:42.432Z (deterministic run; seeds fixed)
- Pre-registration: `scripts/session-eed557b7/HYPOTHESIS.md`
- Environment: Kalshi **demo** — https://docs.kalshi.com/getting_started/demo_env
- Fee formula: round_up(0.07 * P * (1 - P)) per contract, $0.0001 units (Kalshi Fee Schedule, July 7 2026)

## Inputs (SHA-256)

| File | SHA-256 | Bytes |
|---|---|---|
| `data/live/alerts.json` | `99e3491e48a7db22150904c84039462b587a926b219e32a15e3e99639575c64b` | 632449 |
| `data/live/resolutions.json` | `59b685ab5d1306569b5924ea80c730c241656f5635182ce892ec1e73ac2b2c03` | 74470 |
| `docs/strategy-lab/data/history-dataset.json` | `12a90ca25de4e3cddc7f3b2a95df200c95570d92367a1a2ff90736be1525d10b` | 1059655 |
| `scripts/session-eed557b7/HYPOTHESIS.md` | `f246f16b5c85be0b80061ba6dcd46ba0d1a993bdba903357ffc22937917926d3` | 8805 |

## H-EED-1 — Two-signal consensus fade (agreement filter)

**Claim:** Consensus swing-fade entries (fade side == model side), held to resolution, are net-positive after official Kalshi taker fees.

**Verdict: `LOW_N`** — n=28, net=$9.1686, mean/trade=$0.3274, win rate=0.5714 (Wilson95 0.3907–0.7349), fees=$0.2469.

Universe accounting: {"alertsTotal":400,"uniqueTickers":107,"excludedDirection":0,"excludedModel":0,"excludedPrice":0,"pendingUnresolved":79,"resolvedUniverse":28,"agreementTrades":28,"b1PricedRows":28}

| Gate | Result |
|---|---|
| sampleGate | false |
| topicBreadth | false |
| bootstrapCiAboveZero | true |
| permutationP_lt_005 | true |
| oosPositive | true |
| looNoSignFlip | true |
| survivesSlip1 | true |
| survivesSlip2 | true |

- Bootstrap (seed 5577, 2000 reps): mean $0.3277, 95% CI [$0.1307, $0.5184]
- Permutation (seed 5578, 2000 reps): actual $9.1686, null mean $-0.0999, p=0.0015
- Walk-forward halves: train n=14 net $2.5185 → test n=14 net $6.6501 (OOS positive: true)
- Leave-one-topic-out: sign flips when removed: none
- Topic breadth: {"gas":16,"crypto":12} (max share 0.5714, ok=false)
- Cost stress: +1¢ → net $8.8886; +2¢ → net $8.6086

Controls:

- B1_fade_only: n=28 net=$9.1686 mean=$0.3274 — full deduped resolved universe, fade side, recorded-last-price basis (erratum §1)
- B2_model_only: n=28 net=$9.1686 mean=$0.3274 — full deduped resolved universe, model side at model price
- B3: coin-flip null scored by the permutation test

Agreement diagnostic: 28/28 resolved deduped alerts are consensus (1), Wilson95 [0.8794, 1].
> **Structural note:** model.side is DEFINED as the fade side by modelScore() in scripts/kalshi/lib.mjs (side = d > 0 ? no : yes), so agreement holds by construction whenever direction is up/down. The filter is vacuous on this data: H-EED-1 is effectively the plain fade rule held to resolution. Recorded as a structural finding, not evidence.

## H-EED-2 — Liquidity-filtered swing fade on settled candlesticks

**Claim:** First ≥$0.10 bar-to-bar swing with volume in the topic top tercile, fade side at next-bar ask (spread ≤ $0.06), held to resolution, is net-positive after taker fees.

**Verdict: `REJECTED`** — n=32, net=$-1.6367, mean/trade=$-0.0511, win rate=0.3438 (Wilson95 0.2041–0.5169), fees=$0.3967.

Universe accounting: {"marketsTotal":366,"strictWithResult":344,"trades":32,"excluded":{"noSwing":141,"volume":155,"other":16},"datasetStats":{"totalBars":8998,"marketsStored":366,"earliestSettlementIso":"2026-01-01T06:30:28.000Z","latestSettlementIso":"2026-12-18T12:45:05.000Z"}}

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

- Bootstrap (seed 5579, 2000 reps): mean $-0.0533, 95% CI [$-0.2355, $0.1313]
- Permutation (seed 5580, 2000 reps): actual $-1.6367, null mean $-0.3873, p=0.659
- Walk-forward halves: train n=16 net $-0.8615 → test n=16 net $-0.7752 (OOS positive: false)
- Leave-one-topic-out: sign flips when removed: crypto, culture, gas
- Topic breadth: {"gas":13,"culture":12,"crypto":7} (max share 0.4063, ok=true)
- Cost stress: +1¢ → net $-1.9567; +2¢ → net $-2.2767
- Filter robustness (item 8): full-data OOS n=16 net $-0.7752; fold-derived OOS n=29 net $4.2165; signFlipped=true

Controls:

- B1_unfiltered_fade: n=101 net=$3.9101 mean=$0.0387 — same first-swing trigger, no volume filter
- B2_momentum: n=32 net=$0.2375 mean=$0.0074 — same trigger + filter, opposite (moved) side

## Vigorous critique

- STRUCTURAL: the "agreement filter" of H-EED-1 is vacuous — model.side is defined as the fade side in scripts/kalshi/lib.mjs modelScore() (side = d > 0 ? no : yes), so agreement holds by construction. H-EED-1 therefore tests the plain fade rule held to resolution on n deduped resolved alerts; a non-vacuous consensus test would need a side signal independent of the swing, which this repo does not produce.
- Sample sizes at run time: H-EED-1 n=28, H-EED-2 n=32; promotion gate is N>=30.
- H-EED-1 is under-powered (n=28): the frozen sample gate caps the verdict at LOW_N; a positive sign at this N proves nothing — every prior session hit the same wall.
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

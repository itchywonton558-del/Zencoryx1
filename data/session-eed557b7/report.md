# Session eed557b7 — pre-registered lab report

- Generated: 2026-12-15T19:23:33.783Z (deterministic run; seeds fixed)
- Pre-registration: `scripts/session-eed557b7/HYPOTHESIS.md`
- Environment: Kalshi **demo** — https://docs.kalshi.com/getting_started/demo_env
- Fee formula: round_up(0.07 * P * (1 - P)) per contract, $0.0001 units (Kalshi Fee Schedule, July 7 2026)

## Inputs (SHA-256)

| File | SHA-256 | Bytes |
|---|---|---|
| `data/live/alerts.json` | `56d21074f5efd4457bf3fc7dff644e6e3aa44af27eaf0797d589e8dab8d36e7c` | 495859 |
| `data/live/resolutions.json` | `9a6b2574e78dfeb2b4a6d5d71918a95a2d75e8b419dad21892422ff537c2bb0a` | 52110 |
| `docs/strategy-lab/data/history-dataset.json` | `740ceb9593a61b89109889b979b5ca2daf360100f84356616499059c2ae0a0c0` | 1104072 |
| `scripts/session-eed557b7/HYPOTHESIS.md` | `f246f16b5c85be0b80061ba6dcd46ba0d1a993bdba903357ffc22937917926d3` | 8805 |

## H-EED-1 — Two-signal consensus fade (agreement filter)

**Claim:** Consensus swing-fade entries (fade side == model side), held to resolution, are net-positive after official Kalshi taker fees.

**Verdict: `REJECTED`** — n=7, net=$-0.4978, mean/trade=$-0.0711, win rate=0.2857 (Wilson95 0.0822–0.6411), fees=$0.0928.

Universe accounting: {"alertsTotal":270,"uniqueTickers":67,"excludedDirection":0,"excludedModel":0,"excludedPrice":0,"pendingUnresolved":60,"resolvedUniverse":7,"agreementTrades":7,"b1PricedRows":7}

| Gate | Result |
|---|---|
| sampleGate | false |
| topicBreadth | false |
| bootstrapCiAboveZero | false |
| permutationP_lt_005 | false |
| oosPositive | false |
| looNoSignFlip | false |
| survivesSlip1 | false |
| survivesSlip2 | false |

- Bootstrap (seed 5577, 2000 reps): mean $-0.062, 95% CI [$-0.4114, $0.3509]
- Permutation (seed 5578, 2000 reps): actual $-0.4978, null mean $-0.0765, p=0.6245
- Walk-forward halves: train n=3 net $-0.0724 → test n=4 net $-0.4254 (OOS positive: false)
- Leave-one-topic-out: sign flips when removed: crypto
- Topic breadth: {"crypto":7} (max share 1, ok=false)
- Cost stress: +1¢ → net $-0.5678; +2¢ → net $-0.6378

Controls:

- B1_fade_only: n=7 net=$-0.4978 mean=$-0.0711 — full deduped resolved universe, fade side, recorded-last-price basis (erratum §1)
- B2_model_only: n=7 net=$-0.4978 mean=$-0.0711 — full deduped resolved universe, model side at model price
- B3: coin-flip null scored by the permutation test

Agreement diagnostic: 7/7 resolved deduped alerts are consensus (1), Wilson95 [0.6457, 1].
> **Structural note:** model.side is DEFINED as the fade side by modelScore() in scripts/kalshi/lib.mjs (side = d > 0 ? no : yes), so agreement holds by construction whenever direction is up/down. The filter is vacuous on this data: H-EED-1 is effectively the plain fade rule held to resolution. Recorded as a structural finding, not evidence.

## H-EED-2 — Liquidity-filtered swing fade on settled candlesticks

**Claim:** First ≥$0.10 bar-to-bar swing with volume in the topic top tercile, fade side at next-bar ask (spread ≤ $0.06), held to resolution, is net-positive after taker fees.

**Verdict: `REJECTED`** — n=37, net=$0.218, mean/trade=$0.0059, win rate=0.4054 (Wilson95 0.2635–0.5651), fees=$0.465.

Universe accounting: {"marketsTotal":378,"strictWithResult":358,"trades":37,"excluded":{"noSwing":126,"volume":174,"other":21},"datasetStats":{"totalBars":9433,"marketsStored":378,"earliestSettlementIso":"2025-12-31T20:00:12.000Z","latestSettlementIso":"2026-12-15T07:22:48.000Z"}}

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

- Bootstrap (seed 5579, 2000 reps): mean $0.005, 95% CI [$-0.1702, $0.1769]
- Permutation (seed 5580, 2000 reps): actual $0.218, null mean $-0.4408, p=0.415
- Walk-forward halves: train n=18 net $-0.4289 → test n=19 net $0.6469 (OOS positive: true)
- Leave-one-topic-out: sign flips when removed: culture
- Topic breadth: {"gas":13,"culture":12,"crypto":12} (max share 0.3514, ok=true)
- Cost stress: +1¢ → net $-0.152; +2¢ → net $-0.522
- Filter robustness (item 8): full-data OOS n=19 net $0.6469; fold-derived OOS n=36 net $3.3136; signFlipped=false

Controls:

- B1_unfiltered_fade: n=111 net=$5.5239 mean=$0.0498 — same first-swing trigger, no volume filter
- B2_momentum: n=37 net=$-1.7749 mean=$-0.048 — same trigger + filter, opposite (moved) side

## Vigorous critique

- STRUCTURAL: the "agreement filter" of H-EED-1 is vacuous — model.side is defined as the fade side in scripts/kalshi/lib.mjs modelScore() (side = d > 0 ? no : yes), so agreement holds by construction. H-EED-1 therefore tests the plain fade rule held to resolution on n deduped resolved alerts; a non-vacuous consensus test would need a side signal independent of the swing, which this repo does not produce.
- Sample sizes at run time: H-EED-1 n=7, H-EED-2 n=37; promotion gate is N>=30.
- H-EED-1 is under-powered (n=7): the frozen sample gate caps the verdict at LOW_N; a positive sign at this N proves nothing — every prior session hit the same wall.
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

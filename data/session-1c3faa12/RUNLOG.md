# Frozen replay run log — session 1c3faa12

## Run 001 — first scored run

- **Executed:** 2026-12-18T07:25:18Z (command completed immediately before this record)
- **Code/registration tip:** `5548bd54f01f5b724fdf25962871dab31604bf17` (pushed before the run)
- **Command:** `node scripts/session-1c3faa12/causal-replay.mjs`
- **Protocol state:** `firstScoredRunCompletedAtFreeze=false` in `protocol.json` is the preserved pre-run registration flag, not a claim that this run did not happen.
- **Core changes after this run:** none as of this record. Any later rule/code correction requires an erratum and retention of these original outputs.

### Output hashes (SHA-256)

| Artifact | SHA-256 |
|---|---|
| `results.json` | `491910d908cf74f4ac3801920cd5c1279d2e8c5750cabc030e72c5b9dabe7517` |
| `reason-ledger.json` | `1ce9b0c3ed4789d2c12a912e6642d8cddd3e27fc2c2effa2c94ce0a3907281a8` |
| `trades.json` | `34c329a0c4f35b3a24a550da3084a23e0bd6e54e1b575a3a53b58a96ac95451b` |

### Results

| Interval (minutes) | First signals | Base fills / events | Base net | Formal verdict | Reason |
|---|---:|---:|---:|---|---|
| 1 | 0 | 0 / 0 | $0.00 | INSUFFICIENT_DATA | No qualifying H2a signal in the pinned minute cohort |
| 60 | 96 | 16 / 16 | −$2.41 | INSUFFICIENT_DATA | Negative point estimate, but fewer than 30 independent event clusters |
| 1440 | 3 | 1 / 1 | +$0.03 | INSUFFICIENT_DATA | One fill is not evidence; all sample/statistical/stress gates are not met |

Overall: `INSUFFICIENT_DATA`; site headline: `NO_STRATEGY_PROVEN_PROFITABLE`; paper accepted: false; live accepted: false; post-freeze forward evidence: none.

The hourly base rejection ledger contains 60 `open_quote_unavailable`, 6 `open_quote_invalid`, 7 `execution_price_out_of_range`, 3 `execution_spread_wide`, 4 `delay_past_end`, and 16 simulated fills. These are data/execution availability outcomes, not 80 proven order rejections by Kalshi.

### Independent post-run checks

- A separate direct invocation of the unchanged H2a `evaluate` over each market's causal bar prefix independently returned the same first-signal counts: **0 / 96 / 3** for 1 / 60 / 1440 minutes.
- The dataset has no event_ticker shared across different interval cohorts.
- No authenticated request, real order, actual fill, account return, external-app write, or collector-data edit occurred.

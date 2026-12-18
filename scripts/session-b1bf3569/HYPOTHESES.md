# Pre-registration — session b1bf3569 (Kalshi DEMO perps, cross-asset)

**Frozen 2026-12-18T07:50Z, before any rule was evaluated on any data.**
The machine-readable registry is [`hypotheses.json`](hypotheses.json); the code reads its
parameters from that file, and `tests/session-b1bf3569-prereg.test.mjs` pins its SHA-256.
A change to a frozen rule after results exist must be appended to `amendments` with the
reason; silent edits fail the test.

## What the author had already seen (disclosure)

Before the freeze the author had looked at the probe samples pinned in
`data/session-b1bf3569/probe/` (market list, three 30-day hourly candle files, two daily
candle files, funding prints, one order-book sample). From them it was already visible that
BTC/ETH/LINK **demo** funding prints were persistently positive (BTC ≈ +0.75 % per 8 h) and
that the BTC demo price had fallen for six weeks. XA-H1 (funding carry) is therefore expected
to look good on BTC for demo-specific reasons. That expectation is why XA-H1 has to pass the
concentration, challenger and decomposition gates, and why no verdict here is a claim about
real markets.

## Hypotheses

| ID | Name | Tested on |
|---|---|---|
| XA-H1 | Funding carry (time series) | history + forward |
| XA-H2 | Cross-sectional funding carry (crypto, market neutral) | history + forward |
| XA-H3 | Time-series momentum, 24 h / 24 h | history + forward |
| XA-H4 | Short-horizon reversal after an outsized hourly move | history + forward |
| XA-H5 | Pairs reversion (six fixed pairs) | history + forward |
| XA-H6 | Basis reversion to the reference index | forward only |

Exact rules, parameters, cost model, primary test, robustness battery and verdict mapping:
see `hypotheses.json`. Summary of the frozen judgement rule:

- **Primary test:** mean daily net P&L > 0, moving-block bootstrap (block 3 days, 10,000
  resamples, fixed seeds), Holm–Bonferroni across the five retrospective hypotheses.
- **SUPPORTED_ON_DEMO** needs all of: adjusted p ≤ 0.05; both chronological halves positive;
  positive at double fees and double impact; positive with a one-bar execution delay;
  positive without the best market and without the best day; best-market share ≤ 50 %;
  total above the 95th percentile of the random-direction challenger.
- **REJECTED_NET**, **INCONCLUSIVE**, **INSUFFICIENT_SAMPLE** as defined in the registry.

## Assumptions that the data cannot settle (flagged)

1. **Fee rate.** 12 bps per side is the worked example in the official schema text, not a
   published schedule. The real rate needs an authenticated `GET /margin/fee_tiers`.
2. **Funding direction.** The pinned official pages do not state who pays whom; the standard
   convention (positive rate: longs pay shorts) is assumed.
3. **Depth.** Historical candles carry the touch only; the cost of walking the book for a
   100 USD order is measured once at research time and assumed constant.
4. **Demo.** Official demo page: prices and behaviour "may not be reflective of those in real
   markets". Nothing here transfers to real money.

Official sources: <https://docs.kalshi.com/margin>,
<https://docs.kalshi.com/perps_openapi.yaml>,
<https://docs.kalshi.com/getting_started/demo_env>,
<https://docs.kalshi.com/getting_started/rate_limits>.

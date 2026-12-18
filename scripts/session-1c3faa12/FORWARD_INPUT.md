# Sealed forward-batch input contract

The checked-in `data/session-1c3faa12/forward-ledger.json` is intentionally empty. This repository session did not collect post-freeze market observations and does not claim that a public-snapshot collector is deployed or continuously running.

## Purpose and trust boundary

`forward-ledger.mjs` processes owner-supplied, sealed JSON batches offline. It makes no network requests and has no credentials or order-submission path. A seal proves internal hash consistency only; it does **not** prove API origin, completeness, collection time, or honesty. The integrator must retain the original public responses and independently review their provenance before using a batch for acceptance.

Every batch must be collected after `2026-12-18T07:19:00Z`. Batch times must be strictly increasing. Each ticker may appear once per batch. `historyComplete: true` is an owner/integrator attestation that the supplied bars cover the full eligible signal history; the processor cannot independently prove that attestation.

## Batch shape

```json
{
  "batchId": "unique-batch-id",
  "collectedAt": "2026-12-19T00:00:00Z",
  "observations": [
    {
      "historyComplete": true,
      "market": {
        "ticker": "MARKET-TICKER",
        "event_ticker": "EVENT-TICKER",
        "series_ticker": "SERIES-TICKER",
        "topic": "crypto",
        "topic_strict": true,
        "title": "Public market title",
        "open_ts": 0,
        "close_ts": 0,
        "period_interval": 60,
        "api_url": "https://external-api.demo.kalshi.co/trade-api/v2/markets/MARKET-TICKER",
        "candle_url": "https://external-api.demo.kalshi.co/trade-api/v2/series/SERIES-TICKER/markets/MARKET-TICKER/candlesticks?period_interval=60",
        "kalshi_url": "https://kalshi.com/events/EVENT-TICKER",
        "bars": [
          {
            "t": 0,
            "c": 0.5,
            "v": 1,
            "bid": 0.49,
            "ask": 0.51,
            "bid_o": 0.49,
            "ask_o": 0.51
          }
        ]
      },
      "orderbook": {
        "sourceUrl": "https://external-api.demo.kalshi.co/trade-api/v2/markets/MARKET-TICKER/orderbook",
        "yesBid": 0.86,
        "yesAsk": 0.9,
        "yesBidDepth": 2,
        "yesAskDepth": 1
      },
      "settlement": {
        "sourceUrl": "https://external-api.demo.kalshi.co/trade-api/v2/markets/MARKET-TICKER",
        "result": "yes",
        "settlementTs": 0
      }
    }
  ]
}
```

`orderbook` and `settlement` are optional and serve different times. Do not supply a settlement to evaluate a signal. Outcome fields inside `market` are removed before signal evaluation; recorded settlement is joined only to an already-created paper fill and must be after entry. URLs must use the exact documented HTTPS demo hosts and `/trade-api/v2/` paths. Production hosts, credentials in URLs, future bars, future settlements, malformed ordering, and hash mismatches are rejected.

The numeric examples above are schema illustrations only, not observations. Timestamps in bars and settlements are Unix seconds; `collectedAt` is ISO time. Candle `t` is the bar's `end_period_ts`.

## Seal and process locally

```sh
node scripts/session-1c3faa12/forward-ledger.mjs \
  --seal --input /path/to/raw-batch.json \
  --out /path/to/sealed-batch.json

cp data/session-1c3faa12/forward-ledger.json /tmp/forward-ledger.json
node scripts/session-1c3faa12/forward-ledger.mjs \
  --input /path/to/sealed-batch.json \
  --out /tmp/forward-ledger.json
node scripts/session-1c3faa12/forward-ledger.mjs \
  --check --out /tmp/forward-ledger.json
```

Review the resulting diff and original public responses before committing any updated ledger through the normal PR process. The optional manual workflow can process a sealed batch into an Actions artifact without writing repository contents.

## Frozen processing rules

- Re-run the unchanged H2a strategy on outcome-stripped, causally sliced bars. Only the first qualifying signal per market is retained, even when stale or unfilled.
- Base intended execution is one full interval after the signal bar end (the `i+2` open on a regular candle grid). Signal observation lag must be at most `min(300 seconds, one interval)` and before intended execution.
- The first market observation at/after intended execution must contain an orderbook and be no more than 120 seconds late. It must show ordered two-sided prices, spread ≤ $0.06, selected economic ask in [$0.80, $0.96], scheduled close after execution, and at least one contract of selected-side depth. A missing/invalid first observation is terminally unfilled; the processor does not shop for a later better book.
- Paper fills use public-quote simulations, not exchange orders. Both scheduled and actual observation-time entries are recorded; settlement must postdate the actual observation-time entry. Event caps are independent per interval and `event_ticker`; due proposals are ordered by signal time then ticker. Unfilled signals do not consume the cap.
- Revised bars, late-arriving older signals, incomplete history, conflicting settlements, and ordering violations are flagged and block forward acceptance. Invalid settlement timelines reject the whole batch atomically.
- Forward interval acceptance requires at least 30 closed independent event clusters, positive net, and a positive 2,000-resample event-bootstrap lower bound. All three interval cohorts must pass, and historical/integrator gates still apply. Open paper positions are not closed performance.
- Account balance, positions, orders, fills, and realized account P&L remain blank. Paper acceptance and live acceptance are never granted by this processor alone.

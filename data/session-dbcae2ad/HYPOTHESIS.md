# H-DBCAE2AD-1 — preregistered Perps momentum test

**Registered:** 2026-12-18 · **Status:** exploratory, read-only paper research · **No strategy has been promoted as profitable.**

## Hypothesis

Among Kalshi Demo Perps markets with a public two-sided quote and a currently open exchange/market schedule, a four-hour continuation signal may predict the next four hours of contract-price change. At the close of a complete 60-minute candle, compute `close[t] / close[t-4] - 1`. Enter long when the result is at least `+0.005` (0.5%); enter short when it is at most `-0.005` (-0.5%); otherwise do nothing. The test is one contract, one open position per ticker, maximum 12 open paper positions overall and 3 per reported `asset_class`.

## Universe, source data, and chronology

- Read the public Demo `GET /margin/markets` response. The documented Perps market schema supplies ticker, `asset_class`, status, `volume_24h_notional_value_dollars`, `tick_size`, bid/ask, book sizes, and market schedule fields.
- For each raw API `asset_class`, select at most two `status=active` tickers with the highest *reported* 24-hour notional volume. Rows without a reported numeric volume or asset class are excluded, not imputed. This is a monitoring universe, not a representative or survivorship-free sample.
- Historical replay uses the public Demo `GET /margin/markets/{ticker}/candlesticks` endpoint with 60-minute candles. The per-market candlestick response is limited to 5,000 periods; no archived Perps history is claimed.
- In replay, signal candle `i` is known before entry. The simulated entry is the next candle's `ask.open` (long) or `bid.open` (short); exit after four complete periods at `bid.close` (long) or `ask.close` (short). Missing/invalid quotes and any hourly timestamp gap are skipped; no midpoint, interpolation, or backfill is used.
- Forward paper entries use the current reported top-of-book only after the new completed hourly signal candle is observed. They do not fill retrospectively at a past candle open. Exits occur no earlier than four hours and only when a current two-sided quote, sufficient reported top-of-book size, and open exchange/market status are present.

## Costs and accounting boundary

The replay's bid/ask execution prices include the quoted spread where the candle fields are available. A sensitivity column applies one additional market `tick_size` against the position on entry and one on exit; this is an investigator-defined stress, not a claimed Kalshi fee or slippage schedule. Account-specific fees, funding cash flows, leverage, margin, liquidations, corporate-action cash flows and portfolio balance are **not included**. Their values remain blank until officially measured for the account. Results are model P&L per one simulated contract, not account performance.

## Frozen falsification gates

All gates apply to the primary 0.5% / four-hour signal. The 3×3 sensitivity grid is descriptive only; no parameter is selected from it.

1. At least 100 closed trades overall and at least 20 in every claimed asset class.
2. Total P&L remains positive after the one-tick-per-side stress (but before user-specific fees/funding).
3. A UTC-calendar-day block bootstrap has a 95% lower confidence bound above zero under the one-tick stress; the bootstrap resamples daily P&L blocks and preserves zero-trade days within the observed span.
4. At least 3 of 4 chronological equal-trade-count folds are positive under one-tick stress.
5. A paired, UTC-day-blocked sign-flip test against the same signal times with reversed direction gives one-sided `p < 0.05`.
6. Exact applicable account fees and realized funding are incorporated and the result remains positive after all costs.
7. A live forward paper period lasts at least 30 calendar days and closes at least 100 trades without interpolated data or account orders.
8. A Deflated Sharpe Ratio is reported only with an explicit, defensible trial count; the sensitivity grid cannot be used to promote a winner.
9. Historical universe membership / survivorship selection is resolved before any cross-market generalization.

An empty/unavailable sample or failure to meet the sample minimum is **NOT TESTABLE**, not a profitability result. If the sample minimum is met but any statistical gate fails, the hypothesis is **NOT SUPPORTED**. Passing gross gates while costs remain unknown is still **NOT TESTABLE after costs**. No backtest alone authorizes order placement.

## Sources

- [Kalshi Perps API overview](https://docs.kalshi.com/margin) — Demo `/margin` base, product boundary, and listed API limitations.
- [Get Markets (Perps)](https://docs.kalshi.com/margin-rest/market/get-markets) — official market fields and filters.
- [Get Market Candlesticks (Perps)](https://docs.kalshi.com/margin-rest/market/get-market-candlesticks) — public candle fields, intervals, timestamps and period limit.
- [Get Exchange Status (Perps)](https://docs.kalshi.com/margin-rest/exchange/get-exchange-status) — `exchange_active` and `trading_active` semantics.
- [Get Margin Corporate Actions](https://docs.kalshi.com/margin-rest/corporate-actions/get-margin-corporate-actions) — official stock-perp notices used only as time context, never causal proof.
- [Get Fee Tiers (Perps)](https://docs.kalshi.com/margin-rest/fees/get-fee-tiers) and [Get Historical Funding Rates](https://docs.kalshi.com/margin-rest/funding/get-historical-funding-rates) — cost-data references; not read from an authenticated account in this paper test.
- [Demo environment](https://docs.kalshi.com/getting_started/demo_env) — mock funds; Kalshi warns demo prices and market behavior may differ from real markets.
- Bailey & López de Prado, [The Deflated Sharpe Ratio](https://papers.ssrn.com/sol3/papers.cfm?abstract_id=2460551) — reference for the frozen multiple-testing critique.

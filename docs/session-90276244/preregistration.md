# Z902 H1a forward experiment — pre-registration

**Registered:** 2026-12-15T18:38:36Z, before any Z902 order was submitted  
**Canonical machine-readable specification:** [`data/session-90276244/preregistration.json`](../../data/session-90276244/preregistration.json)  
**SHA-256:** `586b343547e38555ae374112dc8344019acfa1280f6be3ab6c061b27b86bc572`  
**Environment:** Kalshi **Demo** only (mock funds). Production hosts are prohibited.

## What is being tested

After an **official, completed 60-minute candle** moves by at least **$0.10** from the previous traded hourly close (within 12 bars, with positive volume), H1a fades 35% of that jump. It buys YES after a down-jump and NO after an up-jump only when the signal and fresh entry books have two-sided spread ≤ $0.06, at least one hour remains, the executable side ask is strictly inside $0.02–$0.98, and fair-side probability minus conservative taker breakeven is at least **$0.03**.

Unfinished candles and rolling `last_price` alerts do **not** create H1a entries. Signals older than 20 minutes after bar close expire. Entry uses a fresh Get Market + fixed-point orderbook (reciprocal asks), top-of-book depth ≥ 1, market/book agreement within $0.0001, and the market's dynamic `price_ranges` grid. The limit is the observed ask—never padded—and the order is a one-contract Create Order V2 IOC. Actual fractional fills are accepted and held to official resolution.

## Three separate evidence ledgers

1. **Real demo execution pilot:** one atomic SQL reservation before any upstream POST; at most one new order/run, two attempts and $2 reserved cost/UTC day, $1/order, $20 and 20 attempts lifetime, three open pilot positions, $2 daily and $10 lifetime realized-loss stops. No existing account exposure in the same ticker/event. Any uncertain submission globally halts new pilot orders pending client-ID/order-ID reconciliation; it is never blindly retried. The legacy desk executor remains off.
2. **Matched paper cohort:** on each covered strict-scope confirmed raw hourly swing with an executable fresh book, record (a) H1a-filtered fade when its model gates pass, (b) unfiltered fade, and (c) unfiltered momentum, at the same observed book with one hypothetical contract and conservative general taker cost. Paper is never described as an exchange fill or account cash.
3. **Historical backtest:** motivation only. Its 54 events, +$46.74 net, +$26.75 OOS, CI [-$25.28, +$115.92], and q=0.5720 do **not** establish profitability.

## Coverage and fee conservatism

Discovery uses the latest ≤10-minute-old complete-scan Actions artifact (five leaders per topic and their active binary contracts). Every minute scans each event's 24h-dollar leader plus 35 rotating contracts. This is bounded REST coverage, **not a tick-complete exchange tape**.

The gate always reserves the general taker formula `0.07 × C × P × (1−P)` with conservative cent-aligned total-cost rounding, even on published zero-fee series. Actual accounting sums six-decimal per-fill `fee_cost` and separately records the account-balance delta. **Flag:** the published schedule lists KXBTCY as no-fee, yet demo history charged $0.067400 on five taker contracts at $0.26. The amount matches the general taker fee plus direct-member $0.0001 balance alignment; no exemption is assumed.

## Decision rule

No efficacy conclusion is permitted before **both 14 days and 200 resolved independent `event_ticker` clusters**. The primary endpoint is mean resolution-hold net P&L/event for H1a-filtered fade; the primary paired contrast is H1a minus unfiltered fade, and the secondary contrast is H1a minus momentum. Report event-cluster bootstrap 95% intervals and one-sided sign-flip p-values with Benjamini–Hochberg adjustment across the two contrasts. Require positive mean, CI lower bound > 0, and adjusted q < 0.05; otherwise the result is **insufficient / not established**. Unresolved observations remain censored, never assigned invented exits.

The pilot ends on 2026-12-29T18:38:36Z or an earlier risk stop. It is an execution/fee-attribution pilot, not a powered profitability test. Any parameter change requires a new pre-registration version rather than editing results or silently rewriting rules.

Official references: [environments](https://docs.kalshi.com/getting_started/api_environments) · [authentication](https://docs.kalshi.com/getting_started/quick_start_authenticated_requests) · [Create Order V2](https://docs.kalshi.com/api-reference/orders/create-order-v2) · [orderbook](https://docs.kalshi.com/getting_started/orderbook_responses) · [fixed-point grids](https://docs.kalshi.com/getting_started/fixed_point_migration) · [fee rounding](https://docs.kalshi.com/getting_started/fee_rounding) · [fee schedule](https://kalshi.com/fee-schedule).

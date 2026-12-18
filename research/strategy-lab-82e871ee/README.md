# Independent strategy laboratory — 82e871ee

This directory is an independent, deterministic Kalshi **demo** paper experiment. It does not modify the shared live collector or its snapshots. It is not a claim of profitability and is not an authenticated account ledger.

## Run

```sh
npm ci
node --test tests/strategy-lab-82e871ee.test.mjs
node research/strategy-lab-82e871ee/collect.mjs --fixture
node research/strategy-lab-82e871ee/collect.mjs --live --pages 3 --refresh-limit 60
npm run check
```

The default output is `docs/session-82e871ee/data/`. Use `--out /absolute/path` for an isolated probe and `--state /absolute/path/state.json` for an isolated state. The default live state is committed so scheduled GitHub runs can retain baselines; a failed public run does not overwrite it. The public runner exits 2 if there were zero observations, but still writes a diagnostic report to the chosen output directory.

## Data modes

- `report.json`: last published public-demo report; initial `not_run` means no live data was verified by this lab. The GitHub workflow may replace it on `main` when observations succeed.
- `state.json`: durable, public-only paper state and sanitized local order attempts. No key material is stored.
- `fixture-report.json`: deterministic synthetic data. The fixture is explicitly labeled, is not market evidence and never creates account activity.
- `fixture-state.json`: local reproducibility artifact, ignored by the nested `.gitignore`.

## Protocol

- Exactly Gas prices, Elections, Culture, Crypto and Golf.
- ≥$0.10 either direction; last-price basis is preferred over duplicate quote midpoint for display. Quote midpoint is used only when both observations are two-sided and interior.
- Paired fade/follow strategies use the next observation, not the signal quote; entry and exit require displayed depth ≥1, spread ≤$0.20 at entry, and a maximum 30-minute gap. Finalized YES/NO is required for settlement.
- 1 contract per strategy, maximum 10 open per strategy; event clusters are used for bootstrap confidence intervals. Extra-cost stress: 0/1/2/5¢ per contract (hypothetical, not a verified fee schedule).
- Proposed gates: 200 independent events, 14 distinct dates, paired event evidence, positive paired event-cluster CI, positive 5¢ stress and positive leave-best-event-out. Passing gates only creates a candidate for an independent future holdout.

## Signed demo activity (off by default)

The key disclosed in chat is exposed and is never copied or used. The account adapter requires `KALSHI_LAB_KEY_ROTATED=1` plus a fresh key provisioned securely, and reads are opt-in. Demo order submission additionally requires `KALSHI_LAB_ALLOW_DEMO_ORDERS=1` and `--execute-demo` (or an explicit workflow dispatch). It is limited to one fade IOC contract with V2 NO-price complement and a durable deterministic client ID. Public paper simulation never requires credentials.

The workflow requests read-only reconciliation only for an explicit manual `account_reads` dispatch, or on `main` when the separate repository variable `KALSHI_LAB_SCHEDULED_ACCOUNT_READS=1` is deliberately configured. The rotation flag and securely provisioned replacement credentials are still required. No variable or secret is set by this repository change, so existing credentials do not become active merely because this workflow runs.

Account output uses the official V2 fields: dollar balance fields, `position_fp`, `total_traded_dollars`, `fees_paid_dollars`, order `last_update_time`, and fill `count_fp`/`fee_cost`. It follows cursors (up to five pages per resource), marks capped or failed pages `partial`, and preserves blank unavailable values. Only non-identifying allowlisted fields are exported; user, account, order, fill, trade, and client identifiers are not copied. Aggregates describe returned rows only, not lifetime account P&L or strategy performance. Reads are paced and 429 responses use exponential backoff; no write is retried.

Coverage boundary: the public collector uses the event-contract `/markets` and `/events` APIs. Kalshi perps (stocks, single-stock perps, and other margin markets) use the separate `/margin` API and have different fields and order rules. This lab does not claim round-the-clock coverage of stocks, perps, futures, and commodities; those categories require a separately designed and verified integration.

## Official references

- [Demo environments](https://docs.kalshi.com/getting_started/api_environments)
- [Market fields](https://docs.kalshi.com/api-reference/market/get-markets) / [Get event](https://docs.kalshi.com/api-reference/events/get-event) / [Get events](https://docs.kalshi.com/api-reference/events/get-events)
- [Orderbook](https://docs.kalshi.com/api-reference/market/get-market-orderbook) / [Candlesticks](https://docs.kalshi.com/api-reference/market/get-market-candlesticks) / [Lifecycle](https://docs.kalshi.com/getting_started/market_lifecycle)
- [Signing](https://docs.kalshi.com/getting_started/quick_start_authenticated_requests) / [API keys](https://docs.kalshi.com/getting_started/api_keys) / [Create order V2](https://docs.kalshi.com/api-reference/orders/create-order-v2)
- [Balance](https://docs.kalshi.com/api-reference/portfolio/get-balance) / [Positions](https://docs.kalshi.com/api-reference/portfolio/get-positions) / [Fills](https://docs.kalshi.com/api-reference/portfolio/get-fills) / [Fee schedule](https://kalshi.com/fee-schedule)
- [GitHub Actions triggers](https://docs.github.com/en/actions/how-tos/write-workflows/choose-when-workflows-run/trigger-a-workflow) / [Request Pages build](https://docs.github.com/en/rest/pages/pages#request-a-github-pages-build)

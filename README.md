# Kalshi Demo Monitor

A static, responsive dashboard prototype for monitoring Kalshi demo-market workflows across gas prices, elections, culture, crypto, and golf.

## Executive summary

This repository started as a one-line README with no application, market dataset, API integration, strategy code, or deployment configuration. It now contains an interactive dashboard shell with grouped requested topics; empty-state chart, alert stream, order-book, portfolio, strategy and resolution views; and a clearly labeled review/limitations section. The page intentionally displays no sample prices, liquidity, positions, resolutions, alert events, ROI rankings, or trade results: none were independently verified in this environment.

The target behavior is to track high-dollar events, alert on price moves of at least $0.10, graph contract prices over selected intervals, track liquidity, follow YES/NO outcomes, and compare simulated/trade strategies. Those are not yet operating features. The current implementation is a front-end prototype only. It makes no requests to Kalshi and performs no trades. A live implementation needs a secure server-side service, documented endpoint/schema verification, authenticated demo access, freshness and reconnect handling, persistent event/price/trade history, and a tested model before surfacing rankings or automated execution.

**Credential safety:** the request included a private Ed25519 key. It is deliberately not copied into source, history, or browser code. Assume it is exposed and revoke/rotate it through the account's official key-management flow before any further use. Do not add the replacement secret to GitHub Pages, frontend bundles, or chat.

## Run locally

Open `index.html` directly, or serve this directory with any static HTTP server. It has no build step and no third-party dependencies. Current controls are UI-only and do not connect to market data.

## Sources and verification

The endpoint links below were supplied by the project request and are provided for manual inspection, not as evidence that response schemas or current data were checked. The Kalshi API keys documentation was fetched on 2026-12-14; it describes Ed25519 signing and key management. Outbound access from this implementation environment does not include Kalshi hosts, so we could not retrieve or verify API responses. No row-level market data is included; therefore no unsupported values are filled in.

- [Kalshi demo REST endpoint (external-api)](https://external-api.demo.kalshi.co/trade-api/v2) — user-supplied endpoint; not fetched here.
- [Kalshi demo REST endpoint (demo-api)](https://demo-api.kalshi.co/trade-api/v2) — user-supplied endpoint; not fetched here.
- [Kalshi API keys documentation](https://docs.kalshi.com/getting_started/api_keys) — verified documentation for key types and request signing.
- [Kalshi public website](https://kalshi.com/) — general manual-review link; no claims on this page are asserted from it.
- [GitHub repository](https://github.com/itchywonton558-del/Zencoryx1)

## Flagged for review / limitations

1. **Exposed credential:** rotate/revoke the private key provided in the request. Key ID and key material are not persisted in this project.
2. **No live data:** this prototype does not call either REST endpoint or a WebSocket. Connection, API schemas, market values, source attribution and account state are unverified.
3. **Static hosting security:** GitHub Pages is a static host. Do not put signing keys or authenticated trading logic in client-side JavaScript. Add a secure backend/secret store and narrowly scoped demo credentials before integration.
4. **Trading disabled:** there is no order placement, simulated execution engine, account sync, portfolio ledger, resolution listener, ROI model, or risk management. No trade is executed by this site.
5. **Alerting not active:** ±$0.10 is displayed as the requested target threshold, but no price stream or alert persistence currently exists. A production feed should define price units, deduplicate events, handle reconnects and stale data, and record timestamps.
6. **Event-source attribution absent:** no verified causal news links are associated with price jumps. Price correlation must not be represented as causation.
7. **Cross-app integrations absent:** GitHub, Vercel, Supabase, Linear, Notion, Google Docs, and Sheets are connected in the conversation, but the repository contains no configured runtime integration; connector availability does not itself establish application permissions. A Supabase project named `zencoryx-kalshi-demo` was listed as healthy and had no edge functions when inspected; no data synchronization was configured. No external app records were created or modified.
8. **Deployment unconfirmed:** GitHub reports Pages configured from main; a successful deployment run exists, but the current build was still in progress at the time of this review. The public page was not fetched from this runtime.

## Suggested next steps

- Review the Kalshi API docs and exact demo-host paths; implement a backend proxy and keep signing material in server-side secrets only.
- Start with read-only market discovery and order-book snapshots; show source, retrieval time, connection state and stale-data warnings on every view.
- Persist timestamped prices, alert transitions, orders, fills and resolutions in a database. Separate simulated and real/demo-account records visually.
- Validate the ±$0.10 alert behavior against replayed official data. Introduce execution only after paper-trading, risk limits, idempotency, audit logs and explicit demo-account checks are tested.
- Add source-backed event attribution and document that coincident links do not prove cause.

See [COORDINATION.md](COORDINATION.md) for the task record and verification notes.

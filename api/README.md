# Server-side Kalshi API adapters

These Node/Vercel-style handlers are **not browser code**. They contain no key ID or private key. The key pasted into the original chat is considered exposed and must be rotated/revoked before any authenticated handler is used.

| File | Purpose | Active without secrets? | Official source |
|---|---|---|---|
| `a9-kalshi.js` | Read-only public demo `/markets`, `/events`, `/series`, `/orderbook` proxy with an allowlist | Yes | https://docs.kalshi.com/getting_started/quick_start_market_data |
| `a9-signing.js` | Builds `timestamp + METHOD + path` signatures using server-side env vars only | No | https://docs.kalshi.com/getting_started/quick_start_authenticated_requests |
| `a9-portfolio.js` | Read-only authenticated balance, positions, orders proxy | No; returns 503 | https://docs.kalshi.com/api-reference/portfolio/get-balance |
| `a9-order.js` | Demo-order template gated by `KALSHI_ALLOW_DEMO_ORDERS=1`, rotated key, and validation | No; returns 503 | https://docs.kalshi.com/getting_started/quick_start_create_order |

Required environment variable names (values are never stored in this repository): `KALSHI_KEY_ID`, `KALSHI_PRIVATE_KEY_PEM`, `KALSHI_BASE_URL`, and optional `KALSHI_ALLOW_DEMO_ORDERS`. The Vercel project currently has empty sensitive values for the Kalshi key variables.

Security rules: sign the full `/trade-api/v2/...` path without query parameters; timestamps are milliseconds within a 30-second tolerance; never expose the private key in client-side code; `201` from create order means accepted, not resting.

Note: the merged repository also contains `api/kalshi.js`, `api/portfolio.js`, and other handlers from parallel sessions. The A9-prefixed files are additive and do not overwrite them.

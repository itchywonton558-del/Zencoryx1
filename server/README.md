# Authenticated Kalshi demo signer (server-only)

Wraps Kalshi **demo** portfolio endpoints with Ed25519 signing so a private key never enters browser/GitHub code.

## Before you run this
1. **Rotate the key pasted in the original chat** (Linear X24-2 / F-01). Do not use it.
2. Create a fresh API keypair in the demo account settings; keep the private key offline until step 3.
3. Provide secrets via environment only:
   - `KALSHI_API_KEY_ID`
   - `KALSHI_PRIVATE_KEY_PEM` (PEM text) **or** `KALSHI_PRIVATE_KEY_FILE` (path)
   - optional `KALSHI_API_BASE` (default `https://external-api.demo.kalshi.co/trade-api/v2`)
   - `PORT` (default 8787)
   - `ALLOW_DEMO_TRADES=true` — required for POST/DELETE orders. Leave unset until paper trading is reviewed.

## Run
```bash
node server/kalshi-server.mjs
curl localhost:8787/health
curl localhost:8787/api/portfolio/balance
curl localhost:8787/api/portfolio/positions
# only with ALLOW_DEMO_TRADES=true:
curl -X POST localhost:8787/api/portfolio/orders -H 'Content-Type: application/json' -d '{"ticker":"...","side":"bid","count":"1","price":"0.0100","time_in_force":"good_till_canceled","client_order_id":"..."}'
```

Signing (official docs, quick-start create-order): sign `timestampMs + METHOD + path` (path excludes query string) with Ed25519; send base64 signature in `KALSHI-ACCESS-SIGNATURE` with `KALSHI-ACCESS-KEY` and `KALSHI-ACCESS-TIMESTAMP`.

## Verified in this build
- `node --check` passes; `/health` responds; without env keys portfolio routes return 503 and trading stays disabled.
- Ed25519 sign/verify logic self-tested with a throwaway local keypair (discarded, never committed).
- **Not verified:** any live signed call (sandbox cannot reach kalshi.co; rotated key not provisioned). Treat first live call as a test: read-only balance first, tiny order second, check `remaining_count` semantics in the docs response.

The Vercel equivalent is `api/portfolio.js` (same env names, same gate).

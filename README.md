# Zencoryx1 — Kalshi Demo Dashboard

A static, GitHub Pages dashboard prototype for Kalshi **demo** markets, focused only on gas prices, elections, culture, crypto, and golf. It includes simulated alerts and trading so it remains interactive offline, plus a Node backend proxy for authenticated demo-account access.

> **Important:** The API private key was pasted into the original request. Treat it as compromised and rotate it before deployment. No private key is in this repository. See [Flagged for Review](docs/flagged.html) and `LIMITATIONS.md`.

## Preview locally

```bash
python3 -m http.server 8080 --directory docs
```

Open `http://localhost:8080`. Pages: dashboard, topics, portfolio, strategies, connections, verification, flagged items, executive summary.

## Data modes

- **SIMULATED**: deterministic event/price/volume/orderbook and simulated strategy fills. Never exchange data. Seed `zencoryx1-v1`.
- **LIVE**: Kalshi demo REST, when reachable. Browser direct fetch may fail due to CORS/network restrictions; use the signed backend proxy. The dashboard must never relabel simulated values as live.

## Backend

```bash
cd server
npm install
KALSHI_KEY_ID='...' KALSHI_PRIVATE_KEY="$(cat /path/to/private.pem)" npm start
```

Backend defaults to port 8787. Configure `KALSHI_BASE_URL` to the official demo REST base if needed. Routes: `/api/health`, `/api/markets`, `/api/markets/:ticker`, `/api/markets/:ticker/orderbook`, `/api/balance`, `/api/positions`, `/api/orders` GET/POST. Private key must stay server-side in env secrets only. Demo endpoints and signing rules are documented in `VERIFICATION.md` with official Kalshi links.

## Site deployment

GitHub Pages should publish from the `docs/` folder on `main`. Enable Pages in repo Settings if it is not already enabled. Vercel can host the Node backend; configure secrets in project environment variables and deploy `server/` (see `vercel.json`). No live deployment is claimed until verified.

## Persistence

`supabase/schema.sql` is an optional schema for ticks, alerts, trades, and resolutions. A Supabase project was not present at audit time; see `LIMITATIONS.md`.

## Verification

- `node server/kalshi.test.js` checks Ed25519 signing locally with a throwaway key; no network or credentials needed.
- `node --check docs/assets/sim.js && node --check docs/assets/app.js && node --check server/index.js` checks syntax.
- `node scripts/snapshot.js` refreshes the clearly labeled simulated market CSV.
- `VERIFICATION.md`, `docs/verification.html`, and `docs/flagged.html` contain source links and limitations.

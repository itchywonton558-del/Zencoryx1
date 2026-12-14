# Zencoryx Kalshi Demo Dashboard

Static GitHub Pages dashboard for tracking **Kalshi demo** markets across five topics only:
- Gas prices
- Elections
- Culture (mapped to Kalshi Entertainment category)
- Crypto
- Golf

## What it includes
- Live browser polling of Kalshi demo public market data (`https://external-api.demo.kalshi.co/trade-api/v2`)
- Verified snapshot fallback (`data/markets_snapshot.json`)
- Swing alerts for price moves >= $0.10 (all events + high-ROI filtered feed)
- Paper-trade simulation and strategy analytics (local browser state)
- Resolution tracking (yes/no when available)
- Price chart, liquidity/orderbook snapshot, and source-linked tables
- Verification + flagged-for-review pages

## Important
- **Demo environment only** (mock funds). Not financial advice.
- No API keys or private keys are stored in this repo.
- Every table row includes an official source link. Unconfirmed values are left blank and flagged.

## Official sources
- https://docs.kalshi.com/getting_started/api_environments
- https://docs.kalshi.com/getting_started/demo_env
- https://docs.kalshi.com/getting_started/quick_start_market_data
- https://docs.kalshi.com/getting_started/api_keys
- https://docs.kalshi.com/api-reference

## Local preview
Serve the folder with any static server, e.g.:

```bash
python3 -m http.server 8000
```

Then open `http://localhost:8000/`.

## Refresh snapshot
From a network that can reach the Kalshi demo API:

```bash
python3 scripts/fetch_snapshot.py > data/markets_snapshot.json
```

## Docs
- `docs/EXECUTIVE_SUMMARY.md`
- `docs/CONNECTOR_LIMITATIONS.md`
- `pages/sources.html` (verification)
- `pages/flagged.html` (manual review)

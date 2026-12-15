# data/ — canonical verified snapshot and legacy simulated snapshots

**Honesty rule:** `verified-snapshot.json` contains point-in-time values copied from official Kalshi demo REST responses and is the source for the canonical dashboard. Every object in a data list has an official `source` URL. Unverified values are blank and flagged; no value is inferred.

- `verified-snapshot.json` — canonical source-linked market, category-series, candlestick, orderbook, and resolution data. Generated manually from official demo API responses fetched on 2026-12-14. Official guide: <https://docs.kalshi.com/getting_started/quick_start_market_data>.
- `sources.csv` — official source register for endpoint and documentation claims.
- `markets_simulated.csv`, `trades_simulated.csv`, and `portfolio_simulated.csv` — legacy deterministic simulator outputs from earlier sessions (seed `zencoryx1-v1`). They are **SIMULATED**, are not exchange observations, and are not used by the canonical site.
- `docs/assets/sim.js` and `scripts/snapshot.js` — retained simulator code for audit. Do not present their outputs as live Kalshi data.

To regenerate the canonical site from `verified-snapshot.json`, run `python3 scripts/build_site.py`. To verify source links and local links, run `python3 scripts/verify_site.py`.

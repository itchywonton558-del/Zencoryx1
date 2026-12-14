# data/ — verified tables & simulated snapshots

> **Honesty rule:** Live Kalshi values are fetched at runtime (browser/backend) and labeled LIVE. Files here are **SIMULATED** snapshots from the deterministic engine (seed `zencoryx1-v1`) — never presented as exchange data. Every row carries a source link or is flagged unverified (see `VERIFICATION.md` §D).

| File | Contents | Source |
|---|---|---|
| `markets_simulated.csv` | 20 simulated events (5 topics × 4), highest-volume first | Simulator seed `zencoryx1-v1` (`docs/assets/sim.js`) |
| `trades_simulated.csv` | Empty template — populated by the dashboard engine at runtime | Simulator (`placeSimTrade`) |
| `portfolio_simulated.csv` | Bankroll template ($10,000 start) | Simulator |
| `sources.csv` | Official source link for every table row | Kalshi docs + topic officials |

To refresh snapshots: run the dashboard, or `node scripts/snapshot.js` (writes `data/markets_simulated.csv` from the same seed).

/* Kalshi Demo Dashboard — configuration
 * All endpoints verified against official Kalshi docs:
 * https://docs.kalshi.com/getting_started/api_environments
 * https://docs.kalshi.com/getting_started/demo_env
 */
window.KALSHI_CONFIG = {
  // Recommended demo REST host (official docs: "Demo's recommended Trade API root")
  restBase: "https://external-api.demo.kalshi.co/trade-api/v2",
  // Alternate supported demo REST host
  restBaseAlt: "https://demo-api.kalshi.co/trade-api/v2",
  // Recommended demo WebSocket (official docs)
  wsUrl: "wss://external-api-ws.demo.kalshi.co/trade-api/ws/v2",
  // Alternate supported demo WebSocket
  wsUrlAlt: "wss://demo-api.kalshi.co/trade-api/ws/v2",

  // Alert threshold: swing >= $0.10 in either direction (cents >= 10)
  swingThresholdCents: 10,

  // Poll intervals (ms)
  marketsPollMs: 15000,
  resolutionsPollMs: 60000,
  portfolioSyncNote: "Portfolio/orders require signed requests — synced by GitHub Actions (see data/portfolio.json)",

  // Chart time ranges: x-axis granularity choices (seconds / minutes / hours)
  chartRanges: {
    "5m":  { label: "5 min",   windowSec: 300,    tickSec: 30 },
    "15m": { label: "15 min",  windowSec: 900,    tickSec: 120 },
    "1h":  { label: "1 hour",  windowSec: 3600,   tickSec: 600 },
    "6h":  { label: "6 hours", windowSec: 21600,  tickSec: 3600 },
    "24h": { label: "24 hours",windowSec: 86400,  tickSec: 14400 }
  },

  // Topic classification keywords — events are grouped by these topics only.
  // Classification runs client-side against live event titles/tickers from the API,
  // so no ticker list is hardcoded (avoids stale/invented tickers).
  topics: {
    gas: {
      label: "Gas Prices",
      color: "#f59e0b",
      keywords: ["gas price", "gasoline", "regular gas", "premium gas", "diesel", "oil price", "wti", "crude", "barrel"]
    },
    elections: {
      label: "Elections",
      color: "#3b82f6",
      keywords: ["election", "president", "presidential", "senate", "senator", "congress", "house", "governor", "primary", "nominee", "vote", "democrat", "republican", "electoral"]
    },
    culture: {
      label: "Culture",
      color: "#a855f7",
      keywords: ["oscar", "grammy", "emmy", "tony award", "box office", "movie", "film", "celebrity", "music award", "billboard", "super bowl halftime", "met gala", "culture"]
    },
    crypto: {
      label: "Crypto",
      color: "#10b981",
      keywords: ["bitcoin", "btc", "ethereum", "eth", "crypto", "solana", "xrp", "dogecoin", "token", "blockchain"]
    },
    golf: {
      label: "Golf",
      color: "#22d3ee",
      keywords: ["golf", "pga", "masters", "open championship", "ryder cup", "fedex cup", "putt", "eagle", "birdie", "tiger woods", "scottie", "rory"]
    }
  },

  // Simulated trade strategies (paper trading against demo prices)
  strategies: {
    momentum: {
      label: "Momentum (follow ≥$0.10 swing)",
      description: "Enter in the direction of a confirmed ≥$0.10 swing; exit after price stalls or reverses ≥$0.05."
    },
    meanReversion: {
      label: "Mean Reversion (fade extremes)",
      description: "When price moves ≥$0.15 from its 1-hour mean, enter opposite the move; exit when price returns to within $0.03 of mean."
    },
    roiFilter: {
      label: "High-ROI filter",
      description: "Only enter events whose model ROI score is positive (liquidity × swing frequency ÷ distance to resolution), size by score."
    }
  },

  // Kalshi market page base (for event links) — official site
  kalshiEventBase: "https://demo.kalshi.com/trade-api/markets/",
  kalshiProdEventBase: "https://kalshi.com/markets/"
};

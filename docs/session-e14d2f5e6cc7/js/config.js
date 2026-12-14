/**
 * Kalshi Demo Dashboard configuration.
 * Official docs (verified):
 * - Demo env / endpoints: https://docs.kalshi.com/getting_started/demo_env
 * - API environments: https://docs.kalshi.com/getting_started/api_environments
 * - Market data quick start: https://docs.kalshi.com/getting_started/quick_start_market_data
 */
window.KALSHI_CONFIG = {
  // Official demo REST base (also supported per docs). See docs links above.
  demoBaseUrl: "https://demo-api.kalshi.co/trade-api/v2",
  // Alternate demo base given by user; NOT confirmed in the official docs pages fetched on 2026-12-14.
  altDemoBaseUrl: "https://demo-api.kalshi.co/trade-api/v2",
  // Official demo WS URL per docs.
  demoWsUrl: "wss://demo-api-ws.kalshi.co/trade-api/ws/v2",
  // User-provided WS URL (unverified against docs page): wss://demo-api.kalshi.co/trade-api/ws/v2
  altDemoWsUrl: "wss://demo-api.kalshi.co/trade-api/ws/v2",
  prodReadOnlyBaseUrl: "https://api.elections.kalshi.com/trade-api/v2",
  pollIntervalMs: 15000,
  swingThresholdDollars: 0.10,
  maxAlerts: 200,
  maxTicksPerMarket: 720, // enough for 1h at 5s or 3h at 15s
  topics: [
    {
      id: "gas_prices",
      label: "Gas Prices",
      color: "#d97706",
      // Transparent keyword rules (not from Kalshi taxonomy; heuristic for this demo).
      keywords: ["gas price", "gasoline", "gas prices", "gasoline price", "national gas", "oil price"],
      seriesHints: ["KXGAS", "GAS"]
    },
    {
      id: "elections",
      label: "Elections",
      color: "#2563eb",
      keywords: ["election", "president", "senate", "governor", "house", "primary", "nominee", "vote", "ballot", "trump", "biden"],
      seriesHints: ["KXELECTION", "KXPRES", "KXSENATE", "KXHOUSE", "KXGOV"]
    },
    {
      id: "culture",
      label: "Culture",
      color: "#9333ea",
      keywords: ["oscars", "grammy", "emmy", "box office", "movie", "album", "taylor swift", "beyonce", "super bowl halftime", "celebrity", "culture"],
      seriesHints: ["KXOSCAR", "KXGRAMMY", "KXEMMY", "KXCULTURE"]
    },
    {
      id: "crypto",
      label: "Crypto",
      color: "#0f9f6e",
      keywords: ["bitcoin", "btc", "ethereum", "eth", "crypto", "solana", "sol", "xrp", "dogecoin", "token"],
      seriesHints: ["KXBTC", "KXETH", "KXCRYPTO", "KXSOL", "KXXRP"]
    },
    {
      id: "golf",
      label: "Golf",
      color: "#5f8f1f",
      keywords: ["golf", "pga", "masters", "open championship", "ryder cup", "liv golf", "us open golf"],
      seriesHints: ["KXGOLF", "KXPGA", "KXMASTERS"]
    }
  ]
};

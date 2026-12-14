/**
 * Zencoryx Kalshi Demo Dashboard - configuration
 *
 * Verified API base URLs (Kalshi official docs, 2026-12-14):
 * - REST (recommended demo): https://external-api.demo.kalshi.co/trade-api/v2
 * - REST (also supported demo): https://demo-api.kalshi.co/trade-api/v2
 * - WS (recommended demo): wss://external-api-ws.demo.kalshi.co/trade-api/ws/v2
 * - WS (also supported demo): wss://demo-api.kalshi.co/trade-api/ws/v2
 * Sources:
 *   https://docs.kalshi.com/getting_started/api_environments
 *   https://docs.kalshi.com/getting_started/demo_env
 *   https://docs.kalshi.com/getting_started/quick_start_market_data
 */
window.ZCX = window.ZCX || {};

ZCX.CONFIG = {
  // Verified demo REST base (recommended). Public market-data endpoints require no auth.
  API_BASE: "https://external-api.demo.kalshi.co/trade-api/v2",
  API_BASE_FALLBACK: "https://demo-api.kalshi.co/trade-api/v2",
  // Verified demo WS (recommended). Requires API-key auth handshake for private channels;
  // public ticker/orderbook channels may still require auth per Kalshi WS docs.
  WS_URL: "wss://external-api-ws.demo.kalshi.co/trade-api/ws/v2",
  WS_URL_FALLBACK: "wss://demo-api.kalshi.co/trade-api/ws/v2",

  // Demo UI (for human reference links)
  DEMO_UI: "https://demo.kalshi.co",
  PROD_UI: "https://kalshi.com",

  // Polling
  POLL_MS: 15000,            // live poll interval (ms)
  FAST_POLL_MS: 5000,        // fast mode
  ALERT_SWING_DOLLARS: 0.10, // >= $0.10 swing triggers alert (per prompt)
  MAX_ALERTS: 200,
  MAX_PRICE_HISTORY: 720,    // points per market in-memory (e.g. 3h @ 15s)

  // Portfolio simulation defaults
  STARTING_CASH_DOLLARS: 10000,
  DEFAULT_ORDER_CONTRACTS: 10,
  MAX_POSITION_CONTRACTS: 500,

  // Topic mapping. The prompt requires focus on: gas prices, elections, culture, crypto, and golf only.
  // Mapping is explicit and defensible against Kalshi's own category/tag structure
  // (verified via GET /search/tags_by_categories on demo API, 2026-12-14).
  TOPICS: [
    {
      id: "gas",
      label: "Gas Prices",
      badge: "gas",
      // Verified: Economics series like KXAAAGASM (US gas prices monthly) have category "Economics"
      // and tags ["Oil and energy","Econ Daily"] and title contains "gas price".
      // We include markets whose event/series/category/title match gas/AAA gas keywords.
      match: {
        categories: ["Economics", "Commodities"],
        seriesPrefixes: ["KXAAAGAS", "KXGAS"],
        titleKeywords: ["gas price", "gas prices", "gasoline"],
        tags: ["Oil and energy", "Oil & Gas"]
      },
      notes: "Mapped to Kalshi Economics/Commodities gas-price series (e.g. KXAAAGASM). Verified against demo API series KXAAAGASM (2026-12-14)."
    },
    {
      id: "elections",
      label: "Elections",
      badge: "elections",
      // Verified: Kalshi category "Elections" exists (tags_by_categories). 
      // Politics is a separate category; we include Elections category primarily and also
      // Politics events that are clearly election-related by title keywords.
      match: {
        categories: ["Elections"],
        seriesPrefixes: [],
        titleKeywords: ["election", "elect", "president", "senate", "governor", "primary", "nomination", "vote", "ballot"],
        tags: ["US Elections", "International elections", "Primaries", "Senate", "House", "Governor"]
      },
      notes: "Mapped to Kalshi 'Elections' category (verified via tags_by_categories, 2026-12-14). Some Politics-category election items may also match by keyword; mapping is documented."
    },
    {
      id: "culture",
      label: "Culture",
      badge: "culture",
      // "Culture" is not a Kalshi category name. Nearest verified category is Entertainment.
      // We map Culture -> Entertainment as a documented, transparent proxy.
      match: {
        categories: ["Entertainment"],
        seriesPrefixes: [],
        titleKeywords: ["oscars", "grammy", "emmy", "movie", "film", "album", "music", "culture", "box office", "tv", "television"],
        tags: ["Awards", "Movies", "Music", "Television"]
      },
      notes: "Transparent proxy mapping: user topic 'Culture' is mapped to Kalshi 'Entertainment' category (verified category name). Documented in SOURCES/limitations."
    },
    {
      id: "crypto",
      label: "Crypto",
      badge: "crypto",
      match: {
        categories: ["Crypto"],
        seriesPrefixes: ["KXBTC", "KXETH", "KXSOL", "KXXRP", "KXDOGE", "KXBTCD", "KXETHD"],
        titleKeywords: ["bitcoin", "ethereum", "crypto", "solana", "xrp", "doge", "btc", "eth"],
        tags: ["Bitcoin", "Ethereum", "Crypto", "BTC", "ETH", "SOL"]
      },
      notes: "Mapped to Kalshi 'Crypto' category (verified). Includes BTC/ETH/SOL/XRP/DOGE series."
    },
    {
      id: "golf",
      label: "Golf",
      badge: "golf",
      match: {
        categories: ["Sports"],
        seriesPrefixes: ["KXPGATOUR", "KXMASTERS", "KXPGA", "KXLIV", "KXGOLF"],
        titleKeywords: ["golf", "masters", "pga", "liv golf", "ryder cup", "open championship", "us open golf"],
        tags: ["Golf"]
      },
      notes: "Mapped to Kalshi Sports category filtered to Golf (verified tag/category structure). Example: KXPGATOUR-MAST27 Masters Tournament (verified 2026-12-14)."
    }
  ],

  // Official source links (for display / verification tables)
  SOURCES: {
    apiEnvironments: "https://docs.kalshi.com/getting_started/api_environments",
    demoEnv: "https://docs.kalshi.com/getting_started/demo_env",
    quickStartMarketData: "https://docs.kalshi.com/getting_started/quick_start_market_data",
    quickStartAuth: "https://docs.kalshi.com/getting_started/quick_start_authenticated_requests",
    apiKeys: "https://docs.kalshi.com/getting_started/api_keys",
    websockets: "https://docs.kalshi.com/getting_started/quick_start_websockets",
    openapi: "https://docs.kalshi.com/openapi.yaml",
    asyncapi: "https://docs.kalshi.com/asyncapi.yaml",
    llms: "https://docs.kalshi.com/llms.txt",
    helpCenter: "https://help.kalshi.com/kalshi-api",
    demoUI: "https://demo.kalshi.co",
    repo: "https://github.com/itchywonton558-del/Zencoryx1"
  }
};

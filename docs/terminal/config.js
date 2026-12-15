/* Public, non-secret browser configuration. Never place signing or service keys here. */
window.ZENCORYX_CONFIG = Object.freeze({
  API_BASE: 'https://feaxzaenefobyfiuyyur.supabase.co/functions/v1/desk-api',
  DEMO_API_BASE: 'https://external-api.demo.kalshi.co/trade-api/v2',
  DEMO_WEBSITE: 'https://demo.kalshi.co/',
  SNAPSHOT_REFRESH_MS: 15000,
  INSPECTOR_REFRESH_MS: 10000,
  REQUEST_TIMEOUT_MS: 20000,
  RELEASE: 'arena-7c04567a-v10',
  WINDOWS: [
    [30, '30s'], [60, '1m'], [300, '5m'], [900, '15m'],
    [3600, '1h'], [10800, '3h'], [21600, '6h'], [86400, '24h'],
  ],
});

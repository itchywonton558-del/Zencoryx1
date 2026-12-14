// Regression check (arena-70a85a7c): flags Kalshi route/shape patterns that were verified as wrong
// against the official docs (see docs/api-verification.html). Exit 1 on any hit.
const fs = require('fs'), path = require('path');
const root = path.join(__dirname, '..');
const files = ['server/index.js', 'server/server.js', 'server/kalshi.js', 'docs/assets/app-zen.js', 'docs/live/app.js', 'docs/assets/app.js', 'docs/assets/sim.js'];
const rules = [
  { id: 'legacy-order-route', re: /(proxy|kalshi)\(\s*['"`]\/portfolio\/orders['"`]\s*,\s*\{[^}]*POST/, why: 'legacy POST /portfolio/orders is deprecated per official OpenAPI; use POST /portfolio/events/orders (F-09)' },
  { id: 'candles-without-series', re: /[`'"]\/markets\/\$\{[^}]+\}\/candlesticks/, why: 'candlesticks live under /series/{series_ticker}/markets/{ticker}/candlesticks (F-10)' },
  { id: 'orderbook-yes-array', re: /orderbook\)?\.yes\b|\bob\.yes\b|orderbook\.yes\b/, why: 'orderbook shape is orderbook_fp.yes_dollars (F-11)' },
  { id: 'candle-close-field', re: /\.close\s*\?\?|price\?\.close\b/, why: 'candlestick price fields are *_dollars strings (F-12)' },
];
let hits = 0;
for (const f of files) {
  const p = path.join(root, f); if (!fs.existsSync(p)) continue;
  const lines = fs.readFileSync(p, 'utf8').split('\n');
  lines.forEach((ln, i) => rules.forEach(r => { if (r.re.test(ln)) { hits++; console.log(`${f}:${i + 1} [${r.id}] ${r.why}`); } }));
}
console.log(`api-route check: ${hits} issue(s) across ${files.length} files`);
process.exit(hits ? 1 : 0);

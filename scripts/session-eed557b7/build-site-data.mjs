#!/usr/bin/env node
/**
 * session eed557b7 — mirror the committed demo data into the sub-site's data/
 * folder so GitHub Pages can serve everything with relative fetches.
 * Read-only over data/live/**; writes only docs/session-eed557b7/data/**.
 */
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import crypto from 'node:crypto';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const SRC = path.join(ROOT, 'data/live');
const OUT = path.join(ROOT, 'docs/session-eed557b7/data');

const FILES = [
  'alerts.json',
  'markets.json',
  'resolutions.json',
  'orderbooks.json',
  'events.json',
  'demo-account.json',
  'portfolio.json',
  'strategies.json',
  'engine-state.json',
];

mkdirSync(OUT, { recursive: true });
const manifest = [];
for (const f of FILES) {
  const from = path.join(SRC, f);
  const raw = readFileSync(from); // validates JSON by parse below
  JSON.parse(raw.toString('utf8'));
  writeFileSync(path.join(OUT, f), raw);
  manifest.push({ file: f, bytes: raw.length, sha256: crypto.createHash('sha256').update(raw).digest('hex') });
}
writeFileSync(path.join(OUT, 'manifest.json'), JSON.stringify({
  schema: 'zencoryx-eed-site-data-v1',
  generatedAt: Date.now(),
  note: 'Verbatim copies of committed Kalshi DEMO snapshots from data/live/** (see manifest sha256).',
  sourceDir: 'data/live',
  officialDocs: {
    markets: 'https://docs.kalshi.com/api-reference/market/get-markets',
    orderbook: 'https://docs.kalshi.com/api-reference/market/get-market-orderbook',
    demoEnv: 'https://docs.kalshi.com/getting_started/demo_env',
  },
  files: manifest,
}, null, 2));
console.log(`[build-site-data] mirrored ${manifest.length} files (${manifest.reduce((s, m) => s + m.bytes, 0)} bytes) -> docs/session-eed557b7/data`);

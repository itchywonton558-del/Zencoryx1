#!/usr/bin/env node
/* Authenticated demo portfolio sync — GitHub Actions only.
 * Signs Ed25519 exactly per official docs (docs.kalshi.com/getting_started/api_keys):
 *   msg = timestampMs + "GET" + pathWithoutQuery
 *   headers: KALSHI-ACCESS-KEY / KALSHI-ACCESS-TIMESTAMP / KALSHI-ACCESS-SIGNATURE
 *
 * Response schemas verified 2026-12-14:
 *  - GET /portfolio/balance → { balance:int(cents), balance_dollars:str,
 *      portfolio_value:int(cents), portfolio_value_dollars:str, updated_ts:int }
 *    https://docs.kalshi.com/api-reference/portfolio/get-balance
 *  - GET /portfolio/positions → { market_positions:[{ ticker, position_fp,
 *      market_exposure_dollars, realized_pnl_dollars, fees_paid_dollars,
 *      last_updated_ts, … }], cursor }
 *    position_fp official semantics: positive = YES contracts, negative = NO.
 *    https://docs.kalshi.com/api-reference/portfolio/get-positions
 *
 * Writes data/portfolio.json. null = not provided by API — never inferred.
 */
import { writeFile, mkdir } from "node:fs/promises";
import path from "node:path";
import crypto from "node:crypto";

const KEY_ID = process.env.KALSHI_DEMO_KEY_ID;
const PEM = process.env.KALSHI_DEMO_PRIVATE_KEY;
const REST = process.env.KALSHI_REST || "https://external-api.demo.kalshi.co/trade-api/v2";
const OUT = path.resolve("data/portfolio.json");

if (!KEY_ID || !PEM) {
  console.error("Missing KALSHI_DEMO_KEY_ID / KALSHI_DEMO_PRIVATE_KEY");
  process.exit(1);
}

function sign(text, pem) {
  const key = crypto.createPrivateKey(pem.trim());
  if (key.asymmetricKeyType !== "ed25519") {
    throw new Error(`Expected ed25519 key, got ${key.asymmetricKeyType}`);
  }
  // Ed25519 signs the message directly (RFC 8032) — per official sample
  return crypto.sign(null, Buffer.from(text, "utf8"), key).toString("base64");
}

async function kalshiGet(pathWithQuery) {
  const base = REST.replace(/\/+$/, "");
  // Official spec: sign full URL path from API root (e.g. /trade-api/v2/portfolio/balance), without query string.
  const fullPath = new URL(base + pathWithQuery).pathname;
  const ts = String(Date.now());
  const sig = sign(ts + "GET" + fullPath, PEM);
  const res = await fetch(base + pathWithQuery, {
    headers: {
      "KALSHI-ACCESS-KEY": KEY_ID,
      "KALSHI-ACCESS-TIMESTAMP": ts,
      "KALSHI-ACCESS-SIGNATURE": sig,
      Accept: "application/json"
    }
  });
  const body = await res.text();
  if (!res.ok) throw new Error(`GET ${fullPath} -> ${res.status}: ${body.slice(0, 400)}`);
  return JSON.parse(body);
}

const balance = await kalshiGet("/portfolio/balance")
  .catch(e => { console.error("balance failed:", e.message); return null; });

// positions: cursor-paginate with count_filter=position (official params)
const positions = [];
let cursor = "";
for (let page = 0; page < 10; page++) {
  const q = `/portfolio/positions?limit=1000&count_filter=position${cursor ? `&cursor=${encodeURIComponent(cursor)}` : ""}`;
  const data = await kalshiGet(q).catch(e => { console.error("positions failed:", e.message); return null; });
  if (!data) break;
  positions.push(...(data.market_positions || []));
  cursor = data.cursor || "";
  if (!cursor) break;
}

// Derived side is OFFICIAL semantics: position_fp positive = YES, negative = NO
const posList = positions.map(p => {
  const fp = KalshiFp(p.position_fp);
  return {
    ticker: p.ticker ?? null,
    side: fp == null ? null : fp > 0 ? "YES" : fp < 0 ? "NO" : "FLAT",
    qty: fp == null ? null : Math.abs(fp),
    exposureDollars: p.market_exposure_dollars ?? null,
    realizedPnlDollars: p.realized_pnl_dollars ?? null,
    feesDollars: p.fees_paid_dollars ?? null,
    lastUpdated: p.last_updated_ts ?? null
  };
});

const snap = {
  syncedAt: new Date().toISOString(),
  // verified fields straight from GET /portfolio/balance
  balance_cents: balance?.balance ?? null,
  balance_dollars: balance?.balance_dollars ?? null,
  portfolio_value_cents: balance?.portfolio_value ?? null,
  portfolio_value_dollars: balance?.portfolio_value_dollars ?? null,
  balance_updated_ts: balance?.updated_ts ?? null,
  realizedPnl: null, // not a balance field — left null (never inferred)
  winRate: null,     // not provided by API — left null
  tradeCount: null,  // filled only from verified orders if fetched
  byStrategy: {},    // populated from local paper-trading export (strategies.js)
  positions: posList,
  positionsCount: posList.length,
  note: "Synced server-side by GitHub Actions with Ed25519 signing (docs.kalshi.com/getting_started/api_keys). null = not provided by the API, left blank per verification policy.",
  sources: {
    balance: "https://docs.kalshi.com/api-reference/portfolio/get-balance",
    positions: "https://docs.kalshi.com/api-reference/portfolio/get-positions",
    signing: "https://docs.kalshi.com/getting_started/api_keys"
  }
};

await mkdir(path.dirname(OUT), { recursive: true });
await writeFile(OUT, JSON.stringify(snap, null, 2));
console.log("Wrote", OUT);
console.log(JSON.stringify({
  balance_dollars: snap.balance_dollars,
  portfolio_value_dollars: snap.portfolio_value_dollars,
  positions: snap.positionsCount
}, null, 2));

function KalshiFp(v) {
  if (v === null || v === undefined || v === "") return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
}

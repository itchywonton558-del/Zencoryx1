#!/usr/bin/env node
// Bounded demo hypothesis test: does a post-only bid that JOINS the best YES bid
// in high-volume 1-cent-spread markets fill within a 30-minute window?
//   node scripts/v0/maker-test.mjs place   -> places <= MAX_ORDERS post-only bids, records quotes
//   node scripts/v0/maker-test.mjs check   -> records fills/status for those orders from the API
// Endpoint: POST /portfolio/events/orders (Create Order V2). Legacy POST /portfolio/orders is 410 Gone.
// Docs: https://docs.kalshi.com/api-reference/orders/create-order-v2
import { readFile, writeFile, mkdir } from "node:fs/promises";
import path from "node:path";
import { kalshi, paginate } from "./kalshi-auth.mjs";

const OUT = path.resolve("data/v0/maker-test.json");
const SERIES = "KXBTCY";
const MAX_ORDERS = 2;
const CONTRACTS = 5;
const MAX_TOTAL_RISK_DOLLARS = 3;
const WINDOW_SECONDS = 1800;
const marketUrl = (t) => `https://external-api.demo.kalshi.co/trade-api/v2/markets/${t}`;

async function place() {
  const { markets } = await kalshi("GET", `/markets?series_ticker=${SERIES}&status=open&limit=200`, { auth: false });
  const now = Date.now();
  const picks = markets
    .filter((m) => {
      const b = Number(m.yes_bid_dollars), a = Number(m.yes_ask_dollars);
      return b >= 0.1 && a <= 0.9 && a > b && m.price_level_structure === "linear_cent" &&
        new Date(m.close_time) - now > 2 * 3600e3;
    })
    .sort((x, y) => Number(y.volume_24h_fp) - Number(x.volume_24h_fp))
    .slice(0, MAX_ORDERS);

  const risk = picks.reduce((s, m) => s + CONTRACTS * Number(m.yes_bid_dollars), 0);
  if (!picks.length) throw new Error("No eligible markets; nothing placed.");
  if (risk > MAX_TOTAL_RISK_DOLLARS) throw new Error(`Risk $${risk.toFixed(2)} exceeds cap; nothing placed.`);

  const expiration = Math.floor(now / 1000) + WINDOW_SECONDS;
  const orders = [];
  for (const [i, m] of picks.entries()) {
    const request = {
      ticker: m.ticker,
      client_order_id: `v0-7e3a-maker-${now}-${i}`,
      side: "bid",
      count: String(CONTRACTS),
      price: Number(m.yes_bid_dollars).toFixed(4),
      time_in_force: "good_till_canceled",
      expiration_time: expiration,
      post_only: true,
      self_trade_prevention_type: "maker",
    };
    const quote = {
      yes_bid_dollars: m.yes_bid_dollars,
      yes_ask_dollars: m.yes_ask_dollars,
      yes_bid_size_fp: m.yes_bid_size_fp,
      volume_24h_fp: m.volume_24h_fp,
      captured_at: new Date().toISOString(),
      source: marketUrl(m.ticker),
    };
    try {
      const response = await kalshi("POST", "/portfolio/events/orders", { body: request });
      orders.push({ request, quote_at_placement: quote, response });
    } catch (e) {
      orders.push({ request, quote_at_placement: quote, error: { status: e.status, body: e.body } });
    }
  }

  const record = {
    session: "v0-7e3a",
    environment: "demo",
    hypothesis:
      `A post-only bid joining the best YES bid (${CONTRACTS} contracts) in the ${MAX_ORDERS} highest 24h-volume ` +
      `${SERIES} markets fills at least partially within ${WINDOW_SECONDS / 60} minutes, saving the 1-cent spread vs. taking the ask.`,
    falsified_if: "No order has fill_count > 0 when the window expires.",
    bounds: { max_orders: MAX_ORDERS, contracts_each: CONTRACTS, max_total_risk_dollars: MAX_TOTAL_RISK_DOLLARS, planned_risk_dollars: +risk.toFixed(4), expiration_time: expiration },
    placed_at: new Date(now).toISOString(),
    orders,
    checks: [],
    sources: {
      create_order_v2: "https://docs.kalshi.com/api-reference/orders/create-order-v2",
      get_orders: "https://docs.kalshi.com/api-reference/orders/get-orders",
      get_fills: "https://docs.kalshi.com/api-reference/portfolio/get-fills",
    },
  };
  await mkdir(path.dirname(OUT), { recursive: true });
  await writeFile(OUT, JSON.stringify(record, null, 2) + "\n");
  console.log(JSON.stringify(orders.map((o) => ({ ticker: o.request.ticker, price: o.request.price, ...(o.response || o.error) })), null, 2));
}

async function check() {
  const record = JSON.parse(await readFile(OUT, "utf8"));
  const ids = new Set(record.orders.map((o) => o.response?.order_id).filter(Boolean));
  const orders = (await paginate("/portfolio/orders?limit=200", "orders")).filter((o) => ids.has(o.order_id));
  const fills = (await paginate("/portfolio/fills?limit=200", "fills")).filter((f) => ids.has(f.order_id));
  const snapshot = {
    checked_at: new Date().toISOString(),
    window_expired: Date.now() / 1000 >= record.bounds.expiration_time,
    orders: orders.map((o) => ({
      order_id: o.order_id, ticker: o.ticker, status: o.status, yes_price_dollars: o.yes_price_dollars,
      fill_count_fp: o.fill_count_fp, remaining_count_fp: o.remaining_count_fp,
      maker_fees_dollars: o.maker_fees_dollars, taker_fees_dollars: o.taker_fees_dollars,
    })),
    fills: fills.map((f) => ({
      fill_id: f.fill_id, order_id: f.order_id, ticker: f.ticker, count_fp: f.count_fp,
      yes_price_dollars: f.yes_price_dollars, fee_cost: f.fee_cost, is_taker: f.is_taker, created_time: f.created_time,
    })),
  };
  const filled = snapshot.orders.reduce((s, o) => s + Number(o.fill_count_fp || 0), 0);
  snapshot.verdict = filled > 0 ? "supported (some maker fill)" : snapshot.window_expired ? "falsified (no fill in window)" : "pending";
  record.checks.push(snapshot);
  await writeFile(OUT, JSON.stringify(record, null, 2) + "\n");
  console.log(JSON.stringify(snapshot, null, 2));
}

const mode = process.argv[2];
if (mode === "place") await place();
else if (mode === "check") await check();
else { console.error("usage: maker-test.mjs place|check"); process.exit(2); }

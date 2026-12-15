#!/usr/bin/env node
// Authenticated Kalshi demo-account ledger -> data/v0/account-ledger.json
// Every "api" value is copied verbatim from an official endpoint response.
// "derived" values are arithmetic on those fields and are labeled as such.
// user_id is dropped from published orders.
import { writeFile, mkdir } from "node:fs/promises";
import path from "node:path";
import { kalshi, paginate } from "./kalshi-auth.mjs";

const DOCS = {
  balance: "https://docs.kalshi.com/api-reference/portfolio/get-balance",
  positions: "https://docs.kalshi.com/api-reference/portfolio/get-positions",
  fills: "https://docs.kalshi.com/api-reference/portfolio/get-fills",
  orders: "https://docs.kalshi.com/api-reference/orders/get-orders",
  settlements: "https://docs.kalshi.com/api-reference/portfolio/get-settlements",
  market: "https://docs.kalshi.com/api-reference/market/get-market",
  signing: "https://docs.kalshi.com/getting_started/api_keys",
};
const marketUrl = (t) => `https://external-api.demo.kalshi.co/trade-api/v2/markets/${t}`;
const num = (v) => (v === null || v === undefined || v === "" ? null : Number.isFinite(Number(v)) ? Number(v) : null);

const out = path.resolve(process.argv[2] || "data/v0/account-ledger.json");

const balance = await kalshi("GET", "/portfolio/balance");
const positions = await paginate("/portfolio/positions?limit=200", "market_positions");
const fills = await paginate("/portfolio/fills?limit=200", "fills");
const orders = await paginate("/portfolio/orders?limit=200", "orders");
const settlements = await paginate("/portfolio/settlements?limit=200", "settlements");

const tickers = [...new Set([...positions, ...fills, ...orders].map((x) => x.ticker).filter(Boolean))];
const markets = {};
for (const t of tickers) {
  try {
    const m = (await kalshi("GET", `/markets/${t}`, { auth: false })).market;
    markets[t] = {
      ticker: m.ticker,
      event_ticker: m.event_ticker,
      title: m.title,
      status: m.status,
      result: m.result || null,
      yes_bid_dollars: m.yes_bid_dollars ?? null,
      yes_ask_dollars: m.yes_ask_dollars ?? null,
      last_price_dollars: m.last_price_dollars ?? null,
      yes_bid_size_fp: m.yes_bid_size_fp ?? null,
      yes_ask_size_fp: m.yes_ask_size_fp ?? null,
      volume_fp: m.volume_fp ?? null,
      close_time: m.close_time ?? null,
      source: marketUrl(t),
    };
  } catch (e) {
    markets[t] = { ticker: t, error: String(e.message), source: marketUrl(t) };
  }
}

const positionRows = positions
  .filter((p) => num(p.position_fp) !== 0)
  .map((p) => {
    const qty = num(p.position_fp);
    const m = markets[p.ticker] || {};
    // Positive position_fp = YES contracts, negative = NO (official semantics).
    const side = qty > 0 ? "YES" : "NO";
    const exitBid = side === "YES" ? num(m.yes_bid_dollars) : m.yes_ask_dollars == null ? null : 1 - num(m.yes_ask_dollars);
    const cost = num(p.market_exposure_dollars);
    const markValue = exitBid == null ? null : +(Math.abs(qty) * exitBid).toFixed(4);
    return {
      ticker: p.ticker,
      side,
      contracts: Math.abs(qty),
      exposure_dollars: p.market_exposure_dollars,
      fees_paid_dollars: p.fees_paid_dollars,
      realized_pnl_dollars: p.realized_pnl_dollars,
      last_updated_ts: p.last_updated_ts,
      derived_exit_price: exitBid,
      derived_mark_value_dollars: markValue,
      derived_unrealized_pnl_dollars:
        markValue == null || cost == null ? null : +(markValue - cost - (num(p.fees_paid_dollars) || 0)).toFixed(4),
      market_status: m.status ?? null,
      source: marketUrl(p.ticker),
    };
  });

const ledger = {
  generated_at: new Date().toISOString(),
  environment: "demo (external-api.demo.kalshi.co)",
  session: "v0-7e3a",
  balance: {
    balance_dollars: balance.balance_dollars ?? null,
    portfolio_value_dollars: balance.portfolio_value_dollars ?? null,
    balance_breakdown: balance.balance_breakdown ?? null,
    updated_ts: balance.updated_ts ?? null,
    source: DOCS.balance,
  },
  positions: positionRows,
  fills: fills.map((f) => ({
    fill_id: f.fill_id,
    order_id: f.order_id,
    ticker: f.ticker,
    action: f.action,
    side: f.side,
    count_fp: f.count_fp,
    yes_price_dollars: f.yes_price_dollars,
    no_price_dollars: f.no_price_dollars,
    fee_cost: f.fee_cost,
    is_taker: f.is_taker,
    created_time: f.created_time,
  })),
  orders: orders.map(({ user_id, ...o }) => ({
    order_id: o.order_id,
    client_order_id: o.client_order_id,
    ticker: o.ticker,
    action: o.action,
    side: o.side,
    type: o.type,
    status: o.status,
    yes_price_dollars: o.yes_price_dollars,
    initial_count_fp: o.initial_count_fp,
    fill_count_fp: o.fill_count_fp,
    remaining_count_fp: o.remaining_count_fp,
    taker_fees_dollars: o.taker_fees_dollars,
    maker_fees_dollars: o.maker_fees_dollars,
    created_time: o.created_time,
  })),
  settlements,
  markets,
  totals: {
    derived_open_mark_value_dollars: +positionRows.reduce((a, r) => a + (r.derived_mark_value_dollars || 0), 0).toFixed(4),
    derived_open_unrealized_pnl_dollars: +positionRows.reduce((a, r) => a + (r.derived_unrealized_pnl_dollars || 0), 0).toFixed(4),
    fills_count: fills.length,
    orders_count: orders.length,
    settlements_count: settlements.length,
  },
  method:
    "Signed GET requests per official docs. derived_* = contracts x current exit-side quote (YES: yes_bid; NO: 1 - yes_ask) minus exposure and fees. Derived values are calculations, not API fields.",
  sources: DOCS,
};

await mkdir(path.dirname(out), { recursive: true });
await writeFile(out, JSON.stringify(ledger, null, 2) + "\n");
console.log(JSON.stringify({ out, balance: ledger.balance.balance_dollars, ...ledger.totals }, null, 2));

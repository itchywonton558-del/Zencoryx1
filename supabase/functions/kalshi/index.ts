// Zencoryx1 — Kalshi proxy (Supabase Edge Function, Deno). Public, CORS-open, key stays server-side.
// Official sources checked 2026-12-14:
//  environments https://docs.kalshi.com/getting_started/api_environments
//  signing      https://docs.kalshi.com/getting_started/quick_start_authenticated_requests
//  public data  https://docs.kalshi.com/getting_started/quick_start_market_data
//  markets      https://docs.kalshi.com/api-reference/market/get-markets
//  orderbook    https://docs.kalshi.com/api-reference/market/get-market-orderbook
//  candlesticks https://docs.kalshi.com/api-reference/market/get-market-candlesticks
//  create order https://docs.kalshi.com/api-reference/orders/create-order-v2
// Secrets: KALSHI_KEY_ID, KALSHI_PRIVATE_KEY_PEM, optional KALSHI_ALLOW_DEMO_ORDERS.

const DEMO_BASE = "https://external-api.demo.kalshi.co/trade-api/v2";
const PROD_BASE = "https://external-api.kalshi.com/trade-api/v2";
const KEY_ID = Deno.env.get("KALSHI_KEY_ID") ?? "";
const PEM = Deno.env.get("KALSHI_PRIVATE_KEY_PEM") ?? Deno.env.get("KALSHI_PRIVATE_KEY") ?? "";
const ORDERS_ENABLED = (Deno.env.get("KALSHI_ALLOW_DEMO_ORDERS") ?? "0") === "1";
// F-45-01 (verified live 2026-12-15): the signed demo-account routes are fail-closed.
// They answer only when DESK_ACCESS_TOKEN is set as a function secret AND the caller
// presents it (x-desk-token header or Authorization: Bearer). No token => 403.
// Public market-data routes are unaffected (no auth needed per official docs).
const DESK_TOKEN = (Deno.env.get("DESK_ACCESS_TOKEN") ?? "").trim();
function privateAllowed(req: Request): boolean {
  if (!DESK_TOKEN) return false;
  const direct = (req.headers.get("x-desk-token") ?? "").trim();
  const auth = req.headers.get("authorization") ?? "";
  const m = /^Bearer\s+(.+)$/i.exec(auth);
  const got = direct || (m ? m[1].trim() : "");
  return Boolean(got) && got.length === DESK_TOKEN.length && timingSafeEqualStr(got, DESK_TOKEN);
}
function timingSafeEqualStr(a: string, b: string): boolean {
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}
const PRIVATE_LOCKED = { error: "private_routes_locked", detail: "Signed demo-account routes are disabled until DESK_ACCESS_TOKEN is set on this function and sent as x-desk-token or Authorization: Bearer.", source: "https://docs.kalshi.com/getting_started/api_keys" };
const DEMO_BASE_ENV = (Deno.env.get("KALSHI_BASE_URL") ?? DEMO_BASE).replace(/\/+$/, "");

const CORS: Record<string, string> = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "content-type, authorization, x-desk-token",
  "Access-Control-Allow-Methods": "GET,POST,OPTIONS",
  "Content-Type": "application/json; charset=utf-8",
  "Cache-Control": "no-store",
};

const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: CORS });

function pemBody(): string | null {
  if (!PEM) return null;
  const t = PEM.replace(/\\n/g, "\n").trim();
  if (!t) return null;
  return t.includes("BEGIN") ? t : `-----BEGIN PRIVATE KEY-----\n${t}\n-----END PRIVATE KEY-----\n`;
}

function der(pem: string): Uint8Array {
  const raw = atob(pem.replace(/-----[^-]+-----/g, "").replace(/\s+/g, ""));
  const out = new Uint8Array(raw.length);
  for (let i = 0; i < raw.length; i++) out[i] = raw.charCodeAt(i);
  return out;
}

let keyCache: Promise<CryptoKey | null> | null = null;
function signingKey(): Promise<CryptoKey | null> {
  if (!keyCache) {
    keyCache = (async () => {
      const body = pemBody();
      if (!body) return null;
      try { return await crypto.subtle.importKey("pkcs8", der(body), { name: "Ed25519" }, false, ["sign"]); }
      catch { return null; }
    })();
  }
  return keyCache;
}

function b64(buf: ArrayBuffer): string {
  let s = "";
  for (const b of new Uint8Array(buf)) s += String.fromCharCode(b);
  return btoa(s);
}

async function authHeaders(method: string, apiPath: string): Promise<Record<string, string>> {
  const key = await signingKey();
  if (!key || !KEY_ID) return {};
  const ts = String(Date.now());
  const sig = await crypto.subtle.sign("Ed25519", key, new TextEncoder().encode(ts + method.toUpperCase() + apiPath));
  return { "KALSHI-ACCESS-KEY": KEY_ID, "KALSHI-ACCESS-TIMESTAMP": ts, "KALSHI-ACCESS-SIGNATURE": b64(sig) };
}

const READ = [
  /^\/markets$/, /^\/markets\/[A-Za-z0-9._-]+$/, /^\/markets\/[A-Za-z0-9._-]+\/orderbook$/,
  /^\/series$/, /^\/series\/[A-Za-z0-9._-]+\/markets\/[A-Za-z0-9._-]+\/candlesticks$/, /^\/series\/[A-Za-z0-9._-]+$/,
  /^\/events$/, /^\/events\/[A-Za-z0-9._-]+$/, /^\/exchange\/status$/,
];
const PRIVATE = [
  /^\/portfolio\/balance$/, /^\/portfolio\/positions$/, /^\/portfolio\/fills$/, /^\/portfolio\/orders$/,
  /^\/portfolio\/events\/orders$/,
];

type Call = { status: number; ok: boolean; json: any; ms: number; signed: boolean; path: string; qs: string; base: string };

function baseFor(env: string) {
  return env === "demo" ? { base: DEMO_BASE_ENV, sign: true } : { base: PROD_BASE, sign: false };
}

async function call(method: string, route: string, opts: { body?: unknown; env?: string } = {}): Promise<Call> {
  const env = opts.env ?? "demo";
  const { base, sign } = baseFor(env);
  const [pathOnly, qs = ""] = route.split("?");
  const isPrivate = PRIVATE.some((re) => re.test(pathOnly));
  const okRoute = isPrivate ? PRIVATE.some((re) => re.test(pathOnly)) : READ.some((re) => re.test(pathOnly));
  if (!okRoute) return { status: 400, ok: false, json: { error: "route_not_allowed", path: pathOnly }, ms: 0, signed: false, path: pathOnly, qs, base };
  if (isPrivate && env !== "demo") {
    return { status: 403, ok: false, json: { error: "private_routes_are_demo_only", hint: "The configured API key belongs to the demo environment." }, ms: 0, signed: false, path: pathOnly, qs, base };
  }
  const apiPath = "/trade-api/v2" + pathOnly;
  const headers: Record<string, string> = { Accept: "application/json" };
  if (sign) Object.assign(headers, await authHeaders(method, apiPath));
  if (opts.body) headers["Content-Type"] = "application/json";
  const t0 = Date.now();
  try {
    const res = await fetch(base + pathOnly + (qs ? "?" + qs : ""), {
      method, headers,
      body: opts.body ? JSON.stringify(opts.body) : undefined,
      signal: AbortSignal.timeout(12000),
    });
    const text = await res.text();
    let parsed: any;
    try { parsed = JSON.parse(text); } catch { parsed = { raw: text.slice(0, 1200) }; }
    return { status: res.status, ok: res.ok, json: parsed, ms: Date.now() - t0, signed: Boolean(headers["KALSHI-ACCESS-SIGNATURE"]), path: apiPath, qs, base };
  } catch (e) {
    return { status: 0, ok: false, json: { error: "fetch_failed", message: (e as Error).message }, ms: Date.now() - t0, signed: Boolean(headers["KALSHI-ACCESS-SIGNATURE"]), path: apiPath, qs, base };
  }
}

const meta = (r: Call) => ({ path: r.path, query: r.qs, status: r.status, ms: r.ms, signed: r.signed, base: r.base, fetchedAt: new Date().toISOString() });
const fail = (r: Call) => ({ error: true, status: r.status, upstream: r.json, meta: meta(r) });
const UNIVERSE_CACHE = new Map<string, { v: any; t: number }>();
const fixed = (v: unknown, d: number) => (Number.isFinite(Number(v)) ? Number(v).toFixed(d) : null);

function sample(j: any) {
  if (!j || typeof j !== "object") return null;
  if (Array.isArray(j.markets)) return { markets: j.markets.length, first_ticker: j.markets[0]?.ticker ?? null };
  if (j.orderbook_fp) return { yes_levels: (j.orderbook_fp.yes_dollars ?? []).length, no_levels: (j.orderbook_fp.no_dollars ?? []).length };
  if (j.market) return { ticker: j.market.ticker, status: j.market.status, last_price_dollars: j.market.last_price_dollars ?? null };
  if (j.balance !== undefined) return { balance_cents: j.balance };
  if (Array.isArray(j.market_positions)) return { positions: j.market_positions.length };
  return Object.keys(j).slice(0, 8);
}

const TOPICS: [string, RegExp][] = [
  ["gas prices", /\b(gas|gasoline|natgas|natural gas|crude|oil|opec|wti|brent|diesel|fuel|barrel|pump price|refiner)\b/i],
  ["elections", /\b(election|president|presidential|senate|house|governor|congress|vote|votes|voter|primary|ballot|candidate|mayor|parliament|poll|polls|electoral|runoff|caucus)\b/i],
  ["culture", /\b(culture|movie|film|films|box office|boxoffice|music|album|celebrity|tv|television|award|awards|oscar|grammy|emmy|billboard|streaming|netflix|met gala)\b/i],
  ["crypto", /\b(crypto|bitcoin|btc|ethereum|eth|solana|sol|xrp|ripple|dogecoin|doge|coinbase|binance|blockchain|stablecoin|usdc|usdt|defi|nft)\b/i],
  ["golf", /\b(golf|pga|lpga|masters|ryder cup|liv golf|the open|open championship|tour championship|fedex cup|birdie|eagle|scottie|scheffler|rory|mcilroy)\b/i],
];

function classify(m: any): string | null {
  const hay = [m.title, m.subtitle, m.yes_sub_title, m.no_sub_title, m.event_ticker, m.ticker, m.series_ticker].filter(Boolean).join(" ");
  for (const [id, re] of TOPICS) if (re.test(hay)) return id;
  return null;
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: CORS });

  const u = new URL(req.url);
  let p = u.pathname.replace(/^.*\/kalshi(?=\/|$)/, "") || "/";
  if (p.length > 1) p = p.replace(/\/+$/, "");
  const q = u.searchParams;
  const env = q.get("env") === "demo" ? "demo" : "prod";

  if (p === "/" || p === "/health") {
    return json(200, {
      ok: true, service: "zencoryx1-kalshi-desk",
      demoBase: DEMO_BASE_ENV, productionBase: PROD_BASE,
      keyConfigured: Boolean(KEY_ID && pemBody()),
      signingKeyImported: Boolean(await signingKey()),
      privateRoutesLocked: !DESK_TOKEN,
      demoOrdersEnabled: ORDERS_ENABLED,
      defaultMarketEnv: "prod (public read-only)",
      privateRoutes: "demo only",
      time: new Date().toISOString(),
      health: { demo: meta(await call("GET", "/exchange/status", { env: "demo" })), prod: meta(await call("GET", "/exchange/status", { env: "prod" })) },
      sources: {
        environments: "https://docs.kalshi.com/getting_started/api_environments",
        signing: "https://docs.kalshi.com/getting_started/quick_start_authenticated_requests",
      },
    });
  }

  // Discovery: /series is the only documented way to browse by category, so we look up
  // series, classify them by title/tags, then pull their open markets. Cached for 5 minutes.
  if (p === "/universe") {
    const want = env;
    const hit = UNIVERSE_CACHE.get(want);
    if (hit && Date.now() - hit.t < 300000) return json(200, hit.v);
    const sres = await call("GET", "/series?include_volume=true", { env: want });
    if (!sres.ok) return json(sres.status, fail(sres));
    const allSeries = (sres.json.series ?? []) as any[];
    const byTopic: Record<string, any[]> = {};
    for (const sr of allSeries) {
      const t = classify({ title: sr.title, ticker: sr.ticker, subtitle: (sr.tags ?? []).join(" "), series_ticker: sr.ticker });
      if (!t) continue;
      (byTopic[t] = byTopic[t] ?? []).push({ ticker: sr.ticker, title: sr.title, category: sr.category ?? null, volume: Number(sr.volume_fp ?? 0) });
    }
    const picked: any[] = [];
    for (const t of Object.keys(byTopic)) {
      byTopic[t].sort((a, b) => b.volume - a.volume);
      for (const sr of byTopic[t].slice(0, 4)) picked.push({ ...sr, topic: t });
    }
    // No `status` filter here: per-series status filtering returned empty for series that do
    // have active markets, so we fetch all statuses and split client-side on close_time/status.
    const CLOSED = new Set(["finalized", "closed", "settled", "determined", "disputed"]);
    const compact = (m: any, sr: any) => ({
      ticker: m.ticker, event_ticker: m.event_ticker ?? null, title: m.title ?? null, subtitle: m.subtitle ?? null,
      yes_sub_title: m.yes_sub_title ?? null, no_sub_title: m.no_sub_title ?? null,
      status: m.status ?? null, result: m.result ?? null, close_time: m.close_time ?? null,
      settlement_ts: m.settlement_ts ?? null, settlement_value_dollars: m.settlement_value_dollars ?? null,
      last_price_dollars: m.last_price_dollars ?? null, previous_price_dollars: m.previous_price_dollars ?? null,
      yes_bid_dollars: m.yes_bid_dollars ?? null, yes_ask_dollars: m.yes_ask_dollars ?? null,
      no_bid_dollars: m.no_bid_dollars ?? null, no_ask_dollars: m.no_ask_dollars ?? null,
      yes_bid_size_fp: m.yes_bid_size_fp ?? null, yes_ask_size_fp: m.yes_ask_size_fp ?? null,
      volume_24h_fp: m.volume_24h_fp ?? null, volume_fp: m.volume_fp ?? null, open_interest_fp: m.open_interest_fp ?? null,
      floor_strike: m.floor_strike ?? null, rules_primary: String(m.rules_primary ?? "").slice(0, 300),
      series_ticker: sr.ticker, series_title: sr.title, topic: sr.topic,
    });
    const open: any[] = [];
    const settled: any[] = [];
    const seen = new Set<string>();
    const fetchErrors: any[] = [];
    const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
    // Kalshi meters requests with a token bucket, so pace the per-series reads and retry a 429 once.
    for (let i = 0; i < picked.length; i += 4) {
      const batch = picked.slice(i, i + 4);
      const results: Call[] = [];
      for (const sr of batch) {
        let r = await call("GET", `/markets?series_ticker=${encodeURIComponent(sr.ticker)}&limit=100`, { env: want });
        if (r.status === 429) { await sleep(1500); r = await call("GET", `/markets?series_ticker=${encodeURIComponent(sr.ticker)}&limit=100`, { env: want }); }
        if (!r.ok) fetchErrors.push({ series: sr.ticker, status: r.status, error: r.json?.message ?? r.json?.error ?? null });
        results.push(r);
      }
      results.forEach((r, idx) => {
        if (!r.ok) return;
        const sr = batch[idx];
        for (const raw of r.json.markets ?? []) {
          if (!raw?.ticker || seen.has(raw.ticker)) continue;
          seen.add(raw.ticker);
          const c = compact(raw, sr);
          const ct = c.close_time ? Date.parse(c.close_time) : null;
          const isOpen = !CLOSED.has(String(c.status ?? "")) && (ct === null || ct > Date.now() - 3600000);
          if (isOpen) open.push(c);
          else if (c.result === "yes" || c.result === "no") settled.push(c);
        }
      });
      await sleep(120);
    }
    const perTopic: Record<string, number> = {};
    for (const t of Object.keys(byTopic)) perTopic[t] = 0;
    for (const m of open) perTopic[m.topic] = (perTopic[m.topic] ?? 0) + 1;
    const payload = {
      env: want,
      discoveredAt: new Date().toISOString(),
      series_scanned: allSeries.length,
      series_used: picked,
      counts: perTopic,
      open_count: open.length,
      settled_count: settled.length,
      fetch_errors: fetchErrors,
      markets: open,
      settled: settled.slice(0, 120),
      meta: meta(sres),
    };
    UNIVERSE_CACHE.set(want, { v: payload, t: Date.now() });
    return json(200, payload);
  }

  if (p === "/coverage") {
    const want = q.get("env") === "demo" ? "demo" : "prod";
    const r = await call("GET", "/markets?status=open&limit=1000", { env: want });
    if (!r.ok) return json(r.status, fail(r));
    const rows = (r.json.markets ?? []) as any[];
    const counts: Record<string, { open_markets: number; sample_tickers: string[] }> = {};
    for (const [id] of TOPICS) counts[id] = { open_markets: 0, sample_tickers: [] };
    for (const m of rows) {
      const t = classify(m);
      if (!t) continue;
      counts[t].open_markets += 1;
      if (counts[t].sample_tickers.length < 3) counts[t].sample_tickers.push(m.ticker);
    }
    return json(200, { env: want, open_markets_scanned: rows.length, topics: counts, meta: meta(r) });
  }

  if (p === "/selftest") {
    const mayReadPrivate = privateAllowed(req);
    const probes: any[] = [];
    const run = async (name: string, route: string, e: string) => {
      const r = await call("GET", route, { env: e });
      probes.push({ name, env: e, path: r.path + (r.qs ? "?" + r.qs : ""), status: r.status, ok: r.ok, ms: r.ms, signed: r.signed, error: r.ok ? null : (r.json?.message ?? r.json?.error ?? null), sample: r.ok ? sample(r.json) : null });
      return r;
    };
    await run("prod_exchange_status", "/exchange/status", "prod");
    const prodList = await run("prod_markets_open", "/markets?status=open&limit=5", "prod");
    await run("demo_exchange_status", "/exchange/status", "demo");
    const demoList = await run("demo_markets_open", "/markets?status=open&limit=5", "demo");
    const first = (prodList.ok ? prodList.json.markets?.[0] : null) ?? (demoList.ok ? demoList.json.markets?.[0] : null);
    if (first?.ticker) {
      await run("market", `/markets/${first.ticker}`, prodList.ok ? "prod" : "demo");
      await run("orderbook", `/markets/${first.ticker}/orderbook?depth=3`, prodList.ok ? "prod" : "demo");
    }
    if (mayReadPrivate) {
      await run("demo_portfolio_balance", "/portfolio/balance", "demo");
      await run("demo_portfolio_positions", "/portfolio/positions?limit=3", "demo");
    }
    return json(200, {
      ranAt: new Date().toISOString(),
      allOk: probes.every((x) => x.ok), passed: probes.filter((x) => x.ok).length, total: probes.length,
      tickerProbed: first?.ticker ?? null, probes,
    });
  }

  if (p === "/markets") {
    const qs = new URLSearchParams();
    for (const k of ["status", "limit", "cursor", "event_ticker", "series_ticker", "tickers", "min_close_ts", "max_close_ts"]) {
      const v = q.get(k); if (v) qs.set(k, v);
    }
    if (!qs.has("limit")) qs.set("limit", "200");
    const r = await call("GET", "/markets?" + qs.toString(), { env });
    return json(r.status, r.ok ? { ...r.json, meta: meta(r) } : fail(r));
  }

  if (p === "/market") {
    const t = q.get("ticker");
    if (!t) return json(400, { error: "ticker_required" });
    const r = await call("GET", `/markets/${encodeURIComponent(t)}`, { env });
    return json(r.status, r.ok ? { ...r.json, meta: meta(r) } : fail(r));
  }

  if (p === "/orderbook") {
    const t = q.get("ticker");
    if (!t) return json(400, { error: "ticker_required" });
    const r = await call("GET", `/markets/${encodeURIComponent(t)}/orderbook?depth=${encodeURIComponent(q.get("depth") ?? "0")}`, { env });
    return json(r.status, r.ok ? { ...r.json, meta: meta(r) } : fail(r));
  }

  if (p === "/candles") {
    const ticker = q.get("ticker"), series = q.get("series"), period = q.get("period") ?? "1";
    if (!ticker || !series) return json(400, { error: "ticker_and_series_required", hint: "/series/{series_ticker}/markets/{ticker}/candlesticks" });
    if (!["1", "60", "1440"].includes(period)) return json(400, { error: "period_must_be_1_60_or_1440" });
    const end = q.get("end") ?? String(Math.floor(Date.now() / 1000));
    const span = Math.min(Number(q.get("span") ?? 3600), 5000 * Number(period) * 60);
    const start = q.get("start") ?? String(Math.floor(Date.now() / 1000) - span);
    const r = await call("GET", `/series/${encodeURIComponent(series)}/markets/${encodeURIComponent(ticker)}/candlesticks?start_ts=${start}&end_ts=${end}&period_interval=${period}`, { env });
    return json(r.status, r.ok ? { ...r.json, meta: meta(r) } : fail(r));
  }

  if (p === "/series") {
    const qs = new URLSearchParams();
    for (const k of ["category", "tags", "include_volume"]) {
      const v = q.get(k); if (v) qs.set(k, v);
    }
    const r = await call("GET", "/series" + (qs.toString() ? "?" + qs.toString() : ""), { env });
    return json(r.status, r.ok ? { ...r.json, meta: meta(r) } : fail(r));
  }

  if (p === "/events") {
    const qs = new URLSearchParams();
    for (const k of ["status", "limit", "cursor", "series_ticker", "with_nested_markets"]) {
      const v = q.get(k); if (v) qs.set(k, v);
    }
    if (!qs.has("limit")) qs.set("limit", "100");
    const r = await call("GET", "/events?" + qs.toString(), { env });
    return json(r.status, r.ok ? { ...r.json, meta: meta(r) } : fail(r));
  }

  if (p === "/portfolio") {
    // F-45-01: signed demo-account data is fail-closed behind DESK_ACCESS_TOKEN.
    if (!DESK_TOKEN) return json(403, PRIVATE_LOCKED);
    if (!privateAllowed(req)) return json(401, { error: "invalid_desk_token" });
    const out: Record<string, unknown> = { fetchedAt: new Date().toISOString(), base: DEMO_BASE_ENV, environment: "demo" };
    const routes: [string, string][] = [
      ["balance", "/portfolio/balance"], ["positions", "/portfolio/positions?limit=200"],
      ["fills", "/portfolio/fills?limit=100"], ["orders", "/portfolio/orders?limit=100"],
    ];
    await Promise.all(routes.map(async ([name, route]) => {
      const r = await call("GET", route, { env: "demo" });
      out[name] = r.ok ? r.json : { error: true, status: r.status, detail: r.json };
    }));
    return json(200, out);
  }

  if (p === "/order" && req.method === "POST") {
    // F-45-01: order placement requires BOTH the env gate and the caller token.
    if (!DESK_TOKEN) return json(403, PRIVATE_LOCKED);
    if (!privateAllowed(req)) return json(401, { error: "invalid_desk_token" });
    if (!ORDERS_ENABLED) return json(403, { error: "demo_orders_disabled", hint: "Set KALSHI_ALLOW_DEMO_ORDERS=1." });
    let body: any = {};
    try { body = await req.json(); } catch { body = {}; }
    if (!body?.ticker) return json(400, { error: "ticker_required" });
    const count = fixed(body.count, 2), price = fixed(body.price, 4);
    if (!count || Number(count) <= 0) return json(400, { error: "count_must_be_positive" });
    if (!price || Number(price) <= 0 || Number(price) >= 1) return json(400, { error: "price_must_be_between_0_and_1" });
    const payload = {
      ticker: String(body.ticker),
      side: body.side === "ask" ? "ask" : "bid",
      count, price,
      time_in_force: body.time_in_force === "good_till_canceled" ? "good_till_canceled" : "immediate_or_cancel",
      self_trade_prevention_type: "taker_at_cross",
      client_order_id: body.client_order_id ?? `zx-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`,
    };
    const r = await call("POST", "/portfolio/events/orders", { body: payload, env: "demo" });
    return json(r.status, { request: payload, response: r.json, meta: meta(r) });
  }

  return json(404, { error: "unknown_endpoint", path: p });
});

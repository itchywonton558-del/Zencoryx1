// Zencoryx1 — Kalshi DEMO WebSocket probe (Supabase Edge Function, Deno).
// Session 1bd3b3e6. Read-only: subscribes to the PUBLIC `ticker` channel and
// never places, amends or cancels orders. No account data is requested.
//
// Why this exists: the brief names two demo WebSocket endpoints and every
// prior record marks live WebSocket streaming "unverified". Browser pages
// cannot do the handshake themselves (custom headers are not allowed on a
// browser WebSocket, and the signing key must never reach the browser), so
// the handshake runs here, server-side, with the demo key already held in
// this project's function secrets (KALSHI_KEY_ID / KALSHI_PRIVATE_KEY_PEM),
// and returns only a sanitized capture of public market messages.
//
// Official references (fetched 2026-12-15):
//  - Quick Start: WebSockets   https://docs.kalshi.com/getting_started/quick_start_websockets
//  - WebSocket Connection      https://docs.kalshi.com/websockets/websocket-connection
//  - Market Ticker             https://docs.kalshi.com/websockets/market-ticker
//  - Auth signing              https://docs.kalshi.com/getting_started/quick_start_authenticated_requests
//  - API Environments          https://docs.kalshi.com/getting_started/api_environments
//  - Rate limits / WS limits   https://docs.kalshi.com/getting_started/rate_limits
//
// Handshake (official): headers KALSHI-ACCESS-KEY, KALSHI-ACCESS-TIMESTAMP
// (unix ms), KALSHI-ACCESS-SIGNATURE = sign(timestamp + "GET" + "/trade-api/ws/v2").
// Subscribe (official): {"id":N,"cmd":"subscribe","params":{"channels":["ticker"],"market_tickers":[...]}}
//
// Routes (GET only):
//   /health   public config/status, no network call, never returns key material
//   /probe    ?seconds=12 (1..20) &tickers=A,B,C (<=20) &mode=watchlist|all
//             opens ONE outbound WebSocket, captures, closes, returns sanitized JSON
//
// This function never returns key ids, signatures, headers, tokens, user ids,
// order ids or raw account payloads. Upstream error text is truncated.
//
// Note: Deno's native WebSocket in this hosted runtime rejected the
// non-standard `{ headers }` option ("Invalid protocol value"), so the
// outbound client uses `npm:ws` (the pattern Supabase's own WebSocket guide
// uses), which supports custom handshake headers.

import WebSocket from "npm:ws@^8";

const WS_URL = "wss://external-api-ws.demo.kalshi.co/trade-api/ws/v2"; // recommended demo host
const WS_URL_ALT = "wss://demo-api.kalshi.co/trade-api/ws/v2"; // also-supported shared demo host
const WS_PATH = "/trade-api/ws/v2"; // official signing path (no query)
const SESSION = "1bd3b3e6";
const MAX_SECONDS = 20;
const DEFAULT_SECONDS = 12;
const MAX_TICKERS = 20;
const MAX_MESSAGES = 400;
const MAX_SAMPLES = 20;

// Default watchlist: active markets from across the five requested topics,
// chosen from the committed collector snapshot (data/live/markets.json) by
// 24h volume. Callers may pass ?tickers=... to override.
const DEFAULT_TICKERS = [
  "KXBTCD-26DEC1517-T44249.99", // crypto
  "KXBTCY-27JAN0100-B97500", // crypto
  "KXHORMUZNORM-26MAR17-B270701", // elections
  "KXPRESNOMD-28-JP", // elections
  "KXRT-AVE-45", // culture
  "KXRT-DUNE-75", // culture
  "KXAAAGASM-26DEC31-3.30", // gas prices
  "KXWTIMAX-26DEC31-T180", // gas prices
  "KXPGATOUR-MAST27-SSCH", // golf
  "KXPGATOUR-MAST27-MFIT", // golf
];

const CORS: Record<string, string> = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "content-type, authorization, x-desk-token",
  "Access-Control-Allow-Methods": "GET, OPTIONS",
  "Content-Type": "application/json; charset=utf-8",
  "Cache-Control": "no-store",
};

const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: CORS });

const DOCS = {
  quickStart: "https://docs.kalshi.com/getting_started/quick_start_websockets",
  connection: "https://docs.kalshi.com/websockets/websocket-connection",
  ticker: "https://docs.kalshi.com/websockets/market-ticker",
  signing: "https://docs.kalshi.com/getting_started/quick_start_authenticated_requests",
  environments: "https://docs.kalshi.com/getting_started/api_environments",
  rateLimits: "https://docs.kalshi.com/getting_started/rate_limits",
};

function keyId(): string {
  return (Deno.env.get("KALSHI_KEY_ID") ?? Deno.env.get("KALSHI_DEMO_KEY_ID") ?? "").trim();
}
function pemRaw(): string {
  return (Deno.env.get("KALSHI_PRIVATE_KEY_PEM") ?? Deno.env.get("KALSHI_PRIVATE_KEY") ?? "").trim();
}
function pemBody(): string | null {
  const t = pemRaw().replace(/\\n/g, "\n").trim();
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
      try {
        return await crypto.subtle.importKey("pkcs8", der(body), { name: "Ed25519" }, false, ["sign"]);
      } catch {
        return null;
      }
    })();
  }
  return keyCache;
}
function b64(buf: ArrayBuffer): string {
  let s = "";
  for (const b of new Uint8Array(buf)) s += String.fromCharCode(b);
  return btoa(s);
}

/** Official signing message for the WebSocket handshake: timestamp + "GET" + path. */
async function handshakeHeaders(): Promise<{ headers: Record<string, string>; signedAtMs: number } | null> {
  const key = await signingKey();
  const id = keyId();
  if (!key || !id) return null;
  const ts = String(Date.now());
  const sig = await crypto.subtle.sign("Ed25519", key, new TextEncoder().encode(ts + "GET" + WS_PATH));
  return {
    signedAtMs: Number(ts),
    headers: {
      "KALSHI-ACCESS-KEY": id,
      "KALSHI-ACCESS-TIMESTAMP": ts,
      "KALSHI-ACCESS-SIGNATURE": b64(sig),
    },
  };
}

const num = (v: unknown) => {
  if (v === null || v === undefined || v === "") return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
};
const str = (v: unknown) => (v === null || v === undefined ? null : String(v));

/** Keep only documented public market fields from a `ticker` message (no ids). */
function sanitizeTicker(msg: Record<string, unknown>) {
  return {
    market_ticker: str(msg.market_ticker),
    price_dollars: str(msg.price_dollars),
    yes_bid_dollars: str(msg.yes_bid_dollars),
    yes_ask_dollars: str(msg.yes_ask_dollars),
    yes_bid_size_fp: str(msg.yes_bid_size_fp),
    yes_ask_size_fp: str(msg.yes_ask_size_fp),
    last_trade_size_fp: str(msg.last_trade_size_fp),
    volume_fp: str(msg.volume_fp),
    open_interest_fp: str(msg.open_interest_fp),
    dollar_volume: num(msg.dollar_volume),
    dollar_open_interest: num(msg.dollar_open_interest),
    ts: num(msg.ts),
    ts_ms: num(msg.ts_ms),
    time: str(msg.time),
  };
}

type Capture = {
  startedAt: string;
  startedMs: number;
  wsUrl: string;
  mode: string;
  channels: string[];
  marketTickers: string[] | null;
  maxSeconds: number;
  connected: boolean;
  connectedMs: number | null;
  subscribed: boolean;
  subscribeAck: unknown;
  closedBy: string;
  closedCode: number | null;
  totalMessages: number;
  messagesByType: Record<string, number>;
  tickerMessages: number;
  distinctTickerMarkets: string[];
  firstTicker: Record<string, unknown> | null;
  lastTicker: Record<string, unknown> | null;
  samples: Array<Record<string, unknown>>;
  errors: Array<{ atMs: number; message: string }>;
};

async function probe(opts: { seconds: number; tickers: string[]; mode: string; wsUrl: string }): Promise<Record<string, unknown>> {
  const startedMs = Date.now();
  const cap: Capture = {
    startedAt: new Date(startedMs).toISOString(),
    startedMs,
    wsUrl: opts.wsUrl,
    mode: opts.mode,
    channels: ["ticker"],
    marketTickers: opts.mode === "all" ? null : opts.tickers,
    maxSeconds: opts.seconds,
    connected: false,
    connectedMs: null,
    subscribed: false,
    subscribeAck: null,
    closedBy: "not_started",
    closedCode: null,
    totalMessages: 0,
    messagesByType: {},
    tickerMessages: 0,
    distinctTickerMarkets: [],
    firstTicker: null,
    lastTicker: null,
    samples: [],
    errors: [],
  };
  const distinct = new Set<string>();

  const auth = await handshakeHeaders();
  if (!auth) {
    return {
      ok: false,
      service: "zencoryx-ws-probe",
      session: SESSION,
      generatedAt: new Date().toISOString(),
      environment: "demo",
      error: "signing_key_not_configured",
      detail: "Set KALSHI_KEY_ID and KALSHI_PRIVATE_KEY_PEM as function secrets. Nothing was attempted.",
      docs: DOCS,
    };
  }

  return await new Promise((resolve) => {
    let finished = false;
    let subscribeSent = false;
    let ws: InstanceType<typeof WebSocket>;
    try {
      // npm:ws supports custom handshake headers (Deno's native WebSocket in
      // this hosted runtime rejected the non-standard { headers } option with
      // "Invalid protocol value").
      ws = new WebSocket(opts.wsUrl, { headers: auth.headers, handshakeTimeout: 8000 });
    } catch (e) {
      resolve({ ok: false, service: "zencoryx-ws-probe", session: SESSION, error: "websocket_construct_failed", detail: String((e as Error)?.message || e).slice(0, 300), docs: DOCS });
      return;
    }

    const finish = (closedBy: string, code: number | null = null) => {
      if (finished) return;
      finished = true;
      cap.closedBy = closedBy;
      cap.closedCode = code;
      cap.distinctTickerMarkets = [...distinct].slice(0, 50);
      try { ws.close(); } catch { /* already closed */ }
      const now = Date.now();
      resolve({
        ok: cap.connected,
        service: "zencoryx-ws-probe",
        session: SESSION,
        generatedAt: new Date(now).toISOString(),
        environment: "demo",
        wsUrl: opts.wsUrl,
        signingPath: WS_PATH,
        docs: DOCS,
        auth: {
          keyConfigured: true,
          signedHandshakeSent: true,
          signedAtMs: auth.signedAtMs,
          // Never returned: key id, signature, timestamp header value.
        },
        request: { mode: opts.mode, channels: cap.channels, marketTickers: cap.marketTickers, maxSeconds: opts.seconds },
        result: cap,
        durationMs: now - startedMs,
        notes: [
          "Server-side handshake from a Supabase Edge Function (Deno) using the demo signing key held in function secrets.",
          "Read-only: subscribed to the public `ticker` channel; no orders or account routes were called.",
          "Message values are verbatim from the exchange; fields the exchange did not send stay null.",
        ],
      });
    };

    const timer = setTimeout(() => finish("probe_timeout"), opts.seconds * 1000);

    ws.on("open", () => {
      cap.connected = true;
      cap.connectedMs = Date.now() - startedMs;
      const params: Record<string, unknown> = { channels: ["ticker"] };
      if (opts.mode !== "all") params.market_tickers = opts.tickers;
      const sub = { id: 1, cmd: "subscribe", params };
      try {
        ws.send(JSON.stringify(sub));
        subscribeSent = true;
      } catch (e) {
        cap.errors.push({ atMs: Date.now() - startedMs, message: "subscribe_send_failed: " + String((e as Error)?.message || e).slice(0, 200) });
      }
    });

    ws.on("message", (data: unknown) => {
      const text = typeof data === "string" ? data : String(data);
      cap.totalMessages += 1;
      let parsed: Record<string, unknown>;
      try { parsed = JSON.parse(text); } catch {
        cap.errors.push({ atMs: Date.now() - startedMs, message: "non_json_message" });
        return;
      }
      const type = String(parsed.type ?? "unknown");
      cap.messagesByType[type] = (cap.messagesByType[type] || 0) + 1;
      if (type === "subscribed" || type === "ok") {
        cap.subscribed = cap.subscribed || type === "subscribed";
        if (cap.subscribeAck === null) cap.subscribeAck = parsed;
      } else if (type === "error") {
        const m = (parsed.msg ?? {}) as Record<string, unknown>;
        cap.errors.push({ atMs: Date.now() - startedMs, message: `ws_error code=${String(m.code ?? "?")} ${String(m.msg ?? "").slice(0, 200)}` });
      } else if (type === "ticker") {
        const msg = (parsed.msg ?? {}) as Record<string, unknown>;
        const clean = sanitizeTicker(msg);
        cap.tickerMessages += 1;
        if (clean.market_ticker) distinct.add(clean.market_ticker);
        if (cap.firstTicker === null) cap.firstTicker = clean;
        cap.lastTicker = clean;
        if (cap.samples.length < MAX_SAMPLES) {
          cap.samples.push({ ...clean, type, sid: num(parsed.sid), sending_ts_ms: num(parsed.sending_ts_ms) });
        }
      } else {
        if (cap.samples.length < MAX_SAMPLES) {
          cap.samples.push({ type, sid: num(parsed.sid), sending_ts_ms: num(parsed.sending_ts_ms), msg: parsed.msg ?? null });
        }
      }
      if (cap.totalMessages >= MAX_MESSAGES) {
        clearTimeout(timer);
        finish("max_messages");
      }
    });

    ws.on("error", (ev: unknown) => {
      const msg = String((ev as Error)?.message || ev || "websocket_error").slice(0, 300);
      cap.errors.push({ atMs: Date.now() - startedMs, message: msg });
      clearTimeout(timer);
      finish(subscribeSent ? "error" : "handshake_failed");
    });

    ws.on("close", (code: unknown) => {
      clearTimeout(timer);
      finish(finished ? cap.closedBy : "server_close", typeof code === "number" ? code : null);
    });
  });
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: CORS });
  if (req.method !== "GET") return json(405, { error: "GET only" });

  const u = new URL(req.url);
  let p = u.pathname.replace(/^.*\/ws-probe(?=\/|$)/, "") || "/";
  if (p.length > 1) p = p.replace(/\/+$/, "");
  const q = u.searchParams;

  const keyConfigured = Boolean(keyId() && pemBody());
  const imported = Boolean(await signingKey());

  if (p === "/" || p === "/health") {
    return json(200, {
      ok: true,
      service: "zencoryx-ws-probe",
      session: SESSION,
      environment: "demo",
      wsUrl: WS_URL,
      wsUrlAlt: WS_URL_ALT,
      signingPath: WS_PATH,
      keyConfigured,
      signingKeyImported: imported,
      client: "npm:ws@^8",
      routes: ["/health", "/probe?seconds=12&mode=watchlist|all&tickers=A,B,C"],
      limits: { maxSeconds: MAX_SECONDS, defaultSeconds: DEFAULT_SECONDS, maxTickers: MAX_TICKERS, maxMessages: MAX_MESSAGES },
      docs: DOCS,
      bounded: "Read-only public `ticker` channel. No order, cancel, or account routes exist in this function.",
    });
  }

  if (p === "/probe") {
    if (!keyConfigured || !imported) {
      return json(503, {
        ok: false,
        service: "zencoryx-ws-probe",
        error: "signing_key_not_configured",
        keyConfigured,
        signingKeyImported: imported,
        detail: "Set KALSHI_KEY_ID and KALSHI_PRIVATE_KEY_PEM as function secrets; nothing was attempted.",
        docs: DOCS,
      });
    }
    const secRaw = Number(q.get("seconds") ?? DEFAULT_SECONDS);
    const seconds = Number.isFinite(secRaw) ? Math.min(Math.max(Math.trunc(secRaw), 1), MAX_SECONDS) : DEFAULT_SECONDS;
    const mode = q.get("mode") === "all" ? "all" : "watchlist";
    let tickers = DEFAULT_TICKERS;
    if (q.get("tickers")) {
      tickers = String(q.get("tickers")).split(",").map((s) => s.trim()).filter(Boolean).slice(0, MAX_TICKERS);
      if (!tickers.length) tickers = DEFAULT_TICKERS;
    }
    const wsUrl = q.get("host") === "alt" ? WS_URL_ALT : WS_URL;
    const out = await probe({ seconds, tickers, mode, wsUrl });
    return json(200, out);
  }

  return json(404, { error: "unknown_endpoint", path: p, routes: ["/health", "/probe"] });
});

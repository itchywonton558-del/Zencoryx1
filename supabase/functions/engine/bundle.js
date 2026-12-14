const DEMO_BASE = (Deno.env.get("KALSHI_BASE_URL") ?? "https://external-api.demo.kalshi.co/trade-api/v2").replace(/\/+$/, "");
const KEY_ID = Deno.env.get("KALSHI_KEY_ID") ?? "";
const PEM_RAW = Deno.env.get("KALSHI_PRIVATE_KEY_PEM") ?? Deno.env.get("KALSHI_PRIVATE_KEY") ?? "";
const SB_URL = (Deno.env.get("SUPABASE_URL") ?? "https://feaxzaenefobyfiuyyur.supabase.co").replace(/\/+$/, "");
const SB_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? Deno.env.get("SUPABASE_SERVICE_KEY") ?? "";
const ENGINE_SECRET = Deno.env.get("ENGINE_SECRET") ?? "";
const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "content-type, x-engine-key",
  "Access-Control-Allow-Methods": "GET,POST,DELETE,OPTIONS",
  "Content-Type": "application/json; charset=utf-8",
  "Cache-Control": "no-store"
};
const json = (status, body) => new Response(JSON.stringify(body), { status, headers: CORS });
const toNum = (v) => {
  if (v === null || v === void 0 || v === "") return null;
  const n = typeof v === "number" ? v : parseFloat(String(v));
  return Number.isFinite(n) ? n : null;
};
const round = (n, d) => {
  if (n === null || n === void 0 || !Number.isFinite(n)) return null;
  const f = Math.pow(10, d);
  return Math.round(n * f) / f;
};
const clamp = (n, lo, hi) => Math.min(hi, Math.max(lo, n));
const iso = (d) => new Date(d).toISOString();
const isoNoMs = (d) => iso(d).replace(/\.\d{3}Z$/, "Z");
const dollarsStr = (p, d = 4) => Number(p).toFixed(d);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
function pemBody() {
  if (!PEM_RAW) return null;
  const t = PEM_RAW.replace(/\\n/g, "\n").trim();
  if (!t) return null;
  if (t.includes("BEGIN")) return t;
  const wrapped = t.replace(/\s+/g, "").match(/.{1,64}/g).join("\n");
  return `-----BEGIN PRIVATE KEY-----
${wrapped}
-----END PRIVATE KEY-----
`;
}
function der(pem) {
  const raw = atob(pem.replace(/-----[^-]+-----/g, "").replace(/\s+/g, ""));
  const out = new Uint8Array(raw.length);
  for (let i = 0; i < raw.length; i++) out[i] = raw.charCodeAt(i);
  return out;
}
let keyCache = null;
function signingKey() {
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
function b64(buf) {
  let s = "";
  for (const b of new Uint8Array(buf)) s += String.fromCharCode(b);
  return btoa(s);
}
async function kalshiHeaders(method, fullUrl) {
  const key = await signingKey();
  if (!key || !KEY_ID) throw new Error("Kalshi signing key not configured");
  const u = new URL(fullUrl);
  const ts = String(Date.now());
  const sig = await crypto.subtle.sign("Ed25519", key, new TextEncoder().encode(ts + method.toUpperCase() + u.pathname));
  return { "KALSHI-ACCESS-KEY": KEY_ID, "KALSHI-ACCESS-TIMESTAMP": ts, "KALSHI-ACCESS-SIGNATURE": b64(sig) };
}
async function kalshi(opts) {
  const method = (opts.method || "GET").toUpperCase();
  let qs = "";
  if (opts.query) {
    const sp = new URLSearchParams();
    for (const [k, v] of Object.entries(opts.query)) {
      if (v !== void 0 && v !== null && v !== "") sp.set(k, String(v));
    }
    const s = sp.toString();
    if (s) qs = "?" + s;
  }
  const url = DEMO_BASE + opts.path + qs;
  const headers = { Accept: "application/json" };
  if (opts.body !== void 0) headers["Content-Type"] = "application/json";
  if (opts.signed) Object.assign(headers, await kalshiHeaders(method, url));
  let lastErr = null;
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      const res = await fetch(url, { method, headers, body: opts.body !== void 0 ? JSON.stringify(opts.body) : void 0, signal: AbortSignal.timeout(12e3) });
      const text = await res.text();
      let parsed = null;
      try {
        parsed = text ? JSON.parse(text) : null;
      } catch {
        parsed = { raw: text.slice(0, 1500) };
      }
      if (res.status === 429 && attempt < 2) {
        await sleep(700 * (attempt + 1));
        continue;
      }
      return { ok: res.ok, status: res.status, json: parsed, url: url.replace(/\?.*$/, "") };
    } catch (e) {
      lastErr = e;
      await sleep(300 * (attempt + 1));
    }
  }
  return { ok: false, status: 0, json: { error: String(lastErr?.message ?? lastErr) }, url: url.replace(/\?.*$/, "") };
}
function sbHeaders(extra) {
  return Object.assign({ apikey: SB_KEY, Authorization: `Bearer ${SB_KEY}`, "Content-Type": "application/json" }, extra || {});
}
async function sbReq(method, pathAndQuery, body, prefer) {
  const res = await fetch(`${SB_URL}/rest/v1/${pathAndQuery}`, {
    method,
    headers: sbHeaders(prefer ? { Prefer: prefer } : void 0),
    body: body === void 0 ? void 0 : JSON.stringify(body)
  });
  const text = await res.text();
  let parsed = null;
  try {
    parsed = text ? JSON.parse(text) : null;
  } catch {
    parsed = { raw: text };
  }
  if (!res.ok) {
    const err = new Error(`Supabase ${method} ${pathAndQuery.split("?")[0]} -> ${res.status}: ${text.slice(0, 300)}`);
    err.status = res.status;
    throw err;
  }
  return parsed;
}
const sbSelect = async (table, q) => await sbReq("GET", `${table}?${q}`) || [];
async function sbSelectAll(table, q, cap = 2e4) {
  const out = [];
  const page = 1e3;
  for (let off = 0; off < cap; off += page) {
    const rows = await sbSelect(table, `${q ? q + "&" : ""}limit=${page}&offset=${off}`);
    for (const r of rows) out.push(r);
    if (rows.length < page) break;
  }
  return out;
}
const sbInsert = async (table, rows, onConflict) => {
  const q = onConflict ? `?on_conflict=${encodeURIComponent(onConflict)}` : "";
  return await sbReq("POST", `${table}${q}`, rows, "resolution=merge-duplicates,return=representation") || [];
};
const sbInsertLight = async (table, rows) => {
  const res = await fetch(`${SB_URL}/rest/v1/${table}`, { method: "POST", headers: sbHeaders({ Prefer: "return=minimal" }), body: JSON.stringify(rows) });
  if (!res.ok) throw new Error(`insert ${table} -> ${res.status}: ${(await res.text()).slice(0, 200)}`);
  return true;
};
const sbPatch = async (table, q, patch) => await sbReq("PATCH", `${table}?${q}`, patch, "return=representation") || [];
const sbDelete = async (table, q) => await sbReq("DELETE", `${table}?${q}`, void 0, "return=minimal");
async function sbCount(table, q) {
  const res = await fetch(`${SB_URL}/rest/v1/${table}?${q}`, { method: "GET", headers: sbHeaders({ Prefer: "count=exact", "Range-Unit": "items", Range: "0-0" }) });
  const m = (res.headers.get("content-range") || "").match(/\/(\d+)$/);
  return m ? parseInt(m[1], 10) : null;
}
async function getConfigMap() {
  const rows = await sbSelectAll("engine_config", "select=key,value&order=key");
  const map = {};
  for (const r of rows) map[r.key] = r.value;
  return map;
}
const setConfig = async (key, value) => {
  await sbInsert("engine_config", [{ key, value, updated_at: iso(/* @__PURE__ */ new Date()) }], "key");
};
const DEFAULT_MODEL = { alert_threshold: 0.1, roi_min: 0.12, edge_min: 0.04, k_revert: 0.6, k_cont: 0.4, vol_confirm_contracts: 100 };
const modelCfg = (cfg) => Object.assign({}, DEFAULT_MODEL, cfg.model || {});
const TOPICS = ["gas", "elections", "culture", "crypto", "golf"];
const GAS_RE = /(gas\s*price|gasoline|aaa\s*gas|gasprices|natural\s+gas|nat\s*gas|pump\s*price)/i;
const GOLF_RE = /(golf|pga|lpga|ryder\s*cup|masters\s*tournament|open\s+championship|\bliv\b|tour\s+championship)/i;
function classifyEvent(ev, sets) {
  const cat = String(ev.category || "");
  const series = String(ev.series_ticker || ev.event_ticker || "");
  const title = `${ev.title || ""} ${ev.sub_title || ""}`;
  if (/^crypto$/i.test(cat)) return "crypto";
  if (/^elections?$/i.test(cat)) return "elections";
  if (/^(culture|entertainment|pop culture)$/i.test(cat)) return "culture";
  if (/^sports$/i.test(cat)) {
    if (sets.golf.has(series)) return "golf";
    if (GOLF_RE.test(title) || GOLF_RE.test(series)) return "golf";
    return null;
  }
  if (/^(economics|commodities)$/i.test(cat)) {
    if (sets.gas.has(series)) return "gas";
    if (GAS_RE.test(title) || GAS_RE.test(series)) return "gas";
    return null;
  }
  if (GAS_RE.test(title)) return "gas";
  return null;
}
function quoteOf(m) {
  const last = toNum(m.last_price_dollars);
  const prev = toNum(m.previous_price_dollars);
  const yb = toNum(m.yes_bid_dollars);
  const ya = toNum(m.yes_ask_dollars);
  const nb = toNum(m.no_bid_dollars);
  const na = toNum(m.no_ask_dollars);
  const bid = yb !== null && yb > 0 ? yb : na !== null && na > 0 && na < 1 ? round(1 - na, 4) : null;
  const ask = ya !== null && ya > 0 && ya < 1 ? ya : nb !== null && nb > 0 ? round(1 - nb, 4) : null;
  let price = null, basis = "none";
  if (last !== null && last > 0 && last < 1) {
    price = last;
    basis = "last_trade";
  } else if (bid !== null && ask !== null) {
    price = round((bid + ask) / 2, 4);
    basis = "quote_mid";
  } else if (prev !== null && prev > 0 && prev < 1) {
    price = prev;
    basis = "previous_price";
  } else if (bid !== null) {
    price = bid;
    basis = "yes_bid";
  } else if (ask !== null) {
    price = ask;
    basis = "yes_ask";
  }
  const mid = bid !== null && ask !== null ? round((bid + ask) / 2, 4) : price;
  return {
    price,
    basis,
    bid,
    ask,
    mid,
    yes_bid: yb,
    yes_ask: ya,
    no_bid: nb,
    no_ask: na,
    yes_bid_size: toNum(m.yes_bid_size_fp),
    yes_ask_size: toNum(m.yes_ask_size_fp),
    last,
    previous: prev,
    volume: toNum(m.volume_fp),
    volume_24h: toNum(m.volume_24h_fp),
    open_interest: toNum(m.open_interest_fp)
  };
}
function entryFor(q, side, fallbackPrice) {
  if (side === "yes") {
    if (q.ask !== null && q.ask > 0 && q.ask < 1) return { price: q.ask, basis: "ask" };
    return { price: fallbackPrice, basis: "mid" };
  }
  if (q.bid !== null && q.bid > 0 && q.bid < 1) return { price: round(1 - q.bid, 4), basis: "ask_no" };
  return { price: round(1 - fallbackPrice, 4), basis: "mid_no" };
}
function exitFor(q, side, fallbackPrice) {
  if (side === "yes") {
    if (q.bid !== null && q.bid > 0 && q.bid < 1) return q.bid;
    return fallbackPrice;
  }
  if (q.ask !== null && q.ask > 0 && q.ask < 1) return round(1 - q.ask, 4);
  return round(1 - fallbackPrice, 4);
}
const TOPIC_CATALYSTS = {
  gas: [{ name: "EIA \u2014 Gasoline & petroleum data", url: "https://www.eia.gov/petroleum/" }, { name: "AAA Gas Prices", url: "https://gasprices.aaa.com/" }],
  elections: [{ name: "FEC \u2014 Election information", url: "https://www.fec.gov/introduction/campaign-finance/election-and-voting-information/" }, { name: "USA.gov \u2014 Voting", url: "https://www.usa.gov/voting" }],
  culture: [{ name: "Box Office Mojo", url: "https://www.boxofficemojo.com/" }, { name: "Billboard Charts", url: "https://www.billboard.com/charts/" }],
  crypto: [{ name: "CF Benchmarks (Kalshi settlement index source)", url: "https://www.cfbenchmarks.com/" }, { name: "CoinGecko", url: "https://www.coingecko.com/" }],
  golf: [{ name: "PGA Tour Leaderboard", url: "https://www.pgatour.com/leaderboard" }, { name: "USGA", url: "https://www.usga.org/" }]
};
function catalystUrls(topic, event) {
  const out = [];
  if (event && Array.isArray(event.settlement_sources)) {
    for (const s of event.settlement_sources) {
      if (s && s.url && /^https?:\/\//.test(s.url)) out.push({ name: s.name || "Settlement source", url: s.url });
    }
  }
  for (const c of TOPIC_CATALYSTS[topic] || []) out.push(c);
  const seen = /* @__PURE__ */ new Set();
  return out.filter((c) => {
    if (seen.has(c.url)) return false;
    seen.add(c.url);
    return true;
  }).slice(0, 12);
}
async function refreshSeriesSets(cfg) {
  const now = Date.now();
  const cur = cfg.series_sets || {};
  if (cur.fetched_at && now - Date.parse(cur.fetched_at) < 24 * 3600 * 1e3 && cur.golf && cur.gas) return cur;
  const out = { fetched_at: iso(/* @__PURE__ */ new Date()), golf: [], gas: [], golf_titles: {}, gas_titles: {} };
  const golfRes = await kalshi({ path: "/series", query: { tags: "Golf" } });
  if (golfRes.ok && golfRes.json && Array.isArray(golfRes.json.series)) {
    for (const s of golfRes.json.series) {
      out.golf.push(s.ticker);
      out.golf_titles[s.ticker] = s.title || "";
    }
  }
  const oilRes = await kalshi({ path: "/series", query: { tags: "Oil and energy" } });
  if (oilRes.ok && oilRes.json && Array.isArray(oilRes.json.series)) {
    for (const s of oilRes.json.series) {
      const t = `${s.ticker || ""} ${s.title || ""}`;
      if (GAS_RE.test(t)) {
        out.gas.push(s.ticker);
        out.gas_titles[s.ticker] = s.title || "";
      }
    }
  }
  await setConfig("series_sets", out);
  return out;
}
function setsFrom(cfg) {
  const s = cfg.series_sets || {};
  return { golf: new Set(s.golf || []), gas: new Set(s.gas || []) };
}
async function acquireLockKey(lockKey, cfg, name, seconds) {
  const lock = cfg[lockKey] || { until: "1970-01-01T00:00:00Z" };
  const now = Date.now();
  if (lock.until && Date.parse(lock.until) > now) return false;
  const until = iso(now + seconds * 1e3);
  await setConfig(lockKey, { until, by: name, at: iso(now) });
  return true;
}
const releaseLockKey = async (lockKey) => {
  await setConfig(lockKey, { until: "1970-01-01T00:00:00Z", by: null }).catch(() => null);
};
async function catalog(lockSeconds, force) {
  const t0 = Date.now();
  const cfg = await getConfigMap();
  const sw0 = (cfg.engine_state || {}).sweep || {};
  if (!force && sw0.phase === "idle" && sw0.next_due_at && Date.parse(sw0.next_due_at) > Date.now()) {
    return { ok: true, skipped: "not_due", next_due_at: sw0.next_due_at, duration_ms: Date.now() - t0 };
  }
  if (!await acquireLockKey("catalog_lock", cfg, "catalog", lockSeconds)) return { ok: true, skipped: "locked", duration_ms: Date.now() - t0 };
  try {
    return await catalogBody(t0, cfg);
  } finally {
    await releaseLockKey("catalog_lock");
  }
}
async function catalogBody(t0, cfg) {
  const state = Object.assign({}, cfg.engine_state || {});
  let sets = setsFrom(cfg);
  if (!cfg.series_sets || !(cfg.series_sets.golf || []).length) {
    await refreshSeriesSets(cfg);
    const cfg2 = await getConfigMap();
    sets = setsFrom(cfg2);
    Object.assign(cfg, cfg2);
  }
  const tracking = Object.assign({ max_events_per_topic: { gas: 15, elections: 25, culture: 20, crypto: 25, golf: 15 }, max_markets_per_event: 5 }, cfg.tracking || {});
  const summary = { phase: null, pages: 0, events_seen: 0, events_kept: 0, markets_seen: 0, markets_kept: 0, tracked_events: 0, tracked_markets: 0, notes: [] };
  const sweep = state.sweep || { phase: "events", events_cursor: null, markets_cursor: null, started_at: iso(/* @__PURE__ */ new Date()) };
  if (sweep.phase === "events") {
    summary.phase = "events";
    let cursor = sweep.events_cursor || null;
    let pages = 0, done = false;
    const eventsBuf = [];
    while (pages < 16 && Date.now() - t0 < 16e3) {
      const r = await kalshi({ path: "/events", query: { status: "open", limit: 200, cursor: cursor || void 0 } });
      if (!r.ok) {
        summary.notes.push(`events page failed: ${r.status}`);
        break;
      }
      const evs = r.json && r.json.events || [];
      pages++;
      summary.events_seen += evs.length;
      for (const ev of evs) {
        const topic = classifyEvent(ev, sets);
        if (!topic) continue;
        summary.events_kept++;
        const sources = Array.isArray(ev.settlement_sources) ? ev.settlement_sources.slice(0, 12) : [];
        eventsBuf.push({
          event_ticker: ev.event_ticker,
          series_ticker: ev.series_ticker || null,
          topic,
          title: ev.title || ev.event_ticker,
          sub_title: ev.sub_title || null,
          category: ev.category || null,
          mutually_exclusive: ev.mutually_exclusive === true,
          settlement_sources: sources,
          exchange_index: ev.exchange_index === void 0 ? null : ev.exchange_index,
          source_url: `${DEMO_BASE}/events/${encodeURIComponent(ev.event_ticker)}`,
          tracked: false,
          updated_at: iso(/* @__PURE__ */ new Date())
        });
      }
      cursor = r.json && r.json.cursor || "";
      if (!cursor || evs.length === 0) {
        done = true;
        break;
      }
    }
    summary.pages = pages;
    for (let i = 0; i < eventsBuf.length; i += 100) await sbInsert("tracked_event", eventsBuf.slice(i, i + 100), "event_ticker");
    if (done) {
      sweep.phase = "markets";
      sweep.events_cursor = null;
      sweep.markets_cursor = null;
      sweep.markets_started_at = iso(/* @__PURE__ */ new Date());
      summary.notes.push("events sweep complete; starting markets sweep");
    } else sweep.events_cursor = cursor;
    state.sweep = sweep;
    await setConfig("engine_state", state);
  }
  if (sweep.phase === "markets" || sweep.phase === "ranking") {
    summary.phase = sweep.phase;
    const evRows = await sbSelectAll("tracked_event", "select=event_ticker,topic,title,close_time,sub_title,series_ticker&order=event_ticker", 2e4);
    const evMap = new Map(evRows.map((e) => [e.event_ticker, e]));
    let cursor = sweep.markets_cursor || null;
    let pages = 0, done = false;
    const rank = /* @__PURE__ */ new Map();
    const existing = await sbSelectAll("event_rank", "select=event_ticker,topic,est_usd,contracts,open_interest,markets", 2e4);
    for (const r of existing) rank.set(r.event_ticker, r);
    while (pages < 6 && Date.now() - t0 < 24e3) {
      const r = await kalshi({ path: "/markets", query: { status: "open", limit: 1e3, mve_filter: "exclude", cursor: cursor || void 0 } });
      if (!r.ok) {
        summary.notes.push(`markets page failed: ${r.status}`);
        break;
      }
      const ms = r.json && r.json.markets || [];
      pages++;
      summary.markets_seen += ms.length;
      for (const m of ms) {
        const ev = evMap.get(m.event_ticker);
        if (!ev) continue;
        summary.markets_kept++;
        const q = quoteOf(m);
        const p = q.price !== null ? q.price : 0.5;
        const vol = q.volume || 0;
        const oi = q.open_interest || 0;
        let rk = rank.get(m.event_ticker);
        if (!rk) {
          rk = { event_ticker: m.event_ticker, topic: ev.topic, est_usd: 0, contracts: 0, open_interest: 0, markets: 0 };
        }
        rk.topic = ev.topic;
        rk.est_usd = Math.round((Number(rk.est_usd) || 0) + vol * p);
        rk.contracts = Math.round((Number(rk.contracts) || 0) + vol);
        rk.open_interest = Math.round((Number(rk.open_interest) || 0) + oi);
        rk.markets = (Number(rk.markets) || 0) + 1;
        rank.set(m.event_ticker, rk);
      }
      cursor = r.json && r.json.cursor || "";
      if (!cursor || ms.length === 0) {
        done = true;
        break;
      }
    }
    summary.pages = pages;
    if (rank.size) {
      const rows = [];
      for (const rk of rank.values()) rows.push({ event_ticker: rk.event_ticker, topic: rk.topic, est_usd: rk.est_usd, contracts: rk.contracts, open_interest: rk.open_interest, markets: rk.markets, updated_at: iso(/* @__PURE__ */ new Date()) });
      for (let i = 0; i < rows.length; i += 200) await sbInsert("event_rank", rows.slice(i, i + 200), "event_ticker");
    }
    if (done) {
      sweep.phase = "ranking";
      sweep.markets_cursor = null;
      sweep.markets_done_at = iso(/* @__PURE__ */ new Date());
      summary.notes.push("markets sweep complete; ranking");
    } else sweep.markets_cursor = cursor;
    state.sweep = sweep;
    await setConfig("engine_state", state);
  }
  if (sweep.phase === "ranking") {
    summary.phase = "ranking";
    const rankRows = await sbSelectAll("event_rank", "select=event_ticker,topic,est_usd,contracts,open_interest,markets&order=est_usd.desc", 2e4);
    const evRows = await sbSelectAll("tracked_event", "select=event_ticker,topic,series_ticker,title,sub_title,close_time&order=event_ticker", 2e4);
    const evMap = new Map(evRows.map((e) => [e.event_ticker, e]));
    const byTopic = {};
    for (const t of TOPICS) byTopic[t] = [];
    for (const r of rankRows) {
      if (byTopic[r.topic]) byTopic[r.topic].push(r);
    }
    const chosen = [];
    for (const t of TOPICS) {
      const max = Number((tracking.max_events_per_topic || {})[t] || 15);
      byTopic[t].sort((a, b) => (Number(b.est_usd) || 0) - (Number(a.est_usd) || 0));
      for (const r of byTopic[t].slice(0, max)) chosen.push(r.event_ticker);
    }
    const chosenSet = new Set(chosen);
    const trackedIds = evRows.filter((e) => chosenSet.has(e.event_ticker)).map((e) => e.event_ticker);
    await sbPatch("tracked_event", "tracked=is.true", { tracked: false, updated_at: iso(/* @__PURE__ */ new Date()) }).catch(() => null);
    for (let i = 0; i < trackedIds.length; i += 80) {
      await sbPatch("tracked_event", `event_ticker=in.(${trackedIds.slice(i, i + 80).map(encodeURIComponent).join(",")})`, { tracked: true, updated_at: iso(/* @__PURE__ */ new Date()) });
    }
    const maxMk = Number(tracking.max_markets_per_event || 5);
    const trackedMarkets = [];
    const nowIso = iso(/* @__PURE__ */ new Date());
    for (let i = 0; i < chosen.length; i += 8) {
      if (Date.now() - t0 > 45e3) {
        summary.notes.push("ranking time budget reached; partial market refresh");
        break;
      }
      const batch = chosen.slice(i, i + 8);
      const results = await Promise.all(batch.map((et) => kalshi({ path: "/markets", query: { event_ticker: et, status: "open", limit: 100 } })));
      for (let j = 0; j < batch.length; j++) {
        const et = batch[j];
        const ev = evMap.get(et);
        const res = results[j];
        if (!ev || !res.ok) continue;
        const ms = res.json && res.json.markets || [];
        const scored = ms.map((m) => {
          const q = quoteOf(m);
          return { m, q, score: (q.volume || 0) + 3 * (q.open_interest || 0) };
        });
        scored.sort((a, b) => b.score - a.score);
        for (const { m, q } of scored.slice(0, maxMk)) {
          trackedMarkets.push({
            ticker: m.ticker,
            event_ticker: m.event_ticker,
            series_ticker: ev.series_ticker || m.ticker.split("-")[0] || null,
            topic: ev.topic,
            title: m.title || ev.title || m.ticker,
            yes_sub_title: m.yes_sub_title || null,
            status: m.status || null,
            result: m.result || "",
            open_time: m.open_time || null,
            close_time: m.close_time || null,
            expected_expiration_time: m.expected_expiration_time || null,
            last_price: q.last,
            previous_price: q.previous,
            mark: q.mid,
            price_basis: q.basis,
            yes_bid: q.yes_bid,
            yes_ask: q.yes_ask,
            no_bid: q.no_bid,
            no_ask: q.no_ask,
            yes_bid_size: q.yes_bid_size,
            yes_ask_size: q.yes_ask_size,
            volume: q.volume,
            volume_24h: q.volume_24h,
            open_interest: q.open_interest,
            exchange_index: m.exchange_index === void 0 ? null : m.exchange_index,
            price_ranges: m.price_ranges || null,
            rules_primary: m.rules_primary || null,
            rules_secondary: m.rules_secondary || null,
            source_url: `${DEMO_BASE}/markets/${encodeURIComponent(m.ticker)}`,
            snapshot_ts: nowIso,
            is_tracked: true,
            updated_at: nowIso
          });
        }
      }
    }
    if (trackedMarkets.length) {
      await sbPatch("tracked_market", "is_tracked=is.true", { is_tracked: false, updated_at: nowIso }).catch(() => null);
      for (let i = 0; i < trackedMarkets.length; i += 80) await sbInsert("tracked_market", trackedMarkets.slice(i, i + 80), "ticker");
      summary.tracked_markets = trackedMarkets.length;
      summary.tracked_events = trackedIds.length;
      sweep.phase = "idle";
      sweep.last_complete_at = nowIso;
      sweep.next_due_at = iso(Date.now() + 15 * 60 * 1e3);
      sweep.events_cursor = null;
      sweep.markets_cursor = null;
    } else {
      summary.notes.push("ranking found no markets; will retry");
      sweep.phase = "ranking";
      sweep.next_due_at = iso(Date.now() + 2 * 60 * 1e3);
    }
    state.sweep = sweep;
    await setConfig("engine_state", state);
  }
  summary.duration_ms = Date.now() - t0;
  return summary;
}
async function tick(lockSeconds) {
  const t0 = Date.now();
  const cfg = await getConfigMap();
  if (!await acquireLockKey("engine_lock", cfg, "tick", lockSeconds)) return { ok: true, skipped: "locked", duration_ms: Date.now() - t0 };
  const summary = { action: "tick", markets_seen: 0, ticks_written: 0, alerts_new: 0, high_roi_new: 0, sim_trades_opened: 0, sim_trades_closed: 0, demo_orders_placed: 0, demo_order_errors: 0, resolutions_new: 0, balance_cents: null, sim_equity: null, sim_open: null, notes: [] };
  try {
    const model = modelCfg(cfg);
    const simRules = Object.assign({ contracts: 10, take_profit: 0.08, stop_loss: 0.06, max_hold_hours: 48, max_open_total: 40, max_open_per_market: 2 }, cfg.sim_rules || {});
    const realCfg = Object.assign({ enabled: false, max_per_day: 3, contracts: 10, min_roi: 0.25, min_edge: 0.05, max_spread: 0.06, min_price: 0.05, max_price: 0.9 }, cfg.real_trading || {});
    const bank = Object.assign({ start: 1e4, cash: 1e4 }, cfg.sim_bankroll || {});
    const tracked = await sbSelectAll("tracked_market", "select=*&is_tracked=is.true&order=ticker", 2e3);
    const openSim = await sbSelectAll("sim_trade", "select=*&status=eq.open&order=id", 500);
    const tickers = new Set(tracked.map((m) => m.ticker));
    for (const t of openSim) tickers.add(t.ticker);
    const allTickers = Array.from(tickers);
    const liveMap = /* @__PURE__ */ new Map();
    for (let i = 0; i < allTickers.length; i += 100) {
      const batch = allTickers.slice(i, i + 100);
      const r = await kalshi({ path: "/markets", query: { tickers: batch.join(","), limit: 1e3 } });
      if (r.ok && r.json && Array.isArray(r.json.markets)) for (const m of r.json.markets) liveMap.set(m.ticker, m);
      else summary.notes.push(`markets batch ${i / 100} failed ${r.status}`);
    }
    summary.markets_seen = liveMap.size;
    const evRows = await sbSelectAll("tracked_event", "select=event_ticker,title,topic,settlement_sources&tracked=is.true", 2e3);
    const evMap = new Map(evRows.map((e) => [e.event_ticker, e]));
    const now = /* @__PURE__ */ new Date();
    const nowIso = iso(now);
    const tickRows = [];
    const marketPatches = [];
    const alertsNew = [];
    const resolutionsNew = [];
    const simClose = [];
    let simTradesOpened = 0;
    for (const tm of tracked) {
      const m = liveMap.get(tm.ticker);
      if (!m) continue;
      const q = quoteOf(m);
      const price = q.price;
      if (price === null) continue;
      const status = m.status || tm.status || null;
      const result = String(m.result || "").toLowerCase();
      if ((result === "yes" || result === "no" || result === "scalar") && !tm.result) {
        resolutionsNew.push({
          ticker: tm.ticker,
          event_ticker: tm.event_ticker,
          topic: tm.topic,
          title: tm.title,
          result,
          status,
          resolved_ts: m.settlement_ts || m.updated_time || nowIso,
          source_url: `${DEMO_BASE}/markets/${encodeURIComponent(tm.ticker)}`,
          raw: { status, result, updated_time: m.updated_time || null, settlement_ts: m.settlement_ts || null, settlement_value_dollars: m.settlement_value_dollars || null },
          recorded_at: nowIso
        });
      }
      let basis = toNum(tm.basis_price);
      let basisVol = toNum(tm.basis_volume);
      const vol = q.volume || 0;
      if (basis === null) {
        basis = price;
        basisVol = vol;
      }
      const delta = round(price - basis, 4);
      if (Math.abs(delta) >= model.alert_threshold - 1e-9 && result === "") {
        const confirmed = vol - (basisVol || 0) >= model.vol_confirm_contracts;
        let modelProb = confirmed ? price + model.k_cont * (price - basis) : price + model.k_revert * (basis - price);
        modelProb = round(clamp(modelProb, 0.02, 0.98), 4);
        const side = modelProb >= price ? "yes" : "no";
        const sidePrice = side === "yes" ? price : round(1 - price, 4);
        const edge = round(Math.abs(modelProb - price), 4);
        const roi = sidePrice > 0 ? round(edge / sidePrice, 4) : null;
        const highRoi = edge >= model.edge_min - 1e-9 && roi !== null && roi >= model.roi_min - 1e-9;
        const ev = evMap.get(tm.event_ticker);
        alertsNew.push({
          ticker: tm.ticker,
          event_ticker: tm.event_ticker,
          topic: tm.topic,
          title: tm.title,
          event_title: ev ? ev.title : null,
          ts: nowIso,
          from_price: basis,
          to_price: price,
          delta,
          direction: delta > 0 ? "up" : "down",
          basis: confirmed ? "volume_confirmed" : "quiet_move",
          model_prob: modelProb,
          model_side: side,
          edge,
          roi,
          high_roi: highRoi,
          catalyst_urls: catalystUrls(tm.topic, ev),
          source_url: `${DEMO_BASE}/markets/${encodeURIComponent(tm.ticker)}`
        });
        basis = price;
        basisVol = vol;
      }
      marketPatches.push({
        ticker: tm.ticker,
        status,
        result,
        last_price: q.last,
        previous_price: q.previous,
        mark: q.mid,
        price_basis: q.basis,
        yes_bid: q.yes_bid,
        yes_ask: q.yes_ask,
        no_bid: q.no_bid,
        no_ask: q.no_ask,
        yes_bid_size: q.yes_bid_size,
        yes_ask_size: q.yes_ask_size,
        volume: q.volume,
        volume_24h: q.volume_24h,
        open_interest: q.open_interest,
        price_ranges: m.price_ranges || tm.price_ranges || null,
        rules_primary: m.rules_primary || tm.rules_primary || null,
        rules_secondary: m.rules_secondary || tm.rules_secondary || null,
        title: m.title || tm.title,
        yes_sub_title: m.yes_sub_title || tm.yes_sub_title || null,
        basis_price: basis,
        basis_ts: nowIso,
        basis_volume: basisVol,
        snapshot_ts: nowIso,
        updated_at: nowIso,
        is_tracked: result === "" && status !== "settled"
      });
      const changed = tm.last_price !== q.last || tm.yes_bid !== q.yes_bid || tm.yes_ask !== q.yes_ask || tm.volume !== q.volume;
      const stale = !tm.snapshot_ts || now.getTime() - Date.parse(tm.snapshot_ts) > 5 * 60 * 1e3;
      if (changed || stale) {
        tickRows.push({
          ticker: tm.ticker,
          event_ticker: tm.event_ticker,
          topic: tm.topic,
          ts: nowIso,
          last_price: q.last,
          mark: q.mid,
          yes_bid: q.yes_bid,
          yes_ask: q.yes_ask,
          no_bid: q.no_bid,
          no_ask: q.no_ask,
          yes_bid_size: q.yes_bid_size,
          yes_ask_size: q.yes_ask_size,
          volume: q.volume,
          volume_24h: q.volume_24h,
          open_interest: q.open_interest,
          status,
          result,
          src: "tick"
        });
      }
    }
    let alertRows = [];
    if (alertsNew.length) alertRows = await sbInsert("alert", alertsNew);
    summary.alerts_new = alertRows.length;
    summary.high_roi_new = alertRows.filter((a) => a.high_roi).length;
    const openCounts = /* @__PURE__ */ new Map();
    for (const t of openSim) openCounts.set(t.ticker, (openCounts.get(t.ticker) || 0) + 1);
    let openTotal = openSim.length;
    const strategiesFor = (a) => {
      const out = [];
      if (a.basis === "quiet_move") out.push({ strategy: "fade_quiet", trade_type: "mean_reversion", side: a.delta > 0 ? "no" : "yes" });
      if (a.basis === "volume_confirmed") out.push({ strategy: "follow_confirmed", trade_type: "momentum", side: a.model_side });
      if (a.high_roi) out.push({ strategy: "value_edge_roi", trade_type: "value_edge", side: a.model_side });
      out.push({ strategy: "baseline_follow_all", trade_type: "momentum_all", side: a.delta > 0 ? "yes" : "no" });
      return out;
    };
    for (const a of alertRows) {
      const m = liveMap.get(a.ticker);
      if (!m) continue;
      const q = quoteOf(m);
      for (const s of strategiesFor(a)) {
        if (openTotal >= simRules.max_open_total) break;
        if ((openCounts.get(a.ticker) || 0) >= simRules.max_open_per_market) break;
        const entry = entryFor(q, s.side, q.price);
        if (!(entry.price > 0 && entry.price < 1)) continue;
        const contracts = Number(simRules.contracts);
        const cost = round(contracts * entry.price, 4);
        if (bank.cash < cost) break;
        bank.cash = round(bank.cash - cost, 4);
        const row = {
          strategy: s.strategy,
          trade_type: s.trade_type,
          ticker: a.ticker,
          event_ticker: a.event_ticker,
          topic: a.topic,
          title: a.title,
          side: s.side,
          contracts,
          entry_price: entry.price,
          entry_ts: nowIso,
          entry_basis: entry.basis,
          status: "open",
          cost,
          model_prob: a.model_prob,
          edge: a.edge,
          roi: a.roi,
          trigger_alert_id: a.id,
          note: `${a.basis}; swing ${a.delta > 0 ? "+" : ""}${a.delta} from ${a.from_price} to ${a.to_price}`,
          source_url: a.source_url
        };
        try {
          await sbInsert("sim_trade", [row]);
          simTradesOpened++;
          openTotal++;
          openCounts.set(a.ticker, (openCounts.get(a.ticker) || 0) + 1);
        } catch (e) {
          summary.notes.push(`sim insert failed: ${String(e.message).slice(0, 120)}`);
        }
      }
    }
    summary.sim_trades_opened = simTradesOpened;
    let closedCount = 0;
    for (const t of openSim) {
      const m = liveMap.get(t.ticker);
      if (!m) continue;
      const q = quoteOf(m);
      const price = q.price;
      if (price === null) continue;
      const result = String(m.result || "").toLowerCase();
      const entry = Number(t.entry_price);
      const contracts = Number(t.contracts);
      const ageH = (now.getTime() - Date.parse(t.entry_ts)) / 36e5;
      let exitPrice = null, exitReason = null, newStatus = null;
      if (result === "yes" || result === "no") {
        exitPrice = t.side === result ? 1 : 0;
        exitReason = `settled_${result}`;
        newStatus = "settled";
      } else {
        const bid = exitFor(q, t.side, price);
        if (bid - entry >= simRules.take_profit - 1e-9) {
          exitPrice = bid;
          exitReason = "take_profit";
          newStatus = "closed";
        } else if (entry - bid >= simRules.stop_loss - 1e-9) {
          exitPrice = bid;
          exitReason = "stop_loss";
          newStatus = "closed";
        } else if (ageH >= simRules.max_hold_hours) {
          exitPrice = bid;
          exitReason = "max_hold_timeout";
          newStatus = "closed";
        }
      }
      if (newStatus && exitPrice !== null) {
        const pnl = round(contracts * (exitPrice - entry), 4);
        simClose.push({ id: t.id, exit_price: exitPrice, exit_ts: nowIso, status: newStatus, exit_reason: exitReason, pnl });
        bank.cash = round(bank.cash + contracts * exitPrice, 4);
        closedCount++;
      }
    }
    for (const c of simClose) {
      await sbPatch("sim_trade", `id=eq.${c.id}`, { exit_price: c.exit_price, exit_ts: c.exit_ts, status: c.status, exit_reason: c.exit_reason, pnl: c.pnl });
    }
    summary.sim_trades_closed = closedCount;
    const stillOpen = openSim.filter((t) => !simClose.find((c) => c.id === t.id));
    let openMark = 0;
    for (const t of stillOpen) {
      const m = liveMap.get(t.ticker);
      if (!m) continue;
      const q = quoteOf(m);
      if (q.price === null) continue;
      openMark += Number(t.contracts) * exitFor(q, t.side, q.price);
    }
    const equity = round(bank.cash + openMark, 2);
    summary.sim_equity = equity;
    summary.sim_open = stillOpen.length;
    await setConfig("sim_bankroll", { start: bank.start, cash: round(bank.cash, 4), equity, updated_at: nowIso });
    const bal = await kalshi({ path: "/portfolio/balance", signed: true });
    if (bal.ok && bal.json) summary.balance_cents = bal.json.balance;
    else summary.notes.push(`balance failed: ${bal.status}`);
    if (realCfg.enabled && alertRows.length) {
      const dayStart = new Date(now);
      dayStart.setUTCHours(0, 0, 0, 0);
      const todayOrders = await sbCount("demo_order", `created_at=gte.${isoNoMs(dayStart)}&kalshi_order_id=not.is.null`);
      let placed = todayOrders || 0;
      for (const a of alertRows) {
        if (!a.high_roi) continue;
        if (placed >= realCfg.max_per_day) break;
        if (!(a.edge >= realCfg.min_edge && a.roi >= realCfg.min_roi)) continue;
        const m = liveMap.get(a.ticker);
        if (!m) continue;
        const q = quoteOf(m);
        if (q.price === null) continue;
        if (q.price < realCfg.min_price || q.price > realCfg.max_price) continue;
        if (q.bid === null || q.ask === null || q.ask - q.bid > realCfg.max_spread + 1e-9) continue;
        if (m.status && m.status !== "active") continue;
        const side = a.model_side;
        const orderSide = side === "yes" ? "bid" : "ask";
        const limitPrice = side === "yes" ? q.ask : q.bid;
        if (!(limitPrice > 0 && limitPrice < 1)) continue;
        const contracts = Number(realCfg.contracts);
        const clientId = `zc-${a.id}-${Date.now().toString(36)}`.slice(0, 60);
        const res = await kalshi({
          method: "POST",
          path: "/portfolio/events/orders",
          signed: true,
          body: { ticker: a.ticker, side: orderSide, count: contracts.toFixed(2), price: dollarsStr(limitPrice, 4), time_in_force: "immediate_or_cancel", self_trade_prevention_type: "taker_at_cross", client_order_id: clientId }
        });
        const j = res.json || {};
        const fill = toNum(j.fill_count) || 0;
        const status = res.ok ? fill >= contracts ? "filled" : fill > 0 ? "partial" : "unfilled" : "error";
        await sbInsert("demo_order", [{
          kalshi_order_id: j.order_id || null,
          client_order_id: clientId,
          strategy: "value_edge_roi",
          trade_type: "demo_real_order",
          ticker: a.ticker,
          event_ticker: a.event_ticker,
          topic: a.topic,
          title: a.title,
          side,
          book_side: orderSide,
          contracts,
          limit_price: limitPrice,
          time_in_force: "immediate_or_cancel",
          fill_count: fill,
          remaining_count: toNum(j.remaining_count),
          avg_fill_price: toNum(j.average_fill_price),
          avg_fee: toNum(j.average_fee_paid),
          status,
          http_status: res.status,
          raw_response: j,
          trigger_alert_id: a.id,
          note: res.ok ? null : `HTTP ${res.status}: ${j.error && (j.error.code || j.error.message) || j.message || ""}`.slice(0, 300),
          created_at: nowIso
        }]);
        if (res.ok) {
          summary.demo_orders_placed++;
          if (fill > 0) placed++;
        } else summary.demo_order_errors++;
      }
    }
    try {
      const [pos, fills, orders, setts] = await Promise.all([
        kalshi({ path: "/portfolio/positions", signed: true, query: { limit: 200 } }),
        kalshi({ path: "/portfolio/fills", signed: true, query: { limit: 100 } }),
        kalshi({ path: "/portfolio/orders", signed: true, query: { limit: 100 } }),
        kalshi({ path: "/portfolio/settlements", signed: true, query: { limit: 100 } })
      ]);
      await setConfig("demo_snapshot", {
        ts: nowIso,
        balance: bal.ok ? bal.json : null,
        balance_status: bal.status,
        positions: pos.ok ? pos.json : { error_status: pos.status, body: pos.json },
        fills: fills.ok ? fills.json : { error_status: fills.status, body: fills.json },
        orders: orders.ok ? orders.json : { error_status: orders.status, body: orders.json },
        settlements: setts.ok ? setts.json : { error_status: setts.status, body: setts.json }
      });
    } catch (e) {
      summary.notes.push(`demo snapshot failed: ${String(e.message).slice(0, 140)}`);
    }
    for (let i = 0; i < tickRows.length; i += 500) await sbInsertLight("price_tick", tickRows.slice(i, i + 500)).catch((e) => summary.notes.push(String(e.message).slice(0, 120)));
    summary.ticks_written = tickRows.length;
    for (let i = 0; i < marketPatches.length; i += 12) {
      await Promise.all(marketPatches.slice(i, i + 12).map((p) => sbPatch("tracked_market", `ticker=eq.${encodeURIComponent(p.ticker)}`, p).catch(() => null)));
    }
    if (resolutionsNew.length) {
      await sbInsert("resolution", resolutionsNew, "ticker").catch(() => null);
      summary.resolutions_new = resolutionsNew.length;
      for (const r of resolutionsNew) await sbPatch("tracked_market", `ticker=eq.${encodeURIComponent(r.ticker)}`, { is_tracked: false }).catch(() => null);
    }
    if (Math.random() < 0.05) {
      const cutoff = iso(Date.now() - 7 * 24 * 3600 * 1e3);
      await sbDelete("price_tick", `ts=lt.${cutoff}`).catch(() => null);
    }
    summary.duration_ms = Date.now() - t0;
    await sbInsert("engine_run", [{
      ts: nowIso,
      ok: true,
      action: "tick",
      duration_ms: summary.duration_ms,
      markets_seen: summary.markets_seen,
      ticks_written: summary.ticks_written,
      alerts_new: summary.alerts_new,
      high_roi_new: summary.high_roi_new,
      sim_trades_opened: summary.sim_trades_opened,
      sim_trades_closed: summary.sim_trades_closed,
      demo_orders_placed: summary.demo_orders_placed,
      demo_order_errors: summary.demo_order_errors,
      resolutions_new: summary.resolutions_new,
      balance_cents: summary.balance_cents,
      sim_equity: summary.sim_equity,
      sim_open: summary.sim_open,
      note: summary.notes.join(" | ").slice(0, 500) || null
    }]);
    return Object.assign({ ok: true }, summary);
  } catch (e) {
    const msg = String(e && e.stack || e).slice(0, 800);
    await sbInsert("engine_run", [{ ts: iso(/* @__PURE__ */ new Date()), ok: false, action: "tick", duration_ms: Date.now() - t0, error: msg.slice(0, 600) }]).catch(() => null);
    return { ok: false, error: msg, duration_ms: Date.now() - t0 };
  } finally {
    await releaseLockKey("engine_lock");
  }
}
async function placeOrder(params) {
  const ticker = params.ticker;
  const side = params.side === "no" ? "no" : "yes";
  const contracts = Number(params.contracts || 10);
  if (!ticker) return { ok: false, error: "ticker required" };
  if (!(contracts > 0 && contracts <= 100)) return { ok: false, error: "contracts must be 1..100" };
  const r0 = await kalshi({ path: `/markets/${encodeURIComponent(ticker)}` });
  if (!r0.ok || !r0.json || !r0.json.market) return { ok: false, error: "market lookup failed", status: r0.status, body: r0.json };
  const m = r0.json.market;
  const q = quoteOf(m);
  if (m.status !== "active") return { ok: false, error: `market status ${m.status}` };
  const orderSide = side === "yes" ? "bid" : "ask";
  const limitPrice = side === "yes" ? q.ask : q.bid;
  if (!(limitPrice > 0 && limitPrice < 1)) return { ok: false, error: "no executable quote", quote: q };
  const clientId = `zc-man-${Date.now().toString(36)}`.slice(0, 60);
  const res = await kalshi({
    method: "POST",
    path: "/portfolio/events/orders",
    signed: true,
    body: { ticker, side: orderSide, count: contracts.toFixed(2), price: dollarsStr(limitPrice, 4), time_in_force: params.tif === "fok" ? "fill_or_kill" : "immediate_or_cancel", self_trade_prevention_type: "taker_at_cross", client_order_id: clientId }
  });
  const j = res.json || {};
  const fill = toNum(j.fill_count) || 0;
  const status = res.ok ? fill >= contracts ? "filled" : fill > 0 ? "partial" : "unfilled" : "error";
  await sbInsert("demo_order", [{
    kalshi_order_id: j.order_id || null,
    client_order_id: clientId,
    strategy: "manual",
    trade_type: "manual_demo_order",
    ticker,
    event_ticker: m.event_ticker || null,
    topic: params.topic || null,
    title: m.title || ticker,
    side,
    book_side: orderSide,
    contracts,
    limit_price: limitPrice,
    time_in_force: "immediate_or_cancel",
    fill_count: fill,
    remaining_count: toNum(j.remaining_count),
    avg_fill_price: toNum(j.average_fill_price),
    avg_fee: toNum(j.average_fee_paid),
    status,
    http_status: res.status,
    raw_response: j,
    note: res.ok ? null : JSON.stringify(j).slice(0, 300),
    created_at: iso(/* @__PURE__ */ new Date())
  }]).catch(() => null);
  return { ok: res.ok, http_status: res.status, request: { ticker, side: orderSide, count: contracts.toFixed(2), price: dollarsStr(limitPrice, 4), time_in_force: "immediate_or_cancel" }, response: j };
}
async function cancelOrder(params) {
  const orderId = params.order_id;
  if (!orderId) return { ok: false, error: "order_id required" };
  const query = {};
  if (params.ticker) query.market_ticker = params.ticker;
  if (params.exchange_index !== void 0 && params.exchange_index !== "") query.exchange_index = params.exchange_index;
  const res = await kalshi({ method: "DELETE", path: `/portfolio/events/orders/${encodeURIComponent(orderId)}`, signed: true, query });
  return { ok: res.ok, http_status: res.status, response: res.json };
}
async function snapshot() {
  const t0 = Date.now();
  const cfg = await getConfigMap();
  const state = cfg.engine_state || {};
  const [events, markets, alertsRecent, alertCount, highRoiCount, simTrades, resolutions, runs, orders] = await Promise.all([
    sbSelectAll("tracked_event", "select=event_ticker,series_ticker,topic,title,sub_title,category,close_time,source_url,settlement_sources,tracked&tracked=is.true&order=event_ticker", 2e3),
    sbSelectAll("tracked_market", "select=*&is_tracked=is.true&order=volume.desc", 2e3),
    sbSelect("alert", "select=*&order=ts.desc&limit=250"),
    sbCount("alert", "select=id"),
    sbCount("alert", "select=id&high_roi=is.true"),
    sbSelect("sim_trade", "select=*&order=id.desc&limit=600"),
    sbSelect("resolution", "select=*&order=recorded_at.desc&limit=300"),
    sbSelect("engine_run", "select=*&order=ts.desc&limit=120"),
    sbSelect("demo_order", "select=*&order=id.desc&limit=100")
  ]);
  const ranks = await sbSelectAll("event_rank", "select=event_ticker,topic,est_usd,contracts,open_interest,markets", 2e4).catch(() => []);
  const rankMap = new Map(ranks.map((r) => [r.event_ticker, r]));
  const evOut = {};
  for (const e of events) {
    (evOut[e.topic] = evOut[e.topic] || []).push({
      event_ticker: e.event_ticker,
      series_ticker: e.series_ticker,
      title: e.title,
      sub_title: e.sub_title,
      close_time: e.close_time,
      source_url: e.source_url,
      settlement_sources: e.settlement_sources || [],
      est_usd: rankMap.get(e.event_ticker) ? Number(rankMap.get(e.event_ticker).est_usd) : null,
      contracts: rankMap.get(e.event_ticker) ? Number(rankMap.get(e.event_ticker).contracts) : null,
      open_interest: rankMap.get(e.event_ticker) ? Number(rankMap.get(e.event_ticker).open_interest) : null,
      markets: []
    });
  }
  const evIndex = /* @__PURE__ */ new Map();
  for (const t of TOPICS) for (const e of evOut[t] || []) evIndex.set(e.event_ticker, e);
  for (const m of markets) {
    const e = evIndex.get(m.event_ticker);
    if (!e) continue;
    e.markets.push({
      ticker: m.ticker,
      title: m.title,
      yes_sub_title: m.yes_sub_title,
      status: m.status,
      result: m.result,
      last_price: m.last_price,
      previous_price: m.previous_price,
      mark: m.mark,
      price_basis: m.price_basis,
      yes_bid: m.yes_bid,
      yes_ask: m.yes_ask,
      no_bid: m.no_bid,
      no_ask: m.no_ask,
      yes_bid_size: m.yes_bid_size,
      yes_ask_size: m.yes_ask_size,
      volume: m.volume,
      volume_24h: m.volume_24h,
      open_interest: m.open_interest,
      close_time: m.close_time,
      basis_price: m.basis_price,
      basis_ts: m.basis_ts,
      exchange_index: m.exchange_index,
      snapshot_ts: m.snapshot_ts,
      source_url: m.source_url,
      rules_primary: m.rules_primary
    });
  }
  for (const t of TOPICS) {
    (evOut[t] || []).sort((a, b) => (Number(b.est_usd) || 0) - (Number(a.est_usd) || 0));
    for (const e of evOut[t] || []) e.markets.sort((a, b) => (Number(b.volume) || 0) - (Number(a.volume) || 0));
  }
  const closed = simTrades.filter((t) => t.status !== "open");
  const open = simTrades.filter((t) => t.status === "open");
  const realized = round(closed.reduce((a, t) => a + (Number(t.pnl) || 0), 0), 2);
  const byStrategy = {};
  for (const t of simTrades) {
    const k = t.strategy;
    if (!byStrategy[k]) byStrategy[k] = { strategy: k, trade_type: t.trade_type, trades: 0, open: 0, closed: 0, wins: 0, losses: 0, pnl: 0, open_cost: 0, by_topic: {}, by_side: { yes: 0, no: 0 } };
    const b = byStrategy[k];
    b.trades++;
    b.by_side[t.side] = (b.by_side[t.side] || 0) + 1;
    b.by_topic[t.topic] = (b.by_topic[t.topic] || 0) + 1;
    if (t.status === "open") {
      b.open++;
      b.open_cost += Number(t.cost) || 0;
    } else {
      b.closed++;
      const p = Number(t.pnl) || 0;
      b.pnl += p;
      if (p > 0) b.wins++;
      else if (p < 0) b.losses++;
    }
  }
  const strategyList = Object.values(byStrategy).map((b) => ({
    ...b,
    pnl: round(b.pnl, 2),
    open_cost: round(b.open_cost, 2),
    win_rate: b.wins + b.losses > 0 ? round(b.wins / (b.wins + b.losses), 4) : null,
    avg_pnl: b.closed > 0 ? round(b.pnl / b.closed, 4) : null
  })).sort((a, b) => b.pnl - a.pnl);
  const byTopic = {};
  for (const t of simTrades) {
    const k = t.topic || "unknown";
    if (!byTopic[k]) byTopic[k] = { topic: k, trades: 0, closed: 0, pnl: 0, wins: 0, losses: 0 };
    byTopic[k].trades++;
    if (t.status !== "open") {
      byTopic[k].closed++;
      byTopic[k].pnl += Number(t.pnl) || 0;
      if ((Number(t.pnl) || 0) > 0) byTopic[k].wins++;
      else if ((Number(t.pnl) || 0) < 0) byTopic[k].losses++;
    }
  }
  for (const k of Object.keys(byTopic)) byTopic[k].pnl = round(byTopic[k].pnl, 2);
  const bank = cfg.sim_bankroll || { start: 1e4, cash: 1e4 };
  const lastRun = runs[0] || null;
  const demoSnap = cfg.demo_snapshot || null;
  return {
    ts: iso(/* @__PURE__ */ new Date()),
    duration_ms: Date.now() - t0,
    source: DEMO_BASE,
    engine: {
      last_run: lastRun,
      runs: runs.slice(0, 60),
      sweep: state.sweep || null,
      series_sets: cfg.series_sets ? { fetched_at: cfg.series_sets.fetched_at, golf_count: (cfg.series_sets.golf || []).length, gas_count: (cfg.series_sets.gas || []).length } : null
    },
    config: { model: modelCfg(cfg), sim_rules: cfg.sim_rules || null, real_trading: cfg.real_trading || null, tracking: cfg.tracking || null },
    topics: evOut,
    topic_catalysts: TOPIC_CATALYSTS,
    alerts: { recent: alertsRecent, total: alertCount, high_roi_total: highRoiCount },
    sim: { bankroll: bank, realized_pnl: realized, open_count: open.length, open, closed: closed.slice(0, 200), strategies: strategyList, by_topic: Object.values(byTopic) },
    demo: { snapshot: demoSnap, orders },
    resolutions
  };
}
const ROUTES = ["status", "health", "snapshot", "market", "orderbook", "ticks", "candles", "trades", "account", "tick", "catalog", "trade", "cancel", "probe"];
function authorized(q, req) {
  if (!ENGINE_SECRET) return false;
  const given = (q.get("key") || req.headers.get("x-engine-key") || "").toString();
  return given.length > 0 && given === ENGINE_SECRET;
}
Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: CORS });
  const u = new URL(req.url);
  let p = u.pathname.replace(/^.*\/engine(?=\/|$)/, "") || "/";
  p = p.replace(/^\/+/, "").replace(/\/+$/, "").toLowerCase();
  if (!p || p === "index") p = "status";
  const q = u.searchParams;
  const route = ROUTES.includes(p) ? p : "status";
  try {
    if (route === "status" || route === "health") {
      let sbOk = false, sbErr = null;
      try {
        await sbSelect("engine_config", "select=key&limit=1");
        sbOk = true;
      } catch (e) {
        sbErr = String(e.message).slice(0, 140);
      }
      return json(200, {
        ok: true,
        ts: iso(/* @__PURE__ */ new Date()),
        service: "zencoryx1-kalshi-engine",
        kalshi: { base: DEMO_BASE, key_id: KEY_ID ? KEY_ID.slice(0, 8) + "\u2026" : null, key_configured: Boolean(KEY_ID && pemBody()), key_imported: Boolean(await signingKey()) },
        supabase: { url: SB_URL, configured: Boolean(SB_KEY), reachable: sbOk, error: sbErr },
        engine_secret_set: Boolean(ENGINE_SECRET),
        routes: ROUTES
      });
    }
    if (route === "snapshot") return json(200, await snapshot());
    if (route === "market") {
      if (!q.get("ticker")) return json(400, { ok: false, error: "ticker required" });
      const r = await kalshi({ path: `/markets/${encodeURIComponent(q.get("ticker"))}` });
      return json(r.ok ? 200 : r.status || 502, { ok: r.ok, source: r.url, http_status: r.status, data: r.json });
    }
    if (route === "orderbook") {
      if (!q.get("ticker")) return json(400, { ok: false, error: "ticker required" });
      const depth = q.get("depth") && /^\d+$/.test(q.get("depth")) ? q.get("depth") : "0";
      const r = await kalshi({ path: `/markets/${encodeURIComponent(q.get("ticker"))}/orderbook`, query: { depth } });
      let summary = null;
      if (r.ok && r.json && r.json.orderbook_fp) {
        const ob = r.json.orderbook_fp;
        const yes = (ob.yes_dollars || []).map(([pp, c]) => [toNum(pp), toNum(c)]);
        const no = (ob.no_dollars || []).map(([pp, c]) => [toNum(pp), toNum(c)]);
        const bestYesBid = yes.length ? yes[yes.length - 1] : null;
        const bestNoBid = no.length ? no[no.length - 1] : null;
        summary = {
          best_yes_bid: bestYesBid ? bestYesBid[0] : null,
          best_yes_bid_size: bestYesBid ? bestYesBid[1] : null,
          best_yes_ask: bestNoBid ? round(1 - bestNoBid[0], 4) : null,
          best_yes_ask_size: bestNoBid ? bestNoBid[1] : null,
          yes_levels: yes.length,
          no_levels: no.length
        };
      }
      return json(r.ok ? 200 : r.status || 502, { ok: r.ok, source: r.url, http_status: r.status, summary, data: r.json });
    }
    if (route === "ticks") {
      if (!q.get("ticker")) return json(400, { ok: false, error: "ticker required" });
      const hours = clamp(Number(q.get("hours") || 24), 0.02, 24 * 7);
      const since = iso(Date.now() - hours * 3600 * 1e3);
      const rows = await sbSelectAll("price_tick", `select=ts,last_price,mark,yes_bid,yes_ask,volume,open_interest&ticker=eq.${encodeURIComponent(q.get("ticker"))}&ts=gte.${since}&order=ts.asc&limit=5000`, 5e3);
      return json(200, { ok: true, ticker: q.get("ticker"), hours, count: rows.length, ticks: rows });
    }
    if (route === "candles") {
      if (!q.get("ticker")) return json(400, { ok: false, error: "ticker required" });
      const interval = [1, 60, 1440].includes(Number(q.get("interval"))) ? Number(q.get("interval")) : 1;
      const hours = clamp(Number(q.get("hours") || 6), 0.1, interval === 1 ? 80 : interval === 60 ? 24 * 60 : 24 * 365);
      const end = q.get("end") ? Number(q.get("end")) : Math.floor(Date.now() / 1e3);
      let start = q.get("start") ? Number(q.get("start")) : end - Math.floor(hours * 3600);
      const maxPeriods = 4900;
      if ((end - start) / 60 / interval > maxPeriods) start = end - Math.floor(maxPeriods * 60 * interval);
      let series = q.get("series") || "";
      if (!series) {
        const rows = await sbSelect("tracked_market", `select=series_ticker&ticker=eq.${encodeURIComponent(q.get("ticker"))}&limit=1`).catch(() => []);
        series = rows[0] && rows[0].series_ticker || "";
      }
      if (!series) series = q.get("ticker").split("-")[0];
      const r = await kalshi({ path: `/series/${encodeURIComponent(series)}/markets/${encodeURIComponent(q.get("ticker"))}/candlesticks`, query: { start_ts: start, end_ts: end, period_interval: interval } });
      return json(r.ok ? 200 : r.status || 502, { ok: r.ok, source: r.url, http_status: r.status, interval, start_ts: start, end_ts: end, data: r.json });
    }
    if (route === "trades") {
      if (!q.get("ticker")) return json(400, { ok: false, error: "ticker required" });
      const r = await kalshi({ path: "/markets/trades", query: { ticker: q.get("ticker"), limit: clamp(Number(q.get("limit") || 60), 1, 200) } });
      return json(r.ok ? 200 : r.status || 502, { ok: r.ok, source: r.url, http_status: r.status, data: r.json });
    }
    if (route === "account") {
      const [bal, pos, fills, orders, setts] = await Promise.all([
        kalshi({ path: "/portfolio/balance", signed: true }),
        kalshi({ path: "/portfolio/positions", signed: true, query: { limit: 200 } }),
        kalshi({ path: "/portfolio/fills", signed: true, query: { limit: 100 } }),
        kalshi({ path: "/portfolio/orders", signed: true, query: { limit: 100 } }),
        kalshi({ path: "/portfolio/settlements", signed: true, query: { limit: 100 } })
      ]);
      return json(200, {
        ok: bal.ok,
        ts: iso(/* @__PURE__ */ new Date()),
        balance: { status: bal.status, data: bal.json },
        positions: { status: pos.status, data: pos.json },
        fills: { status: fills.status, data: fills.json },
        orders: { status: orders.status, data: orders.json },
        settlements: { status: setts.status, data: setts.json }
      });
    }
    if (route === "probe") {
      if (!authorized(q, req)) return json(403, { ok: false, error: "forbidden" });
      const method = (q.get("method") || "GET").toUpperCase();
      const path = q.get("path") || "/portfolio/balance";
      if (!/^\/[a-z0-9_\-/]+$/i.test(path)) return json(400, { ok: false, error: "invalid path" });
      const r = await kalshi({ method, path, signed: true, query: q.get("query") ? JSON.parse(q.get("query")) : void 0 });
      return json(200, { ok: r.ok, http_status: r.status, source: r.url, response: r.json });
    }
    if (route === "tick" || route === "catalog") {
      const isAuthed = authorized(q, req);
      const isPublic = q.get("public") === "1" || q.get("public") === "true";
      if (!isAuthed && !isPublic) return json(403, { ok: false, error: "forbidden" });
      const lockSeconds = isAuthed ? route === "tick" ? 20 : 60 : route === "tick" ? 40 : 180;
      const out = route === "tick" ? await tick(lockSeconds) : await catalog(lockSeconds, isAuthed && (q.get("force") === "1" || q.get("force") === "true"));
      const cfgAfter = await getConfigMap().catch(() => null);
      const sweep = cfgAfter && cfgAfter.engine_state ? cfgAfter.engine_state.sweep || null : null;
      return json(200, Object.assign({ route }, out, sweep ? { sweep } : {}));
    }
    if (route === "trade") {
      if (!authorized(q, req)) return json(403, { ok: false, error: "forbidden" });
      const params = {};
      for (const [k, v] of q.entries()) params[k] = v;
      if (req.method === "POST") {
        try {
          Object.assign(params, await req.json());
        } catch {
        }
      }
      const out = await placeOrder(params);
      return json(out.ok ? 200 : 400, out);
    }
    if (route === "cancel") {
      if (!authorized(q, req)) return json(403, { ok: false, error: "forbidden" });
      const params = {};
      for (const [k, v] of q.entries()) params[k] = v;
      if (req.method === "POST") {
        try {
          Object.assign(params, await req.json());
        } catch {
        }
      }
      const out = await cancelOrder(params);
      return json(out.ok ? 200 : 400, out);
    }
    return json(404, { ok: false, error: "unknown route", routes: ROUTES });
  } catch (e) {
    return json(500, { ok: false, error: String(e && e.message || e) });
  }
});

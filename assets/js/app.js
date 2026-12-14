/**
 * Zencoryx Kalshi Demo Dashboard - core app logic
 * - Public market data polling (no auth required for market data per Kalshi docs)
 * - Topic filtering (gas prices, elections, culture, crypto, golf only)
 * - Price swing alerts (>= $0.10)
 * - Paper trading simulation + portfolio tracking
 * - Optional authenticated demo trading (Ed25519 signing) when user supplies creds locally
 *
 * Verified endpoint references:
 *   https://docs.kalshi.com/getting_started/api_environments
 *   https://docs.kalshi.com/getting_started/quick_start_market_data
 *   https://docs.kalshi.com/getting_started/api_keys
 */
(function () {
  const CFG = window.ZCX.CONFIG;
  const STORE_KEY = "zcx_state_v1";
  const CREDS_KEY = "zcx_demo_creds_v1"; // localStorage only; never transmitted anywhere except Kalshi demo API when user opts in

  // ---------- utilities ----------
  const U = {
    nowISO: () => new Date().toISOString(),
    nowMs: () => Date.now(),
    fmtTime: (iso) => {
      if (!iso) return "—";
      const d = new Date(iso);
      if (isNaN(d)) return String(iso);
      return d.toLocaleString([], { month: "short", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit" });
    },
    fmtShortTime: (ms) => {
      const d = new Date(ms);
      return d.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", second: "2-digit" });
    },
    fmtUsd: (n, digits = 2) => {
      if (n === null || n === undefined || isNaN(Number(n))) return "—";
      return "$" + Number(n).toLocaleString(undefined, { minimumFractionDigits: digits, maximumFractionDigits: digits });
    },
    fmtPrice: (n) => {
      if (n === null || n === undefined || n === "" || isNaN(Number(n))) return "—";
      return "$" + Number(n).toFixed(2);
    },
    fmtNum: (n, digits = 0) => {
      if (n === null || n === undefined || isNaN(Number(n))) return "—";
      return Number(n).toLocaleString(undefined, { maximumFractionDigits: digits });
    },
    fmtPct: (n) => {
      if (n === null || n === undefined || isNaN(Number(n))) return "—";
      const v = Number(n);
      return (v > 0 ? "+" : "") + v.toFixed(2) + "%";
    },
    clamp: (v, a, b) => Math.max(a, Math.min(b, v)),
    uid: () => "id_" + Math.random().toString(36).slice(2, 10) + "_" + Date.now().toString(36),
    esc: (s) => String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c])),
    num: (v) => {
      if (v === null || v === undefined || v === "") return null;
      const n = Number(v);
      return Number.isFinite(n) ? n : null;
    },
    byId: (id) => document.getElementById(id),
    qsa: (sel, root = document) => Array.from(root.querySelectorAll(sel)),
  };

  // ---------- state ----------
  const defaultState = () => ({
    lastPollAt: null,
    lastPollOk: false,
    lastPollError: null,
    markets: {},           // ticker -> normalized market
    events: {},            // event_ticker -> normalized event
    priceHistory: {},      // ticker -> [{t,p,v}]
    alerts: [],            // newest first
    equityHistory: [],     // [{t,v}]
    portfolio: {
      startingCash: CFG.STARTING_CASH_DOLLARS,
      cash: CFG.STARTING_CASH_DOLLARS,
      positions: {},       // ticker -> {ticker,title,topic,side,qty,avgPrice,realizedPnl}
      trades: [],          // newest first
      realizedPnl: 0,
    },
    settings: {
      pollMs: CFG.POLL_MS,
      swingThreshold: CFG.ALERT_SWING_DOLLARS,
      autoPaperTrade: true,
      maxContractsPerTrade: CFG.DEFAULT_ORDER_CONTRACTS,
    },
    strategyStats: {},
  });

  function loadState() {
    try {
      const raw = localStorage.getItem(STORE_KEY);
      if (!raw) return defaultState();
      const parsed = JSON.parse(raw);
      const base = defaultState();
      // shallow merge top-level, deep merge a few
      const merged = { ...base, ...parsed };
      merged.portfolio = { ...base.portfolio, ...(parsed.portfolio || {}) };
      merged.portfolio.positions = { ...(parsed.portfolio?.positions || {}) };
      merged.portfolio.trades = Array.isArray(parsed.portfolio?.trades) ? parsed.portfolio.trades.slice(0, 500) : [];
      merged.settings = { ...base.settings, ...(parsed.settings || {}) };
      merged.alerts = Array.isArray(parsed.alerts) ? parsed.alerts.slice(0, CFG.MAX_ALERTS) : [];
      merged.priceHistory = parsed.priceHistory && typeof parsed.priceHistory === "object" ? parsed.priceHistory : {};
      merged.markets = parsed.markets && typeof parsed.markets === "object" ? parsed.markets : {};
      merged.events = parsed.events && typeof parsed.events === "object" ? parsed.events : {};
      merged.strategyStats = parsed.strategyStats || {};
      merged.equityHistory = Array.isArray(parsed.equityHistory) ? parsed.equityHistory.slice(-2000) : [];
      return merged;
    } catch (e) {
      console.warn("State load failed, using default", e);
      return defaultState();
    }
  }

  function saveState() {
    try {
      // trim history to keep localStorage bounded
      const pruned = { ...state };
      const ph = {};
      for (const [k, arr] of Object.entries(state.priceHistory || {})) {
        if (Array.isArray(arr)) ph[k] = arr.slice(-CFG.MAX_PRICE_HISTORY);
      }
      pruned.priceHistory = ph;
      pruned.alerts = (state.alerts || []).slice(0, CFG.MAX_ALERTS);
      pruned.portfolio = { ...state.portfolio, trades: (state.portfolio.trades || []).slice(0, 500) };
      pruned.equityHistory = (state.equityHistory || []).slice(-2000);
      localStorage.setItem(STORE_KEY, JSON.stringify(pruned));
    } catch (e) {
      console.warn("State save failed", e);
    }
  }

  function resetState() {
    state = defaultState();
    saveState();
    renderAll();
  }

  let state = loadState();

  // ---------- credentials (local only) ----------
  function loadCreds() {
    try { return JSON.parse(localStorage.getItem(CREDS_KEY) || "null"); } catch { return null; }
  }
  function saveCreds(creds) {
    localStorage.setItem(CREDS_KEY, JSON.stringify(creds));
  }
  function clearCreds() {
    localStorage.removeItem(CREDS_KEY);
  }

  // ---------- API client ----------
  async function fetchJSON(url, opts = {}) {
    const res = await fetch(url, { ...opts, headers: { "Accept": "application/json", ...(opts.headers || {}) } });
    const text = await res.text();
    let data = null;
    try { data = text ? JSON.parse(text) : null; } catch { data = text; }
    if (!res.ok) {
      const msg = (data && data.error && (data.error.message || data.error.code)) || (data && data.message) || res.status + " " + res.statusText;
      const err = new Error(msg);
      err.status = res.status;
      err.data = data;
      throw err;
    }
    return data;
  }

  async function apiGet(path, params = {}) {
    const bases = [CFG.API_BASE, CFG.API_BASE_FALLBACK];
    let lastErr = null;
    for (const base of bases) {
      const url = new URL(base + path);
      for (const [k, v] of Object.entries(params)) {
        if (v !== undefined && v !== null && v !== "") url.searchParams.set(k, v);
      }
      try {
        return await fetchJSON(url.toString(), { method: "GET" });
      } catch (e) {
        lastErr = e;
        // try fallback on network/CORS-ish/type errors
        if (e && e.status) throw e; // real HTTP error, don't mask
      }
    }
    throw lastErr || new Error("API request failed");
  }

  // ---------- topic classification ----------
  function classifyTopic(market, event) {
    const hay = [
      market?.ticker, market?.title, market?.subtitle, market?.yes_sub_title, market?.no_sub_title,
      event?.event_ticker, event?.title, event?.sub_title, event?.category, event?.series_ticker,
      (event?.tags || []).join(" ")
    ].filter(Boolean).join(" ").toLowerCase();

    const series = String(event?.series_ticker || market?.series_ticker || market?.event_ticker || "").toUpperCase();
    const category = String(event?.category || market?.category || "");

    for (const topic of CFG.TOPICS) {
      const m = topic.match;
      if ((m.categories || []).includes(category)) {
        // For Sports, only golf
        if (category === "Sports") {
          if (series.startsWith("KXPGATOUR") || series.startsWith("KXMASTERS") || series.startsWith("KXPGA") || series.startsWith("KXLIV") || series.startsWith("KXGOLF") || hay.includes("golf") || hay.includes("masters") || hay.includes("pga tour")) return topic.id;
          continue;
        }
        // For Economics/Commodities, only gas-price related
        if (category === "Economics" || category === "Commodities") {
          if (series.startsWith("KXAAAGAS") || series.startsWith("KXGAS") || hay.includes("gas price") || hay.includes("gasoline")) return topic.id;
          continue;
        }
        return topic.id;
      }
      // prefix match
      for (const p of (m.seriesPrefixes || [])) {
        if (series.startsWith(p.toUpperCase())) return topic.id;
      }
      // keyword match fallback
      for (const kw of (m.titleKeywords || [])) {
        if (hay.includes(kw.toLowerCase())) {
          // guard sports: only golf
          if (topic.id === "golf" && !hay.includes("golf") && !hay.includes("masters") && !hay.includes("pga")) continue;
          return topic.id;
        }
      }
    }
    return null;
  }

  function topicFor(id) { return CFG.TOPICS.find(t => t.id === id) || null; }

  // ---------- normalization ----------
  function normalizeMarket(m, event) {
    // Kalshi API returns dollar strings like "0.5600" for yes_bid_dollars etc. and fp strings for sizes.
    const yesBid = U.num(m.yes_bid_dollars ?? m.yes_bid);
    const yesAsk = U.num(m.yes_ask_dollars ?? m.yes_ask);
    const noBid = U.num(m.no_bid_dollars ?? m.no_bid);
    const noAsk = U.num(m.no_ask_dollars ?? m.no_ask);
    const last = U.num(m.last_price_dollars ?? m.last_price);
    const prev = U.num(m.previous_price_dollars ?? m.previous_price);
    const vol = U.num(m.volume_fp ?? m.volume);
    const vol24 = U.num(m.volume_24h_fp ?? m.volume_24h);
    const oi = U.num(m.open_interest_fp ?? m.open_interest);
    const mid = (yesBid !== null && yesAsk !== null) ? (yesBid + yesAsk) / 2 : (last !== null ? last : null);
    const spread = (yesBid !== null && yesAsk !== null) ? (yesAsk - yesBid) : null;
    // "dollar volume" proxy: for binary $1 contracts, contracts ~= dollars notional. We label as "Volume (contracts/$ proxy)".
    const dollarVolume24h = vol24; // 1 contract = $1 payout notional
    const topic = classifyTopic(m, event);
    return {
      ticker: m.ticker,
      eventTicker: m.event_ticker || event?.event_ticker || null,
      seriesTicker: event?.series_ticker || null,
      title: m.title || event?.title || m.ticker,
      subtitle: m.yes_sub_title || m.subtitle || "",
      eventTitle: event?.title || "",
      category: event?.category || "",
      topic,
      status: m.status || "",
      result: m.result || "",
      yesBid, yesAsk, noBid, noAsk, last, prev, mid, spread,
      yesBidSize: U.num(m.yes_bid_size_fp ?? m.yes_bid_size),
      yesAskSize: U.num(m.yes_ask_size_fp ?? m.yes_ask_size),
      volume: vol,
      volume24h: vol24,
      dollarVolume24h,
      openInterest: oi,
      openTime: m.open_time || null,
      closeTime: m.close_time || null,
      expirationTime: m.expected_expiration_time || m.latest_expiration_time || null,
      updatedTime: m.updated_time || null,
      rulesPrimary: m.rules_primary || "",
      rulesSecondary: m.rules_secondary || "",
      marketUrl: event?.series_ticker ? `https://kalshi.com/markets/${String(event.series_ticker).toLowerCase()}` : (m.ticker ? `https://kalshi.com/markets` : CFG.DEMO_UI),
      apiUrl: `${CFG.API_BASE}/markets/${encodeURIComponent(m.ticker)}`,
      demoUrl: `${CFG.DEMO_UI}`,
      raw: undefined // don't keep raw to save space
    };
  }

  // ---------- data fetch ----------
  async function fetchTopicData() {
    // Strategy: fetch open events with nested markets in pages (public endpoint, no auth).
    // We keep only the 5 target topics.
    // Also do targeted series fetches for gas/crypto/golf to improve coverage.
    const collectedEvents = [];
    const seenEvent = new Set();

    async function addEvent(ev) {
      if (!ev || !ev.event_ticker || seenEvent.has(ev.event_ticker)) return;
      seenEvent.add(ev.event_ticker);
      collectedEvents.push(ev);
    }

    // Targeted fetches by series for reliability (verified series tickers)
    const targetedSeries = [
      "KXAAAGASM", "KXAAAGASW", "KXAAAGASD", // gas (national/monthly/weekly/daily patterns)
      "KXBTC", "KXBTCD", "KXBTC15M", "KXETH", "KXETHD", "KXSOL", "KXXRP", // crypto
      "KXPGATOUR", "KXMASTERS", "KXPGA",     // golf
      "KXCRITICSSCORE", "KXOSCARSPICTURE", "KXGOLDENGLOBES", "KXGRAMMYS", // culture/entertainment
      "KXPRESPERSON", "KXHOUSECONTROL", "KXSENATECONTROL", "KXPRESWIN" // elections examples
    ];

    // Fetch targeted series in small batches (sequential to be gentle)
    for (const series of targetedSeries) {
      try {
        const data = await apiGet("/events", { status: "open", limit: 50, with_nested_markets: "true", series_ticker: series });
        const events = data?.events || data?.event || [];
        for (const ev of events) await addEvent(ev);
      } catch (e) {
        // non-fatal; continue
        console.warn("Targeted series fetch failed", series, e.message);
      }
    }

    // Broad fetch: first few pages of open events with nested markets
    let cursor = null;
    let pages = 0;
    while (pages < 6) { // cap pages to limit load
      const params = { status: "open", limit: 200, with_nested_markets: "true" };
      if (cursor) params.cursor = cursor;
      let data;
      try {
        data = await apiGet("/events", params);
      } catch (e) {
        console.warn("Broad events fetch failed", e.message);
        break;
      }
      const events = data?.events || [];
      for (const ev of events) await addEvent(ev);
      cursor = data?.cursor || null;
      pages += 1;
      if (!cursor || events.length === 0) break;
    }

    // Normalize and filter to target topics
    const markets = [];
    const eventsByTicker = {};
    for (const ev of collectedEvents) {
      const evMarkets = ev.markets || [];
      for (const m of evMarkets) {
        const nm = normalizeMarket(m, ev);
        if (!nm.topic) continue; // ONLY target topics
        markets.push(nm);
        if (!eventsByTicker[nm.eventTicker]) {
          eventsByTicker[nm.eventTicker] = {
            eventTicker: nm.eventTicker,
            seriesTicker: nm.seriesTicker,
            title: ev.title || nm.eventTitle,
            subTitle: ev.sub_title || "",
            category: ev.category || "",
            topic: nm.topic,
            mutuallyExclusive: !!ev.mutually_exclusive,
            closeTime: null,
            marketCount: 0,
            totalVolume24h: 0,
            totalVolume: 0,
            totalOpenInterest: 0,
            topMarketTicker: null,
            topMarketTitle: null,
            markets: []
          };
        }
        const e = eventsByTicker[nm.eventTicker];
        e.marketCount += 1;
        e.totalVolume24h += (nm.volume24h || 0);
        e.totalVolume += (nm.volume || 0);
        e.totalOpenInterest += (nm.openInterest || 0);
        e.markets.push(nm);
      }
    }

    // finalize event aggregates
    for (const e of Object.values(eventsByTicker)) {
      e.markets.sort((a,b) => (b.volume24h||0) - (a.volume24h||0) || (b.openInterest||0) - (a.openInterest||0));
      const top = e.markets[0];
      if (top) {
        e.topMarketTicker = top.ticker;
        e.topMarketTitle = top.title;
        e.closeTime = top.closeTime;
      }
    }

    return { markets, eventsByTicker };
  }
  // ---------- alerts ----------
  function pushAlert(alert) {
    state.alerts.unshift(alert);
    if (state.alerts.length > CFG.MAX_ALERTS) state.alerts.length = CFG.MAX_ALERTS;
  }

  function detectSwings(newMarkets) {
    const threshold = Number(state.settings.swingThreshold ?? CFG.ALERT_SWING_DOLLARS);
    const now = U.nowMs();
    const newAlerts = [];
    for (const m of newMarkets) {
      const prevM = state.markets[m.ticker];
      const prevPrice = prevM ? (prevM.mid ?? prevM.last ?? prevM.yesBid) : null;
      const nextPrice = (m.mid ?? m.last ?? m.yesBid);
      // Also consider the API's own previous_price_dollars vs current last/yes bid
      const apiPrev = m.prev;
      const apiNow = m.last ?? m.yesBid;

      const candidates = [];
      if (prevPrice !== null && nextPrice !== null) candidates.push({ from: prevPrice, to: nextPrice, basis: "poll" });
      if (apiPrev !== null && apiNow !== null) candidates.push({ from: apiPrev, to: apiNow, basis: "api_prev_price" });

      for (const c of candidates) {
        const delta = c.to - c.from;
        if (Math.abs(delta) >= threshold) {
          // de-dupe: same ticker+direction+basis within 60s
          const dupe = state.alerts.find(a => a.ticker === m.ticker && a.basis === c.basis && a.direction === (delta > 0 ? "up" : "down") && (now - a.tsMs) < 60000);
          if (dupe) continue;
          const alert = {
            id: U.uid(),
            tsMs: now,
            tsISO: new Date(now).toISOString(),
            ticker: m.ticker,
            eventTicker: m.eventTicker,
            title: m.title,
            eventTitle: m.eventTitle,
            topic: m.topic,
            direction: delta > 0 ? "up" : "down",
            from: c.from,
            to: c.to,
            delta,
            basis: c.basis,
            volume24h: m.volume24h,
            marketUrl: m.marketUrl,
            apiUrl: m.apiUrl
          };
          newAlerts.push(alert);
          pushAlert(alert);
        }
      }
    }
    return newAlerts;
  }

  // ---------- price history ----------
  function recordHistory(markets) {
    const t = U.nowMs();
    for (const m of markets) {
      const p = (m.mid ?? m.last ?? m.yesBid);
      if (p === null) continue;
      if (!state.priceHistory[m.ticker]) state.priceHistory[m.ticker] = [];
      const arr = state.priceHistory[m.ticker];
      const last = arr[arr.length - 1];
      // avoid duplicate timestamp spam
      if (!last || (t - last.t) > 2000 || last.p !== p) {
        arr.push({ t, p, bid: m.yesBid, ask: m.yesAsk, vol24: m.volume24h });
        if (arr.length > CFG.MAX_PRICE_HISTORY) arr.splice(0, arr.length - CFG.MAX_PRICE_HISTORY);
      }
    }
  }

  // ---------- paper trading / strategy engine ----------
  function ensurePortfolio() {
    if (!state.portfolio) state.portfolio = defaultState().portfolio;
    if (!state.portfolio.positions) state.portfolio.positions = {};
    if (!state.portfolio.trades) state.portfolio.trades = [];
    if (typeof state.portfolio.cash !== "number") state.portfolio.cash = CFG.STARTING_CASH_DOLLARS;
    if (typeof state.portfolio.startingCash !== "number") state.portfolio.startingCash = CFG.STARTING_CASH_DOLLARS;
    if (typeof state.portfolio.realizedPnl !== "number") state.portfolio.realizedPnl = 0;
  }

  function getPosition(ticker) {
    ensurePortfolio();
    return state.portfolio.positions[ticker] || null;
  }

  function computePortfolioStats() {
    ensurePortfolio();
    let unrealized = 0;
    let exposure = 0;
    let positionsCount = 0;
    for (const pos of Object.values(state.portfolio.positions)) {
      if (!pos || !pos.qty) continue;
      positionsCount += 1;
      const m = state.markets[pos.ticker];
      const mark = m ? (m.mid ?? m.last ?? m.yesBid ?? pos.avgPrice) : pos.avgPrice;
      const markVal = mark * pos.qty;
      const costVal = pos.avgPrice * pos.qty;
      if (pos.side === "YES") {
        unrealized += (markVal - costVal);
        exposure += markVal;
      } else {
        // NO position: profit when YES price falls
        unrealized += (costVal - markVal);
        exposure += (1 - mark) * pos.qty;
      }
    }
    const equity = state.portfolio.cash + exposure;
    const totalPnl = (equity - state.portfolio.startingCash);
    // record equity history (throttled)
    try {
      if (!Array.isArray(state.equityHistory)) state.equityHistory = [];
      const now = Date.now();
      const last = state.equityHistory[state.equityHistory.length - 1];
      if (!last || (now - last.t) > 30000 || Math.abs((last.v||0) - equity) > 0.01) {
        state.equityHistory.push({ t: now, v: Number(equity.toFixed(2)) });
        if (state.equityHistory.length > 2000) state.equityHistory = state.equityHistory.slice(-2000);
      }
    } catch(e) {}
    return { unrealized, exposure, equity, totalPnl, positionsCount, cash: state.portfolio.cash, realized: state.portfolio.realizedPnl };
  }

  function recordTrade(trade) {
    ensurePortfolio();
    state.portfolio.trades.unshift(trade);
    if (state.portfolio.trades.length > 500) state.portfolio.trades.length = 500;
  }

  function simulateTrade({ ticker, side, action, qty, reason, strategy }) {
    ensurePortfolio();
    const m = state.markets[ticker];
    if (!m) return { ok: false, error: "Market not found" };
    const px = side === "YES" ? (m.yesAsk ?? m.mid ?? m.last) : (m.noAsk ?? (m.mid != null ? (1 - m.mid) : null) ?? (m.last != null ? (1 - m.last) : null));
    if (px === null || px === undefined || isNaN(px) || px <= 0 || px >= 1) return { ok: false, error: "No tradable price" };
    qty = Math.max(1, Math.min(Number(qty) || 1, CFG.MAX_POSITION_CONTRACTS));
    const cost = +(px * qty).toFixed(2);
    const posKey = ticker;
    const existing = state.portfolio.positions[posKey];

    if (action === "BUY") {
      if (cost > state.portfolio.cash + 0.001) return { ok: false, error: "Insufficient paper cash" };
      if (existing && existing.side !== side && existing.qty > 0) {
        // close opposite first (simplified)
        return { ok: false, error: "Close opposite position first (simplified model)" };
      }
      if (!existing || existing.qty === 0) {
        state.portfolio.positions[posKey] = { ticker, title: m.title, eventTitle: m.eventTitle, topic: m.topic, side, qty, avgPrice: px, realizedPnl: 0, openedAt: U.nowISO() };
      } else {
        const newQty = existing.qty + qty;
        existing.avgPrice = +(((existing.avgPrice * existing.qty) + (px * qty)) / newQty).toFixed(6);
        existing.qty = newQty;
      }
      state.portfolio.cash = +(state.portfolio.cash - cost).toFixed(2);
      const trade = { id: U.uid(), ts: U.nowISO(), ticker, title: m.title, topic: m.topic, side, action, qty, price: px, cost, reason, strategy, pnl: null, mode: "paper" };
      recordTrade(trade);
      return { ok: true, trade };
    }

    if (action === "SELL") {
      if (!existing || existing.qty <= 0) return { ok: false, error: "No position to sell" };
      if (existing.side !== side) return { ok: false, error: "Side mismatch" };
      const sellQty = Math.min(qty, existing.qty);
      const sellPx = side === "YES" ? (m.yesBid ?? m.mid ?? m.last) : (m.noBid ?? (m.mid != null ? (1 - m.mid) : null));
      if (sellPx === null || sellPx === undefined || isNaN(sellPx)) return { ok: false, error: "No tradable bid" };
      const proceeds = +(sellPx * sellQty).toFixed(2);
      const pnl = +((sellPx - existing.avgPrice) * sellQty * (side === "YES" ? 1 : -1) * 1).toFixed(2);
      // For YES: pnl = (sell - avg)*qty. For NO: pnl = (avg - sell)*qty? Actually NO contracts pay $1 if NO resolves. 
      // Simplify: track as YES-equivalent PnL for NO by using (sellPx - avgPrice)*qty on the NO contract price.
      const pnlNo = +((sellPx - existing.avgPrice) * sellQty).toFixed(2);
      const realized = side === "YES" ? +((sellPx - existing.avgPrice) * sellQty).toFixed(2) : pnlNo;
      existing.qty -= sellQty;
      existing.realizedPnl = +(existing.realizedPnl + realized).toFixed(2);
      state.portfolio.cash = +(state.portfolio.cash + proceeds).toFixed(2);
      state.portfolio.realizedPnl = +(state.portfolio.realizedPnl + realized).toFixed(2);
      if (existing.qty <= 0) delete state.portfolio.positions[posKey];
      const trade = { id: U.uid(), ts: U.nowISO(), ticker, title: m.title, topic: m.topic, side, action, qty: sellQty, price: sellPx, cost: proceeds, reason, strategy, pnl: realized, mode: "paper" };
      recordTrade(trade);
      return { ok: true, trade };
    }
    return { ok: false, error: "Unknown action" };
  }

  // ---------- automated strategies ----------
  function runAutoStrategies(newAlerts) {
    ensurePortfolio();
    if (!state.settings.autoPaperTrade) return [];
    const results = [];
    const stats = computePortfolioStats();
    const maxPerTrade = Number(state.settings.maxContractsPerTrade || CFG.DEFAULT_ORDER_CONTRACTS);

    // Strategy A: "Swing Momentum" - when alert fires up >= threshold, buy YES small; when down, buy NO small.
    // Strategy B: "Mean Reversion" - when alert fires down hard on a high-volume market, buy YES small.
    // Only trade on markets with some liquidity/volume and a real price.
    for (const a of newAlerts) {
      const m = state.markets[a.ticker];
      if (!m) continue;
      if ((m.volume24h || 0) < 1 && (m.openInterest || 0) < 1) continue; // avoid dead markets
      if (m.yesAsk === null || m.yesBid === null) continue;
      if (stats.cash < 50) break;

      // Strategy A: momentum follow (small)
      const momentumSide = a.direction === "up" ? "YES" : "NO";
      const momentumReason = `Swing ${a.direction} $${a.from.toFixed(2)}→$${a.to.toFixed(2)} (${(a.delta*100).toFixed(0)}¢)`;
      const r1 = simulateTrade({ ticker: a.ticker, side: momentumSide, action: "BUY", qty: Math.min(5, maxPerTrade), reason: momentumReason, strategy: "A_momentum_swing" });
      if (r1.ok) results.push(r1.trade);

      // Strategy B: mean reversion on large drops for high-volume markets
      if (a.direction === "down" && (m.volume24h || 0) >= 1000) {
        const r2 = simulateTrade({ ticker: a.ticker, side: "YES", action: "BUY", qty: Math.min(5, maxPerTrade), reason: `Mean reversion after drop; vol24h=${U.fmtNum(m.volume24h)}`, strategy: "B_mean_reversion_highvol" });
        if (r2.ok) results.push(r2.trade);
      }
    }

    // Strategy C: take-profit / stop-loss on existing positions
    for (const pos of Object.values({ ...state.portfolio.positions })) {
      const m = state.markets[pos.ticker];
      if (!m || !pos.qty) continue;
      const mark = pos.side === "YES" ? (m.yesBid ?? m.mid ?? m.last) : (m.noBid ?? (m.mid != null ? (1 - m.mid) : null));
      if (mark === null) continue;
      const pnlPer = mark - pos.avgPrice;
      const pct = pos.avgPrice > 0 ? (pnlPer / pos.avgPrice) : 0;
      // take profit at +20%
      if (pct >= 0.20) {
        const r = simulateTrade({ ticker: pos.ticker, side: pos.side, action: "SELL", qty: pos.qty, reason: `Take profit +${(pct*100).toFixed(1)}%`, strategy: "C_take_profit_20pct" });
        if (r.ok) results.push(r.trade);
      }
      // stop loss at -25%
      else if (pct <= -0.25) {
        const r = simulateTrade({ ticker: pos.ticker, side: pos.side, action: "SELL", qty: pos.qty, reason: `Stop loss ${(pct*100).toFixed(1)}%`, strategy: "D_stop_loss_25pct" });
        if (r.ok) results.push(r.trade);
      }
    }

    updateStrategyStats();
    return results;
  }

  function updateStrategyStats() {
    ensurePortfolio();
    const stats = {};
    for (const t of state.portfolio.trades) {
      const k = t.strategy || "manual";
      if (!stats[k]) stats[k] = { strategy: k, trades: 0, buys: 0, sells: 0, realizedPnl: 0, volume: 0, wins: 0, losses: 0 };
      const s = stats[k];
      s.trades += 1;
      if (t.action === "BUY") s.buys += 1;
      if (t.action === "SELL") s.sells += 1;
      if (typeof t.pnl === "number") {
        s.realizedPnl += t.pnl;
        if (t.pnl > 0) s.wins += 1;
        if (t.pnl < 0) s.losses += 1;
      }
      s.volume += (t.cost || 0);
    }
    state.strategyStats = stats;
  }

  // ---------- rendering helpers ----------
  function topicBadge(topicId) {
    const t = topicFor(topicId);
    if (!t) return '<span class="badge neutral">Other</span>';
    return `<span class="badge ${U.esc(t.badge)}">${U.esc(t.label)}</span>`;
  }

  function directionBadge(delta) {
    if (delta > 0) return '<span class="badge up">Up</span>';
    if (delta < 0) return '<span class="badge down">Down</span>';
    return '<span class="badge flat">Flat</span>';
  }

  function fmtSignedPrice(delta) {
    if (delta === null || delta === undefined || isNaN(delta)) return "—";
    const sign = delta > 0 ? "+" : "";
    return `${sign}${delta.toFixed(2)}`;
  }

  function priceMoveHtml(delta) {
    if (delta === null || delta === undefined || isNaN(delta)) return '<span class="muted">—</span>';
    const cls = delta > 0 ? "move-up" : (delta < 0 ? "move-down" : "muted");
    const arrow = delta > 0 ? "▲" : (delta < 0 ? "▼" : "•");
    return `<span class="${cls}">${arrow} ${fmtSignedPrice(delta)}</span>`;
  }

  function marketLink(m) {
    const url = m.marketUrl || CFG.DEMO_UI;
    return `<a href="${U.esc(url)}" target="_blank" rel="noopener" title="Open on Kalshi (market page)">${U.esc(m.title || m.ticker)}</a>`;
  }

  function apiLink(m) {
    return `<a class="source-link" href="${U.esc(m.apiUrl)}" target="_blank" rel="noopener">API</a>`;
  }

  // ---------- dashboard render ----------
  function getFilteredMarkets() {
    const topic = U.byId("filterTopic")?.value || "all";
    const q = (U.byId("filterQuery")?.value || "").trim().toLowerCase();
    const sort = U.byId("filterSort")?.value || "volume24h";
    let arr = Object.values(state.markets);
    if (topic !== "all") arr = arr.filter(m => m.topic === topic);
    if (q) arr = arr.filter(m => (m.title+" "+m.eventTitle+" "+m.ticker+" "+m.eventTicker+" "+(m.subtitle||"")).toLowerCase().includes(q));
    arr.sort((a,b) => {
      if (sort === "volume24h") return (b.volume24h||0) - (a.volume24h||0);
      if (sort === "volume") return (b.volume||0) - (a.volume||0);
      if (sort === "openInterest") return (b.openInterest||0) - (a.openInterest||0);
      if (sort === "swing") return Math.abs((b.last??b.mid??0)-(b.prev??b.last??b.mid??0)) - Math.abs((a.last??a.mid??0)-(a.prev??a.last??a.mid??0));
      if (sort === "closeTime") return new Date(a.closeTime||"2999-01-01") - new Date(b.closeTime||"2999-01-01");
      return 0;
    });
    return arr;
  }

  function renderStats() {
    const markets = Object.values(state.markets);
    const events = Object.values(state.events);
    const alerts24 = state.alerts.filter(a => (U.nowMs() - a.tsMs) < 24*3600*1000);
    const totalVol24 = markets.reduce((s,m) => s + (m.volume24h||0), 0);
    const top = [...markets].sort((a,b)=>(b.volume24h||0)-(a.volume24h||0))[0];
    const set = (id, val) => { const el = U.byId(id); if (el) el.textContent = val; };
    set("statTrackedEvents", U.fmtNum(events.length));
    set("statTrackedMarkets", U.fmtNum(markets.length));
    set("statAlerts24h", U.fmtNum(alerts24.length));
    set("statVolume24h", U.fmtUsd(totalVol24, 0));
    if (U.byId("statTopMarket")) U.byId("statTopMarket").textContent = top ? (top.title || top.ticker) : "—";
    if (U.byId("statTopMarketMeta")) U.byId("statTopMarketMeta").textContent = top ? `24h vol $${U.fmtNum(top.volume24h||0)} · ${topicFor(top.topic)?.label || "—"}` : "No data yet";
  }

  function renderMarketsTable() {
    const tbody = U.byId("marketsTbody");
    if (!tbody) return;
    const arr = getFilteredMarkets().slice(0, 200);
    if (arr.length === 0) {
      tbody.innerHTML = `<tr><td colspan="12" class="empty">No tracked-topic markets loaded yet. Click <strong>Refresh now</strong> (public demo API) or wait for auto-poll. If browser CORS blocks the demo API, the page will use the bundled snapshot when available.</td></tr>`;
      return;
    }
    tbody.innerHTML = arr.map(m => {
      const delta = (m.last !== null && m.prev !== null) ? (m.last - m.prev) : ((m.mid !== null && m.prev !== null) ? (m.mid - m.prev) : null);
      return `<tr>
        <td>${topicBadge(m.topic)}</td>
        <td class="ellipsis" title="${U.esc(m.eventTitle || "")}">${U.esc(m.eventTitle || "—")}</td>
        <td class="ellipsis" title="${U.esc(m.title || "")}">${marketLink(m)}</td>
        <td class="t-right mono">${U.fmtPrice(m.yesBid)}</td>
        <td class="t-right mono">${U.fmtPrice(m.yesAsk)}</td>
        <td class="t-right mono">${U.fmtPrice(m.last ?? m.mid)}</td>
        <td class="t-right">${priceMoveHtml(delta)}</td>
        <td class="t-right mono">${U.fmtNum(m.volume24h, 0)}</td>
        <td class="t-right mono">${U.fmtNum(m.openInterest, 0)}</td>
        <td class="t-nowrap muted">${U.fmtTime(m.closeTime)}</td>
        <td>${m.status === "active" ? '<span class="status-dot green"></span>Active' : m.status === "closed" ? '<span class="status-dot amber"></span>Closed' : `<span class="status-dot gray"></span>${U.esc(m.status||"—")}`}</td>
        <td class="t-nowrap">${apiLink(m)} · <a class="source-link" href="${U.esc(m.marketUrl)}" target="_blank" rel="noopener">Market</a></td>
      </tr>`;
    }).join("");
  }

  function renderEventsTable() {
    const tbody = U.byId("eventsTbody");
    if (!tbody) return;
    const topic = U.byId("filterTopic")?.value || "all";
    let arr = Object.values(state.events);
    if (topic !== "all") arr = arr.filter(e => e.topic === topic);
    arr.sort((a,b) => (b.totalVolume24h||0) - (a.totalVolume24h||0));
    if (arr.length === 0) {
      tbody.innerHTML = `<tr><td colspan="9" class="empty">No tracked-topic events loaded yet.</td></tr>`;
      return;
    }
    tbody.innerHTML = arr.slice(0,200).map(e => {
      const top = (e.markets||[])[0];
      return `<tr>
        <td>${topicBadge(e.topic)}</td>
        <td class="ellipsis" title="${U.esc(e.title||"")}"><a href="${U.esc(top?.marketUrl || CFG.DEMO_UI)}" target="_blank" rel="noopener">${U.esc(e.title||e.eventTicker)}</a></td>
        <td class="mono muted">${U.esc(e.eventTicker||"—")}</td>
        <td class="t-right mono">${U.fmtNum(e.marketCount||0)}</td>
        <td class="t-right mono">${U.fmtNum(e.totalVolume24h||0,0)}</td>
        <td class="t-right mono">${U.fmtNum(e.totalOpenInterest||0,0)}</td>
        <td class="ellipsis" title="${U.esc(e.topMarketTitle||"")}">${U.esc(e.topMarketTitle||"—")}</td>
        <td class="t-nowrap muted">${U.fmtTime(e.closeTime)}</td>
        <td class="t-nowrap"><a class="source-link" href="${U.esc((CFG.API_BASE) + "/events/" + encodeURIComponent(e.eventTicker||""))}" target="_blank" rel="noopener">API</a></td>
      </tr>`;
    }).join("");
  }

  function renderAlerts() {
    const allEl = U.byId("alertsAllFeed");
    const highEl = U.byId("alertsHighFeed");
    const renderFeed = (el, items, emptyMsg) => {
      if (!el) return;
      if (!items.length) { el.innerHTML = `<div class="feed-empty">${U.esc(emptyMsg)}</div>`; return; }
      el.innerHTML = items.slice(0, 120).map(a => {
        return `<div class="feed-item">
          <div class="feed-time">${U.esc(U.fmtTime(a.tsISO))}</div>
          <div class="feed-body">
            <div class="feed-title"><span class="mono muted">${U.esc(a.ticker)}</span> · ${U.esc(a.title || "")}</div>
            <div class="feed-meta">
              ${topicBadge(a.topic)}
              ${priceMoveHtml(a.delta)}
              <span>$${Number(a.from).toFixed(2)} → $${Number(a.to).toFixed(2)}</span>
              <span class="muted">${U.esc(a.basis === "api_prev_price" ? "vs API prev price" : "vs last poll")}</span>
              <span class="muted">24h vol ${U.fmtNum(a.volume24h||0,0)}</span>
              <a class="source-link" href="${U.esc(a.marketUrl || "#")}" target="_blank" rel="noopener">market</a>
            </div>
          </div>
        </div>`;
      }).join("");
    };
    const all = state.alerts;
    const highRoi = state.alerts.filter(a => isHighRoiAlert(a));
    renderFeed(allEl, all, "No swing alerts yet. Alerts appear when a tracked market moves by >= $0.10 (configurable).");
    renderFeed(highEl, highRoi, "No high-ROI model alerts yet. The model flags swings on higher-liquidity markets with clearer directional signal.");
    const c1 = U.byId("alertsAllCount"); if (c1) c1.textContent = String(all.length);
    const c2 = U.byId("alertsHighCount"); if (c2) c2.textContent = String(highRoi.length);
  }

  function isHighRoiAlert(a) {
    // Simple transparent "model": high ROI candidate when
    // - absolute swing >= threshold
    // - market has meaningful liquidity (24h volume >= 1000 contracts OR open interest >= 500)
    // - move is not a tiny illiquid tick (basis can be either)
    // This is deliberately simple and documented.
    const vol = Number(a.volume24h || 0);
    const m = state.markets[a.ticker];
    const oi = Number(m?.openInterest || 0);
    const spread = (m && m.spread !== null) ? m.spread : 1;
    return Math.abs(a.delta) >= Number(state.settings.swingThreshold || 0.10) && (vol >= 1000 || oi >= 500) && spread <= 0.20;
  }

  // ---------- chart ----------
  function drawChart() {
    const canvas = U.byId("priceChart");
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    const container = canvas.parentElement;
    const width = Math.max(300, Math.floor(container.clientWidth - 36));
    const height = 320;
    const dpr = window.devicePixelRatio || 1;
    canvas.width = Math.floor(width * dpr);
    canvas.height = Math.floor(height * dpr);
    canvas.style.width = width + "px";
    canvas.style.height = height + "px";
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, width, height);

    const ticker = U.byId("chartMarket")?.value;
    const windowSel = U.byId("chartWindow")?.value || "3600";
    const windowMs = Number(windowSel) * 1000;
    const now = U.nowMs();
    const since = now - windowMs;
    const hist = (ticker && state.priceHistory[ticker]) ? state.priceHistory[ticker].filter(p => p.t >= since) : [];
    const m = ticker ? state.markets[ticker] : null;

    // padding
    const pad = { l: 54, r: 20, t: 18, b: 34 };
    const iw = width - pad.l - pad.r;
    const ih = height - pad.t - pad.b;

    // background
    ctx.fillStyle = "#fcfdff";
    ctx.fillRect(0,0,width,height);

    // axes ranges
    let yMin = 0, yMax = 1;
    if (hist.length > 0) {
      const ys = hist.map(p => p.p);
      const min = Math.min(...ys);
      const max = Math.max(...ys);
      const span = Math.max(0.05, max - min);
      yMin = Math.max(0, min - span * 0.15);
      yMax = Math.min(1, max + span * 0.15);
      if (yMax - yMin < 0.05) { yMin = Math.max(0, yMin - 0.02); yMax = Math.min(1, yMax + 0.02); }
    }
    const xMin = since;
    const xMax = now;
    const xFor = (t) => pad.l + ((t - xMin) / Math.max(1, xMax - xMin)) * iw;
    const yFor = (p) => pad.t + (1 - (p - yMin) / Math.max(0.0001, yMax - yMin)) * ih;

    // grid
    ctx.strokeStyle = "#e9edf3";
    ctx.lineWidth = 1;
    ctx.fillStyle = "#7b8699";
    ctx.font = "11px " + getComputedStyle(document.body).fontFamily;
    ctx.textAlign = "right";
    ctx.textBaseline = "middle";
    const yTicks = 5;
    for (let i = 0; i <= yTicks; i++) {
      const v = yMin + (i / yTicks) * (yMax - yMin);
      const y = yFor(v);
      ctx.beginPath(); ctx.moveTo(pad.l, y); ctx.lineTo(width - pad.r, y); ctx.stroke();
      ctx.fillText("$" + v.toFixed(2), pad.l - 8, y);
    }
    // x labels
    ctx.textAlign = "center";
    ctx.textBaseline = "top";
    const xTicks = 5;
    for (let i = 0; i <= xTicks; i++) {
      const t = xMin + (i / xTicks) * (xMax - xMin);
      const x = xFor(t);
      ctx.strokeStyle = "#eef1f5";
      ctx.beginPath(); ctx.moveTo(x, pad.t); ctx.lineTo(x, pad.t + ih); ctx.stroke();
      ctx.fillStyle = "#7b8699";
      const d = new Date(t);
      const label = windowMs <= 120000 ? d.toLocaleTimeString([], {hour:'2-digit',minute:'2-digit',second:'2-digit'}) : d.toLocaleTimeString([], {hour:'2-digit',minute:'2-digit'});
      ctx.fillText(label, x, pad.t + ih + 8);
    }

    // border
    ctx.strokeStyle = "#dbe2ee";
    ctx.strokeRect(pad.l, pad.t, iw, ih);

    // no data
    if (hist.length === 0) {
      ctx.fillStyle = "#7b8699";
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.font = "13px " + getComputedStyle(document.body).fontFamily;
      ctx.fillText(ticker ? "No price history in this window yet. Keep the dashboard open while polling." : "Select a market to view price history.", pad.l + iw/2, pad.t + ih/2);
      renderChartMeta(m, hist);
      return;
    }

    // line
    ctx.beginPath();
    hist.forEach((p, i) => {
      const x = xFor(p.t);
      const y = yFor(p.p);
      if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
    });
    ctx.strokeStyle = "#1f6feb";
    ctx.lineWidth = 2;
    ctx.stroke();

    // area fill
    const lastPt = hist[hist.length - 1];
    ctx.lineTo(xFor(lastPt.t), yFor(yMin));
    ctx.lineTo(xFor(hist[0].t), yFor(yMin));
    ctx.closePath();
    ctx.fillStyle = "rgba(31,111,235,0.07)";
    ctx.fill();

    // last point
    const lx = xFor(lastPt.t);
    const ly = yFor(lastPt.p);
    ctx.fillStyle = "#1f6feb";
    ctx.beginPath(); ctx.arc(lx, ly, 3, 0, Math.PI*2); ctx.fill();

    // last price label
    ctx.fillStyle = "#1f2a37";
    ctx.font = "bold 11px " + getComputedStyle(document.body).fontFamily;
    ctx.textAlign = "left";
    ctx.textBaseline = "bottom";
    ctx.fillText("Last: " + U.fmtPrice(lastPt.p), pad.l + 8, pad.t + 16);

    renderChartMeta(m, hist);
  }

  function renderChartMeta(m, hist) {
    const el = U.byId("chartMeta");
    if (!el) return;
    if (!m) { el.innerHTML = '<span class="muted">No market selected.</span>'; return; }
    const first = hist[0];
    const last = hist[hist.length - 1];
    const delta = (first && last) ? (last.p - first.p) : null;
    el.innerHTML = `
      <div class="chart-legend">
        <div class="legend-item"><span class="legend-swatch" style="background:#1f6feb"></span><strong>${U.esc(m.title)}</strong></div>
        <div class="legend-item">${topicBadge(m.topic)}</div>
        <div class="legend-item">Bid/Ask: <span class="mono">${U.fmtPrice(m.yesBid)} / ${U.fmtPrice(m.yesAsk)}</span></div>
        <div class="legend-item">Last: <span class="mono">${U.fmtPrice(m.last ?? m.mid)}</span></div>
        <div class="legend-item">Window Δ: ${priceMoveHtml(delta)}</div>
        <div class="legend-item">24h vol: <span class="mono">${U.fmtNum(m.volume24h,0)}</span></div>
        <div class="legend-item">OI: <span class="mono">${U.fmtNum(m.openInterest,0)}</span></div>
        <div class="legend-item"><a class="source-link" href="${U.esc(m.apiUrl)}" target="_blank" rel="noopener">API source</a></div>
        <div class="legend-item"><a class="source-link" href="${U.esc(m.marketUrl)}" target="_blank" rel="noopener">Kalshi market</a></div>
      </div>
      <div class="small mt-8">Chart shows in-session polled prices (YES mid/last) for the selected market. X = time, Y = contract price ($0.00-$1.00). This is a lightweight live view; for authoritative prices use the linked Kalshi API/market page.</div>
    `;
  }

  function populateChartSelect() {
    const sel = U.byId("chartMarket");
    if (!sel) return;
    const current = sel.value;
    const markets = getFilteredMarkets().slice(0, 200);
    // keep current if still present
    const options = ['<option value="">Select a market…</option>'].concat(
      markets.map(m => `<option value="${U.esc(m.ticker)}">${U.esc((topicFor(m.topic)?.label||'') + " · " + (m.title||m.ticker))}</option>`)
    );
    sel.innerHTML = options.join("");
    if (current && markets.some(m => m.ticker === current)) sel.value = current;
    else if (!current && markets[0]) sel.value = markets[0].ticker;
  }

  // ---------- portfolio render ----------
  function renderPortfolio() {
    ensurePortfolio();
    const stats = computePortfolioStats();
    const set = (id, val) => { const el = U.byId(id); if (el) el.textContent = val; };
    set("pfCash", U.fmtUsd(stats.cash));
    set("pfEquity", U.fmtUsd(stats.equity));
    set("pfRealized", U.fmtUsd(stats.realized));
    set("pfTotal", U.fmtUsd(stats.totalPnl));
    set("pfUnrealized", U.fmtUsd(stats.unrealized));
    set("pfPositions", U.fmtNum(stats.positionsCount));
    const pnlEl = U.byId("pfTotal");
    if (pnlEl) pnlEl.style.color = stats.totalPnl >= 0 ? "var(--green)" : "var(--red)";

    const posTbody = U.byId("positionsTbody");
    if (posTbody) {
      const positions = Object.values(state.portfolio.positions).sort((a,b) => (b.qty*b.avgPrice) - (a.qty*a.avgPrice));
      if (!positions.length) {
        posTbody.innerHTML = `<tr><td colspan="9" class="empty">No open paper positions. The auto strategy will open positions when swing alerts fire (if enabled), or you can place a manual paper trade below.</td></tr>`;
      } else {
        posTbody.innerHTML = positions.map(p => {
          const m = state.markets[p.ticker];
          const mark = m ? (p.side === "YES" ? (m.yesBid ?? m.mid ?? m.last ?? p.avgPrice) : (m.noBid ?? (m.mid != null ? (1-m.mid) : p.avgPrice))) : p.avgPrice;
          const pnl = (mark - p.avgPrice) * p.qty;
          const pnlPct = p.avgPrice > 0 ? (pnl / (p.avgPrice * p.qty)) * 100 : 0;
          return `<tr>
            <td>${topicBadge(p.topic)}</td>
            <td class="ellipsis" title="${U.esc(p.title||"")}">${U.esc(p.title||p.ticker)}</td>
            <td class="mono muted">${U.esc(p.ticker)}</td>
            <td><span class="badge ${p.side === "YES" ? "yes":"no"}">${U.esc(p.side)}</span></td>
            <td class="t-right mono">${U.fmtNum(p.qty)}</td>
            <td class="t-right mono">${U.fmtPrice(p.avgPrice)}</td>
            <td class="t-right mono">${U.fmtPrice(mark)}</td>
            <td class="t-right mono" style="color:${pnl>=0?'var(--green)':'var(--red)'}">${U.fmtUsd(pnl)} (${U.fmtPct(pnlPct)})</td>
            <td class="t-nowrap">
              <button class="btn sm" data-sell="${U.esc(p.ticker)}" data-side="${U.esc(p.side)}">Sell</button>
            </td>
          </tr>`;
        }).join("");
      }
    }

    const tradesTbody = U.byId("tradesTbody");
    if (tradesTbody) {
      const trades = state.portfolio.trades.slice(0, 100);
      if (!trades.length) {
        tradesTbody.innerHTML = `<tr><td colspan="10" class="empty">No trades yet.</td></tr>`;
      } else {
        tradesTbody.innerHTML = trades.map(t => `
          <tr>
            <td class="t-nowrap muted">${U.fmtTime(t.ts)}</td>
            <td>${topicBadge(t.topic)}</td>
            <td class="ellipsis" title="${U.esc(t.title||"")}">${U.esc(t.title||t.ticker)}</td>
            <td><span class="badge ${t.side==="YES"?"yes":"no"}">${U.esc(t.side)}</span></td>
            <td>${U.esc(t.action)}</td>
            <td class="t-right mono">${U.fmtNum(t.qty)}</td>
            <td class="t-right mono">${U.fmtPrice(t.price)}</td>
            <td class="t-right mono" style="color:${(t.pnl??0)>=0?'var(--green)':'var(--red)'}">${t.pnl==null?"—":U.fmtUsd(t.pnl)}</td>
            <td class="muted">${U.esc(t.strategy||"manual")}</td>
            <td class="muted ellipsis" title="${U.esc(t.reason||"")}">${U.esc(t.reason||"")}</td>
          </tr>`).join("");
      }
    }

    // wire sell buttons
    U.qsa("[data-sell]").forEach(btn => {
      btn.onclick = () => {
        const ticker = btn.getAttribute("data-sell");
        const side = btn.getAttribute("data-side");
        const pos = getPosition(ticker);
        if (!pos) return;
        const r = simulateTrade({ ticker, side, action: "SELL", qty: pos.qty, reason: "Manual sell from dashboard", strategy: "manual" });
        if (!r.ok) alert("Trade failed: " + r.error);
        saveState();
        renderAll();
      };
    });
  }

  function renderStrategyTable() {
    const tbody = U.byId("strategyTbody");
    if (!tbody) return;
    updateStrategyStats();
    const rows = Object.values(state.strategyStats).sort((a,b)=>(b.realizedPnl-a.realizedPnl));
    if (!rows.length) {
      tbody.innerHTML = `<tr><td colspan="8" class="empty">No strategy stats yet. Stats appear after simulated trades run.</td></tr>`;
      return;
    }
    tbody.innerHTML = rows.map(s => {
      const winRate = (s.wins + s.losses) > 0 ? (s.wins / (s.wins + s.losses)) * 100 : null;
      return `<tr>
        <td class="mono">${U.esc(s.strategy)}</td>
        <td class="t-right mono">${U.fmtNum(s.trades)}</td>
        <td class="t-right mono">${U.fmtNum(s.buys)}</td>
        <td class="t-right mono">${U.fmtNum(s.sells)}</td>
        <td class="t-right mono">${U.fmtUsd(s.volume)}</td>
        <td class="t-right mono" style="color:${s.realizedPnl>=0?'var(--green)':'var(--red)'}">${U.fmtUsd(s.realizedPnl)}</td>
        <td class="t-right mono">${winRate==null?"—":winRate.toFixed(1)+"%"}</td>
        <td>${s.realizedPnl>=0 ? '<span class="badge up">Net +</span>' : '<span class="badge down">Net -</span>'}</td>
      </tr>`;
    }).join("");
  }

  function renderTradeForm() {
    const sel = U.byId("tradeMarket");
    if (!sel) return;
    const current = sel.value;
    const markets = getFilteredMarkets().slice(0, 200);
    sel.innerHTML = '<option value="">Select a market…</option>' + markets.map(m =>
      `<option value="${U.esc(m.ticker)}">${U.esc((topicFor(m.topic)?.label||'') + " · " + (m.title||m.ticker) + " (bid " + U.fmtPrice(m.yesBid) + " / ask " + U.fmtPrice(m.yesAsk) + ")")}</option>`
    ).join("");
    if (current && markets.some(m => m.ticker === current)) sel.value = current;
  }

  // ---------- suggestion / news panel ----------
  function renderSuggestions() {
    const el = U.byId("suggestionsList");
    if (!el) return;
    // Build "why it moved" suggestions from recent alerts + market metadata
    const recent = state.alerts.slice(0, 8);
    if (!recent.length) {
      el.innerHTML = `<li>No swing events detected yet. When a tracked market moves ≥ $${Number(state.settings.swingThreshold||0.1).toFixed(2)}, the dashboard will log it here with links to the Kalshi market and API source.</li>`;
      return;
    }
    el.innerHTML = recent.map(a => {
      const m = state.markets[a.ticker];
      const move = a.direction === "up" ? "jumped" : "dropped";
      const reason = a.direction === "up" ? "possible positive catalyst / demand surge" : "possible negative catalyst / sell pressure";
      return `<li>
        <strong>${U.esc(a.title||a.ticker)}</strong> ${move} <span class="${a.direction==='up'?'move-up':'move-down'}">${fmtSignedPrice(a.delta)}</span>
        ($${a.from.toFixed(2)} → $${a.to.toFixed(2)}). ${U.esc(reason)}.
        <a href="${U.esc(a.marketUrl||'#')}" target="_blank" rel="noopener">Kalshi market</a> ·
        <a href="${U.esc(a.apiUrl||'#')}" target="_blank" rel="noopener">API</a>
        ${m ? ` · 24h vol ${U.fmtNum(m.volume24h||0,0)}, OI ${U.fmtNum(m.openInterest||0,0)}` : ""}
        <span class="muted">(${U.esc(U.fmtTime(a.tsISO))})</span>
      </li>`;
    }).join("");
  }

  // ---------- status ----------
  function renderStatus() {
    const el = U.byId("pollStatus");
    if (!el) return;
    if (state.lastPollOk) {
      el.innerHTML = `<span class="pill live"><span class="dot"></span>Live poll OK</span> <span class="pill demo">Demo API</span> <span class="small muted">Last update: ${U.esc(U.fmtTime(state.lastPollAt))}</span>`;
    } else if (state.lastPollError) {
      el.innerHTML = `<span class="pill warn">Snapshot / fallback mode</span> <span class="small muted">Last attempt: ${U.esc(U.fmtTime(state.lastPollAt) || "—")} · ${U.esc(state.lastPollError)}</span>`;
    } else {
      el.innerHTML = `<span class="pill demo">Not polled yet</span> <span class="small muted">Click Refresh now to load data.</span>`;
    }
  }

  function renderResolutionTable() {
    const tbody = U.byId("resolutionTbody");
    if (!tbody) return;
    const markets = Object.values(state.markets)
      .filter(m => CFG.TOPICS[m.topic])
      .sort((a,b) => {
        const ta = CFG.TOPICS[a.topic]?.order ?? 99;
        const tb = CFG.TOPICS[b.topic]?.order ?? 99;
        if (ta !== tb) return ta - tb;
        return (b.volume24h||0) - (a.volume24h||0);
      });
    if (!markets.length) {
      tbody.innerHTML = '<tr><td colspan="8" class="empty">No tracked markets loaded yet.</td></tr>';
      return;
    }
    tbody.innerHTML = markets.slice(0, 200).map(m => {
      const t = CFG.TOPICS[m.topic];
      const status = String(m.status || "").toLowerCase();
      const result = String(m.result || "").trim();
      let resolved = "No";
      let resultLabel = '<span class="muted">—</span>';
      if (result === "yes") { resolved = "Yes"; resultLabel = '<span class="pill live">YES</span>'; }
      else if (result === "no") { resolved = "Yes"; resultLabel = '<span class="pill bad">NO</span>'; }
      else if (status === "finalized" || status === "settled" || status === "resolved") { resolved = "Yes (see source)"; resultLabel = '<span class="pill warn">Unmapped</span>'; }
      else { resolved = "No"; resultLabel = '<span class="muted">—</span>'; }
      const statusPill = (status === "active" || status === "open")
        ? '<span class="pill live">Active</span>'
        : (status === "closed" || status === "finalized" || status === "settled")
          ? '<span class="pill warn">'+U.esc(status)+'</span>'
          : '<span class="pill">'+U.esc(status||"unknown")+'</span>';
      return `<tr>
        <td><span class="topic-chip"><span class="topic-dot" style="background:${t?.color||'#999'}"></span>${U.esc(t?.label || m.topic)}</span></td>
        <td><div class="td-title">${U.esc(m.eventTitle || "—")}</div><div class="td-sub">${U.esc(m.title)}</div></td>
        <td class="td-mono">${U.esc(m.ticker)}</td>
        <td>${statusPill}</td>
        <td>${U.esc(resolved)}</td>
        <td>${resultLabel}</td>
        <td class="td-mono small">${U.esc(U.fmtTime(m.closeTime))}</td>
        <td class="small">
          <a href="${U.esc(m.marketUrl)}" target="_blank" rel="noopener">Market</a>
          <span class="muted">·</span>
          <a href="${U.esc(m.apiUrl)}" target="_blank" rel="noopener">API</a>
        </td>
      </tr>`;
    }).join("");
  }

  function renderAll() {
    renderStatus();
    renderStats();
    renderMarketsTable();
    renderEventsTable();
    renderAlerts();
    populateChartSelect();
    renderTradeForm();
    drawChart();
    renderPortfolio();
    renderStrategyTable();
    renderSuggestions();
    renderResolutionTable();
  }

  // ---------- snapshot fallback ----------
  async function loadSnapshotFallback() {
    // Try local snapshot (served by GitHub Pages / local server)
    const paths = ["data/markets_snapshot.json", "../data/markets_snapshot.json", "/data/markets_snapshot.json"];
    for (const p of paths) {
      try {
        const res = await fetch(p, { cache: "no-store" });
        if (!res.ok) continue;
        const data = await res.json();
        if (data && Array.isArray(data.markets)) {
          ingestSnapshot(data);
          return { ok: true, source: p, count: data.markets.length };
        }
      } catch (e) { /* try next */ }
    }
    return { ok: false };
  }

  function ingestSnapshot(data) {
    // data.markets: array of normalized-ish market objects
    const now = U.nowMs();
    const newMarkets = [];
    for (const m of (data.markets || [])) {
      const nm = {
        ticker: m.ticker,
        eventTicker: m.eventTicker || m.event_ticker,
        seriesTicker: m.seriesTicker || m.series_ticker || null,
        title: m.title,
        subtitle: m.subtitle || m.yes_sub_title || "",
        eventTitle: m.eventTitle || m.event_title || "",
        category: m.category || "",
        topic: m.topic || null,
        status: m.status || "active",
        result: m.result || "",
        yesBid: U.num(m.yesBid ?? m.yes_bid_dollars),
        yesAsk: U.num(m.yesAsk ?? m.yes_ask_dollars),
        noBid: U.num(m.noBid ?? m.no_bid_dollars),
        noAsk: U.num(m.noAsk ?? m.no_ask_dollars),
        last: U.num(m.last ?? m.last_price_dollars),
        prev: U.num(m.prev ?? m.previous_price_dollars),
        mid: null,
        spread: null,
        yesBidSize: U.num(m.yesBidSize ?? m.yes_bid_size_fp),
        yesAskSize: U.num(m.yesAskSize ?? m.yes_ask_size_fp),
        volume: U.num(m.volume ?? m.volume_fp),
        volume24h: U.num(m.volume24h ?? m.volume_24h_fp),
        dollarVolume24h: U.num(m.volume24h ?? m.volume_24h_fp),
        openInterest: U.num(m.openInterest ?? m.open_interest_fp),
        openTime: m.openTime || m.open_time || null,
        closeTime: m.closeTime || m.close_time || null,
        expirationTime: m.expirationTime || m.expected_expiration_time || null,
        updatedTime: m.updatedTime || m.updated_time || null,
        rulesPrimary: m.rulesPrimary || m.rules_primary || "",
        rulesSecondary: m.rulesSecondary || m.rules_secondary || "",
        marketUrl: m.marketUrl || (m.seriesTicker ? `https://kalshi.com/markets/${String(m.seriesTicker).toLowerCase()}` : CFG.DEMO_UI),
        apiUrl: m.apiUrl || `${CFG.API_BASE}/markets/${encodeURIComponent(m.ticker)}`,
        demoUrl: CFG.DEMO_UI
      };
      if (nm.yesBid !== null && nm.yesAsk !== null) nm.mid = (nm.yesBid + nm.yesAsk) / 2;
      else nm.mid = nm.last;
      if (nm.yesBid !== null && nm.yesAsk !== null) nm.spread = nm.yesAsk - nm.yesBid;
      // re-classify if topic missing
      if (!nm.topic) {
        const fakeEvent = { series_ticker: nm.seriesTicker, category: nm.category, title: nm.eventTitle, event_ticker: nm.eventTicker };
        nm.topic = classifyTopic({ ticker: nm.ticker, title: nm.title, yes_sub_title: nm.subtitle }, fakeEvent);
      }
      if (!nm.topic) continue; // keep only target topics
      newMarkets.push(nm);
    }

    // merge
    for (const m of newMarkets) {
      state.markets[m.ticker] = m;
      // event aggregate
      if (!state.events[m.eventTicker]) {
        state.events[m.eventTicker] = {
          eventTicker: m.eventTicker, seriesTicker: m.seriesTicker, title: m.eventTitle || m.title,
          subTitle: "", category: m.category, topic: m.topic, mutuallyExclusive: false, closeTime: m.closeTime,
          marketCount: 0, totalVolume24h: 0, totalVolume: 0, totalOpenInterest: 0, topMarketTicker: null, topMarketTitle: null, markets: []
        };
      }
    }
    // rebuild event aggregates
    const byEvent = {};
    for (const m of Object.values(state.markets)) {
      if (!byEvent[m.eventTicker]) {
        byEvent[m.eventTicker] = { eventTicker: m.eventTicker, seriesTicker: m.seriesTicker, title: m.eventTitle || m.title, subTitle: "", category: m.category, topic: m.topic, mutuallyExclusive: false, closeTime: m.closeTime, marketCount: 0, totalVolume24h: 0, totalVolume: 0, totalOpenInterest: 0, topMarketTicker: null, topMarketTitle: null, markets: [] };
      }
      const e = byEvent[m.eventTicker];
      e.marketCount++; e.totalVolume24h += (m.volume24h||0); e.totalVolume += (m.volume||0); e.totalOpenInterest += (m.openInterest||0); e.markets.push(m);
    }
    for (const e of Object.values(byEvent)) {
      e.markets.sort((a,b)=>(b.volume24h||0)-(a.volume24h||0));
      const top = e.markets[0];
      if (top) { e.topMarketTicker = top.ticker; e.topMarketTitle = top.title; e.closeTime = top.closeTime; e.title = e.title || top.eventTitle; }
    }
    state.events = byEvent;

    recordHistory(newMarkets);
    // do not generate fake "swing alerts" from snapshot load alone; but do detect vs previous state
    const newAlerts = detectSwings(newMarkets);
    if (newAlerts.length) runAutoStrategies(newAlerts);
  }

  // ---------- main poll ----------
  let pollTimer = null;

  async function refreshData(manual = false) {
    const statusEl = U.byId("pollStatus");
    if (manual && statusEl) statusEl.innerHTML = `<span class="pill demo">Refreshing…</span>`;
    try {
      const { markets, eventsByTicker } = await fetchTopicData();
      if (markets.length === 0) {
        throw new Error("No target-topic markets returned (API reachable but empty filter result)");
      }
      // merge markets into state
      const newAlerts = detectSwings(markets);
      for (const m of markets) state.markets[m.ticker] = m;
      // rebuild events map from fresh data + existing
      for (const [k, v] of Object.entries(eventsByTicker)) state.events[k] = v;
      // also prune events that no longer have any tracked markets in state
      // (keep simple: leave them; they may be historical)
      recordHistory(markets);
      if (newAlerts.length) {
        runAutoStrategies(newAlerts);
        // browser notification-ish visual cue via title
        try { document.title = `(${newAlerts.length}) Swing Alert · Zencoryx Kalshi Dashboard`; setTimeout(()=>{document.title = "Zencoryx Kalshi Demo Dashboard";}, 4000);} catch(e){}
      }
      state.lastPollAt = U.nowISO();
      state.lastPollOk = true;
      state.lastPollError = null;
      saveState();
      renderAll();
      return { ok: true, count: markets.length };
    } catch (e) {
      console.warn("Live poll failed", e);
      state.lastPollAt = U.nowISO();
      state.lastPollOk = false;
      state.lastPollError = e.message || String(e);
      // fallback to snapshot if we have nothing
      if (Object.keys(state.markets).length === 0) {
        const snap = await loadSnapshotFallback();
        if (snap.ok) {
          state.lastPollError = `Live API unavailable (${e.message || e}). Showing bundled snapshot (${snap.count} markets).`;
          saveState();
          renderAll();
          return { ok: false, fallback: true, error: e.message };
        }
      }
      saveState();
      renderAll();
      return { ok: false, error: e.message };
    }
  }

  function startPolling() {
    stopPolling();
    const ms = Number(state.settings.pollMs || CFG.POLL_MS);
    pollTimer = setInterval(() => refreshData(false), ms);
  }
  function stopPolling() { if (pollTimer) { clearInterval(pollTimer); pollTimer = null; } }

  // ---------- manual trade ----------
  function wireTradeForm() {
    const btn = U.byId("placeTradeBtn");
    if (!btn) return;
    btn.addEventListener("click", () => {
      const ticker = U.byId("tradeMarket")?.value;
      const side = U.byId("tradeSide")?.value || "YES";
      const action = U.byId("tradeAction")?.value || "BUY";
      const qty = Number(U.byId("tradeQty")?.value || 1);
      if (!ticker) { alert("Select a market first."); return; }
      const r = simulateTrade({ ticker, side, action, qty, reason: "Manual paper trade", strategy: "manual" });
      if (!r.ok) { alert("Trade failed: " + r.error); return; }
      updateStrategyStats();
      saveState();
      renderAll();
    });
  }

  // ---------- settings ----------
  function wireSettings() {
    const saveBtn = U.byId("saveSettingsBtn");
    if (saveBtn) {
      saveBtn.addEventListener("click", () => {
        const poll = Number(U.byId("settingPollMs")?.value || CFG.POLL_MS);
        const swing = Number(U.byId("settingSwing")?.value || CFG.ALERT_SWING_DOLLARS);
        const auto = !!U.byId("settingAutoTrade")?.checked;
        const maxc = Number(U.byId("settingMaxContracts")?.value || CFG.DEFAULT_ORDER_CONTRACTS);
        state.settings.pollMs = Math.max(3000, poll);
        state.settings.swingThreshold = Math.max(0.01, swing);
        state.settings.autoPaperTrade = auto;
        state.settings.maxContractsPerTrade = Math.max(1, Math.min(500, maxc));
        saveState();
        startPolling();
        renderAll();
        alert("Settings saved locally (browser localStorage).");
      });
    }
    const resetBtn = U.byId("resetStateBtn");
    if (resetBtn) {
      resetBtn.addEventListener("click", () => {
        if (confirm("Reset local dashboard state (alerts, history, paper portfolio)? This does not affect any real Kalshi account.")) resetState();
      });
    }
    // hydrate settings inputs
    const pollEl = U.byId("settingPollMs"); if (pollEl) pollEl.value = state.settings.pollMs;
    const swingEl = U.byId("settingSwing"); if (swingEl) swingEl.value = state.settings.swingThreshold;
    const autoEl = U.byId("settingAutoTrade"); if (autoEl) autoEl.checked = !!state.settings.autoPaperTrade;
    const maxEl = U.byId("settingMaxContracts"); if (maxEl) maxEl.value = state.settings.maxContractsPerTrade;
  }

  // ---------- filters / controls ----------
  function wireControls() {
    ["filterTopic","filterQuery","filterSort"].forEach(id => {
      const el = U.byId(id);
      if (el) el.addEventListener("input", () => { renderMarketsTable(); renderEventsTable(); populateChartSelect(); renderTradeForm(); drawChart(); });
      if (el) el.addEventListener("change", () => { renderMarketsTable(); renderEventsTable(); populateChartSelect(); renderTradeForm(); drawChart(); });
    });
    const refreshBtn = U.byId("refreshBtn");
    if (refreshBtn) refreshBtn.addEventListener("click", () => refreshData(true));
    const chartMarket = U.byId("chartMarket");
    if (chartMarket) chartMarket.addEventListener("change", drawChart);
    const chartWindow = U.byId("chartWindow");
    if (chartWindow) chartWindow.addEventListener("change", drawChart);
    window.addEventListener("resize", () => { clearTimeout(window.__zcxResize); window.__zcxResize = setTimeout(drawChart, 150); });
  }

  // ---------- boot ----------
  async function boot() {
    wireControls();
    wireTradeForm();
    wireSettings();
    renderAll();

    // Load snapshot first for immediate display, then live refresh
    if (Object.keys(state.markets).length === 0) {
      await loadSnapshotFallback();
      saveState();
      renderAll();
    }
    // Live refresh
    refreshData(false);
    startPolling();
  }

  // expose for inline/debug
  window.ZCX.app = { state, refreshData, resetState, simulateTrade, loadSnapshotFallback, CFG };

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", boot);
  else boot();
})();

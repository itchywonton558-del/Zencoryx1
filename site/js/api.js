(function () {
  const cfg = window.KALSHI_CONFIG;

  function nowIso() { return new Date().toISOString(); }

  function toNum(v) {
    if (v === null || v === undefined || v === "") return null;
    const n = Number(v);
    return Number.isFinite(n) ? n : null;
  }

  function dollarsToNum(v) {
    // Kalshi fixed-point dollar strings like "0.5600"
    return toNum(v);
  }

  function marketDisplayPrice(m) {
    // Prefer last traded price, then yes bid/ask midpoint, then yes bid.
    const last = dollarsToNum(m.last_price_dollars);
    if (last !== null) return last;
    const bid = dollarsToNum(m.yes_bid_dollars);
    const ask = dollarsToNum(m.yes_ask_dollars);
    if (bid !== null && ask !== null) return (bid + ask) / 2;
    if (bid !== null) return bid;
    if (ask !== null) return ask;
    return null;
  }

  function marketDollarVolume24h(m) {
    const vol = dollarsToNum(m.volume_24h_fp);
    const p = marketDisplayPrice(m);
    if (vol === null || p === null) return null;
    return vol * p; // approx notional (contracts * $ price)
  }

  function hasToken(haystackLower, kwLower) {
    // Word-boundary match to avoid false positives like "gas" in "Las Vegas"/"Villegas"
    // and "art" in "chart" etc.
    const escaped = kwLower.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const re = new RegExp(`(^|[^a-z0-9])${escaped}([^a-z0-9]|$)`, 'i');
    return re.test(haystackLower);
  }

  function classifyTopic(text) {
    const t = (text || "").toLowerCase();
    for (const topic of cfg.topics) {
      for (const kw of topic.keywords) {
        if (hasToken(t, kw.toLowerCase())) return topic.id;
      }
      // series hints handled in topicForMarket
    }
    return null;
  }

  function topicForMarket(market, event) {
    // Priority: explicit text match on title/subtitle/event/category/series/ticker.
    const parts = [
      market?.ticker, market?.title, market?.subtitle, market?.yes_sub_title, market?.no_sub_title,
      market?.event_ticker, event?.event_ticker, event?.title, event?.sub_title, event?.category, event?.series_ticker
    ].filter(Boolean).join(" | ");
    const up = parts.toUpperCase();
    const low = parts.toLowerCase();
    // series/ticker hint check (uppercase) - only for hints that look like ticker prefixes
    for (const topic of cfg.topics) {
      for (const hint of (topic.seriesHints || [])) {
        const h = hint.toUpperCase();
        if (/^[A-Z0-9]{2,}$/.test(h)) {
          const re = new RegExp(`(^|[^A-Z0-9])${h.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}([^A-Z0-9]|$)`);
          if (re.test(up)) return topic.id;
        } else {
          if (hasToken(low, hint.toLowerCase())) return topic.id;
        }
      }
    }
    return classifyTopic(parts);
  }

  function normalizeMarket(market, event) {
    const topic = topicForMarket(market, event);
    const price = marketDisplayPrice(market);
    const yesBid = dollarsToNum(market.yes_bid_dollars);
    const yesAsk = dollarsToNum(market.yes_ask_dollars);
    const spread = (yesBid !== null && yesAsk !== null) ? (yesAsk - yesBid) : null;
    const vol24 = dollarsToNum(market.volume_24h_fp);
    const vol = dollarsToNum(market.volume_fp);
    const oi = dollarsToNum(market.open_interest_fp);
    return {
      topic_id: topic,
      ticker: market.ticker,
      event_ticker: market.event_ticker || event?.event_ticker || null,
      series_ticker: event?.series_ticker || null,
      event_title: event?.title || null,
      event_sub_title: event?.sub_title || null,
      category: event?.category || null,
      title: market.title || market.yes_sub_title || market.ticker,
      subtitle: market.subtitle || market.no_sub_title || "",
      status: market.status || null,
      yes_bid_dollars: yesBid,
      yes_ask_dollars: yesAsk,
      spread_dollars: spread,
      last_price_dollars: dollarsToNum(market.last_price_dollars),
      display_price_dollars: price,
      previous_price_dollars: dollarsToNum(market.previous_price_dollars),
      volume_fp: vol,
      volume_24h_fp: vol24,
      open_interest_fp: oi,
      dollar_volume_24h_approx: marketDollarVolume24h(market),
      close_time: market.close_time || null,
      updated_time: market.updated_time || null,
      result: market.result || null,
      rules_primary: market.rules_primary || null,
      rules_secondary: market.rules_secondary || null,
      kalshi_url: market.ticker ? `https://kalshi.com/markets/${encodeURIComponent((event?.series_ticker || market.ticker.split('-')[0] || '').toLowerCase())}` : null,
      raw: market
    };
  }

  function normalizeEvent(event) {
    const markets = (event.markets || []).map(m => normalizeMarket(m, event)).filter(m => m.topic_id);
    return {
      event_ticker: event.event_ticker,
      series_ticker: event.series_ticker,
      title: event.title,
      sub_title: event.sub_title,
      category: event.category,
      mutually_exclusive: event.mutually_exclusive,
      strike_date: event.strike_date || null,
      markets,
      market_count: markets.length,
      top_market: markets.slice().sort((a,b) => (b.dollar_volume_24h_approx||0)-(a.dollar_volume_24h_approx||0))[0] || null,
      total_dollar_volume_24h_approx: markets.reduce((s,m)=>s+(m.dollar_volume_24h_approx||0),0),
      kalshi_url: event.series_ticker ? `https://kalshi.com/markets/${encodeURIComponent(event.series_ticker.toLowerCase())}` : null
    };
  }

  async function fetchJson(url, timeoutMs = 12000) {
    const ctrl = new AbortController();
    const t = setTimeout(() => ctrl.abort(), timeoutMs);
    try {
      const res = await fetch(url, {
        method: "GET",
        headers: { "Accept": "application/json" },
        signal: ctrl.signal,
        cache: "no-store"
      });
      const text = await res.text();
      let data = null;
      try { data = text ? JSON.parse(text) : null; } catch (e) { data = { _nonJson: true, _text: text.slice(0, 500) }; }
      return { ok: res.ok, status: res.status, data, url };
    } finally {
      clearTimeout(t);
    }
  }

  async function getMarkets(baseUrl, params = {}) {
    const u = new URL(baseUrl.replace(/\/$/, "") + "/markets");
    for (const [k,v] of Object.entries(params)) {
      if (v !== undefined && v !== null && v !== "") u.searchParams.set(k, String(v));
    }
    return fetchJson(u.toString());
  }

  async function getEvents(baseUrl, params = {}) {
    const u = new URL(baseUrl.replace(/\/$/, "") + "/events");
    for (const [k,v] of Object.entries(params)) {
      if (v !== undefined && v !== null && v !== "") u.searchParams.set(k, String(v));
    }
    return fetchJson(u.toString());
  }

  async function getOrderbook(baseUrl, ticker, depth = 10) {
    const u = new URL(baseUrl.replace(/\/$/, "") + "/markets/" + encodeURIComponent(ticker) + "/orderbook");
    if (depth) u.searchParams.set("depth", String(depth));
    return fetchJson(u.toString());
  }

  function flattenEventsToMarkets(events) {
    const out = [];
    for (const ev of events) {
      for (const m of (ev.markets || [])) out.push(m);
    }
    return out;
  }

  window.KalshiAPI = {
    nowIso, toNum, dollarsToNum, marketDisplayPrice, marketDollarVolume24h,
    classifyTopic, topicForMarket, normalizeMarket, normalizeEvent,
    fetchJson, getMarkets, getEvents, getOrderbook, flattenEventsToMarkets
  };
})();

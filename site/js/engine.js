(function () {
  const cfg = window.KALSHI_CONFIG;
  const API = window.KalshiAPI;

  const STORAGE_KEY = "kalshi_demo_dashboard_v1";

  function loadState() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) return null;
      return JSON.parse(raw);
    } catch (e) { return null; }
  }
  function saveState(state) {
    try { localStorage.setItem(STORAGE_KEY, JSON.stringify(state)); } catch (e) { /* ignore */ }
  }

  function uid(prefix="id") {
    return prefix + "_" + Math.random().toString(36).slice(2, 10) + "_" + Date.now().toString(36);
  }

  function fmtUsd(x, digits=2) {
    if (x === null || x === undefined || !Number.isFinite(x)) return "—";
    return "$" + x.toFixed(digits);
  }
  function fmtPrice(x) {
    if (x === null || x === undefined || !Number.isFinite(x)) return "—";
    return "$" + x.toFixed(2);
  }
  function fmtPct(x, digits=1) {
    if (x === null || x === undefined || !Number.isFinite(x)) return "—";
    return (x * 100).toFixed(digits) + "%";
  }
  function fmtInt(x) {
    if (x === null || x === undefined || !Number.isFinite(x)) return "—";
    return Math.round(x).toLocaleString("en-US");
  }
  function fmtTime(iso) {
    if (!iso) return "—";
    try {
      const d = new Date(iso);
      return d.toLocaleTimeString([], {hour:'2-digit', minute:'2-digit', second:'2-digit'});
    } catch(e) { return iso; }
  }
  function fmtDateTime(iso) {
    if (!iso) return "—";
    try { return new Date(iso).toLocaleString(); } catch(e) { return iso; }
  }
  function topicLabel(id) {
    const t = cfg.topics.find(x=>x.id===id); return t ? t.label : (id || "Other");
  }
  function topicColor(id) {
    const t = cfg.topics.find(x=>x.id===id); return t ? t.color : "#6b7280";
  }
  function escapeHtml(s) {
    return String(s ?? "").replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  }

  // --- Model scoring (transparent heuristic demo) ---
  // Not financial advice. Heuristic only.
  function scoreMarket(m, prevPrice) {
    const price = m.display_price_dollars;
    const prev = prevPrice ?? m.previous_price_dollars;
    const delta = (price !== null && prev !== null) ? (price - prev) : 0;
    const absDelta = Math.abs(delta);
    const spread = m.spread_dollars ?? 0.05;
    const vol = m.volume_24h_fp ?? 0;
    const oi = m.open_interest_fp ?? 0;

    // Components (0..1-ish)
    const swingScore = Math.min(1, absDelta / 0.20);          // big swings matter
    const liquidityScore = Math.min(1, Math.log10(vol + 1) / 5); // log volume
    const spreadScore = Math.max(0, 1 - (spread / 0.10));       // tighter spread better
    const oiScore = Math.min(1, Math.log10(oi + 1) / 5.5);
    // Prefer prices not extremely pinned (more room)
    const room = price !== null ? (1 - Math.abs(price - 0.5) * 1.6) : 0.2;
    const roomScore = Math.max(0, Math.min(1, room));

    // Direction: follow swing (momentum) with small contrarian penalty at extremes
    const direction = delta >= 0 ? "YES" : "NO";
    const total = (0.35*swingScore) + (0.25*liquidityScore) + (0.15*spreadScore) + (0.10*oiScore) + (0.15*roomScore);
    const roiPctEstimate = Math.round((total * 18 + swingScore * 12) * 10) / 10; // demo label only
    const isHighRoi = (absDelta >= cfg.swingThresholdDollars && total >= 0.38) || (total >= 0.62);
    const reason = [
      absDelta >= cfg.swingThresholdDollars ? `swing ${delta>=0?'+':''}${delta.toFixed(2)}` : null,
      `liq ${fmtInt(vol)}`,
      `spread ${spread.toFixed(2)}`,
      `momentum ${direction}`
    ].filter(Boolean).join(" · ");

    return { score: total, roiPctEstimate, isHighRoi, direction, reason, absDelta, delta };
  }

  function defaultPortfolio() {
    return {
      startingCash: 1000.00,     // demo dollars
      cash: 1000.00,
      realizedPnl: 0,
      positions: {},            // ticker -> {ticker,title,topic_id,side,qty,avgPrice}
      trades: [],              // trade records
      equityHistory: [],       // {t, equity}
      strategyStats: {}
    };
  }

  function ensureStrategyStats(portfolio, strategyId) {
    if (!portfolio.strategyStats[strategyId]) {
      portfolio.strategyStats[strategyId] = { strategyId, trades: 0, wins: 0, losses: 0, realizedPnl: 0, openPositions: 0 };
    }
    return portfolio.strategyStats[strategyId];
  }

  function markToMarket(portfolio, marketsByTicker) {
    let unrealized = 0;
    let positionsValue = 0;
    for (const pos of Object.values(portfolio.positions)) {
      const m = marketsByTicker[pos.ticker];
      const mark = m ? (m.display_price_dollars ?? pos.avgPrice) : pos.avgPrice;
      const currentValue = pos.qty * mark;
      const cost = pos.qty * pos.avgPrice;
      positionsValue += currentValue;
      unrealized += (currentValue - cost);
    }
    const equity = portfolio.cash + positionsValue;
    return { equity, unrealized, positionsValue, cash: portfolio.cash, realizedPnl: portfolio.realizedPnl };
  }

  function placeSimTrade(portfolio, {ticker, title, topic_id, side, qty, price, reason, strategyId, mode}) {
    // side: YES or NO. price in dollars 0-1. qty integer contracts.
    if (!ticker || !Number.isFinite(price) || !Number.isFinite(qty) || qty <= 0) return null;
    const cost = +(qty * price).toFixed(2);
    if (cost > portfolio.cash) return null; // insufficient simulated cash
    portfolio.cash = +(portfolio.cash - cost).toFixed(2);
    const key = ticker + "::" + side;
    const existing = portfolio.positions[key];
    if (existing) {
      const newQty = existing.qty + qty;
      const newAvg = ((existing.avgPrice * existing.qty) + (price * qty)) / newQty;
      existing.qty = newQty;
      existing.avgPrice = +newAvg.toFixed(4);
      existing.lastReason = reason;
    } else {
      portfolio.positions[key] = { key, ticker, title, topic_id, side, qty, avgPrice: +price.toFixed(4), openedAt: new Date().toISOString(), lastReason: reason, strategyId, mode: mode || "simulated" };
    }
    const trade = {
      id: uid("trade"),
      time: new Date().toISOString(),
      ticker, title, topic_id,
      side, action: "BUY",
      qty, price: +price.toFixed(4),
      cost,
      reason,
      strategyId: strategyId || "manual",
      mode: mode || "simulated",
      status: "filled_simulated"
    };
    portfolio.trades.unshift(trade);
    portfolio.trades = portfolio.trades.slice(0, 300);
    const ss = ensureStrategyStats(portfolio, trade.strategyId);
    ss.trades += 1;
    ss.openPositions = Object.keys(portfolio.positions).length;
    return trade;
  }

  function closeSimPosition(portfolio, key, price, reason, mode) {
    const pos = portfolio.positions[key];
    if (!pos) return null;
    const proceeds = +(pos.qty * price).toFixed(2);
    const cost = +(pos.qty * pos.avgPrice).toFixed(2);
    const pnl = +(proceeds - cost).toFixed(2);
    portfolio.cash = +(portfolio.cash + proceeds).toFixed(2);
    portfolio.realizedPnl = +(portfolio.realizedPnl + pnl).toFixed(2);
    delete portfolio.positions[key];
    const trade = {
      id: uid("trade"),
      time: new Date().toISOString(),
      ticker: pos.ticker, title: pos.title, topic_id: pos.topic_id,
      side: pos.side, action: "SELL",
      qty: pos.qty, price: +price.toFixed(4),
      proceeds, pnl,
      reason: reason || "Close position",
      strategyId: pos.strategyId || "manual",
      mode: mode || pos.mode || "simulated",
      status: "filled_simulated"
    };
    portfolio.trades.unshift(trade);
    portfolio.trades = portfolio.trades.slice(0, 300);
    const ss = ensureStrategyStats(portfolio, trade.strategyId);
    ss.trades += 1;
    if (pnl >= 0) ss.wins += 1; else ss.losses += 1;
    ss.realizedPnl = +(ss.realizedPnl + pnl).toFixed(2);
    ss.openPositions = Object.keys(portfolio.positions).length;
    return trade;
  }

  function settleSimPositions(portfolio, marketsByTicker) {
    // If market resolved, settle at $1 for winning side else $0.
    const closed = [];
    for (const pos of Object.values({ ...portfolio.positions })) {
      const m = marketsByTicker[pos.ticker];
      if (!m) continue;
      const resolved = (m.status === "settled" || m.status === "finalized") && (m.result === "yes" || m.result === "no");
      if (!resolved) continue;
      const win = (pos.side === "YES" && m.result === "yes") || (pos.side === "NO" && m.result === "no");
      const settlePrice = win ? 1.00 : 0.00;
      const t = closeSimPosition(portfolio, pos.key, settlePrice, `Auto-settle on resolved market (result=${m.result})`, "simulated_settlement");
      if (t) closed.push(t);
    }
    return closed;
  }

  // --- Strategies (demo) ---
  const STRATEGIES = [
    {
      id: "swing_momentum",
      name: "Swing Momentum",
      description: "Buys the side of a >= $0.10 swing when liquidity/spread are acceptable. Demo heuristic.",
      enabledByDefault: true,
      evaluate(market, model) {
        if (!model.isHighRoi) return null;
        if (model.absDelta < cfg.swingThresholdDollars) return null;
        if ((market.spread_dollars ?? 1) > 0.08) return null;
        if ((market.volume_24h_fp ?? 0) < 1000) return null;
        return { side: model.direction, qty: 10, reason: `Momentum: ${model.reason}` };
      }
    },
    {
      id: "mean_reversion",
      name: "Mean Reversion (Cautious)",
      description: "Fades extreme moves when price is near edges and swing is large. Demo heuristic.",
      enabledByDefault: false,
      evaluate(market, model) {
        const p = market.display_price_dollars;
        if (p === null) return null;
        if (model.absDelta < 0.12) return null;
        if (p > 0.85 && model.delta > 0) return { side: "NO", qty: 5, reason: `Fade overbought swing: ${model.reason}` };
        if (p < 0.15 && model.delta < 0) return { side: "YES", qty: 5, reason: `Fade oversold swing: ${model.reason}` };
        return null;
      }
    },
    {
      id: "liquidity_value",
      name: "Liquidity Value",
      description: "Takes small positions on high-volume markets with tight spreads when model score is strong. Demo heuristic.",
      enabledByDefault: true,
      evaluate(market, model) {
        if (model.score < 0.60) return null;
        if ((market.spread_dollars ?? 1) > 0.03) return null;
        if ((market.volume_24h_fp ?? 0) < 10000) return null;
        return { side: model.direction, qty: 5, reason: `Liquidity/value: ${model.reason}` };
      }
    }
  ];

  // --- Main engine state ---
  function defaultEngineState() {
    return {
      mode: "simulated", // 'live' | 'simulated'
      liveStatus: "not_connected",
      lastLiveError: null,
      lastUpdate: null,
      baseUrl: cfg.demoBaseUrl,
      markets: [],
      alerts: [],          // all alerts
      roiAlerts: [],       // high-ROI alerts
      priceHistory: {},    // ticker -> [{t,p}]
      selectedTicker: null,
      selectedTopic: "all",
      portfolio: defaultPortfolio(),
      strategyEnabled: Object.fromEntries(STRATEGIES.map(s => [s.id, s.enabledByDefault])),
      autoTrade: true,
      seenPrices: {}       // ticker -> last price
    };
  }

  function createEngine() {
    const persisted = loadState();
    const state = Object.assign(defaultEngineState(), persisted || {});
    // Always refresh strategies list presence
    for (const s of STRATEGIES) {
      if (state.strategyEnabled[s.id] === undefined) state.strategyEnabled[s.id] = s.enabledByDefault;
    }
    if (!state.portfolio || !state.portfolio.positions) state.portfolio = defaultPortfolio();

    function persist() { saveState(state); }

    function setMarkets(markets, mode, liveStatus, liveError) {
      state.markets = markets;
      state.mode = mode;
      state.liveStatus = liveStatus || state.liveStatus;
      state.lastLiveError = liveError || null;
      state.lastUpdate = new Date().toISOString();
      if (!state.selectedTicker && markets.length) {
        state.selectedTicker = markets.slice().sort((a,b)=>(b.dollar_volume_24h_approx||0)-(a.dollar_volume_24h_approx||0))[0].ticker;
      }
      processUpdates();
      persist();
    }

    function processUpdates() {
      const marketsByTicker = {};
      for (const m of state.markets) marketsByTicker[m.ticker] = m;
      const newAlerts = [];
      const newRoi = [];

      for (const m of state.markets) {
        const prev = state.seenPrices[m.ticker];
        const price = m.display_price_dollars;
        if (price === null) continue;

        // record history
        if (!state.priceHistory[m.ticker]) state.priceHistory[m.ticker] = [];
        const hist = state.priceHistory[m.ticker];
        const lastHist = hist[hist.length - 1];
        if (!lastHist || (Date.now() - lastHist.t) > 2000 || lastHist.p !== price) {
          hist.push({ t: Date.now(), p: price });
          if (hist.length > cfg.maxTicksPerMarket) hist.splice(0, hist.length - cfg.maxTicksPerMarket);
        }

        if (prev === undefined) {
          state.seenPrices[m.ticker] = price;
          continue;
        }
        const delta = +(price - prev).toFixed(4);
        const absDelta = Math.abs(delta);
        if (absDelta >= cfg.swingThresholdDollars) {
          const model = scoreMarket(m, prev);
          const alert = {
            id: uid("alert"),
            time: new Date().toISOString(),
            ticker: m.ticker,
            event_ticker: m.event_ticker,
            title: m.title,
            event_title: m.event_title,
            topic_id: m.topic_id,
            prev_price: prev,
            new_price: price,
            delta,
            absDelta,
            direction: delta >= 0 ? "up" : "down",
            volume_24h_fp: m.volume_24h_fp,
            dollar_volume_24h_approx: m.dollar_volume_24h_approx,
            kalshi_url: m.kalshi_url,
            market_url: `https://kalshi.com/markets/${encodeURIComponent((m.series_ticker || '').toLowerCase())}/${encodeURIComponent((m.event_ticker || '').toLowerCase())}`,
            evidence_links: buildEvidenceLinks(m),
            model
          };
          newAlerts.push(alert);
          if (model.isHighRoi) newRoi.push(alert);

          // Auto simulated trade on ROI alerts
          if (state.autoTrade) {
            for (const strat of STRATEGIES) {
              if (!state.strategyEnabled[strat.id]) continue;
              const decision = strat.evaluate(m, model);
              if (!decision) continue;
              // Avoid duplicate rapid-fire entries on same ticker+strategy+side
              const recent = state.portfolio.trades.find(t => t.ticker === m.ticker && t.strategyId === strat.id && t.side === decision.side && (Date.now() - new Date(t.time).getTime()) < 5*60*1000 && t.action === "BUY");
              if (recent) continue;
              placeSimTrade(state.portfolio, {
                ticker: m.ticker,
                title: m.title,
                topic_id: m.topic_id,
                side: decision.side,
                qty: decision.qty,
                price: (decision.side === "YES" ? (m.yes_ask_dollars ?? price) : +(1 - (m.yes_bid_dollars ?? price)).toFixed(2)),
                reason: `[${strat.name}] ${decision.reason}`,
                strategyId: strat.id,
                mode: state.mode
              });
            }
          }
        }
        state.seenPrices[m.ticker] = price;
      }

      // Prepend alerts
      if (newAlerts.length) {
        state.alerts = [...newAlerts, ...state.alerts].slice(0, cfg.maxAlerts);
        state.roiAlerts = [...newRoi, ...state.roiAlerts].slice(0, cfg.maxAlerts);
      }

      // Settle resolved markets in simulation
      settleSimPositions(state.portfolio, marketsByTicker);

      // Equity history
      const mtm = markToMarket(state.portfolio, marketsByTicker);
      state.portfolio.equityHistory.push({ t: Date.now(), equity: +mtm.equity.toFixed(2) });
      if (state.portfolio.equityHistory.length > 500) state.portfolio.equityHistory.splice(0, state.portfolio.equityHistory.length - 500);
    }

    function buildEvidenceLinks(m) {
      // Honest: search links are "suggested evidence/search", not verified causes.
      const q = encodeURIComponent(`${m.event_title || m.title} ${topicLabel(m.topic_id)} news`);
      return [
        { label: "Kalshi market (official site)", url: m.kalshi_url || "https://kalshi.com/markets", type: "official_market_page" },
        { label: "Google News search (suggested evidence)", url: `https://news.google.com/search?q=${q}`, type: "news_search" },
        { label: "Reuters search (suggested evidence)", url: `https://www.reuters.com/site-search/?query=${q}`, type: "news_search" }
      ];
    }

    function getFilteredMarkets(topicId) {
      let list = state.markets.slice();
      if (topicId && topicId !== "all") list = list.filter(m => m.topic_id === topicId);
      const topicOrder = { gas_prices:0, elections:1, culture:2, crypto:3, golf:4, other:9 };
      // Group by topic, then by 24h dollar volume approx desc within topic (highest dollar amount first)
      list.sort((a,b) => {
        const ta = topicOrder[a.topic_id] ?? 9;
        const tb = topicOrder[b.topic_id] ?? 9;
        if ((topicId === "all" || !topicId) && ta !== tb) return ta - tb;
        return (b.dollar_volume_24h_approx||0) - (a.dollar_volume_24h_approx||0);
      });
      return list;
    }

    function getTopicsSummary() {
      const by = {};
      for (const t of cfg.topics) by[t.id] = { topic_id: t.id, label: t.label, markets: 0, dollar_volume_24h_approx: 0, avg_abs_move: 0, movers: 0 };
      for (const m of state.markets) {
        if (!by[m.topic_id]) continue;
        by[m.topic_id].markets += 1;
        by[m.topic_id].dollar_volume_24h_approx += (m.dollar_volume_24h_approx || 0);
        const delta = Math.abs((m.display_price_dollars ?? 0) - (m.previous_price_dollars ?? m.display_price_dollars ?? 0));
        if (delta > 0) { by[m.topic_id].avg_abs_move += delta; by[m.topic_id].movers += 1; }
      }
      for (const v of Object.values(by)) {
        v.avg_abs_move = v.movers ? (v.avg_abs_move / v.movers) : 0;
      }
      return Object.values(by);
    }

    function resetDemo() {
      localStorage.removeItem(STORAGE_KEY);
      const fresh = defaultEngineState();
      for (const k of Object.keys(state)) delete state[k];
      Object.assign(state, fresh);
      persist();
      return state;
    }

    return {
      state, STRATEGIES, persist, setMarkets, processUpdates, getFilteredMarkets,
      getTopicsSummary, scoreMarket, markToMarket, placeSimTrade, closeSimPosition,
      resetDemo, fmtUsd, fmtPrice, fmtPct, fmtInt, fmtTime, fmtDateTime, topicLabel, topicColor, escapeHtml, buildEvidenceLinks
    };
  }

  window.KalshiEngine = { createEngine };
})();

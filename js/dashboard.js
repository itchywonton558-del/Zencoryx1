/* Dashboard orchestration (verified field names — see js/kalshi.js header).
 * Discovery: GET /events → nested markets → topic classification → price loop
 * (REST polling primary; WS trade/ticker when handshake succeeds) →
 * charts + dual alert chats + liquidity ladder + resolutions + sim engine.
 */
(function () {
  "use strict";
  const CFG = window.KALSHI_CONFIG;
  const $ = (s) => document.querySelector(s);
  const $$ = (s) => [...document.querySelectorAll(s)];

  const state = {
    client: new KalshiClient(),
    engine: null,
    sim: null,
    chart: null,
    eqChart: null,
    tracked: new Map(),   // ticker -> market meta (incl. seriesTicker, eventTitle)
    eventTitles: new Map(), // event_ticker -> {title, category, settlementSources}
    selected: null,
    topic: "all",
    priceHist: new Map(), // ticker -> [{t,p}]
    books: new Map(),     // ticker -> normalized {bidsYes:[{p,q}], asksYes:[{p,q}]}
    resolutions: JSON.parse(localStorage.getItem("kx_resolutions") || "{}"),
    restOk: false,
    wsMode: "pending",    // pending | live | fallback
    lastTick: 0
  };

  /* ---------------- helpers ---------------- */
  function topicOf(hay) {
    const h = hay.toLowerCase();
    for (const [key, t] of Object.entries(CFG.topics)) {
      if (t.keywords.some(k => h.includes(k))) return key;
    }
    return null;
  }

  function pushMsg(feedSel, cls, html) {
    const feed = $(feedSel);
    if (!feed) return;
    const div = document.createElement("div");
    div.className = "msg " + cls;
    div.innerHTML = html;
    feed.prepend(div);
    while (feed.children.length > 250) feed.removeChild(feed.lastChild);
  }

  function alertHtml(a, showRoi) {
    const sign = a.delta >= 0 ? "+" : "";
    const topicChip = `<span class="chip ${a.topic}">${(CFG.topics[a.topic] || { label: a.topic }).label}</span>`;
    const links = a.links.map(l => `<a href="${l.url}" target="_blank" rel="noopener">${l.label}</a>`).join(" · ");
    const roi = showRoi ? ` <span class="pill">ROI ${a.score.toFixed(2)}</span>` : "";
    return `<div class="t">${fmtTs(a.ts)} ${topicChip}${roi}</div>
      <b>${a.ticker}</b> — ${esc(a.title || "")}
      <span class="delta ${a.dir === "up" ? "up" : "down"}">${sign}$${a.delta.toFixed(2)}</span>
      → <b>$${a.price.toFixed(2)}</b><br>${links}`;
  }

  function fmtTs(ts) { return new Date(ts).toLocaleTimeString(); }
  function esc(s) { return String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c])); }
  function fmtUsd(n) { return n == null ? "—" : "$" + n.toFixed(2); }

  /* ---------------- data discovery (events-based) ---------------- */
  async function refreshMarkets() {
    try {
      const all = [];
      let cursor = "";
      for (let page = 0; page < 6; page++) {
        const params = { limit: 200, status: "open", order: "volume_24h_desc" };
        if (cursor) params.cursor = cursor;
        const data = await state.client.getEvents(params);
        const evs = data.events || [];
        all.push(...evs);
        cursor = data.cursor || "";
        if (!cursor || evs.length === 0) break;
      }

      state.restOk = true;
      setConn();

      const seen = new Set();
      let kept = 0;
      for (const ev of all) {
        const evTitle = ev.title || ev.event_ticker;
        state.eventTitles.set(ev.event_ticker, {
          title: evTitle,
          category: ev.category || null,
          seriesTicker: ev.series_ticker || null,
          settlementSources: ev.settlement_sources || []
        });
        for (const m of (ev.markets || [])) {
          if (!m.ticker) continue;
          const hay = `${evTitle} ${m.title || ""} ${m.ticker} ${ev.event_ticker || ""} ${ev.category || ""}`;
          const topic = topicOf(hay);
          if (!topic) continue;
          if (state.topic !== "all" && topic !== state.topic) continue;
          seen.add(m.ticker);

          const meta = {
            ticker: m.ticker,
            title: m.title || m.ticker,
            eventTitle: evTitle,
            eventSlug: ev.event_ticker || "",
            seriesTicker: ev.series_ticker || null,
            topic,
            // verified fixed-point string fields
            lastPrice: KalshiClient.dollars(m.last_price_dollars),
            yesBid: KalshiClient.dollars(m.yes_bid_dollars),
            yesAsk: KalshiClient.dollars(m.yes_ask_dollars),
            volume: KalshiClient.fp(m.volume_24h_fp),
            openInterest: KalshiClient.fp(m.open_interest_fp),
            status: m.status,
            closeTs: m.close_time || null
          };
          const isNew = !state.tracked.has(m.ticker);
          state.tracked.set(m.ticker, meta);
          state.engine.setMeta(m.ticker, meta);
          kept++;

          if (typeof meta.lastPrice === "number" && meta.lastPrice > 0) {
            pushPrice(m.ticker, meta.lastPrice, Date.now());
            state.engine.observe(m.ticker, meta.lastPrice, Date.now());
          }
          if (isNew && state.wsMode === "live") state.client.subscribeMarket(m.ticker);
        }
      }

      for (const t of [...state.tracked.keys()]) {
        if (!seen.has(t)) {
          state.tracked.delete(t);
          if (state.wsMode === "live") state.client.unsubscribeMarket(t);
        }
      }

      renderMarketTable();
      renderTopicCounts();
      if (!state.selected && state.tracked.size) selectTicker([...state.tracked.keys()][0]);
      $("#stat-tracked").textContent = kept;
    } catch (e) {
      state.restOk = false;
      setConn();
      console.error(e);
      pushMsg("#feed-all", "dir-sys", `<div class="t">${fmtTs(Date.now())}</div><b>REST error:</b> ${esc(e.message)}`);
    }
  }

  /* Orderbook → normalize to YES-side ladder.
   * Official: orderbook_fp.yes_dollars / no_dollars are [price, count] bids,
   * ascending (last = best). YES ask levels are the reciprocal of NO bids:
   * ask_price = 1 − no_bid_price (official reciprocal rule). */
  async function refreshOrderBook(ticker) {
    try {
      const data = await state.client.getOrderBook(ticker, 10);
      const ob = data.orderbook_fp || data.orderbook || {};
      const yesBids = (ob.yes_dollars || []).map(([p, q]) => ({ p: Number(p), q: Number(q) }));
      const noBids = (ob.no_dollars || []).map(([p, q]) => ({ p: Number(p), q: Number(q) }));
      // Implied YES asks from NO bids: ask at 1-p with same size (ascending → reverse for display)
      const yesAsks = noBids.map(l => ({ p: 1 - l.p, q: l.q })).sort((a, b) => b.p - a.p);
      const book = { bids: yesBids.sort((a, b) => b.p - a.p), asks: yesAsks };
      state.books.set(ticker, book);
      if (ticker === state.selected) renderDepth(book);

      const top = n => [...yesBids].sort((a, b) => b.p - a.p).slice(0, n).reduce((s, l) => s + l.q, 0)
                  + [...noBids].sort((a, b) => b.p - a.p).slice(0, n).reduce((s, l) => s + l.q, 0);
      state.engine.setLiquidity(ticker, top(5));
    } catch (e) { console.warn("orderbook", e); }
  }

  /* Seed chart from official candlesticks (period 1 or 60 min) */
  async function seedCandles(ticker, meta) {
    if (!meta.seriesTicker) return;
    const now = Math.floor(Date.now() / 1000);
    const start = now - 6 * 3600;
    try {
      const data = await state.client.getCandlesticks(meta.seriesTicker, ticker, {
        start_ts: start, end_ts: now, period_interval: 60
      });
      const pts = (data.candlesticks || [])
        .map(c => ({ t: (c.end_period_ts || 0) * 1000, p: KalshiClient.dollars(c.price && c.price.close_dollars) }))
        .filter(x => x.t > 0 && x.p != null);
      if (!pts.length) return;
      const hist = state.priceHist.get(ticker) || [];
      // merge candles (older) with live points (newer)
      const merged = [...pts, ...hist.filter(h => h.t > (pts[pts.length-1]?.t || 0))];
      state.priceHist.set(ticker, merged);
      if (state.selected === ticker) redrawChart();
    } catch (e) { console.warn("candlesticks", e); }
  }

  /* Resolutions: closed markets with official result field */
  async function pollResolutions() {
    try {
      const data = await state.client.getEvents({ limit: 200, status: "closed", order: "close_time_desc" });
      for (const ev of data.events || []) {
        const evInfo = state.eventTitles.get(ev.event_ticker) || {};
        const srcs = ev.settlement_sources || [];
        for (const m of (ev.markets || [])) {
          if (!m.ticker) continue;
          const hay = `${ev.title || ""} ${m.title || ""} ${m.ticker}`;
          const topic = topicOf(hay);
          if (!topic) continue;
          if (state.topic !== "all" && topic !== state.topic) continue;
          const res = m.result; // official field: "yes" | "no" | unset
          if (!res) continue; // never infer — skip until API sets it
          if (state.resolutions[m.ticker]) continue;
          state.resolutions[m.ticker] = {
            ticker: m.ticker,
            title: m.title || m.ticker,
            eventTitle: ev.title || ev.event_ticker,
            topic,
            result: res,
            closeTime: m.close_time || null,
            settlementValue: KalshiClient.dollars(m.settlement_value_dollars),
            sources: srcs.map(s => ({ name: s.name, url: s.url }))
          };
          pushMsg("#feed-all", "dir-res",
            `<div class="t">${fmtTs(Date.now())} <span class="chip ${topic}">${CFG.topics[topic].label}</span></div>
             <b>RESOLVED ${m.ticker}</b> → <b class="${res === "yes" ? "up" : "down"}">${String(res).toUpperCase()}</b><br>
             <span class="muted">${esc(m.title || "")}</span>
             ${srcs.length ? "<br>" + srcs.map(s => `<a href="${esc(s.url)}" target="_blank" rel="noopener">Source: ${esc(s.name)}</a>`).join(" · ") : ""}`);
          if (state.sim.positions.has(m.ticker)) {
            state.sim.close(m.ticker, res === "yes" ? 1 : 0, Date.now(), "Resolved " + String(res).toUpperCase());
          }
        }
      }
      localStorage.setItem("kx_resolutions", JSON.stringify(state.resolutions));
      renderResolutions();
    } catch (e) { console.warn("resolution poll failed", e); }
  }

  function pushPrice(ticker, price, ts) {
    if (typeof price !== "number" || !Number.isFinite(price)) return;
    let arr = state.priceHist.get(ticker);
    if (!arr) { arr = []; state.priceHist.set(ticker, arr); }
    const last = arr[arr.length - 1];
    if (last && last.t === ts && last.p === price) return;
    arr.push({ t: ts, p: price });
    const cutoff = ts - 86400_000;
    while (arr.length && arr[0].t < cutoff) arr.shift();
    if (ticker === state.selected) redrawChart();
    state.sim.onPrice(ticker, price, ts);
  }

  function redrawChart() {
    const t = state.selected;
    if (!t) return;
    const pts = state.priceHist.get(t) || [];
    const meta = state.tracked.get(t) || {};
    state.chart.setSeries([{ label: t, color: "#00dd94", points: pts }]);
    const last = pts[pts.length - 1];
    $("#chart-last").textContent = last ? "$" + last.p.toFixed(2) : "—";
    $("#chart-title").textContent = `${t} — ${meta.title || ""}`;
  }

  /* ---------------- rendering ---------------- */
  function renderTopicCounts() {
    const counts = { all: 0 };
    for (const k of Object.keys(CFG.topics)) counts[k] = 0;
    for (const m of state.tracked.values()) { counts.all++; counts[m.topic] = (counts[m.topic] || 0) + 1; }
    $$("#topic-bar button").forEach(b => {
      const k = b.dataset.topic;
      b.textContent = (k === "all" ? "All" : CFG.topics[k].label) + ` (${counts[k] || 0})`;
    });
  }

  function renderMarketTable() {
    const rows = [...state.tracked.values()]
      .filter(m => state.topic === "all" || m.topic === state.topic)
      .sort((a, b) => (b.volume || 0) - (a.volume || 0))
      .slice(0, 60);
    $("#market-rows").innerHTML = rows.map(m => {
      const p = state.engine.lastPrice.get(m.ticker);
      const px = p ? p.p : m.lastPrice;
      const score = state.engine.roiScore.get(m.ticker) || 0;
      return `<tr data-ticker="${esc(m.ticker)}" style="cursor:pointer">
        <td><span class="chip ${m.topic}">${CFG.topics[m.topic].label}</span></td>
        <td><b>${esc(m.ticker)}</b><br><span class="muted">${esc((m.title || "").slice(0, 70))}</span></td>
        <td class="num">${px != null ? "$" + px.toFixed(2) : "—"}</td>
        <td class="num">${m.volume != null ? m.volume.toLocaleString() : "—"}</td>
        <td class="num">${score.toFixed(2)}</td>
        <td>${score >= 1 ? '<span class="pill ok">high ROI</span>' : '<span class="pill">watch</span>'}</td>
      </tr>`;
    }).join("") || `<tr><td colspan="6" class="muted">No open markets matched the selected topics in the current demo events page. Topics are classified live from official event/market titles — nothing is hardcoded.</td></tr>`;
    $$("#market-rows tr[data-ticker]").forEach(tr =>
      tr.addEventListener("click", () => selectTicker(tr.dataset.ticker)));
  }

  function selectTicker(t) {
    state.selected = t;
    redrawChart();
    refreshOrderBook(t);
    const m = state.tracked.get(t);
    $("#sel-event").textContent = m ? (m.eventTitle || "—") : "—";
    $("#sel-title").textContent = m ? m.title : "—";
    const link = $("#sel-link");
    if (m && m.eventSlug) {
      link.href = CFG.kalshiProdEventBase + m.eventSlug;
      link.style.display = "";
    } else link.style.display = "none";
    if (m) seedCandles(t, m);
  }

  function renderDepth(book) {
    const bids = (book.bids || []).slice(0, 6);
    const asks = (book.asks || []).slice(0, 6);
    const maxQ = Math.max(1, ...bids.map(b => b.q), ...asks.map(a => a.q));
    const row = (l, cls) => `
      <div class="row">
        <span class="${cls === "bid" ? "up" : "down"}">$${l.p.toFixed(2)}</span>
        <div class="bar ${cls}" style="width:${Math.max(4, (l.q / maxQ) * 100)}%"></div>
        <span class="muted">${l.q}</span>
      </div>`;
    $("#depth").innerHTML =
      `<div class="muted" style="margin-bottom:4px">Asks (implied from NO bids — official reciprocal)</div>` +
      asks.map(a => row(a, "ask")).join("") +
      `<div class="muted" style="margin:8px 0 4px">Bids (YES)</div>` +
      bids.map(b => row(b, "bid")).join("");
    const total = [...bids, ...asks].reduce((s, l) => s + (l.q || 0), 0);
    $("#depth-total").textContent = `${total.toLocaleString()} contracts in view · source: GET /markets/{t}/orderbook`;
  }

  function renderResolutions() {
    const list = Object.values(state.resolutions)
      .filter(r => state.topic === "all" || r.topic === state.topic)
      .sort((a, b) => String(b.closeTime || "").localeCompare(String(a.closeTime || "")))
      .slice(0, 30);
    $("#res-rows").innerHTML = list.map(r => `
      <tr>
        <td><span class="chip ${r.topic}">${CFG.topics[r.topic].label}</span></td>
        <td><b>${esc(r.ticker)}</b><br><span class="muted">${esc((r.title || "").slice(0, 60))}</span></td>
        <td><b class="${r.result === "yes" ? "up" : "down"}">${esc(String(r.result).toUpperCase())}</b></td>
        <td class="muted">${r.closeTime ? new Date(r.closeTime).toLocaleString() : "—"}</td>
        <td>${(r.sources || []).map(s => `<a href="${esc(s.url)}" target="_blank" rel="noopener">${esc(s.name)}</a>`).join(" · ") || '<span class="muted">—</span>'}</td>
      </tr>`).join("") || `<tr><td colspan="5" class="muted">No resolutions recorded yet in this topic filter.</td></tr>`;
    $("#stat-resolved").textContent = Object.keys(state.resolutions).length;
  }

  function renderSimStats() {
    const s = state.sim.stats();
    $("#sim-equity").textContent = "$" + s.equity.toFixed(2);
    $("#sim-pnl").textContent = (s.realizedPnl >= 0 ? "+$" : "-$") + Math.abs(s.realizedPnl).toFixed(2);
    $("#sim-pnl").className = "stat small " + (s.realizedPnl >= 0 ? "up" : "down");
    $("#sim-wr").textContent = s.closedCount ? Math.round(s.winRate * 100) + "%" : "—";
    $("#sim-open").textContent = s.openCount;
    $("#sim-closed").textContent = s.closedCount;
    $("#sim-ret").textContent = (s.returnPct >= 0 ? "+" : "") + s.returnPct.toFixed(2) + "%";
    $("#sim-ret").className = "stat small " + (s.returnPct >= 0 ? "up" : "down");
    const pts = state.sim.equityCurve.map(e => ({ t: e.t, p: e.equity / 1000 }));
    state.eqChart.setSeries([{ label: "Equity ($×1000)", color: "#3b82f6", points: pts }]);
  }

  function renderSimLog() {
    $("#sim-log").innerHTML = state.sim.trades.slice(-40).reverse().map(t => `
      <tr>
        <td>${new Date(t.closedTs).toLocaleTimeString()}</td>
        <td><b>${esc(t.ticker)}</b></td>
        <td>${esc(t.strategy)}</td>
        <td>${esc(t.side)} ×${t.qty}</td>
        <td class="num">$${t.entry.toFixed(2)}→$${t.exit.toFixed(2)}</td>
        <td class="num ${t.pnl >= 0 ? "up" : "down"}">${t.pnl >= 0 ? "+" : ""}$${t.pnl.toFixed(2)}</td>
        <td class="muted">${esc(t.reason || "")}</td>
      </tr>`).join("") || `<tr><td colspan="7" class="muted">No closed simulated trades yet.</td></tr>`;
  }

  function renderCategoryPerf() {
    const cats = state.sim.byCategory();
    $("#cat-rows").innerHTML = Object.entries(cats).map(([k, v]) => `
      <tr>
        <td>${esc((CFG.strategies[k] || { label: k }).label)}</td>
        <td class="num">${v.count}</td>
        <td class="num">${v.wins}</td>
        <td class="num ${v.pnl >= 0 ? "up" : "down"}">${v.pnl >= 0 ? "+" : ""}$${v.pnl.toFixed(2)}</td>
      </tr>`).join("") || `<tr><td colspan="4" class="muted">No categorized trades yet.</td></tr>`;
  }

  function setConn() {
    const dot = $("#conn-dot"), txt = $("#conn-text");
    if (state.restOk && state.wsMode === "live") {
      dot.className = "dot on"; txt.textContent = "LIVE (REST + WS)";
    } else if (state.restOk && state.wsMode === "pending") {
      dot.className = "dot on"; txt.textContent = "LIVE (REST) · WS pending…";
    } else if (state.restOk && state.wsMode === "fallback") {
      dot.className = "dot on"; txt.textContent = "LIVE (REST polling) · WS auth — server-side only (F-09)";
    } else {
      dot.className = "dot err"; txt.textContent = "DISCONNECTED — retrying";
    }
  }

  /* ---------------- wiring ---------------- */
  function init() {
    state.engine = new AlertEngine({
      onAll: a => pushMsg("#feed-all", a.dir === "up" ? "dir-up" : "dir-down", alertHtml(a, false)),
      onHighRoi: a => pushMsg("#feed-roi", a.dir === "up" ? "dir-up" : "dir-down", alertHtml(a, true)),
      onSystem: m => pushMsg("#feed-all", "dir-sys", `<div class="t">${fmtTs(m.ts)}</div>${esc(m.text)}`)
    });

    state.sim = new SimEngine({
      onTrade: t => { if (t.type === "open") pushMsg("#feed-roi", "dir-sys",
        `<div class="t">${fmtTs(t.ts)} SIM</div><b>OPEN</b> ${t.side} ${t.qty} × <b>${esc(t.ticker)}</b> @ $${t.price.toFixed(2)} <span class="muted">(${esc(t.reason)})</span>`); },
      onFill: f => pushMsg("#feed-roi", "dir-sys",
        `<div class="t">${fmtTs(f.ts)} SIM</div><b>CLOSE</b> ${esc(f.ticker)} @ $${f.price.toFixed(2)} → <b class="${f.pnl >= 0 ? "up" : "down"}">${f.pnl >= 0 ? "+" : ""}$${f.pnl.toFixed(2)}</b> <span class="muted">(${esc(f.reason)})</span>`),
      onLog: l => console.log("[sim]", l.text)
    });
    state.sim.setPriceFn(t => (state.engine.lastPrice.get(t) || {}).p);

    const origAll = state.engine.onAll;
    state.engine.onAll = a => { origAll(a); state.sim.onAlert(a); };

    state.chart = new PriceChart($("#price-chart"));
    state.eqChart = new PriceChart($("#equity-chart"));
    state.eqChart.setRange(3600, 600);

    $("#range-sel").addEventListener("change", e => {
      const r = CFG.chartRanges[e.target.value];
      state.chart.setRange(r.windowSec, r.tickSec);
    });
    $("#topic-bar").addEventListener("click", e => {
      const b = e.target.closest("button[data-topic]");
      if (!b) return;
      state.topic = b.dataset.topic;
      $$("#topic-bar button").forEach(x => x.classList.toggle("primary", x === b));
      refreshMarkets();
      renderResolutions();
    });
    $("#sim-start").addEventListener("click", () => { state.sim.start(); renderSimStats(); });
    $("#sim-stop").addEventListener("click", () => { state.sim.stop(); renderSimStats(); });
    $("#sim-reset").addEventListener("click", () => { state.sim.reset(); renderSimStats(); renderSimLog(); renderCategoryPerf(); });
    $("#sim-strategy").addEventListener("change", e => {
      state.sim.setStrategy(e.target.value);
      const d = $("#sim-strategy-desc");
      if (d) d.textContent = CFG.strategies[e.target.value].description;
    });
    const sd = $("#sim-strategy-desc");
    if (sd) sd.textContent = CFG.strategies.momentum.description;
    $("#refresh-btn").addEventListener("click", () => refreshMarkets());

    loadPortfolio();

    /* WS: attempt (may be rejected — browsers cannot send KALSHI-ACCESS-* headers).
     * On failure we stay on REST polling; status shown as F-09 fallback. */
    state.client.on("open", () => { state.wsMode = "live"; setConn(); });
    state.client.on("close", () => {
      if (state.wsMode === "live") state.wsMode = "pending";
      setConn();
    });
    state.client.on("error", () => {
      if (state.wsMode !== "live") { state.wsMode = "fallback"; setConn(); }
    });
    state.client.on("message", msg => {
      try {
        // Envelope: {type, sid, seq?, msg} — verified asyncapi shapes
        if (msg.type === "trade" && msg.msg) {
          const m = msg.msg;
          const p = KalshiClient.dollars(m.yes_price_dollars);
          if (p != null && m.market_ticker) {
            const ts = m.ts_ms || (m.ts ? m.ts * 1000 : Date.now());
            pushPrice(m.market_ticker, p, ts);
            state.engine.observe(m.market_ticker, p, ts);
            state.lastTick = Date.now();
          }
        } else if (msg.type === "ticker" && msg.msg) {
          const m = msg.msg;
          const p = KalshiClient.dollars(m.price_dollars);
          if (p != null && m.market_ticker) {
            const ts = m.ts_ms || Date.now();
            pushPrice(m.market_ticker, p, ts);
            state.engine.observe(m.market_ticker, p, ts);
            state.lastTick = Date.now();
          }
        }
      } catch (e) { console.warn("ws msg", e); }
    });
    state.client.connect();

    /* Timers — REST polling is the verified browser path */
    refreshMarkets();
    pollResolutions();
    setInterval(refreshMarkets, CFG.marketsPollMs);
    setInterval(pollResolutions, CFG.resolutionsPollMs);
    setInterval(() => { if (state.selected) refreshOrderBook(state.selected); }, 10000);
    setInterval(() => {
      renderSimStats(); renderSimLog(); renderCategoryPerf();
      if (state.wsMode === "fallback") setConn();
    }, 15000);

    renderResolutions(); renderSimStats(); renderSimLog(); renderCategoryPerf();
    pushMsg("#feed-all", "dir-sys",
      `<div class="t">${fmtTs(Date.now())}</div>Dashboard started — topics: Gas, Elections, Culture, Crypto, Golf · swing ≥ $0.10 · data: official Kalshi demo REST (public). WS attempt: ${state.wsMode}.`);
  }

  async function loadPortfolio() {
    try {
      const res = await fetch("data/portfolio.json", { cache: "no-store" });
      if (!res.ok) throw new Error("no snapshot");
      const p = await res.json();
      $("#pf-cash").textContent = p.balance_dollars != null ? "$" + p.balance_dollars : "—";
      $("#pf-value").textContent = p.portfolio_value_dollars != null ? "$" + p.portfolio_value_dollars : "—";
      $("#pf-equity").textContent = (p.balance_dollars != null && p.portfolio_value_dollars != null)
        ? "$" + (Number(p.balance_dollars) + Number(p.portfolio_value_dollars)).toFixed(4) : "—";
      $("#pf-synced").textContent = p.syncedAt ? new Date(p.syncedAt).toLocaleString() : "—";
      $("#pf-rows").innerHTML = (p.positions || []).map(r => `
        <tr>
          <td><b>${esc(r.ticker || "")}</b></td>
          <td>${r.side ? esc(r.side) : '<span class="muted">—</span>'}</td>
          <td class="num">${r.qty != null ? esc(String(r.qty)) : "—"}</td>
          <td class="num">${r.exposureDollars != null ? "$" + esc(String(r.exposureDollars)) : "—"}</td>
          <td class="num">${r.realizedPnlDollars != null ? "$" + esc(String(r.realizedPnlDollars)) : "—"}</td>
        </tr>`).join("") || `<tr><td colspan="5" class="muted">No open positions in demo account (or snapshot not yet synced).</td></tr>`;
      $("#pf-note").textContent = p.note || CFG.portfolioSyncNote;
    } catch {
      $("#pf-synced").textContent = "not synced yet";
      $("#pf-note").textContent = "Awaiting first GitHub Actions portfolio sync → data/portfolio.json";
    }
  }

  document.addEventListener("DOMContentLoaded", init);
})();

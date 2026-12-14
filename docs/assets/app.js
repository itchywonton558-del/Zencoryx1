/* Zencoryx1 dashboard app — live charts, 2 alert chats, order book, portfolio.
 * Data tiers (labeled in UI): SIMULATED engine by default. LIVE when a signed
 * backend (/?api=... or same-origin /api) returns Kalshi demo market data and
 * the response is mapped. A successful network fetch alone is never enough to
 * display a LIVE badge — mapping must succeed.
 *
 * Official sources (verified 2026-12-14):
 * - API environments: https://docs.kalshi.com/getting_started/api_environments
 * - Auth: https://docs.kalshi.com/getting_started/quick_start_authenticated_requests
 * - Markets: https://docs.kalshi.com/api-reference/market/get-markets
 * - Orderbook: https://docs.kalshi.com/api-reference/market/get-market-orderbook
 */
(function () {
  'use strict';
  var S = window.ZencoryxSim;
  var state = {
    engine: S.createEngine({ seed: 'zencoryx1-v1' }),
    selectedTicker: null, topicFilter: 'all', windowSec: 30, autoTrade: false,
    mode: 'SIMULATED', liveMarkets: null, liveBase: '', timer: null,
    lastLiveFetch: null, demo: { balance: null, positions: null, orders: null, fills: null, status: 'not_connected' }
  };
  var $ = function (id) { return document.getElementById(id); };
  var fmt$ = function (v) { return '$' + Number(v).toFixed(2); };
  var fmtP = function (v) { return Number(v).toFixed(2); };
  var esc = function (s) { return String(s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); };

  function apiBase() {
    var q = new URLSearchParams(location.search).get('api') || '';
    var inp = $('apiUrl'); if (inp && inp.value.trim()) q = inp.value.trim();
    return q ? q.replace(/\/$/, '') : '';
  }
  function fetchJson(url, timeoutMs) {
    timeoutMs = timeoutMs || 8000;
    var ctrl = typeof AbortController !== 'undefined' ? new AbortController() : null;
    var t = setTimeout(function(){ if (ctrl) ctrl.abort(); }, timeoutMs);
    return fetch(url, { signal: ctrl ? ctrl.signal : undefined, headers: { 'Accept': 'application/json' } }).then(function(r){
      return r.text().then(function(txt){ var j=null; try{ j = txt ? JSON.parse(txt) : null; }catch(e){ j = {raw:txt}; }
        if (!r.ok) { var e = new Error('HTTP '+r.status); e.payload = j; throw e; }
        return j;
      });
    }).finally(function(){ clearTimeout(t); });
  }
  function fmtDollarVol(ev) {
    // Approx notional $ traded = volume (contracts) * avg price ($0-1) for display.
    var v = (ev.volume || 0) * (ev.price || 0);
    if (v >= 1e6) return '$' + (v/1e6).toFixed(2) + 'M';
    if (v >= 1e3) return '$' + (v/1e3).toFixed(1) + 'k';
    return '$' + v.toFixed(0);
  }

  function init() {
    if (!$('eventList') && !$('strategyList') && !$('tradesTable')) return;
    state.selectedTicker = state.engine.events[0].ticker;
    bindControls(); renderTopics(); renderEvents(); renderStrategies(); renderTrades(); renderPortfolio(); renderResolutions();
    state.engine.on('alert', onAlert); state.engine.on('trade', onTrade); state.engine.on('resolve', onResolve);
    state.engine.on('tick', function () { renderLive(); });
    tryLiveFetch();
    refreshDemoAccount();
    state.timer = setInterval(function () {
      // In SIMULATED mode the engine ticks locally. In LIVE mode we poll real data.
      if (state.mode === 'SIMULATED') {
        state.engine.step();
        if (state.autoTrade) S.runStrategies(state.engine);
      } else {
        tryLiveFetch(true);
        refreshDemoAccount(true);
        if (state.autoTrade) S.runStrategies(state.engine); // simulate strategies on live-mapped prices
      }
      saveLocal();
    }, 1000);
    renderLive();
  }

  function bindControls() {
    var tabs = document.querySelectorAll('.tabs [data-topic]');
    tabs.forEach(function (b) { b.addEventListener('click', function () {
      tabs.forEach(function (x) { x.classList.remove('active'); }); b.classList.add('active');
      state.topicFilter = b.getAttribute('data-topic'); renderEvents();
    }); });
    var win = $('windowSel'); if (win) win.addEventListener('change', function () { state.windowSec = Number(win.value); drawChart(); });
    var at = $('autoTrade'); if (at) at.addEventListener('change', function () { state.autoTrade = at.checked; });
    var rs = $('resolveSel'); if (rs) rs.addEventListener('click', function () {
      if (state.mode === 'LIVE') {
        var n=$('liveNote'); if(n) n.innerHTML = '<span class="badge live">LIVE</span> Resolution is tracked from Kalshi market results in LIVE mode. Manual sim-resolve is disabled to avoid fake outcomes.';
        return;
      }
      state.engine.resolveNow(state.selectedTicker);
    });
    var clr = $('clearChats'); if (clr) clr.addEventListener('click', function () { $('allChat').innerHTML = ''; $('roiChat').innerHTML = ''; });
    var apiBtn = $('connectApi'); if (apiBtn) apiBtn.addEventListener('click', function(){ tryLiveFetch(false, true); refreshDemoAccount(true); });
    var place = $('placeDemoOrder'); if (place) place.addEventListener('click', placeDemoOrder);
    var refreshAcct = $('refreshAccount'); if (refreshAcct) refreshAcct.addEventListener('click', function(){ refreshDemoAccount(true); });
  }

  function renderTopics() {
    var el = $('topicSummary'); if (!el) return;
    el.innerHTML = S.TOPICS.map(function (t) {
      var evs = state.engine.events.filter(function (e) { return e.topic === t; });
      var live = evs.filter(function (e) { return e.status === 'live'; }).length;
      var dollarVol = evs.reduce(function (a, e) { return a + (e.volume * e.price); }, 0);
      return '<div class="k"><span class="muted small">' + esc(S.TOPIC_LABEL[t]) + '</span><br><b>' + live + ' live</b><br><span class="small muted">Est. $ vol ' + fmt$(dollarVol) + ' <span class="pill">' + esc(state.mode) + '</span></span></div>';
    }).join('');
  }

  function renderEvents() {
    var el = $('eventList'); if (!el) return;
    var list = state.engine.events.filter(function (e) { return state.topicFilter === 'all' || e.topic === state.topicFilter; });
    // "Highest dollar amount live events" — sort by estimated $ volume (volume * price), then volume.
    list.sort(function (a, b) { return (b.volume * b.price) - (a.volume * a.price) || (b.volume - a.volume); });
    el.innerHTML = list.map(function (e) {
      var sel = e.ticker === state.selectedTicker ? ' selected' : '';
      var res = e.status === 'resolved' ? '<span class="pill ' + e.result + '">' + e.result.toUpperCase() + '</span>' : '<span class="pill">' + (state.mode === 'LIVE' ? 'LIVE' : 'SIM') + '</span>';
      return '<div class="event' + sel + '" data-ticker="' + esc(e.ticker) + '" role="button" tabindex="0"><div><b>' + esc(e.title) + '</b><br><span class="small muted">' + esc(e.ticker) + ' · ' + esc(S.TOPIC_LABEL[e.topic]) + ' · est. $ vol ' + esc(fmtDollarVol(e)) + ' (contracts ' + e.volume.toLocaleString() + ')</span></div><div style="text-align:right"><b>' + fmtP(e.price) + '</b> ' + res + '<br><span class="small muted">model ' + fmtP(e.modelProb) + '</span></div></div>';
    }).join('');
    el.querySelectorAll('.event').forEach(function (n) {
      function select(){ state.selectedTicker = n.getAttribute('data-ticker'); renderEvents(); drawChart(); renderBook(); updateSelectedKpis(); }
      n.addEventListener('click', select);
      n.addEventListener('keydown', function(ev){ if(ev.key==='Enter'||ev.key===' ') { ev.preventDefault(); select(); }});
    });
  }

  function renderStrategies() {
    var el = $('strategyList'); if (!el) return;
    el.innerHTML = Object.keys(S.STRATEGIES).map(function (k) {
      var s = S.STRATEGIES[k], trs = state.engine.trades.filter(function (t) { return t.strategy === k; });
      var pnl = trs.reduce(function (a, t) { return a + (t.pnl || 0); }, 0);
      var open = trs.filter(function(t){ return t.status==='open'; }).length;
      var settled = trs.filter(function(t){ return t.status==='settled'; }).length;
      return '<div class="card"><h3>' + esc(s.label) + '</h3><p class="small muted">' + esc(s.desc) + '</p><p class="small">Trades: ' + trs.length + ' (open ' + open + ', settled ' + settled + ') · Realized P&amp;L: <b>' + fmt$(pnl) + '</b> <span class="pill">' + esc(state.mode) + '</span></p></div>';
    }).join('');
  }

  function onAlert(a) { prependChat($('allChat'), a, false); if (a.highRoi) prependChat($('roiChat'), a, true); renderAlertsTable(); }
  function prependChat(ul, a, roi) {
    if (!ul) return;
    var li = document.createElement('li'), dir = a.delta >= 0 ? '▲ +' : '▼ ';
    var cats = (a.catalysts || []).map(function (c) { return '<a href="' + esc(c.url) + '" target="_blank" rel="noopener">' + esc(c.label) + '</a>'; }).join(' · ');
    li.innerHTML = '<time>' + new Date(a.time).toLocaleTimeString() + '</time> <b>' + dir + fmtP(Math.abs(a.delta)) + '</b> ' + esc(a.title) + '<br><span class="small muted">' + esc(state.mode) + ' · ' + fmtP(a.from) + ' → ' + fmtP(a.to) + ' · model ' + fmtP(a.modelProb) + ' · edge ' + (a.edge >= 0 ? '+' : '') + fmtP(a.edge) + ' · ROI ' + (a.roi * 100).toFixed(0) + '%</span>' + (roi ? '<br><span class="pill up">HIGH ROI</span> ' : '') + '<br><span class="small">Possible catalyst sources (topic-level, not causal proof): ' + cats + '</span>';
    ul.prepend(li); while (ul.children.length > 120) ul.removeChild(ul.lastChild);
  }
  function onTrade() { renderTrades(); renderPortfolio(); renderStrategies(); }
  function onResolve() { renderEvents(); renderResolutions(); renderTrades(); renderPortfolio(); }

  function updateSelectedKpis() {
    var ev = state.engine.events.find(function (e) { return e.ticker === state.selectedTicker; });
    if (!ev) return;
    if ($('selTitle')) $('selTitle').textContent = ev.title;
    if ($('selPrice')) $('selPrice').textContent = fmtP(ev.price);
    if ($('selModel')) $('selModel').textContent = fmtP(ev.modelProb);
  }
  function renderLive() {
    updateSelectedKpis();
    if ($('bankroll')) $('bankroll').textContent = fmt$(state.engine.bankroll);
    if ($('alertCount')) $('alertCount').textContent = String(state.engine.alerts.length);
    if ($('tradeCount')) $('tradeCount').textContent = String(state.engine.trades.length);
    if ($('modeBadge')) { $('modeBadge').textContent = state.mode; $('modeBadge').className = 'badge ' + (state.mode === 'LIVE' ? 'live' : 'sim'); }
    if ($('clock')) $('clock').textContent = new Date().toLocaleTimeString();
    if ($('dataModeLabel')) $('dataModeLabel').textContent = state.mode;
    renderEvents(); drawChart(); renderBook(); drawEquity();
  }

  function drawChart() {
    var c = $('priceChart'); if (!c) return;
    var ev = state.engine.events.find(function (e) { return e.ticker === state.selectedTicker; }); if (!ev) return;
    var ctx = c.getContext('2d'), W = c.width = c.clientWidth * 2, H = c.height = 560;
    ctx.clearRect(0, 0, W, H);
    var padL = 90, padR = 30, padT = 40, padB = 70, now = Date.now(), span = state.windowSec * 1000;
    var pts = ev.history.filter(function (h) { return h.t >= now - span; }); if (pts.length < 2) pts = ev.history.slice(-Math.max(30, state.windowSec));
    // grid
    ctx.strokeStyle = '#243355'; ctx.fillStyle = '#9fb0d0'; ctx.font = '22px sans-serif';
    for (var i = 0; i <= 10; i++) { var y = padT + (H - padT - padB) * (i / 10); ctx.beginPath(); ctx.moveTo(padL, y); ctx.lineTo(W - padR, y); ctx.stroke(); ctx.fillText('$' + (1 - i / 10).toFixed(1), 10, y + 7); }
    ctx.fillStyle = '#e8eefc'; ctx.fillText((state.mode === 'LIVE' ? 'LIVE' : 'SIMULATED') + ' · YES price vs time · window ' + state.windowSec + 's', padL, 24);
    // x labels
    ctx.fillStyle = '#9fb0d0';
    ctx.fillText(new Date(now - span).toLocaleTimeString(), padL, H - 20);
    ctx.fillText(new Date(now).toLocaleTimeString(), W - padR - 150, H - 20);
    // price line
    ctx.strokeStyle = '#00b67a'; ctx.lineWidth = 4; ctx.beginPath();
    pts.forEach(function (h, idx) { var x = padL + (W - padL - padR) * ((h.t - (now - span)) / span), yy = padT + (H - padT - padB) * (1 - h.p); if (idx === 0) ctx.moveTo(x, yy); else ctx.lineTo(x, yy); }); ctx.stroke();
    // swing markers (>= $0.10 vs previous plotted point)
    for (var j = 1; j < pts.length; j++) {
      var delta = pts[j].p - pts[j-1].p;
      if (Math.abs(delta) >= 0.10) {
        var x = padL + (W - padL - padR) * ((pts[j].t - (now - span)) / span);
        var yy = padT + (H - padT - padB) * (1 - pts[j].p);
        ctx.fillStyle = '#ffb020'; ctx.beginPath(); ctx.arc(x, yy, 10, 0, Math.PI*2); ctx.fill();
        ctx.fillStyle = '#ffb020'; ctx.font = '18px sans-serif';
        ctx.fillText((delta >= 0 ? '▲+' : '▼') + Math.abs(delta).toFixed(2), x + 8, yy - 10);
      }
    }
    // last point
    var last = pts[pts.length - 1]; if (last) { var lx = padL + (W - padL - padR) * ((last.t - (now - span)) / span), ly = padT + (H - padT - padB) * (1 - last.p); ctx.fillStyle = '#4ea7fc'; ctx.beginPath(); ctx.arc(lx, ly, 10, 0, 7); ctx.fill(); ctx.fillStyle = '#4ea7fc'; ctx.fillText(fmtP(last.p), lx + 10, ly - 10); }
  }

  function renderBook() {
    var ev = state.engine.events.find(function (e) { return e.ticker === state.selectedTicker; }), el = $('bookTable'); if (!el || !ev) return;
    var rows = ev.orderbook.asks.slice().reverse().map(function (a) { return '<tr><td class="down">Ask</td><td>' + fmtP(a.price) + '</td><td>' + a.size.toLocaleString() + '</td><td>' + fmt$((a.price * a.size)) + '</td></tr>'; }).join('') +
      '<tr><td><b>Spread</b></td><td><b>' + fmtP(ev.orderbook.spread) + '</b></td><td class="muted small">mid ' + fmtP(ev.price) + '</td><td class="muted small">' + esc(state.mode) + '</td></tr>' +
      ev.orderbook.bids.map(function (b) { return '<tr><td class="up">Bid</td><td>' + fmtP(b.price) + '</td><td>' + b.size.toLocaleString() + '</td><td>' + fmt$((b.price * b.size)) + '</td></tr>'; }).join('');
    el.innerHTML = '<tr><th>Side</th><th>Price</th><th>Contracts available</th><th>Notional ($)</th></tr>' + rows;
  }

  function drawEquity() {
    var c = $('equityChart'); if (!c) return; var ctx = c.getContext('2d'), W = c.width = c.clientWidth * 2, H = c.height = 240, eq = state.engine.equity;
    ctx.clearRect(0,0,W,H); ctx.fillStyle='#9fb0d0'; ctx.font='20px sans-serif';
    ctx.fillText((state.mode==='LIVE'?'LIVE/SIM mixed':'SIMULATED') + ' equity: $' + state.engine.bankroll.toFixed(2), 20, 30);
    if (eq.length < 2) return;
    var min = Math.min.apply(null, eq), max = Math.max.apply(null, eq); if (max === min) max = min + 1;
    ctx.strokeStyle='#243355';
    for (var i=0;i<=4;i++){ var y=45+(H-65)*(i/4); ctx.beginPath(); ctx.moveTo(20,y); ctx.lineTo(W-20,y); ctx.stroke(); ctx.fillStyle='#9fb0d0'; ctx.fillText('$'+(max-(max-min)*(i/4)).toFixed(0), 24, y-4); }
    ctx.strokeStyle='#00b67a'; ctx.lineWidth=4; ctx.beginPath();
    eq.forEach(function(v,i){ var x=70+(W-90)*(i/(eq.length-1)), y=45+(H-65)*(1-(v-min)/(max-min)); if(!i) ctx.moveTo(x,y); else ctx.lineTo(x,y); }); ctx.stroke();
  }

  function renderAlertsTable() {
    var el = $('alertsTable'); if (!el) return;
    el.innerHTML = '<tr><th>Time</th><th>Event</th><th>Swing</th><th>Price</th><th>ROI (model)</th><th>Possible catalyst source (topic-level)</th></tr>' + state.engine.alerts.slice(0,30).map(function(a){
      var cats=(a.catalysts||[]).map(function(c){return '<a href="'+esc(c.url)+'" target="_blank" rel="noopener">'+esc(c.label)+'</a>';}).join('<br>');
      return '<tr><td>'+new Date(a.time).toLocaleTimeString()+'</td><td>'+esc(a.title)+'<div class="small muted">'+esc(a.ticker)+'</div></td><td class="'+(a.delta>=0?'up':'down')+'"><b>'+(a.delta>=0?'+':'')+fmtP(a.delta)+'</b></td><td>'+fmtP(a.from)+' → '+fmtP(a.to)+'</td><td>'+(a.roi*100).toFixed(0)+'%'+(a.highRoi?' <span class="pill up">HIGH ROI</span>':'')+'</td><td class="small">'+cats+'<div class="muted">Causality unverified (F-05)</div></td></tr>';
    }).join('');
  }
  function renderTrades() {
    var el = $('tradesTable'); if (!el) return;
    var rows = state.engine.trades.slice(0,50);
    el.innerHTML = '<tr><th>Time</th><th>Strategy</th><th>Event</th><th>Side</th><th>Price</th><th>Cost</th><th>Status</th><th>P&amp;L</th></tr>' + (rows.length ? rows.map(function(t){
      return '<tr><td>'+new Date(t.time).toLocaleTimeString()+'</td><td>'+esc(t.strategy)+'</td><td>'+esc(t.ticker)+'<div class="small muted">'+esc(S.TOPIC_LABEL[t.topic]||t.topic)+'</div></td><td>'+esc(t.side.toUpperCase())+'</td><td>'+fmtP(t.price)+'</td><td>'+fmt$(t.cost||0)+'</td><td>'+esc(t.status)+(t.result?' ('+esc(t.result)+')':'')+'</td><td class="'+((t.pnl||0)>0?'up':(t.pnl||0)<0?'down':'')+'">'+(t.pnl==null?'—':fmt$(t.pnl))+'</td></tr>';
    }).join('') : '<tr><td colspan="8" class="muted">No trades yet. Enable “Auto simulated trading” on the dashboard.</td></tr>');
  }
  function renderResolutions() {
    var el = $('resolutionsTable'); if (!el) return;
    var res = state.engine.events.filter(function(e){ return e.status==='resolved'; });
    el.innerHTML = '<tr><th>Event</th><th>Topic</th><th>Resolved</th><th>Outcome</th><th>Source</th></tr>' + (res.length ? res.map(function(e){
      return '<tr><td>'+esc(e.title)+'</td><td>'+esc(S.TOPIC_LABEL[e.topic])+'</td><td>'+(e.resolvedAt?new Date(e.resolvedAt).toLocaleString():'—')+'</td><td><span class="pill '+e.result+'">'+esc((state.mode==='LIVE'?'':'SIM ')+e.result.toUpperCase())+'</span></td><td class="small">'+(e.resultSource?'<a href="'+esc(e.resultSource)+'" target="_blank" rel="noopener">source</a>':'<span class="muted">simulated</span>')+'</td></tr>';
    }).join('') : '<tr><td colspan="5" class="muted">No resolutions yet. (Simulated resolutions appear over time; live resolutions come from Kalshi market result when connected.)</td></tr>');
  }
  function renderPortfolio() {
    var el = $('pnlByTopic'); if (!el) return;
    var rows = S.TOPICS.map(function(t){
      var trs = state.engine.trades.filter(function(x){ return x.topic===t && x.pnl!=null; });
      var pnl = trs.reduce(function(a,x){ return a + x.pnl; }, 0);
      var open = state.engine.trades.filter(function(x){ return x.topic===t && x.status==='open'; }).length;
      return '<tr><td>'+esc(S.TOPIC_LABEL[t])+'</td><td>'+trs.length+'</td><td>'+open+'</td><td class="'+(pnl>0?'up':pnl<0?'down':'')+'">'+fmt$(pnl)+'</td></tr>';
    });
    var totalRealized = state.engine.trades.reduce(function(a,t){ return a + (t.pnl||0); }, 0);
    var openCount = state.engine.trades.filter(function(t){ return t.status==='open'; }).length;
    el.innerHTML = '<tr><th>Topic</th><th>Settled trades</th><th>Open</th><th>Realized P&amp;L</th></tr>' + rows.join('') +
      '<tr><td><b>Total</b></td><td><b>' + state.engine.trades.filter(function(t){return t.pnl!=null;}).length + '</b></td><td><b>' + openCount + '</b></td><td class="'+(totalRealized>0?'up':totalRealized<0?'down':'')+'"><b>'+fmt$(totalRealized)+'</b></td></tr>';
  }
  // -------- LIVE Kalshi demo fetch (optional) --------
  function classifyTopic(title) {
    var t = (title || '').toLowerCase();
    function has(words){ return words.some(function(w){ return t.indexOf(w) !== -1; }); }
    if (has(['gas', 'gasoline', 'oil', 'wti', 'brent', 'opec', 'fuel', 'diesel', 'pump price'])) return 'gas';
    if (has(['election', 'president', 'senate', 'congress', 'governor', 'vote', 'ballot', 'trump', 'biden', 'nomination', 'primary', 'gop', 'democrat', 'republican', 'white house'])) return 'elections';
    if (has(['crypto', 'bitcoin', 'btc', 'ethereum', 'eth', 'solana', 'xrp', 'token', 'coinbase', 'sec crypto'])) return 'crypto';
    if (has(['golf', 'pga', 'masters', 'ryder', 'open championship', 'us open golf', 'liv golf', 'birdie', 'bogey'])) return 'golf';
    if (has(['oscars', 'grammy', 'emmy', 'box office', 'movie', 'film', 'album', 'taylor swift', 'beyonce', 'netflix', 'billboard', 'celebrity', 'culture', 'super bowl halftime'])) return 'culture';
    return null;
  }
  function toPrice(v) {
    if (v == null || v === '') return null;
    var n = Number(v);
    if (!isFinite(n)) return null;
    // Heuristic: values > 1 are likely cents (0-100) or fixed-point; <=1 are dollars.
    if (n > 1 && n <= 100) return +(n / 100).toFixed(4);
    if (n > 100) return +(n / 10000).toFixed(4); // some APIs use 1e-4 fixed point
    return +n.toFixed(4);
  }
  function mapMarket(m) {
    var title = m.title || m.subtitle || m.ticker || '';
    var topic = classifyTopic(title + ' ' + (m.event_ticker || '') + ' ' + (m.series_ticker || ''));
    if (!topic) return null;
    var yesBid = toPrice(m.yes_bid_dollars != null ? m.yes_bid_dollars : m.yes_bid);
    var yesAsk = toPrice(m.yes_ask_dollars != null ? m.yes_ask_dollars : m.yes_ask);
    var last = toPrice(m.last_price_dollars != null ? m.last_price_dollars : m.last_price);
    var price = last != null ? last : (yesBid != null && yesAsk != null ? +(((yesBid + yesAsk) / 2).toFixed(4)) : (yesAsk != null ? yesAsk : yesBid));
    if (price == null) return null;
    var vol = Number(m.volume_24h || m.volume || 0) || 0;
    // Rough model prob: nudge toward 0.5 from price (transparent placeholder, NOT a prediction).
    var model = +(Math.max(0.02, Math.min(0.98, price + (0.5 - price) * 0.15)).toFixed(4));
    return {
      ticker: m.ticker,
      topic: topic,
      title: title,
      price: price,
      prevPrice: price,
      history: [{ t: Date.now(), p: price }],
      volume: vol,
      modelProb: model,
      volatility: 0.01,
      status: (m.status === 'finalized' || m.status === 'settled' || m.result) ? 'resolved' : 'live',
      result: m.result === 'yes' ? 'yes' : m.result === 'no' ? 'no' : null,
      resolvedAt: (m.result === 'yes' || m.result === 'no') ? (m.expiration_time || new Date().toISOString()) : null,
      resultSource: (m.result === 'yes' || m.result === 'no') ? 'https://demo-api.kalshi.co/trade-api/v2/markets/' + encodeURIComponent(m.ticker) : null,
      orderbook: { bids: [], asks: [], spread: (yesAsk!=null&&yesBid!=null)? +(yesAsk-yesBid).toFixed(4):0 },
      swings: [],
      yesBid: yesBid, yesAsk: yesAsk, seriesTicker: m.series_ticker || null, eventTicker: m.event_ticker || null
    };
  }

  function mergeLiveMarkets(markets) {
    var mapped = [];
    markets.forEach(function(m){ var ev = mapMarket(m); if (ev) mapped.push(ev); });
    // Keep only our 5 topics and prefer highest $ volume.
    mapped.sort(function(a,b){ return (b.volume*b.price) - (a.volume*a.price); });
    // Limit to top N per topic to keep UI readable.
    var perTopic = {}; var kept = [];
    mapped.forEach(function(ev){ perTopic[ev.topic] = (perTopic[ev.topic]||0)+1; if (perTopic[ev.topic] <= 8) kept.push(ev); });
    if (!kept.length) return false;
    // Preserve history for existing tickers.
    var old = {}; state.engine.events.forEach(function(e){ old[e.ticker] = e; });
    kept.forEach(function(ev){
      var prev = old[ev.ticker];
      if (prev) {
        ev.history = prev.history.concat([{t:Date.now(), p:ev.price}]).slice(-600);
        ev.prevPrice = prev.price;
        ev.swings = prev.swings || [];
        ev.modelProb = prev.modelProb; // keep stable model label
        // emit swing alert if >= $0.10
        var ref = ev.history.length > 5 ? ev.history[ev.history.length - 6].p : prev.price;
        var swing = +(ev.price - ref).toFixed(4);
        if (Math.abs(swing) >= 0.10) {
          var alert = { id:'A-live-'+ev.ticker+'-'+Date.now(), ticker:ev.ticker, topic:ev.topic, title:ev.title, time:new Date().toISOString(), from:ref, to:ev.price, delta:swing, modelProb:ev.modelProb, edge:+(ev.modelProb-ev.price).toFixed(4), roi: ev.price>0?+((ev.modelProb-ev.price)/ev.price).toFixed(4):0, catalysts:(S.CATALYSTS[ev.topic]||[]) };
          alert.highRoi = alert.roi >= 0.25 && alert.edge >= 0.05;
          state.engine.alerts.unshift(alert); if (state.engine.alerts.length>300) state.engine.alerts.pop();
          onAlert(alert);
        }
      }
    });
    state.engine.events = kept;
    if (!state.engine.events.find(function(e){return e.ticker===state.selectedTicker;})) state.selectedTicker = state.engine.events[0].ticker;
    // also track resolved ones from the mapped set
    renderTopics(); renderEvents(); renderResolutions(); renderLive();
    // refresh selected orderbook
    fetchOrderbookForSelected();
    return true;
  }

  function tryLiveFetch(silent, force) {
    var base = apiBase();
    var now = Date.now();
    if (!force && state.lastLiveFetch && (now - state.lastLiveFetch) < 8000) return;
    // Candidate bases: configured backend first, then same-origin /api, then direct public demo.
    var bases = [];
    if (base) bases.push(base);
    bases.push(''); // same-origin
    bases.push('https://demo-api.kalshi.co/trade-api/v2');
    bases.push('https://external-api.demo.kalshi.co/trade-api/v2');
    // de-dup
    var seen = {}; bases = bases.filter(function(b){ var k=b||'__same__'; if(seen[k]) return false; seen[k]=1; return true; });

    var tried = 0;
    function next() {
      if (tried >= bases.length) {
        state.lastLiveFetch = Date.now();
        if (state.mode !== 'LIVE') {
          var n = $('liveNote');
          if (n) n.innerHTML = 'Mode: <span class="badge sim">SIMULATED</span> — live Kalshi demo fetch unavailable from this context (' + esc(lastErrMsg||'no backend / CORS / network') + '). The deterministic simulator is running so the dashboard stays fully interactive. Configure <code>?api=&lt;your-backend&gt;/api</code> (Vercel server in this repo) for real demo data + account actions.';
          setConn('SIMULATED (no live feed)', false);
        }
        return;
      }
      var b = bases[tried++]; var url = (b ? b : '') + '/markets?status=open&limit=200';
      fetchJson(url, 8000).then(function(j){
        var markets = (j && (j.markets || j.data || j)) || [];
        if (!Array.isArray(markets)) markets = (j && j.markets) || [];
        if (!markets.length) { lastErrMsg = 'empty markets response'; return next(); }
        var ok = mergeLiveMarkets(markets);
        if (ok) {
          state.mode = 'LIVE'; state.liveMarkets = markets; state.liveBase = b || location.origin + '/api'; state.lastLiveFetch = Date.now();
          var n = $('liveNote');
          if (n) n.innerHTML = 'Mode: <span class="badge live">LIVE</span> — Kalshi demo markets loaded via <code>' + esc(state.liveBase) + '</code>. Showing only the 5 allowed topics (gas/elections/culture/crypto/golf), ranked by estimated $ volume. Alerts fire on ≥ $0.10 swings. <span class="small muted">Source: <a href="https://docs.kalshi.com/getting_started/api_environments" target="_blank" rel="noopener">Kalshi demo API</a>.</span>';
          setConn('LIVE · ' + state.liveBase, true);
          renderLive();
        } else {
          lastErrMsg = 'no in-scope topic markets mapped'; next();
        }
      }).catch(function(e){ lastErrMsg = e.message || String(e); next(); });
    }
    var lastErrMsg = '';
    next();
  }

  function fetchOrderbookForSelected() {
    var ev = state.engine.events.find(function(e){ return e.ticker===state.selectedTicker; });
    if (!ev) return;
    var base = apiBase();
    var bases = [];
    if (base) bases.push(base);
    if (state.liveBase) bases.push(state.liveBase);
    bases.push('');
    bases.push('https://demo-api.kalshi.co/trade-api/v2');
    var seen={}; bases = bases.filter(function(b){ var k=b||'__same__'; if(seen[k]) return false; seen[k]=1; return true; });
    (function tryOne(i){
      if (i>=bases.length) return; // keep simulated/local book
      var b=bases[i]; var url=(b?b:'') + '/markets/' + encodeURIComponent(ev.ticker) + '/orderbook';
      fetchJson(url, 8000).then(function(j){
        var ob = j && (j.orderbook || j);
        if (!ob) return tryOne(i+1);
        var bids = (ob.yes || ob.yes_bids || ob.bids || []).map(function(row){
          // Kalshi orderbook rows are often [price_cents, count]
          var price = Array.isArray(row) ? toPrice(row[0]) : toPrice(row.price);
          var size = Array.isArray(row) ? Number(row[1]) : Number(row.quantity || row.count || row.size || 0);
          return { price: price, size: size };
        }).filter(function(x){ return x.price!=null && x.size>0; }).slice(0,15);
        var asks = (ob.no || ob.no_bids || ob.asks || []).map(function(row){
          var price = Array.isArray(row) ? toPrice(row[0]) : toPrice(row.price);
          var size = Array.isArray(row) ? Number(row[1]) : Number(row.quantity || row.count || row.size || 0);
          // Convert NO bids to YES asks approximation: yes_ask ~ 1 - no_bid
          var yesAsk = (price!=null ? +(1-price).toFixed(4) : null);
          return { price: yesAsk, size: size };
        }).filter(function(x){ return x.price!=null && x.size>0; }).slice(0,15).sort(function(a,b){return a.price-b.price;});
        if (bids.length || asks.length) {
          // sort bids desc, asks asc
          bids.sort(function(a,b){return b.price-a.price;});
          var spread = (asks[0] && bids[0]) ? +(asks[0].price - bids[0].price).toFixed(4) : ev.orderbook.spread;
          ev.orderbook = { bids: bids, asks: asks, spread: spread };
          renderBook();
        }
      }).catch(function(){ tryOne(i+1); });
    })(0);
  }

  function setConn(msg, ok) {
    var el = $('connStatus'); if (el) { el.textContent = msg; el.className = 'pill ' + (ok ? 'up' : ''); }
  }

  // -------- Demo account (signed backend) --------
  function demoApiBase() {
    var b = apiBase();
    if (b) return b;
    // same-origin /api is the default when served by our backend
    return '';
  }
  function refreshDemoAccount(force) {
    var panel = $('demoAccountPanel'); if (!panel) return;
    var base = demoApiBase();
    var urlBase = base || '';
    // Only attempt if same-origin or explicit api base; avoid noisy CORS errors against GitHub Pages.
    var shouldTry = !!base || location.hostname === 'localhost' || location.hostname === '127.0.0.1';
    // Also try same-origin /api/health quickly on first load
    if (!shouldTry && !force) {
      renderDemoAccount();
      return;
    }
    fetchJson((urlBase || '') + '/api/health', 5000).then(function(h){
      if (!h || !h.ok) throw new Error('health not ok');
      state.demo.status = h.authConfigured ? 'backend_ready' : 'backend_no_auth';
      $('demoAccountStatus').innerHTML = 'Backend: <span class="pill up">reachable</span> · Auth configured: <b>' + (h.authConfigured ? 'yes' : 'no') + '</b> · Orders enabled: <b>' + (h.ordersEnabled ? 'yes' : 'no (gated)') + '</b> · <span class="small muted">' + esc(h.base || '') + '</span>';
      if (!h.authConfigured) { renderDemoAccount(); return; }
      return Promise.all([
        fetchJson((urlBase||'') + '/api/balance', 8000).catch(function(e){ return {error:e.message}; }),
        fetchJson((urlBase||'') + '/api/positions?limit=20', 8000).catch(function(e){ return {error:e.message}; }),
        fetchJson((urlBase||'') + '/api/orders?limit=20', 8000).catch(function(e){ return {error:e.message}; }),
        fetchJson((urlBase||'') + '/api/fills?limit=20', 8000).catch(function(e){ return {error:e.message}; })
      ]).then(function(res){
        state.demo.balance = res[0]; state.demo.positions = res[1]; state.demo.orders = res[2]; state.demo.fills = res[3];
        state.demo.status = 'connected';
        renderDemoAccount();
      });
    }).catch(function(e){
      state.demo.status = 'not_connected';
      var s = $('demoAccountStatus');
      if (s) s.innerHTML = 'Demo account: <span class="pill">not connected</span> <span class="small muted">(deploy backend & set KALSHI_KEY_ID/KALSHI_PRIVATE_KEY, then open with <code>?api=&lt;backend&gt;/api</code>). Error: ' + esc(e.message || String(e)) + '</span>';
      renderDemoAccount();
    });
  }
  function renderDemoAccount() {
    var bEl = $('demoBalance'), pEl = $('demoPositions'), oEl = $('demoOrders');
    if (bEl) {
      if (state.demo.balance && state.demo.balance.balance != null) {
        var cents = Number(state.demo.balance.balance);
        bEl.innerHTML = '<b>' + fmt$(cents/100) + '</b> <span class="small muted">(available ' + fmt$((Number(state.demo.balance.available||0))/100) + ' · source: Kalshi demo /portfolio/balance)</span>';
      } else if (state.demo.status === 'backend_no_auth') {
        bEl.innerHTML = '<span class="muted">Backend reachable but auth not configured. Set env vars on server.</span>';
      } else {
        bEl.innerHTML = '<span class="muted">— not connected (SIMULATED portfolio shown above)</span>';
      }
    }
    if (pEl) {
      var pos = state.demo.positions && (state.demo.positions.market_positions || state.demo.positions.positions || []);
      if (Array.isArray(pos) && pos.length) {
        pEl.innerHTML = '<tr><th>Ticker</th><th>Position</th><th>Exposure</th><th>Realized P&amp;L</th></tr>' + pos.slice(0,15).map(function(p){
          return '<tr><td>'+esc(p.ticker||p.market_ticker||'')+'</td><td>'+esc(String(p.position||p.count||0))+'</td><td>'+esc(String(p.market_exposure ?? p.exposure ?? ''))+'</td><td>'+esc(String(p.realized_pnl ?? ''))+'</td></tr>';
        }).join('');
      } else {
        pEl.innerHTML = '<tr><th>Ticker</th><th>Position</th><th>Exposure</th><th>Realized P&amp;L</th></tr><tr><td colspan="4" class="muted">No demo positions (or not connected).</td></tr>';
      }
    }
    if (oEl) {
      var orders = state.demo.orders && (state.demo.orders.orders || []);
      if (Array.isArray(orders) && orders.length) {
        oEl.innerHTML = '<tr><th>Created</th><th>Ticker</th><th>Side</th><th>Price</th><th>Count</th><th>Status</th></tr>' + orders.slice(0,15).map(function(o){
          return '<tr><td class="small">'+esc((o.created_time||'').replace('T',' ').replace('Z',''))+'</td><td>'+esc(o.ticker||'')+'</td><td>'+esc((o.side||'')+' '+(o.action||''))+'</td><td>'+esc(String(o.yes_price ?? o.no_price ?? o.price ?? ''))+'</td><td>'+esc(String(o.count||o.remaining_count||''))+'</td><td>'+esc(o.status||'')+'</td></tr>';
        }).join('');
      } else {
        oEl.innerHTML = '<tr><th>Created</th><th>Ticker</th><th>Side</th><th>Price</th><th>Count</th><th>Status</th></tr><tr><td colspan="6" class="muted">No demo orders (or not connected).</td></tr>';
      }
    }
  }

  async function placeDemoOrder() {
    var msg = $('orderMsg'); if (msg) msg.textContent = 'Placing demo order...';
    var base = demoApiBase();
    var ticker = ($('orderTicker') && $('orderTicker').value) || state.selectedTicker;
    var side = ($('orderSide') && $('orderSide').value) || 'yes';
    var action = ($('orderAction') && $('orderAction').value) || 'buy';
    var count = Number(($('orderCount') && $('orderCount').value) || 1);
    var priceCents = Math.round(Number(($('orderPrice') && $('orderPrice').value) || 50));
    if (!ticker) { if (msg) msg.textContent = 'Select an event first.'; return; }
    // Kalshi v2 order payload (demo) — per OpenAPI create order. We pass through.
    var body = {
      ticker: ticker,
      action: action,            // buy/sell
      side: side,                // yes/no
      count: count,
      type: 'limit',
      yes_price: side === 'yes' ? priceCents : undefined,
      no_price: side === 'no' ? priceCents : undefined
    };
    // remove undefined
    Object.keys(body).forEach(function(k){ if (body[k] === undefined) delete body[k]; });
    try {
      var r = await fetch((base||'') + '/api/orders', { method:'POST', headers:{'Content-Type':'application/json'}, body: JSON.stringify(body) });
      var j = await r.json().catch(function(){ return {}; });
      if (!r.ok) {
        if (msg) msg.innerHTML = '<span class="down">Order rejected ('+r.status+')</span>: ' + esc((j && (j.error && (j.error.message||j.error) || j.detail || j.message)) || JSON.stringify(j)) + ' <span class="small muted">(Orders are gated by KALSHI_ALLOW_DEMO_ORDERS=1 on the server. Simulated trading still works.)</span>';
      } else {
        if (msg) msg.innerHTML = '<span class="up">Demo order submitted.</span> ' + esc(JSON.stringify(j.order || j).slice(0,240));
        refreshDemoAccount(true);
      }
    } catch (e) {
      if (msg) msg.innerHTML = '<span class="down">Order failed:</span> ' + esc(e.message || String(e)) + ' <span class="small muted">(Needs deployed backend + auth + KALSHI_ALLOW_DEMO_ORDERS=1)</span>';
    }
  }

  // -------- Local persistence --------
  function saveLocal(){
    try {
      localStorage.setItem('zencoryx1_state', JSON.stringify({
        bankroll: state.engine.bankroll, alerts: state.engine.alerts.length,
        trades: state.engine.trades.length, mode: state.mode, at: new Date().toISOString()
      }));
    } catch(e) {}
  }

  // expose a small hook for inline buttons
  window.ZencoryxUI = { refreshDemoAccount: refreshDemoAccount, placeDemoOrder: placeDemoOrder, tryLiveFetch: tryLiveFetch };

  document.addEventListener('DOMContentLoaded', init);
})();

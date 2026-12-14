/* Zencoryx1 dashboard app — live charts, 2 alert chats, order book, portfolio.
 * Data tiers (labeled in UI): SIMULATED engine only until live market response
 * mapping and verification are implemented. A successful network fetch alone
 * is never enough to display a LIVE badge.
 */
(function () {
  'use strict';
  var S = window.ZencoryxSim;
  var state = {
    engine: S.createEngine({ seed: 'zencoryx1-v1' }),
    selectedTicker: null, topicFilter: 'all', windowSec: 30, autoTrade: false,
    mode: 'SIMULATED', liveMarkets: null, timer: null
  };
  var $ = function (id) { return document.getElementById(id); };
  var fmt$ = function (v) { return '$' + Number(v).toFixed(2); };
  var fmtP = function (v) { return Number(v).toFixed(2); };
  var esc = function (s) { return String(s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); };

  function init() {
    if (!$('eventList')) return;
    state.selectedTicker = state.engine.events[0].ticker;
    bindControls(); renderTopics(); renderEvents(); renderStrategies(); renderTrades(); renderPortfolio(); renderResolutions();
    state.engine.on('alert', onAlert); state.engine.on('trade', onTrade); state.engine.on('resolve', onResolve);
    state.engine.on('tick', function () { renderLive(); });
    tryLiveFetch();
    state.timer = setInterval(function () {
      state.engine.step();
      if (state.autoTrade) S.runStrategies(state.engine);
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
    var rs = $('resolveSel'); if (rs) rs.addEventListener('click', function () { state.engine.resolveNow(state.selectedTicker); });
    var clr = $('clearChats'); if (clr) clr.addEventListener('click', function () { $('allChat').innerHTML = ''; $('roiChat').innerHTML = ''; });
    var apiBtn = $('connectApi'); if (apiBtn) apiBtn.addEventListener('click', tryLiveFetch);
  }
  function renderTopics() {
    var el = $('topicSummary'); if (!el) return;
    el.innerHTML = S.TOPICS.map(function (t) {
      var evs = state.engine.events.filter(function (e) { return e.topic === t; });
      var live = evs.filter(function (e) { return e.status === 'live'; }).length;
      var vol = evs.reduce(function (a, e) { return a + e.volume; }, 0);
      return '<div class="k"><span class="muted small">' + esc(S.TOPIC_LABEL[t]) + '</span><br><b>' + live + ' live (sim)</b><br><span class="small muted">Sim. vol ' + vol.toLocaleString() + '</span></div>';
    }).join('');
  }
  function renderEvents() {
    var el = $('eventList'); if (!el) return;
    var list = state.engine.events.filter(function (e) { return state.topicFilter === 'all' || e.topic === state.topicFilter; });
    list.sort(function (a, b) { return b.volume - a.volume; });
    el.innerHTML = list.map(function (e) {
      var sel = e.ticker === state.selectedTicker ? ' selected' : '';
      var res = e.status === 'resolved' ? '<span class="pill ' + e.result + '">' + e.result.toUpperCase() + '</span>' : '<span class="pill">SIMULATED</span>';
      return '<div class="event' + sel + '" data-ticker="' + e.ticker + '" role="button" tabindex="0"><div><b>' + esc(e.title) + '</b><br><span class="small muted">' + e.ticker + ' · ' + esc(S.TOPIC_LABEL[e.topic]) + ' · Sim. vol ' + e.volume.toLocaleString() + '</span></div><div style="text-align:right"><b>' + fmtP(e.price) + '</b> ' + res + '<br><span class="small muted">Sim. model ' + fmtP(e.modelProb) + '</span></div></div>';
    }).join('');
    el.querySelectorAll('.event').forEach(function (n) { n.addEventListener('click', function () { state.selectedTicker = n.getAttribute('data-ticker'); renderEvents(); drawChart(); renderBook(); }); });
  }
  function renderStrategies() {
    var el = $('strategyList'); if (!el) return;
    el.innerHTML = Object.keys(S.STRATEGIES).map(function (k) {
      var s = S.STRATEGIES[k], trs = state.engine.trades.filter(function (t) { return t.strategy === k; });
      var pnl = trs.reduce(function (a, t) { return a + (t.pnl || 0); }, 0);
      return '<div class="card"><h3>' + esc(s.label) + '</h3><p class="small muted">' + esc(s.desc) + '</p><p class="small">Trades: ' + trs.length + ' · Realized P&amp;L: <b>' + fmt$(pnl) + '</b></p></div>';
    }).join('');
  }
  function onAlert(a) { prependChat($('allChat'), a, false); if (a.highRoi) prependChat($('roiChat'), a, true); renderAlertsTable(); }
  function prependChat(ul, a, roi) {
    if (!ul) return;
    var li = document.createElement('li'), dir = a.delta >= 0 ? '▲ +' : '▼ ';
    var cats = (a.catalysts || []).map(function (c) { return '<a href="' + c.url + '" target="_blank" rel="noopener">' + esc(c.label) + '</a>'; }).join(' · ');
    li.innerHTML = '<time>' + new Date(a.time).toLocaleTimeString() + '</time> <b>' + dir + fmtP(Math.abs(a.delta)) + '</b> ' + esc(a.title) + '<br><span class="small muted">SIM · ' + fmtP(a.from) + ' → ' + fmtP(a.to) + ' · Model ' + fmtP(a.modelProb) + ' · Edge ' + (a.edge >= 0 ? '+' : '') + fmtP(a.edge) + ' · ROI ' + (a.roi * 100).toFixed(0) + '%</span>' + (roi ? '<br><span class="pill up">HIGH ROI (SIM)</span> ' : '') + '<span class="small">Topic sources (not causal proof): ' + cats + '</span>';
    ul.prepend(li); while (ul.children.length > 100) ul.removeChild(ul.lastChild);
  }
  function onTrade() { renderTrades(); renderPortfolio(); renderStrategies(); }
  function onResolve() { renderEvents(); renderResolutions(); renderTrades(); renderPortfolio(); }
  function renderLive() {
    var ev = state.engine.events.find(function (e) { return e.ticker === state.selectedTicker; });
    if (ev) { if ($('selTitle')) $('selTitle').textContent = ev.title; if ($('selPrice')) $('selPrice').textContent = fmtP(ev.price); if ($('selModel')) $('selModel').textContent = fmtP(ev.modelProb); }
    if ($('bankroll')) $('bankroll').textContent = fmt$(state.engine.bankroll);
    if ($('alertCount')) $('alertCount').textContent = String(state.engine.alerts.length);
    if ($('tradeCount')) $('tradeCount').textContent = String(state.engine.trades.length);
    if ($('modeBadge')) { $('modeBadge').textContent = 'SIMULATED'; $('modeBadge').className = 'badge sim'; }
    if ($('clock')) $('clock').textContent = new Date().toLocaleTimeString();
    renderEvents(); drawChart(); renderBook(); drawEquity();
  }
  function drawChart() {
    var c = $('priceChart'); if (!c) return;
    var ev = state.engine.events.find(function (e) { return e.ticker === state.selectedTicker; }); if (!ev) return;
    var ctx = c.getContext('2d'), W = c.width = c.clientWidth * 2, H = c.height = 560;
    ctx.clearRect(0, 0, W, H);
    var padL = 90, padR = 30, padT = 30, padB = 70, now = Date.now(), span = state.windowSec * 1000;
    var pts = ev.history.filter(function (h) { return h.t >= now - span; }); if (pts.length < 2) pts = ev.history.slice(-30);
    ctx.strokeStyle = '#243355'; ctx.fillStyle = '#9fb0d0'; ctx.font = '22px sans-serif';
    for (var i = 0; i <= 10; i++) { var y = padT + (H - padT - padB) * (i / 10); ctx.beginPath(); ctx.moveTo(padL, y); ctx.lineTo(W - padR, y); ctx.stroke(); ctx.fillText('$' + (1 - i / 10).toFixed(1), 10, y + 7); }
    ctx.fillText('SIMULATED · Price vs Time · ' + state.windowSec + 's · ' + ev.ticker, padL, 24);
    ctx.strokeStyle = '#00b67a'; ctx.lineWidth = 4; ctx.beginPath();
    pts.forEach(function (h, idx) { var x = padL + (W - padL - padR) * ((h.t - (now - span)) / span), yy = padT + (H - padT - padB) * (1 - h.p); if (!idx) ctx.moveTo(x, yy); else ctx.lineTo(x, yy); }); ctx.stroke();
    var last = pts[pts.length - 1]; if (last) { var lx = padL + (W - padL - padR) * ((last.t - (now - span)) / span), ly = padT + (H - padT - padB) * (1 - last.p); ctx.fillStyle = '#4ea7fc'; ctx.beginPath(); ctx.arc(lx, ly, 10, 0, 7); ctx.fill(); }
    ctx.fillStyle = '#9fb0d0'; ctx.fillText(new Date(now - span).toLocaleTimeString(), padL, H - 30); ctx.fillText(new Date(now).toLocaleTimeString(), W - padR - 120, H - 30);
  }
  function renderBook() {
    var ev = state.engine.events.find(function (e) { return e.ticker === state.selectedTicker; }), el = $('bookTable'); if (!el || !ev) return;
    var rows = ev.orderbook.asks.slice().reverse().map(function (a) { return '<tr><td>' + fmtP(a.price) + '</td><td>' + a.size + '</td><td>Ask</td></tr>'; }).join('') + ev.orderbook.bids.map(function (b) { return '<tr><td>' + fmtP(b.price) + '</td><td>' + b.size + '</td><td>Bid</td></tr>'; }).join('');
    el.innerHTML = '<tr><th>Price</th><th>Contracts available (sim)</th><th>Side</th></tr>' + rows + '<tr><td colspan="3" class="small muted">Sim spread ' + fmtP(ev.orderbook.spread) + ' · mid ' + fmtP(ev.price) + '</td></tr>';
  }
  function drawEquity() { var c = $('equityChart'); if (!c) return; var ctx = c.getContext('2d'), W = c.width = c.clientWidth * 2, H = c.height = 240, eq = state.engine.equity; ctx.clearRect(0,0,W,H); ctx.fillStyle='#9fb0d0'; ctx.fillText('SIMULATED equity: $'+state.engine.bankroll.toFixed(2),20,40); if(eq.length<2)return; var min=Math.min.apply(null,eq),max=Math.max.apply(null,eq); if(max===min)max=min+1; ctx.strokeStyle='#00b67a';ctx.lineWidth=4;ctx.beginPath();eq.forEach(function(v,i){var x=20+(W-40)*(i/(eq.length-1)),y=20+(H-40)*(1-(v-min)/(max-min));if(!i)ctx.moveTo(x,y);else ctx.lineTo(x,y);});ctx.stroke(); }
  function renderAlertsTable() { var el=$('alertsTable');if(!el)return;el.innerHTML='<tr><th>Time</th><th>Event</th><th>Swing</th><th>ROI (sim)</th><th>Topic source links (not causal proof)</th></tr>'+state.engine.alerts.slice(0,25).map(function(a){var cats=(a.catalysts||[]).map(function(c){return '<a href="'+c.url+'" target="_blank" rel="noopener">'+esc(c.label)+'</a>';}).join('<br>');return '<tr><td>'+new Date(a.time).toLocaleTimeString()+'</td><td>'+esc(a.title)+'</td><td>'+(a.delta>=0?'+':'')+fmtP(a.delta)+'</td><td>'+(a.roi*100).toFixed(0)+'%</td><td class="small">'+cats+'</td></tr>';}).join(''); }
  function renderTrades() { var el=$('tradesTable');if(!el)return;el.innerHTML='<tr><th>Time</th><th>Strategy</th><th>Event</th><th>Side</th><th>Price</th><th>Status</th><th>P&amp;L</th></tr>'+state.engine.trades.slice(0,40).map(function(t){return '<tr><td>'+new Date(t.time).toLocaleTimeString()+'</td><td>'+esc(t.strategy)+'</td><td>'+esc(t.ticker)+'</td><td>'+t.side.toUpperCase()+'</td><td>'+fmtP(t.price)+'</td><td>'+t.status+(t.result?' ('+t.result+')':'')+'</td><td>'+(t.pnl==null?'—':fmt$(t.pnl))+'</td></tr>';}).join(''); }
  function renderResolutions() { var el=$('resolutionsTable');if(!el)return;var res=state.engine.events.filter(function(e){return e.status==='resolved';});el.innerHTML='<tr><th>Event</th><th>Topic</th><th>Resolved</th><th>Outcome</th></tr>'+(res.length?res.map(function(e){return '<tr><td>'+esc(e.title)+'</td><td>'+esc(S.TOPIC_LABEL[e.topic])+'</td><td>'+new Date(e.resolvedAt).toLocaleString()+'</td><td><span class="pill '+e.result+'">SIM '+e.result.toUpperCase()+'</span></td></tr>';}).join(''):'<tr><td colspan="4" class="muted">No simulated resolutions yet.</td></tr>'); }
  function renderPortfolio() { var el=$('pnlByTopic');if(!el)return;el.innerHTML='<tr><th>Topic</th><th>Settled trades (sim)</th><th>P&amp;L (sim)</th></tr>'+S.TOPICS.map(function(t){var trs=state.engine.trades.filter(function(x){return x.topic===t&&x.pnl!=null;}),pnl=trs.reduce(function(a,x){return a+x.pnl;},0);return '<tr><td>'+esc(S.TOPIC_LABEL[t])+'</td><td>'+trs.length+'</td><td>'+fmt$(pnl)+'</td></tr>';}).join(''); }
  function tryLiveFetch() {
    var api = new URLSearchParams(location.search).get('api') || (($('apiUrl') && $('apiUrl').value.trim()) || '');
    var base = api ? api.replace(/\/$/, '') : 'https://external-api.demo.kalshi.co/trade-api/v2';
    fetch(base + '/markets?limit=5', { mode: 'cors' }).then(function(r){if(!r.ok)throw new Error('HTTP '+r.status);return r.json();}).then(function(j){
      state.mode='SIMULATED';state.liveMarkets=j;
      var n=$('liveNote');if(n)n.textContent='Kalshi demo API reachable, but response is not yet mapped to chart/event model. Dashboard remains SIMULATED; exchange values are not displayed.';
    }).catch(function(e){state.mode='SIMULATED';var n=$('liveNote');if(n)n.textContent='SIMULATED: live fetch unavailable ('+e.message+'). Deterministic simulator shown. A signed backend is not yet deployed.';});
  }
  function saveLocal(){try{localStorage.setItem('zencoryx1',JSON.stringify({bankroll:state.engine.bankroll,trades:state.engine.trades.length,alerts:state.engine.alerts.length,at:new Date().toISOString()}));}catch(e){}}
  document.addEventListener('DOMContentLoaded',init);
})();

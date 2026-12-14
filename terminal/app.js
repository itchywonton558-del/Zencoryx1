/* Zencoryx live terminal — reads the Supabase Edge Function `engine` (signed Kalshi demo proxy +
   monitoring engine). No secrets live in this file. All market data comes from the engine's
   snapshot of live Kalshi demo API responses; every row links to its official Kalshi source. */
(function () {
  'use strict';
  var API = 'https://feaxzaenefobyfiuyyur.supabase.co/functions/v1/engine';
  var TOPICS = [
    { id: 'all', label: 'All topics' },
    { id: 'gas', label: '⛽ Gas prices' },
    { id: 'elections', label: '▤ Elections' },
    { id: 'culture', label: '✦ Culture' },
    { id: 'crypto', label: '₿ Crypto' },
    { id: 'golf', label: '⛳ Golf' }
  ];
  var state = {
    snap: null, topic: 'all', selectedTicker: null, selectedSeries: null, selectedTitle: null,
    chartWindow: '1h', chartData: null, bookTicker: null, bookData: null,
    lastSnapAt: 0, loading: false, error: null, lastTickAt: 0
  };

  function $(id) { return document.getElementById(id); }
  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]; }); }
  function usd(n, d) { return n === null || n === undefined || isNaN(n) ? '—' : '$' + Number(n).toFixed(d === undefined ? 2 : d); }
  function cents(n) { return n === null || n === undefined || isNaN(n) ? '—' : Number(n).toFixed(2); }
  function pct(n) { return n === null || n === undefined || isNaN(n) ? '—' : (Number(n) * 100).toFixed(1) + '%'; }
  function num(n) { return n === null || n === undefined || isNaN(n) ? '—' : Number(n).toLocaleString(); }
  function timeShort(iso) {
    if (!iso) return '—';
    var d = new Date(iso);
    if (isNaN(d.getTime())) return '—';
    return d.toLocaleString(undefined, { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' });
  }
  function clock(iso) {
    if (!iso) return '—';
    var d = new Date(iso);
    if (isNaN(d.getTime())) return '—';
    return d.toLocaleTimeString();
  }
  function api(path) {
    return fetch(API + path, { cache: 'no-store' }).then(function (r) {
      return r.text().then(function (t) {
        var j = null; try { j = JSON.parse(t); } catch (e) { j = { ok: false, raw: t.slice(0, 200) }; }
        if (!r.ok) throw new Error('HTTP ' + r.status + ': ' + (j && (j.error || j.message) || t.slice(0, 120)));
        return j;
      });
    });
  }
  function setConn(ok, text) {
    var p = $('connPill'); if (!p) return;
    p.className = 'pill ' + (ok ? 'ok' : 'err');
    $('connText').textContent = text;
  }

  // ------------------------------------------------------------- snapshot load
  function loadSnapshot() {
    if (state.loading) return Promise.resolve();
    state.loading = true;
    return api('/snapshot').then(function (snap) {
      state.snap = snap; state.error = null; state.lastSnapAt = Date.now();
      setConn(true, 'live · engine ' + clock(snap.ts));
      renderAll();
      // opportunistic throttled engine tick so the page keeps producing data (server-side lock protects)
      if (Date.now() - state.lastTickAt > 55000) {
        state.lastTickAt = Date.now();
        fetch(API + '/tick?public=1', { cache: 'no-store' }).catch(function () {});
        fetch(API + '/catalog?public=1', { cache: 'no-store' }).catch(function () {});
      }
    }).catch(function (e) {
      state.error = String(e && e.message || e);
      setConn(false, 'snapshot error');
    }).finally(function () { state.loading = false; });
  }

  // ------------------------------------------------------------- helpers over snapshot
  function eventsFor(topic) {
    var s = state.snap; if (!s || !s.topics) return [];
    if (topic === 'all') {
      var out = [];
      TOPICS.slice(1).forEach(function (t) { (s.topics[t.id] || []).forEach(function (e) { out.push(Object.assign({ _topic: t.id }, e)); }); });
      out.sort(function (a, b) { return (Number(b.est_usd) || 0) - (Number(a.est_usd) || 0); });
      return out;
    }
    return (s.topics[topic] || []).map(function (e) { return Object.assign({ _topic: topic }, e); });
  }
  function marketCount(topic) {
    return eventsFor(topic).reduce(function (n, e) { return n + (e.markets ? e.markets.length : 0); }, 0);
  }
  function findMarket(ticker) {
    var s = state.snap; if (!s || !s.topics) return null;
    var found = null;
    Object.keys(s.topics).forEach(function (t) {
      (s.topics[t] || []).forEach(function (e) {
        (e.markets || []).forEach(function (m) { if (m.ticker === ticker) found = { market: m, event: e, topic: t }; });
      });
    });
    return found;
  }

  // ------------------------------------------------------------- render: header / KPIs
  function renderKpis() {
    var s = state.snap; if (!s) return;
    var totalMarkets = 0, trackedEvents = 0;
    TOPICS.slice(1).forEach(function (t) { totalMarkets += marketCount(t.id); });
    var topics = s.topics || {};
    Object.keys(topics).forEach(function (k) { trackedEvents += (topics[k] || []).length; });
    var a = s.alerts || {};
    $('kMarkets').textContent = totalMarkets || '0';
    $('kEvents').textContent = trackedEvents || '0';
    $('kAlerts').textContent = (a.total === null || a.total === undefined) ? (a.recent || []).length : a.total;
    $('kHighRoi').textContent = (a.high_roi_total === null || a.high_roi_total === undefined) ? (a.recent || []).filter(function (x) { return x.high_roi; }).length : a.high_roi_total;
    var sim = s.sim || {};
    var bank = sim.bankroll || {};
    $('kEquity').textContent = usd(bank.equity === undefined ? bank.cash : bank.equity, 2);
    $('kRealized').textContent = usd(sim.realized_pnl || 0, 2);
    $('kRealized').className = (Number(sim.realized_pnl) || 0) >= 0 ? 'up' : 'down';
    var demo = s.demo && s.demo.snapshot;
    var bal = demo && demo.balance && demo.balance.balance;
    $('kCash').textContent = (bal === null || bal === undefined) ? '—' : usd(bal / 100, 2);
    var lr = (s.engine && s.engine.last_run) || null;
    $('kLastRun').textContent = lr ? clock(lr.ts) : '—';
    $('provSource').textContent = (s.source || '') + '  ·  snapshot ' + (s.ts || '');
  }

  // ------------------------------------------------------------- render: topic tabs
  function renderTabs() {
    var el = $('topicTabs'); if (!el) return;
    el.innerHTML = TOPICS.map(function (t) {
      var n = t.id === 'all' ? marketCount('all') : marketCount(t.id);
      return '<button data-topic="' + t.id + '" class="' + (state.topic === t.id ? 'active' : '') + '">' + esc(t.label) + ' <span class="muted">(' + n + ')</span></button>';
    }).join('');
    Array.prototype.forEach.call(el.querySelectorAll('button'), function (b) {
      b.onclick = function () { state.topic = b.getAttribute('data-topic'); renderTabs(); renderEvents(); };
    });
  }

  // ------------------------------------------------------------- render: events & markets
  function marketRow(m, topic) {
    var basis = m.price_basis ? '<span class="tag" title="price basis">' + esc(m.price_basis) + '</span>' : '';
    var px = m.last_price !== null && m.last_price !== undefined ? Number(m.last_price).toFixed(2) : (m.mark !== null && m.mark !== undefined ? Number(m.mark).toFixed(2) + '*' : '—');
    var result = m.result ? ' <span class="tag ' + (m.result === 'yes' ? 'live' : 'sim') + '">' + esc(m.result) + '</span>' : '';
    return '<tr>' +
      '<td><a href="#" data-chart="' + esc(m.ticker) + '" data-series="' + esc(m.series_ticker || '') + '" class="mono" title="' + esc(m.title || '') + '">' + esc(m.ticker) + '</a>' + result + '</td>' +
      '<td>' + esc(m.yes_sub_title || m.title || '') + '</td>' +
      '<td class="num">' + px + ' ' + basis + '</td>' +
      '<td class="num">' + cents(m.yes_bid) + ' / ' + cents(m.yes_ask) + '</td>' +
      '<td class="num">' + cents(m.no_bid) + ' / ' + cents(m.no_ask) + '</td>' +
      '<td class="num">' + num(m.yes_bid_size) + ' / ' + num(m.yes_ask_size) + '</td>' +
      '<td class="num">' + num(m.volume) + '</td>' +
      '<td class="num">' + num(m.open_interest) + '</td>' +
      '<td><button class="btn ghost" data-book="' + esc(m.ticker) + '">book</button></td>' +
      '<td><a href="' + esc(m.source_url || ('https://external-api.demo.kalshi.co/trade-api/v2/markets/' + encodeURIComponent(m.ticker))) + '" target="_blank" rel="noopener">Kalshi API</a></td>' +
      '</tr>';
  }
  function renderEvents() {
    var el = $('eventsList'); if (!el) return;
    var evs = eventsFor(state.topic);
    if (!evs.length) {
      el.innerHTML = '<p class="muted">No tracked events yet for this filter. The catalog sweep runs automatically; refresh in a minute. <a href="#">Refresh now</a></p>';
      var a = el.querySelector('a'); if (a) a.onclick = function (ev) { ev.preventDefault(); loadSnapshot(); };
      return;
    }
    var html = '';
    evs.slice(0, 60).forEach(function (e) {
      var mk = (e.markets || []);
      var sources = (e.settlement_sources || []).filter(function (x) { return x && x.url && /^https?:\/\//.test(x.url); }).slice(0, 3);
      html += '<div class="event-group">' +
        '<div class="event-head"><b>' + esc(e.title || e.event_ticker) + '</b>' +
        '<span class="tag">' + esc(e._topic || state.topic) + '</span>' +
        '<span class="muted small mono">' + esc(e.event_ticker) + '</span>' +
        (e.est_usd !== null && e.est_usd !== undefined ? '<span class="chip">est. volume $' + num(Math.round(e.est_usd)) + '</span>' : '') +
        (e.close_time ? '<span class="muted small">closes ' + esc(timeShort(e.close_time)) + '</span>' : '') +
        '<a class="small" href="' + esc(e.source_url || ('https://external-api.demo.kalshi.co/trade-api/v2/events/' + encodeURIComponent(e.event_ticker))) + '" target="_blank" rel="noopener">Kalshi event API</a>' +
        sources.map(function (s) { return '<a class="small" href="' + esc(s.url) + '" target="_blank" rel="noopener">' + esc(s.name || 'settlement source') + '</a>'; }).join(' ') +
        '</div>';
      if (mk.length) {
        html += '<div class="scroll"><table><thead><tr>' +
          '<th>Ticker</th><th>Contract</th><th class="num">Price $</th><th class="num">YES bid/ask</th><th class="num">NO bid/ask</th>' +
          '<th class="num">Size bid/ask (contracts)</th><th class="num">Volume</th><th class="num">Open int.</th><th></th><th>Source</th>' +
          '</tr></thead><tbody>' + mk.map(function (m) { return marketRow(m, e._topic); }).join('') + '</tbody></table></div>';
      } else {
        html += '<p class="muted small">No markets captured for this event yet.</p>';
      }
      html += '</div>';
    });
    el.innerHTML = html;
    Array.prototype.forEach.call(el.querySelectorAll('[data-chart]'), function (a) {
      a.onclick = function (ev) {
        ev.preventDefault();
        selectMarket(a.getAttribute('data-chart'), a.getAttribute('data-series'));
      };
    });
    Array.prototype.forEach.call(el.querySelectorAll('[data-book]'), function (b) {
      b.onclick = function () { loadBook(b.getAttribute('data-book')); };
    });
  }

  // ------------------------------------------------------------- render: alert chats
  function alertMsg(a) {
    var dir = (a.delta || 0) >= 0 ? 'up' : 'down';
    var sign = (a.delta || 0) >= 0 ? '+' : '';
    var cats = (a.catalyst_urls || []).filter(function (c) { return c && c.url; }).slice(0, 4);
    return '<div class="msg ' + dir + '">' +
      '<div class="top"><span class="t">' + esc(clock(a.ts)) + '</span>' +
      '<span class="tag">' + esc(a.topic || '') + '</span>' +
      '<b>' + esc(a.event_title || a.title || a.event_ticker || a.ticker) + '</b>' +
      '<span class="tick">' + esc(a.ticker) + '</span></div>' +
      '<div class="top"><span class="move ' + dir + '">' + cents(a.from_price) + ' → ' + cents(a.to_price) + ' (' + sign + Number(a.delta || 0).toFixed(2) + ')</span>' +
      '<span class="chip">' + esc(a.basis === 'volume_confirmed' ? 'volume-confirmed move' : 'quiet move') + '</span>' +
      (a.model_side ? '<span class="chip side">model: ' + esc(String(a.model_side).toUpperCase()) + ' · edge ' + (a.edge === null || a.edge === undefined ? '—' : Number(a.edge).toFixed(2)) + ' · ROI ' + pct(a.roi) + '</span>' : '') +
      (a.high_roi ? '<span class="chip hot">HIGH ROI</span>' : '') +
      '</div>' +
      '<div class="why">Possible catalyst sources (not proof of cause): ' +
      (cats.length ? cats.map(function (c) { return '<a href="' + esc(c.url) + '" target="_blank" rel="noopener">' + esc(c.name || c.url) + '</a>'; }).join(' · ') : 'none captured') +
      ' · <a href="' + esc(a.source_url || '#') + '" target="_blank" rel="noopener">market source</a></div>' +
      '</div>';
  }
  function renderChats() {
    var s = state.snap; if (!s) return;
    var recent = (s.alerts && s.alerts.recent) || [];
    var allEl = $('chatAll'), roiEl = $('chatRoi');
    if (allEl) {
      allEl.innerHTML = recent.length ? recent.map(alertMsg).join('') :
        '<p class="muted small">No swings ≥ $0.10 recorded yet. The engine compares each poll against its stored baseline; a move of ±$0.10 in either direction posts here and in the High-ROI chat when the model score qualifies.</p>';
    }
    if (roiEl) {
      var roi = recent.filter(function (a) { return a.high_roi; });
      roiEl.innerHTML = roi.length ? roi.map(alertMsg).join('') :
        '<p class="muted small">No high-ROI alerts yet. Rule: volume-confirmed swings and edges where |model − price| ≥ edge_min and ROI ≥ roi_min (see rules below).</p>';
    }
    var m = (s.config && s.config.model) || {};
    var rulesEl = $('modelRules');
    if (rulesEl) {
      rulesEl.textContent = 'Alert threshold ±$' + Number(m.alert_threshold || 0.10).toFixed(2) +
        ' · edge_min ' + m.edge_min + ' · roi_min ' + pct(m.roi_min) +
        ' · quiet-move reversion k=' + m.k_revert + ' · volume-confirmed continuation k=' + m.k_cont +
        ' · volume confirmation ≥ ' + m.vol_confirm_contracts + ' contracts';
    }
  }

  // ------------------------------------------------------------- chart (X=time, Y=price, selectable window)
  var WINDOWS = [
    { id: '1m', label: '1 minute', secs: 60, interval: 1 },
    { id: '5m', label: '5 minutes', secs: 300, interval: 1 },
    { id: '15m', label: '15 minutes', secs: 900, interval: 1 },
    { id: '1h', label: '1 hour', secs: 3600, interval: 1 },
    { id: '6h', label: '6 hours', secs: 21600, interval: 1 },
    { id: '24h', label: '24 hours', secs: 86400, interval: 60 },
    { id: '7d', label: '7 days', secs: 604800, interval: 60 }
  ];
  function renderWindowOptions() {
    var sel = $('windowSel'); if (!sel) return;
    sel.innerHTML = WINDOWS.map(function (w) { return '<option value="' + w.id + '"' + (w.id === state.chartWindow ? ' selected' : '') + '>' + esc(w.label) + '</option>'; }).join('');
  }
  function selectMarket(ticker, series, title) {
    state.selectedTicker = ticker;
    state.selectedSeries = series || (ticker.split('-')[0] || '');
    state.selectedTitle = title || ticker;
    $('chartTitle').textContent = state.selectedTitle;
    $('chartTicker').textContent = ticker;
    loadChart();
    loadBook(ticker);
  }
  function loadChart() {
    if (!state.selectedTicker) return;
    var w = WINDOWS.filter(function (x) { return x.id === state.chartWindow; })[0] || WINDOWS[3];
    var ticker = state.selectedTicker;
    var series = state.selectedSeries || ticker.split('-')[0];
    $('chartNote').textContent = 'loading candles…';
    var candleP = api('/candles?ticker=' + encodeURIComponent(ticker) + '&series=' + encodeURIComponent(series) + '&interval=' + w.interval + '&hours=' + Math.max(w.secs / 3600, 0.05))
      .catch(function (e) { return { ok: false, error: String(e.message || e) }; });
    var tickP = api('/ticks?ticker=' + encodeURIComponent(ticker) + '&hours=' + Math.max(w.secs / 3600, 0.05))
      .catch(function () { return { ok: true, ticks: [] }; });
    Promise.all([candleP, tickP]).then(function (res) {
      var cd = res[0], tk = res[1];
      state.chartData = { candle: cd, ticks: tk, window: w };
      drawChart();
    });
  }
  function drawChart() {
    var svg = $('chart'); if (!svg) return;
    var data = state.chartData;
    var W = 900, H = 260, padL = 42, padR = 12, padT = 14, padB = 26;
    var parts = [];
    function x(t) { return padL + (t - tMin) / Math.max(1, (tMax - tMin)) * (W - padL - padR); }
    function y(p) { return padT + (1 - (p - pMin) / Math.max(1e-6, (pMax - pMin))) * (H - padT - padB); }
    var pts = [];
    var candles = (data && data.candle && data.candle.data && data.candle.data.candlesticks) || [];
    candles.forEach(function (c) {
      var p = c.price && (c.price.close_dollars || c.price.mean_dollars || c.price.previous_dollars);
      var v = p !== null && p !== undefined ? Number(p) : null;
      if (v === null || isNaN(v)) {
        var bid = c.yes_bid && c.yes_bid.close_dollars; var ask = c.yes_ask && c.yes_ask.close_dollars;
        if (bid !== null && bid !== undefined && ask !== null && ask !== undefined) v = (Number(bid) + Number(ask)) / 2;
      }
      if (v !== null && !isNaN(v)) pts.push({ t: Number(c.end_period_ts) * 1000, p: v, src: 'candle' });
    });
    var ticks = (data && data.ticks && data.ticks.ticks) || [];
    ticks.forEach(function (t) {
      var v = t.last_price !== null && t.last_price !== undefined ? Number(t.last_price) : (t.mark !== null && t.mark !== undefined ? Number(t.mark) : null);
      if (v !== null && !isNaN(v)) pts.push({ t: Date.parse(t.ts), p: v, src: 'tick' });
    });
    if (!pts.length) {
      svg.innerHTML = '<text x="20" y="40" fill="#8fa3bf" font-size="13">No price points for this window (no trades/candles returned by the demo API for this market).</text>';
      $('chartNote').textContent = data && data.candle && data.candle.error ? ('candles error: ' + data.candle.error) : 'no points in window';
      return;
    }
    pts.sort(function (a, b) { return a.t - b.t; });
    var tMin = pts[0].t, tMax = pts[pts.length - 1].t;
    if (tMax - tMin < 1000) tMax = tMin + 1000;
    var ps = pts.map(function (p) { return p.p; });
    var pMin = Math.max(0, Math.min.apply(null, ps) - 0.03), pMax = Math.min(1, Math.max.apply(null, ps) + 0.03);
    if (pMax - pMin < 0.12) { var mid = (pMax + pMin) / 2; pMin = Math.max(0, mid - 0.06); pMax = Math.min(1, mid + 0.06); }
    // grid
    for (var i = 0; i <= 4; i++) {
      var pv = pMin + (pMax - pMin) * i / 4;
      var yy = H - padB - (i / 4) * (H - padT - padB);
      parts.push('<line x1="' + padL + '" y1="' + yy.toFixed(1) + '" x2="' + (W - padR) + '" y2="' + yy.toFixed(1) + '" stroke="#1f2d44" stroke-width="1"/>');
      parts.push('<text x="4" y="' + (yy + 4).toFixed(1) + '" fill="#8fa3bf" font-size="10">$' + pv.toFixed(2) + '</text>');
    }
    var nT = 5;
    for (var k = 0; k <= nT; k++) {
      var tt = tMin + (tMax - tMin) * k / nT;
      var xx = padL + k / nT * (W - padL - padR);
      parts.push('<text x="' + xx.toFixed(1) + '" y="' + (H - 8) + '" fill="#8fa3bf" font-size="10" text-anchor="' + (k === 0 ? 'start' : (k === nT ? 'end' : 'middle')) + '">' + new Date(tt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: (data.window.secs <= 300 ? '2-digit' : undefined) }) + '</text>');
    }
    // polyline
    parts.push('<polyline fill="none" stroke="#3fa8ff" stroke-width="2" points="' + pts.map(function (p) { return x(p.t).toFixed(1) + ',' + y(p.p).toFixed(1); }).join(' ') + '"/>');
    pts.forEach(function (p) {
      if (p.src === 'tick') parts.push('<circle cx="' + x(p.t).toFixed(1) + '" cy="' + y(p.p).toFixed(1) + '" r="2.5" fill="#ffd27a"/>');
    });
    // alert annotations in window
    var alerts = ((state.snap && state.snap.alerts && state.snap.alerts.recent) || []).filter(function (a) { return a.ticker === state.selectedTicker; });
    alerts.forEach(function (a) {
      var t = Date.parse(a.ts); if (isNaN(t) || t < tMin || t > tMax) return;
      var px = x(t); var py = y(Number(a.to_price));
      var up = Number(a.delta) >= 0;
      parts.push('<line x1="' + px.toFixed(1) + '" y1="' + padT + '" x2="' + px.toFixed(1) + '" y2="' + (H - padB) + '" stroke="' + (up ? '#2ecc71' : '#ff5d5d') + '" stroke-dasharray="4 3" stroke-width="1"/>');
      parts.push('<circle cx="' + px.toFixed(1) + '" cy="' + py.toFixed(1) + '" r="4" fill="' + (up ? '#2ecc71' : '#ff5d5d') + '"/>');
      parts.push('<text x="' + (px + 5).toFixed(1) + '" y="' + (padT + 12 + (up ? 0 : 14)) + '" fill="' + (up ? '#7ff0a8' : '#ff9a9a') + '" font-size="10">' + (up ? '+' : '') + Number(a.delta).toFixed(2) + ' @ ' + clock(a.ts) + '</text>');
    });
    svg.setAttribute('viewBox', '0 0 ' + W + ' ' + H);
    svg.innerHTML = parts.join('');
    var note = [];
    note.push('Y = YES contract price in dollars · X = time (' + data.window.label + ' window)');
    note.push(candles.length + ' candles (' + (data.window.interval === 1 ? '1-minute' : '1-hour') + ' interval, Kalshi candlesticks API)');
    if (ticks.length) note.push(ticks.length + ' stored engine ticks (amber dots)');
    if (alerts.length) note.push(alerts.length + ' alert annotation(s)');
    $('chartNote').textContent = note.join(' · ');
    // catalyst annotations list under chart
    var cats = [];
    alerts.forEach(function (a) {
      (a.catalyst_urls || []).forEach(function (c) { if (c && c.url && !cats.some(function (x) { return x.url === c.url; })) cats.push({ name: c.name || c.url, url: c.url, alert: a }); });
    });
    $('chartCatalysts').innerHTML = cats.length ? ('<span class="muted small">Catalyst sources for alerts on this market (for manual review, not proof of cause): </span>' +
      cats.slice(0, 8).map(function (c) { return '<a href="' + esc(c.url) + '" target="_blank" rel="noopener" class="small">' + esc(c.name) + '</a>'; }).join(' · ')) :
      '<span class="muted small">No alerts recorded on this market in the selected window.</span>';
  }

  // ------------------------------------------------------------- orderbook
  function loadBook(ticker) {
    state.bookTicker = ticker;
    $('bookTicker').textContent = ticker;
    $('bookBody').innerHTML = '<p class="muted small">loading orderbook…</p>';
    api('/orderbook?ticker=' + encodeURIComponent(ticker) + '&depth=25').then(function (res) {
      state.bookData = res;
      drawBook();
    }).catch(function (e) {
      $('bookBody').innerHTML = '<p class="bad small">orderbook error: ' + esc(e.message || e) + '</p>';
    });
  }
  function drawBook() {
    var res = state.bookData; if (!res) return;
    var ob = (res.data && res.data.orderbook_fp) || {};
    var yes = (ob.yes_dollars || []).map(function (r) { return { p: Number(r[0]), c: Number(r[1]) }; });
    var no = (ob.no_dollars || []).map(function (r) { return { p: Number(r[0]), c: Number(r[1]) }; });
    // YES asks are derived from NO bids: yes ask price = 1 - no bid price, same contracts
    var asks = no.map(function (r) { return { p: Math.round((1 - r.p) * 100) / 100, c: r.c }; }).sort(function (a, b) { return a.p - b.p; });
    var bids = yes.slice().sort(function (a, b) { return b.p - a.p; });
    var maxC = 1;
    bids.concat(asks).forEach(function (r) { if (r.c > maxC) maxC = r.c; });
    function side(rows, cls, empty) {
      if (!rows.length) return '<tr><td colspan="3" class="muted small">' + empty + '</td></tr>';
      return rows.slice(0, 14).map(function (r) {
        return '<tr><td class="num">$' + r.p.toFixed(2) + '</td><td class="num">' + num(r.c) + '</td><td><div class="depth-bar ' + cls + '" style="width:' + Math.max(2, Math.round(r.c / maxC * 100)) + '%"></div></td></tr>';
      }).join('');
    }
    var sum = res.summary || {};
    $('bookBody').innerHTML =
      '<div class="rowline small muted" style="margin-bottom:6px">' +
      '<span>Best YES bid <b>' + (sum.best_yes_bid !== null && sum.best_yes_bid !== undefined ? '$' + Number(sum.best_yes_bid).toFixed(2) : '—') + '</b> × ' + num(sum.best_yes_bid_size) + ' contracts</span>' +
      '<span>Best YES ask <b>' + (sum.best_yes_ask !== null && sum.best_yes_ask !== undefined ? '$' + Number(sum.best_yes_ask).toFixed(2) : '—') + '</b> × ' + num(sum.best_yes_ask_size) + ' contracts</span>' +
      '</div>' +
      '<div class="book">' +
      '<div><h3>Bids — buy YES (contracts available at price)</h3><table><thead><tr><th class="num">Price</th><th class="num">Contracts</th><th>Depth</th></tr></thead><tbody>' + side(bids, '', 'No YES bids') + '</tbody></table></div>' +
      '<div><h3>Asks — buy NO / sell YES (YES ask = 1 − NO bid)</h3><table><thead><tr><th class="num">Price</th><th class="num">Contracts</th><th>Depth</th></tr></thead><tbody>' + side(asks, 'no', 'No NO bids (no YES asks)') + '</tbody></table></div>' +
      '</div>' +
      '<p class="small muted" style="margin:6px 0 0">Raw Kalshi orderbook (bids only, ascending; best last): <span class="mono">yes ' + yes.length + ' levels · no ' + no.length + ' levels</span> · <a href="' + esc(res.source || '#') + '" target="_blank" rel="noopener">source</a> · update via <button class="btn ghost" id="bookReload" style="padding:1px 8px">reload</button></p>';
    var rb = $('bookReload'); if (rb) rb.onclick = function () { if (state.bookTicker) loadBook(state.bookTicker); };
  }

  // ------------------------------------------------------------- portfolio (sim + demo account)
  function renderPortfolio() {
    var s = state.snap; if (!s) return;
    var sim = s.sim || {}; var bank = sim.bankroll || {};
    var html = '<div class="rowline" style="margin-bottom:8px">' +
      '<span class="chip">sim start ' + usd(bank.start || 0, 2) + '</span>' +
      '<span class="chip">sim cash ' + usd(bank.cash || 0, 2) + '</span>' +
      '<span class="chip">sim equity ' + usd(bank.equity === undefined ? bank.cash : bank.equity, 2) + '</span>' +
      '<span class="chip">realized P&L ' + usd(sim.realized_pnl || 0, 2) + '</span>' +
      '<span class="chip">open trades ' + (sim.open_count || 0) + '</span>' +
      '</div>';
    // strategies
    var st = sim.strategies || [];
    html += '<h3>Strategies by trade type (paper)</h3><div class="scroll"><table><thead><tr><th>Strategy</th><th>Trade type</th><th class="num">Trades</th><th class="num">Open</th><th class="num">Closed</th><th class="num">Wins</th><th class="num">Losses</th><th class="num">Win rate</th><th class="num">Realized P&L</th><th class="num">Avg P&L</th><th>YES/NO</th><th>By topic</th></tr></thead><tbody>' +
      (st.length ? st.map(function (x) {
        return '<tr><td class="mono">' + esc(x.strategy) + '</td><td>' + esc(x.trade_type) + '</td><td class="num">' + x.trades + '</td><td class="num">' + x.open + '</td><td class="num">' + x.closed + '</td><td class="num">' + x.wins + '</td><td class="num">' + x.losses + '</td><td class="num">' + (x.win_rate === null ? '—' : pct(x.win_rate)) + '</td><td class="num ' + ((x.pnl || 0) >= 0 ? 'up' : 'down') + '">' + usd(x.pnl || 0, 2) + '</td><td class="num">' + (x.avg_pnl === null ? '—' : usd(x.avg_pnl, 2)) + '</td><td>' + (x.by_side ? (x.by_side.yes || 0) + '/' + (x.by_side.no || 0) : '—') + '</td><td class="small">' + esc(Object.keys(x.by_topic || {}).map(function (k) { return k + ':' + x.by_topic[k]; }).join(', ')) + '</td></tr>';
      }).join('') : '<tr><td colspan="12" class="muted small">No paper trades yet — they open automatically when a ≥ $0.10 swing is detected.</td></tr>') +
      '</tbody></table></div>';
    // open trades
    var open = sim.open || [];
    html += '<h3>Open paper trades</h3><div class="scroll"><table><thead><tr><th>Opened</th><th>Strategy</th><th>Ticker</th><th>Side</th><th class="num">Contracts</th><th class="num">Entry</th><th class="num">Cost</th><th>Note</th><th>Source</th></tr></thead><tbody>' +
      (open.length ? open.map(function (t) {
        return '<tr><td>' + esc(timeShort(t.entry_ts)) + '</td><td class="mono">' + esc(t.strategy) + '</td><td class="mono">' + esc(t.ticker) + '</td><td>' + esc(String(t.side || '').toUpperCase()) + '</td><td class="num">' + num(t.contracts) + '</td><td class="num">' + cents(t.entry_price) + '</td><td class="num">' + usd(t.cost, 2) + '</td><td class="small">' + esc(t.note || '') + '</td><td><a href="' + esc(t.source_url || '#') + '" target="_blank" rel="noopener">source</a></td></tr>';
      }).join('') : '<tr><td colspan="9" class="muted small">No open paper trades.</td></tr>') +
      '</tbody></table></div>';
    var closed = sim.closed || [];
    html += '<h3>Closed / settled paper trades</h3><div class="scroll"><table><thead><tr><th>Closed</th><th>Strategy</th><th>Ticker</th><th>Side</th><th class="num">Entry</th><th class="num">Exit</th><th class="num">P&L</th><th>Reason</th><th>Source</th></tr></thead><tbody>' +
      (closed.length ? closed.map(function (t) {
        var p = Number(t.pnl) || 0;
        return '<tr><td>' + esc(timeShort(t.exit_ts)) + '</td><td class="mono">' + esc(t.strategy) + '</td><td class="mono">' + esc(t.ticker) + '</td><td>' + esc(String(t.side || '').toUpperCase()) + '</td><td class="num">' + cents(t.entry_price) + '</td><td class="num">' + cents(t.exit_price) + '</td><td class="num ' + (p >= 0 ? 'up' : 'down') + '">' + usd(p, 2) + '</td><td>' + esc(t.exit_reason || '') + '</td><td><a href="' + esc(t.source_url || '#') + '" target="_blank" rel="noopener">source</a></td></tr>';
      }).join('') : '<tr><td colspan="9" class="muted small">No closed paper trades yet.</td></tr>') +
      '</tbody></table></div>';
    $('portfolioBody').innerHTML = html;
  }
  function renderDemoAccount() {
    var s = state.snap; if (!s) return;
    var snap = s.demo && s.demo.snapshot;
    var el = $('demoBody'); if (!el) return;
    if (!snap) { el.innerHTML = '<p class="muted small">No demo account snapshot yet — the engine saves one on each tick.</p>'; return; }
    var bal = snap.balance || {};
    var pos = (snap.positions && snap.positions.market_positions) || [];
    var fills = (snap.fills && snap.fills.fills) || [];
    var orders = (snap.orders && snap.orders.orders) || [];
    var bd = bal.balance_breakdown || [];
    var shardTxt = bd.length ? bd.map(function (b) { return 's' + b.exchange_index + ' ' + usd(Number(b.balance), 2); }).join(' · ') : '';
    var html = '<div class="rowline" style="margin-bottom:8px">' +
      '<span class="chip">cash ' + (bal.balance === undefined ? '—' : usd(bal.balance / 100, 2)) + '</span>' +
      (shardTxt ? '<span class="chip" title="exchange shards: 0 default, 1 combos, 2 crypto+commodities, 3 sports (tennis/baseball/basketball) — https://docs.kalshi.com/getting_started/exchange_sharding">shards: ' + esc(shardTxt) + '</span>' : '') +
      (bal.portfolio_value !== undefined ? '<span class="chip">portfolio value ' + usd(bal.portfolio_value / 100, 2) + '</span>' : '') +
      '<span class="chip">positions ' + pos.length + '</span><span class="chip">fills ' + fills.length + '</span><span class="chip">orders ' + orders.length + '</span>' +
      '<span class="muted small">snapshot ' + esc(clock(snap.ts)) + ' · <a href="https://demo.kalshi.co/portfolio" target="_blank" rel="noopener">demo.kalshi.co</a></span></div>';
    html += '<h3>Positions (demo account)</h3><div class="scroll"><table><thead><tr><th>Ticker</th><th class="num">Net position</th><th class="num">Exposure $</th><th class="num">Realized P&L</th><th class="num">Fees</th><th>Updated</th><th>Source</th></tr></thead><tbody>' +
      (pos.length ? pos.map(function (p) {
        return '<tr><td class="mono">' + esc(p.ticker) + '</td><td class="num">' + num(p.position_fp !== undefined ? p.position_fp : p.position) + '</td><td class="num">' + esc(p.market_exposure_dollars !== undefined ? p.market_exposure_dollars : (p.market_exposure || '—')) + '</td><td class="num">' + esc(p.realized_pnl_dollars !== undefined ? p.realized_pnl_dollars : (p.realized_pnl || '—')) + '</td><td class="num">' + esc(p.fees_paid_dollars !== undefined ? p.fees_paid_dollars : '—') + '</td><td class="small">' + esc(timeShort(p.last_updated_ts)) + '</td><td><a href="https://external-api.demo.kalshi.co/trade-api/v2/markets/' + encodeURIComponent(p.ticker) + '" target="_blank" rel="noopener">market API</a></td></tr>';
      }).join('') : '<tr><td colspan="7" class="muted small">No open positions in the demo account.</td></tr>') +
      '</tbody></table></div>';
    html += '<h3>Fills (demo account)</h3><div class="scroll"><table><thead><tr><th>Time</th><th>Ticker</th><th>Side</th><th class="num">Count</th><th class="num">YES price</th><th class="num">NO price</th><th class="num">Fee</th><th>Order</th></tr></thead><tbody>' +
      (fills.length ? fills.slice(0, 60).map(function (f) {
        return '<tr><td class="small">' + esc(timeShort(f.created_time || f.ts)) + '</td><td class="mono">' + esc(f.ticker) + '</td><td>' + esc(f.outcome_side || f.action || '') + ' ' + esc(f.book_side || '') + '</td><td class="num">' + esc(f.count_fp !== undefined ? f.count_fp : f.count) + '</td><td class="num">' + esc(f.yes_price_dollars !== undefined ? f.yes_price_dollars : (f.yes_price !== undefined ? (f.yes_price / 100) : '—')) + '</td><td class="num">' + esc(f.no_price_dollars !== undefined ? f.no_price_dollars : (f.no_price !== undefined ? (f.no_price / 100) : '—')) + '</td><td class="num">' + esc(f.fee_cost !== undefined ? f.fee_cost : '—') + '</td><td class="mono small">' + esc(f.order_id || '') + '</td></tr>';
      }).join('') : '<tr><td colspan="8" class="muted small">No fills yet in the demo account.</td></tr>') +
      '</tbody></table></div>';
    html += '<h3>Orders placed by the engine (V2 endpoint)</h3><div class="scroll"><table><thead><tr><th>Time</th><th>Ticker</th><th>Side</th><th class="num">Contracts</th><th class="num">Limit</th><th class="num">Filled</th><th class="num">Avg fill</th><th>Status</th><th>Kalshi order</th><th>Source</th></tr></thead><tbody>' +
      ((s.demo.orders || []).length ? s.demo.orders.map(function (o) {
        return '<tr><td class="small">' + esc(timeShort(o.created_at)) + '</td><td class="mono">' + esc(o.ticker) + '</td><td>' + esc(String(o.side || '').toUpperCase()) + ' ' + esc(o.book_side || '') + '</td><td class="num">' + esc(o.contracts) + '</td><td class="num">' + cents(o.limit_price) + '</td><td class="num">' + esc(o.fill_count) + '</td><td class="num">' + (o.avg_fill_price === null || o.avg_fill_price === undefined ? '—' : Number(o.avg_fill_price).toFixed(4)) + '</td><td>' + esc(o.status) + (o.note ? ' <span class="muted small">' + esc(o.note) + '</span>' : '') + '</td><td class="mono small">' + esc(o.kalshi_order_id || '—') + '</td><td><a href="' + esc(o.ticker ? 'https://external-api.demo.kalshi.co/trade-api/v2/markets/' + encodeURIComponent(o.ticker) : '#') + '" target="_blank" rel="noopener">market</a></td></tr>';
      }).join('') : '<tr><td colspan="10" class="muted small">No demo orders placed by the engine yet (real-order placement is gated by the engine config and only triggers on high-ROI alerts).</td></tr>') +
      '</tbody></table></div>';
    el.innerHTML = html;
  }

  // ------------------------------------------------------------- resolutions + runs
  function renderResolutions() {
    var s = state.snap; if (!s) return;
    var el = $('resolutionsBody'); if (!el) return;
    var rows = s.resolutions || [];
    el.innerHTML = '<div class="scroll"><table><thead><tr><th>Recorded</th><th>Topic</th><th>Ticker</th><th>Market</th><th>Result</th><th>Status</th><th>Resolved</th><th>Source</th></tr></thead><tbody>' +
      (rows.length ? rows.map(function (r) {
        return '<tr><td class="small">' + esc(timeShort(r.recorded_at)) + '</td><td>' + esc(r.topic || '') + '</td><td class="mono">' + esc(r.ticker) + '</td><td>' + esc(r.title || '') + '</td><td><b class="' + (r.result === 'yes' ? 'up' : 'down') + '">' + esc(String(r.result || '').toUpperCase()) + '</b></td><td>' + esc(r.status || '') + '</td><td class="small">' + esc(timeShort(r.resolved_ts)) + '</td><td><a href="' + esc(r.source_url || '#') + '" target="_blank" rel="noopener">Kalshi API</a></td></tr>';
      }).join('') : '<tr><td colspan="8" class="muted small">No resolved tracked markets recorded yet. The engine records YES/NO results as soon as Kalshi reports them on a tracked market.</td></tr>') +
      '</tbody></table></div>';
  }
  function renderRuns() {
    var s = state.snap; if (!s) return;
    var el = $('runsBody'); if (!el) return;
    var runs = (s.engine && s.engine.runs) || [];
    var sweep = (s.engine && s.engine.sweep) || {};
    el.innerHTML = '<div class="muted small" style="margin-bottom:6px">catalog state: <span class="mono">' + esc(JSON.stringify(sweep)) + '</span></div>' +
      '<div class="scroll"><table><thead><tr><th>Time</th><th>OK</th><th>Action</th><th class="num">Markets</th><th class="num">Ticks</th><th class="num">Alerts</th><th class="num">High-ROI</th><th class="num">Sim open</th><th class="num">Sim close</th><th class="num">Demo orders</th><th class="num">Resolved</th><th class="num">Balance $</th><th class="num">Sim equity</th><th>Note</th></tr></thead><tbody>' +
      (runs.length ? runs.map(function (r) {
        return '<tr><td class="small">' + esc(clock(r.ts)) + '</td><td>' + (r.ok ? '✓' : '✗') + '</td><td>' + esc(r.action || '') + '</td><td class="num">' + (r.markets_seen === null || r.markets_seen === undefined ? '—' : r.markets_seen) + '</td><td class="num">' + (r.ticks_written === null || r.ticks_written === undefined ? '—' : r.ticks_written) + '</td><td class="num">' + (r.alerts_new || 0) + '</td><td class="num">' + (r.high_roi_new || 0) + '</td><td class="num">' + (r.sim_trades_opened || 0) + '</td><td class="num">' + (r.sim_trades_closed || 0) + '</td><td class="num">' + (r.demo_orders_placed || 0) + '</td><td class="num">' + (r.resolutions_new || 0) + '</td><td class="num">' + (r.balance_cents === null || r.balance_cents === undefined ? '—' : (r.balance_cents / 100).toFixed(2)) + '</td><td class="num">' + (r.sim_equity === null || r.sim_equity === undefined ? '—' : Number(r.sim_equity).toFixed(2)) + '</td><td class="small">' + esc((r.note || r.error || '').slice(0, 160)) + '</td></tr>';
      }).join('') : '<tr><td colspan="14" class="muted small">No engine runs yet.</td></tr>') +
      '</tbody></table></div>';
  }
  function renderAll() {
    renderKpis(); renderTabs(); renderEvents(); renderChats(); renderPortfolio(); renderDemoAccount(); renderResolutions(); renderRuns();
    if (state.selectedTicker) loadChart();
  }

  // ------------------------------------------------------------- boot
  function boot() {
    $('refreshBtn').onclick = function () { loadSnapshot(); };
    renderWindowOptions();
    var sel = $('windowSel');
    if (sel) sel.onchange = function () { state.chartWindow = sel.value; loadChart(); };
    $('chartTitle').textContent = 'Select a market from any topic or click a ticker to chart it';
    $('modelRules').textContent = '';
    setConn(false, 'connecting…');
    // first: fetch snapshot; the engine was primed by the catalog/tick calls (public, throttled)
    loadSnapshot().then(function () {
      // auto-pick the most active tracked market for the chart if none selected
      if (!state.selectedTicker && state.snap) {
        var best = null;
        TOPICS.slice(1).forEach(function (t) {
          (eventsFor(t.id)).forEach(function (e) { (e.markets || []).forEach(function (m) { if (!best || (Number(m.volume) || 0) > (Number(best.market.volume) || 0)) best = { market: m, event: e }; }); });
        });
        if (best && best.market) selectMarket(best.market.ticker, best.market.series_ticker || best.event.series_ticker || '', best.event.title + ' — ' + (best.market.yes_sub_title || best.market.title || best.market.ticker));
        else if (best && best.event) selectMarket(best.event.event_ticker, best.event.series_ticker || '', best.event.title);
      }
    });
    setInterval(function () { if (!document.hidden) loadSnapshot(); }, 20000);
    setInterval(function () { if (!document.hidden && state.selectedTicker) loadChart(); }, 45000);
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot); else boot();
})();

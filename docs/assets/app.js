/* Zencoryx1 dashboard app
 * - SIMULATED mode: deterministic local engine (docs/assets/sim.js). Always works.
 * - LIVE mode: polls Kalshi demo public market data (read-only) and maps it into the
 *   same UI. Live mode is only activated after a successful fetch + parse.
 * - Portfolio/trade actions: only via configured signed backend (never expose key in browser).
 *
 * Official sources (verified 2026-12-14):
 * - API environments: https://docs.kalshi.com/getting_started/api_environments
 * - Auth/signing:     https://docs.kalshi.com/getting_started/quick_start_authenticated_requests
 * - Get Markets:      https://docs.kalshi.com/api-reference/market/get-markets
 * - Get Orderbook:    https://docs.kalshi.com/api-reference/market/get-market-orderbook
 * - Get Balance:      https://docs.kalshi.com/api-reference/portfolio/get-balance
 *
 * No secrets are stored here. No values are fabricated.
 */
(function () {
  'use strict';
  var S = window.ZencoryxSim;
  var TOPIC_RULES = [
    { topic: 'gas',      re: /\b(gas|gasoline|nat\s?gas|natural gas|crude|oil|diesel|fuel|wti|brent|opec|energy price|pump price|heating oil|jet fuel|rbob|aaa gas)\b/i },
    { topic: 'elections',re: /\b(election|president|presidential|senate|senator|governor|congress|house race|vote|voter|ballot|primary|nominee|runoff|mayor|parliament|polling|electoral|gop|democrat|republican|trump|biden|harris|vance|newsom|desantis|pence|rfk|cabinet|supreme court pick|impeach|popular vote|electoral college|midterm|speaker)\b/i },
    { topic: 'culture',  re: /\b(culture|movie|film|box office|music|album|song|celebrity|tv\b|television|streaming|netflix|oscars?|grammy|emmy|billboard|taylor swift|pop culture|award show|super bowl halftime|kendrick|drake|beyonce|kardashian|tiktok|youtube|disney|marvel|hollywood|grammys|golden globe|bafta|cannes|vma|mtv|sundance)\b/i },
    { topic: 'crypto',   re: /\b(crypto|bitcoin|\bbtc\b|ethereum|\beth\b|solana|\bsol\b|xrp|doge|token|defi|blockchain|coinbase|binance|stablecoin|memecoin|satoshi|ether|usdt|usdc|microstrategy)\b/i },
    { topic: 'golf',     re: /\b(golf|\bpga\b|\blpga\b|masters tournament|us open|british open|open championship|ryder cup|liv golf|leaderboard|birdie|bogey|scheffler|mcilroy|koepka|rahm|spieth|woods|augusta|hole-in-one)\b/i }
  ];

  var state = {
    engine: S.createEngine({ seed: 'zencoryx1-v1' }),
    selectedTicker: null,
    topicFilter: 'all',
    windowSec: 30,
    autoTrade: false,
    mode: 'SIMULATED',           // SIMULATED | LIVE_PUBLIC | LIVE_BACKEND
    liveMarkets: [],             // mapped live markets
    liveEvents: [],
    liveLastFetch: null,
    liveError: null,
    pollTimer: null,
    simTimer: null,
    balance: null,
    positions: null,
    orders: null,
    apiBase: null,               // backend base (ending without /) or null
    directDemo: 'https://external-api.demo.kalshi.co/trade-api/v2'
  };

  var $ = function (id) { return document.getElementById(id); };
  var fmt$ = function (v) { return '$' + Number(v).toFixed(2); };
  var fmtP = function (v) { return Number(v).toFixed(2); };
  var esc = function (s) { return String(s == null ? '' : s).replace(/[&<>\"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); };
  var num = function (n) { var x = Number(n); return Number.isFinite(x) ? x : null; };

  function nowIso() { return new Date().toISOString(); }
  function fmtTime(isoOrMs) { try { return new Date(isoOrMs).toLocaleTimeString(); } catch (e) { return String(isoOrMs); } }
  function fmtDate(isoOrMs) { try { return new Date(isoOrMs).toLocaleString(); } catch (e) { return String(isoOrMs); } }

  function topicForMarket(m) {
    var hay = [m.title, m.subtitle, m.yes_sub_title, m.no_sub_title, m.event_ticker, m.ticker, m.category, m.series_ticker].filter(Boolean).join(' ');
    for (var i = 0; i < TOPIC_RULES.length; i++) { if (TOPIC_RULES[i].re.test(hay)) return TOPIC_RULES[i].topic; }
    return null;
  }

  function parsePrice(m) {
    // Prefer dollar strings per official schema; fall back to cent fields.
    var candidates = [m.yes_ask_dollars, m.last_price_dollars, m.yes_bid_dollars, m.previous_price_dollars];
    for (var i = 0; i < candidates.length; i++) {
      var v = num(candidates[i]);
      if (v !== null && v >= 0 && v <= 1) return v;
    }
    var cents = [m.yes_ask, m.last_price, m.yes_bid, m.previous_price];
    for (var j = 0; j < cents.length; j++) {
      var c = num(cents[j]);
      if (c !== null && c >= 0 && c <= 100) return c / 100;
    }
    return null;
  }

  function parseVolume(m) {
    var v = num(m.volume_fp); if (v !== null) return v;
    v = num(m.volume); if (v !== null) return v;
    return 0;
  }
  function parseVolume24h(m) {
    var v = num(m.volume_24h_fp); if (v !== null) return v;
    v = num(m.volume_24h); if (v !== null) return v;
    return 0;
  }
  function parseOI(m) {
    var v = num(m.open_interest_fp); if (v !== null) return v;
    v = num(m.open_interest); if (v !== null) return v;
    return null;
  }

  function marketStatusLabel(m) {
    var s = String(m.status || '').toLowerCase();
    var result = String(m.result || '').toLowerCase();
    if (s === 'finalized' || s === 'settled' || s === 'determined') {
      return result === 'yes' ? 'resolved_yes' : result === 'no' ? 'resolved_no' : 'resolved';
    }
    if (s === 'active' || s === 'open') return 'live';
    if (s === 'closed') return 'closed';
    if (s === 'initialized' || s === 'inactive') return s || 'unknown';
    return s || 'unknown';
  }

  function toLiveEvent(m) {
    var topic = topicForMarket(m);
    var price = parsePrice(m);
    var vol = parseVolume(m);
    var vol24 = parseVolume24h(m);
    var status = marketStatusLabel(m);
    var result = (String(m.result || '').toLowerCase() === 'yes' || String(m.result || '').toLowerCase() === 'no') ? String(m.result).toLowerCase() : null;
    return {
      ticker: m.ticker,
      eventTicker: m.event_ticker || '',
      seriesTicker: m.series_ticker || '',
      topic: topic,
      title: m.title || m.ticker,
      subtitle: m.subtitle || '',
      price: price,
      prevPrice: price,
      history: price !== null ? [{ t: Date.now(), p: price }] : [],
      volume: vol,
      volume24h: vol24,
      openInterest: parseOI(m),
      modelProb: null, // no model for live real data; ROI chat uses explicit "no model" label
      volatility: 0,
      status: status,
      result: result,
      resolvedAt: m.settlement_ts || m.updated_time || null,
      orderbook: { bids: [], asks: [], spread: null, source: 'none' },
      swings: [],
      closeTime: m.close_time || null,
      lastPriceDollars: m.last_price_dollars || null,
      yesBidDollars: m.yes_bid_dollars || null,
      yesAskDollars: m.yes_ask_dollars || null,
      noBidDollars: m.no_bid_dollars || null,
      noAskDollars: m.no_ask_dollars || null,
      rawStatus: m.status || '',
      url: 'https://kalshi.com/markets/' + encodeURIComponent(m.ticker || ''),
      source: 'kalshi-demo'
    };
  }

  function mergeLiveMarkets(markets) {
    var byTicker = {};
    state.liveMarkets.forEach(function (e) { byTicker[e.ticker] = e; });
    var next = [];
    markets.forEach(function (m) {
      var topic = topicForMarket(m);
      if (!topic) return; // STRICT: only the 5 topics
      var ev = toLiveEvent(m);
      var prev = byTicker[ev.ticker];
      if (prev) {
        ev.history = prev.history || [];
        ev.prevPrice = prev.price;
        if (ev.price !== null) {
          var last = ev.history.length ? ev.history[ev.history.length - 1] : null;
          if (!last || last.p !== ev.price || (Date.now() - last.t) > 5000) {
            ev.history.push({ t: Date.now(), p: ev.price });
          }
        }
        if (ev.history.length > 2000) ev.history = ev.history.slice(-2000);
        ev.swings = prev.swings || [];
        ev.orderbook = prev.orderbook || ev.orderbook;
      }
      // detect swing vs 5-tick-ago reference (same rule shape as sim, but on real prices)
      if (ev.price !== null && ev.history.length >= 2) {
        var refIdx = Math.max(0, ev.history.length - 6);
        var ref = ev.history[refIdx].p;
        var delta = round4(ev.price - ref);
        if (Math.abs(delta) >= 0.10) {
          // avoid spamming the same swing every poll: only emit if last alert for this ticker was > 30s ago or delta changed sign/magnitude meaningfully
          var lastA = ev.swings.length ? ev.swings[0] : null;
          var shouldEmit = !lastA || (Date.now() - new Date(lastA.time).getTime() > 30000) || (Math.sign(lastA.delta) !== Math.sign(delta));
          if (shouldEmit) {
            var alert = {
              id: 'L' + Date.now() + '-' + ev.ticker,
              ticker: ev.ticker, topic: ev.topic, title: ev.title,
              time: nowIso(), from: ref, to: ev.price, delta: delta,
              modelProb: null, edge: null, roi: null,
              source: 'LIVE',
              url: ev.url,
              catalysts: (S.CATALYSTS[ev.topic] || []).slice()
            };
            alert.highRoi = false; // no model for live; keep honest
            ev.swings.unshift(alert);
            state.engine.alerts.unshift(alert); // reuse alert list for rendering
            if (state.engine.alerts.length > 400) state.engine.alerts.pop();
            onAlert(alert);
          }
        }
      }
      next.push(ev);
    });
    // keep previously seen resolved markets (so "track until resolved" is visible) for a while
    var seen = {};
    next.forEach(function (e) { seen[e.ticker] = true; });
    state.liveMarkets.forEach(function (old) {
      if (!seen[old.ticker] && (old.status === 'resolved_yes' || old.status === 'resolved_no' || old.status === 'resolved' || old.status === 'closed')) {
        next.push(old);
      }
    });
    // sort: highest dollar/contract volume first (24h then total)
    next.sort(function (a, b) { return (b.volume24h - a.volume24h) || (b.volume - a.volume) || (String(a.ticker) < String(b.ticker) ? -1 : 1); });
    state.liveMarkets = next;
  }

  function round4(v) { return Math.round(v * 10000) / 10000; }

  function getApiBase() {
    var q = new URLSearchParams(location.search).get('api');
    if (q) return q.replace(/\/$/, '');
    var inp = $('apiUrl');
    if (inp && inp.value.trim()) return inp.value.trim().replace(/\/$/, '');
    // When served by our local backend, same-origin /api works.
    if (location.protocol === 'http:' || location.protocol === 'https:') {
      // We'll probe /api/health or /api/markets; return same-origin /api as a candidate.
      return location.origin + '/api';
    }
    return null;
  }

  function fetchJson(url, timeoutMs) {
    return new Promise(function (resolve, reject) {
      var ctrl = typeof AbortController !== 'undefined' ? new AbortController() : null;
      var t = setTimeout(function () { if (ctrl) ctrl.abort(); reject(new Error('timeout')); }, timeoutMs || 12000);
      fetch(url, { signal: ctrl ? ctrl.signal : undefined, headers: { 'Accept': 'application/json' } }).then(function (r) {
        if (!r.ok) throw new Error('HTTP ' + r.status);
        return r.json();
      }).then(function (j) { clearTimeout(t); resolve(j); }).catch(function (e) { clearTimeout(t); reject(e); });
    });
  }

  function normalizeMarketsResponse(j) {
    if (!j) return [];
    if (Array.isArray(j)) return j;
    if (Array.isArray(j.markets)) return j.markets;
    if (j.data && Array.isArray(j.data.markets)) return j.data.markets;
    return [];
  }

  function normalizeOrderbookResponse(j) {
    if (!j) return null;
    var ob = j.orderbook_fp || j.orderbook || j;
    var bids = ob.yes_dollars || ob.yes || ob.bids || [];
    var asks = ob.no_dollars || ob.no || ob.asks || []; // NOTE: "no" bids are not asks; but some proxies remap. We'll handle carefully.
    return { raw: ob, bidsRaw: bids, noRaw: asks };
  }

  function orderbookToRows(ev, obJson) {
    // Official: orderbook_fp.yes_dollars / no_dollars are [[price,count], ...] ascending by price.
    // Best bid is last element. No asks are returned; YES ask = 1 - best NO bid.
    var ob = (obJson && (obJson.orderbook_fp || obJson.orderbook)) || obJson || {};
    var yes = ob.yes_dollars || ob.yes || [];
    var no = ob.no_dollars || ob.no || [];
    function parseLevels(arr) {
      return (arr || []).map(function (lvl) {
        if (Array.isArray(lvl)) return { price: num(lvl[0]), size: num(lvl[1]) };
        if (lvl && typeof lvl === 'object') return { price: num(lvl.price || lvl[0]), size: num(lvl.quantity || lvl.count || lvl.size || lvl[1]) };
        return null;
      }).filter(function (x) { return x && x.price !== null && x.size !== null; });
    }
    var yesLevels = parseLevels(yes).sort(function (a, b) { a = a.price; b = b.price; return a - b; });
    var noLevels = parseLevels(no).sort(function (a, b) { a = a.price; b = b.price; return a - b; });
    var bestYes = yesLevels.length ? yesLevels[yesLevels.length - 1] : null;
    var bestNo = noLevels.length ? noLevels[noLevels.length - 1] : null;
    var impliedYesAsk = bestNo ? round4(1 - bestNo.price) : null;
    var impliedNoAsk = bestYes ? round4(1 - bestYes.price) : null;
    return {
      bids: yesLevels.map(function (l) { return { price: l.price, size: l.size }; }).reverse(), // show best first
      asks: noLevels.map(function (l) { return { price: l.price, size: l.size }; }).reverse(),
      bestYesBid: bestYes, bestNoBid: bestNo,
      impliedYesAsk: impliedYesAsk, impliedNoAsk: impliedNoAsk,
      spread: (bestYes && impliedYesAsk !== null) ? round4(impliedYesAsk - bestYes.price) : null,
      source: 'live'
    };
  }

  function render() {
    renderMode();
    renderTopicsSummary();
    renderEvents();
    renderSelected();
    renderStrategies();
    renderTrades();
    renderPortfolio();
    renderResolutions();
    renderAlertsTable();
    renderBalance();
  }

  function renderMode() {
    var badge = $('modeBadge');
    var note = $('liveNote');
    if (badge) {
      if (state.mode === 'SIMULATED') { badge.textContent = 'SIMULATED'; badge.className = 'badge sim'; }
      else if (state.mode === 'LIVE_PUBLIC') { badge.textContent = 'LIVE (public demo)'; badge.className = 'badge live'; }
      else { badge.textContent = 'LIVE (backend)'; badge.className = 'badge live'; }
    }
    if (note) {
      if (state.mode === 'SIMULATED') {
        note.textContent = 'SIMULATED mode: deterministic seeded data (no real Kalshi market values). ' +
          (state.liveError ? ('Live fetch last error: ' + state.liveError) : 'Click "Connect live demo" to attempt real demo market data.');
      } else {
        var n = state.liveMarkets.length;
        note.textContent = 'LIVE mode: showing ' + n + ' real Kalshi demo market(s) matching the 5 topics (gas/elections/culture/crypto/golf), sorted by 24h volume. ' +
          'Last fetch: ' + (state.liveLastFetch ? fmtDate(state.liveLastFetch) : '—') + '. ' +
          'Prices/volume/orderbook come from Kalshi demo API responses; values not fetched are left blank.';
      }
    }
    var clock = $('clock'); if (clock) clock.textContent = new Date().toLocaleTimeString();
  }

  function activeEvents() {
    if (state.mode === 'SIMULATED') return state.engine.events.slice();
    return state.liveMarkets.slice();
  }

  function renderTopicsSummary() {
    var el = $('topicSummary'); if (!el) return;
    var events = activeEvents();
    el.innerHTML = S.TOPICS.map(function (t) {
      var evs = events.filter(function (e) { return e.topic === t; });
      var liveCount = evs.filter(function (e) { return e.status === 'live' || e.status === 'active'; }).length;
      var vol = evs.reduce(function (a, e) { return a + (Number(e.volume24h || e.volume) || 0); }, 0);
      var label = state.mode === 'SIMULATED' ? 'Sim. vol ' : '24h vol ';
      return '<div class="k"><span class="muted small">' + esc(S.TOPIC_LABEL[t]) + '</span><br><b>' + liveCount + ' live</b><br><span class="small muted">' + label + Math.round(vol).toLocaleString() + (state.mode === 'SIMULATED' ? '' : ' contracts') + '</span></div>';
    }).join('');
  }

  function filteredEvents() {
    var list = activeEvents().filter(function (e) { return state.topicFilter === 'all' || e.topic === state.topicFilter; });
    list.sort(function (a, b) {
      var av = Number(a.volume24h || a.volume || 0), bv = Number(b.volume24h || b.volume || 0);
      if (bv !== av) return bv - av;
      return String(a.ticker).localeCompare(String(b.ticker));
    });
    return list;
  }

  function statusPill(ev) {
    if (state.mode === 'SIMULATED') {
      if (ev.status === 'resolved') return '<span class="pill ' + esc(ev.result) + '">SIM ' + esc((ev.result || '').toUpperCase()) + '</span>';
      return '<span class="pill">SIMULATED</span>';
    }
    if (ev.status === 'resolved_yes') return '<span class="pill yes">YES</span>';
    if (ev.status === 'resolved_no') return '<span class="pill no">NO</span>';
    if (ev.status === 'resolved') return '<span class="pill">RESOLVED</span>';
    if (ev.status === 'closed') return '<span class="pill">CLOSED</span>';
    if (ev.status === 'live' || ev.status === 'active') return '<span class="pill up">LIVE</span>';
    return '<span class="pill">' + esc(ev.rawStatus || ev.status || '—') + '</span>';
  }

  function renderEvents() {
    var el = $('eventList'); if (!el) return;
    var list = filteredEvents();
    if (!list.length) {
      el.innerHTML = '<div class="muted small">No matching events. ' + (state.mode === 'SIMULATED' ? '' : 'Live mode only shows markets matching the 5 topic keyword rules. Try "All topics" or refresh.') + '</div>';
      return;
    }
    // keep selection valid
    if (!state.selectedTicker || !list.some(function (e) { return e.ticker === state.selectedTicker; })) {
      state.selectedTicker = list[0].ticker;
    }
    el.innerHTML = list.map(function (e) {
      var sel = e.ticker === state.selectedTicker ? ' selected' : '';
      var price = e.price === null || e.price === undefined ? '—' : fmtP(e.price);
      var volLabel = state.mode === 'SIMULATED' ? ('Sim. vol ' + Math.round(e.volume || 0).toLocaleString()) : ('24h vol ' + Math.round(e.volume24h || 0).toLocaleString() + ' · total ' + Math.round(e.volume || 0).toLocaleString());
      var sub = e.ticker + ' · ' + esc(S.TOPIC_LABEL[e.topic] || e.topic) + ' · ' + volLabel;
      var model = (e.modelProb !== null && e.modelProb !== undefined) ? ('<br><span class="small muted">' + (state.mode === 'SIMULATED' ? 'Sim. model ' : 'Model ') + fmtP(e.modelProb) + '</span>') : (state.mode !== 'SIMULATED' ? '<br><span class="small muted">Model: —</span>' : '');
      return '<div class="event' + sel + '" data-ticker="' + esc(e.ticker) + '" role="button" tabindex="0">' +
        '<div><b>' + esc(e.title) + '</b><br><span class="small muted">' + sub + '</span></div>' +
        '<div style="text-align:right"><b>' + price + '</b> ' + statusPill(e) + model + '</div></div>';
    }).join('');
    el.querySelectorAll('.event').forEach(function (n) {
      n.addEventListener('click', function () { selectTicker(n.getAttribute('data-ticker')); });
      n.addEventListener('keydown', function (ev) { if (ev.key === 'Enter') selectTicker(n.getAttribute('data-ticker')); });
    });
  }

  function selectTicker(ticker) {
    state.selectedTicker = ticker;
    renderEvents();
    drawChart();
    renderBook();
    renderSelected();
    if (state.mode !== 'SIMULATED') fetchOrderbookForSelected();
  }

  function getSelected() {
    var list = activeEvents();
    for (var i = 0; i < list.length; i++) if (list[i].ticker === state.selectedTicker) return list[i];
    return list[0] || null;
  }

  function renderSelected() {
    var ev = getSelected();
    if (!ev) return;
    if ($('selTitle')) $('selTitle').textContent = ev.title || ev.ticker;
    if ($('selPrice')) $('selPrice').textContent = (ev.price === null || ev.price === undefined) ? '—' : fmtP(ev.price);
    if ($('selModel')) $('selModel').textContent = (ev.modelProb === null || ev.modelProb === undefined) ? '—' : fmtP(ev.modelProb);
    if ($('bankroll')) $('bankroll').textContent = fmt$(state.engine.bankroll);
    if ($('alertCount')) $('alertCount').textContent = String(state.engine.alerts.length);
    if ($('tradeCount')) $('tradeCount').textContent = String(state.engine.trades.length);
    var link = $('selLink');
    if (link) { link.href = ev.url || '#'; link.textContent = ev.ticker || '—'; }
    var st = $('selStatus');
    if (st) st.textContent = (state.mode === 'SIMULATED' ? 'SIMULATED' : (ev.rawStatus || ev.status || '—'));
  }

  function drawChart() {
    var c = $('priceChart'); if (!c) return;
    var ev = getSelected(); if (!ev) return;
    var ctx = c.getContext('2d');
    var W = c.width = c.clientWidth * 2;
    var H = c.height = 560;
    ctx.clearRect(0, 0, W, H);
    var padL = 90, padR = 30, padT = 30, padB = 70;
    var now = Date.now();
    var span = state.windowSec * 1000;
    var pts = (ev.history || []).filter(function (h) { return h.t >= now - span && h.p !== null && h.p !== undefined; });
    // fallback: show what we have
    if (pts.length < 2) pts = (ev.history || []).filter(function (h) { return h.p !== null && h.p !== undefined; }).slice(-120);
    // grid
    ctx.strokeStyle = '#243355'; ctx.fillStyle = '#9fb0d0'; ctx.font = '22px sans-serif';
    for (var i = 0; i <= 10; i++) {
      var y = padT + (H - padT - padB) * (i / 10);
      ctx.beginPath(); ctx.moveTo(padL, y); ctx.lineTo(W - padR, y); ctx.stroke();
      ctx.fillText('$' + (1 - i / 10).toFixed(1), 10, y + 7);
    }
    var modeLabel = state.mode === 'SIMULATED' ? 'SIMULATED' : 'LIVE (Kalshi demo)';
    ctx.fillStyle = '#9fb0d0';
    ctx.fillText(modeLabel + ' · Price vs Time · ' + state.windowSec + 's window · ' + (ev.ticker || ''), padL, 24);

    if (pts.length < 2) {
      ctx.fillStyle = '#9fb0d0';
      ctx.fillText('Not enough price history yet. Waiting for more ticks...', padL + 20, H / 2);
      return;
    }
    var tMin = pts[0].t, tMax = pts[pts.length - 1].t;
    if (tMax <= tMin) tMax = tMin + 1;
    function xFor(t) { return padL + (W - padL - padR) * ((t - tMin) / (tMax - tMin)); }
    function yFor(p) { return padT + (H - padT - padB) * (1 - Math.max(0, Math.min(1, p))); }

    // swing markers
    ctx.fillStyle = '#ffb020';
    (ev.swings || []).forEach(function (a) {
      var at = new Date(a.time).getTime();
      if (at < tMin || at > tMax) return;
      var ax = xFor(at);
      var ay = yFor(a.to);
      ctx.beginPath(); ctx.arc(ax, ay, 7, 0, Math.PI * 2); ctx.fill();
    });

    // line
    ctx.strokeStyle = '#00b67a'; ctx.lineWidth = 4; ctx.beginPath();
    pts.forEach(function (h, idx) {
      var x = xFor(h.t), y = yFor(h.p);
      if (idx === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
    });
    ctx.stroke();

    // last point
    var last = pts[pts.length - 1];
    ctx.fillStyle = '#4ea7fc'; ctx.beginPath(); ctx.arc(xFor(last.t), yFor(last.p), 10, 0, Math.PI * 2); ctx.fill();
    // labels
    ctx.fillStyle = '#9fb0d0'; ctx.font = '22px sans-serif';
    ctx.fillText(new Date(tMin).toLocaleTimeString(), padL, H - 30);
    ctx.fillText(new Date(tMax).toLocaleTimeString(), W - padR - 160, H - 30);
    ctx.fillText('last: ' + fmtP(last.p), W - padR - 160, 24);
  }

  function renderBook() {
    var ev = getSelected();
    var el = $('bookTable'); if (!el || !ev) return;
    var ob = ev.orderbook || { bids: [], asks: [], spread: null };
    var bids = ob.bids || [];
    var asks = ob.asks || [];
    if (!bids.length && !asks.length) {
      el.innerHTML = '<tr><th>Price</th><th>Contracts available</th><th>Side</th></tr>' +
        '<tr><td colspan="3" class="muted small">' + (state.mode === 'SIMULATED'
          ? 'No order book (sim will populate on next tick).'
          : 'No order book loaded yet. Select a market and click "Refresh order book" (live mode fetches /markets/{ticker}/orderbook).') + '</td></tr>';
      return;
    }
    // In live mode, asks[] holds NO bids (complementary). Show both sides clearly.
    var rows = '';
    if (state.mode !== 'SIMULATED') {
      rows += '<tr><th colspan="3" class="small muted">YES bids (best first)</th></tr>';
      bids.slice(0, 10).forEach(function (b) {
        rows += '<tr><td>' + fmtP(b.price) + '</td><td>' + Math.round(b.size).toLocaleString() + '</td><td>YES bid</td></tr>';
      });
      if (ob.impliedYesAsk !== null && ob.impliedYesAsk !== undefined) {
        rows += '<tr><td>' + fmtP(ob.impliedYesAsk) + '</td><td>—</td><td>Implied YES ask (1 - best NO bid)</td></tr>';
      }
      rows += '<tr><th colspan="3" class="small muted">NO bids (best first) — implies YES asks</th></tr>';
      asks.slice(0, 10).forEach(function (a) {
        rows += '<tr><td>' + fmtP(a.price) + '</td><td>' + Math.round(a.size).toLocaleString() + '</td><td>NO bid</td></tr>';
      });
      var spread = (ob.spread !== null && ob.spread !== undefined) ? fmtP(ob.spread) : '—';
      rows += '<tr><td colspan="3" class="small muted">Spread (implied): ' + spread + ' · mid: ' + (ev.price !== null ? fmtP(ev.price) : '—') + ' · Source: Kalshi orderbook</td></tr>';
    } else {
      // sim mode: original format
      var askRows = (ob.asks || []).slice().reverse().map(function (a) {
        return '<tr><td>' + fmtP(a.price) + '</td><td>' + Math.round(a.size).toLocaleString() + '</td><td>Ask</td></tr>';
      }).join('');
      var bidRows = (ob.bids || []).map(function (b) {
        return '<tr><td>' + fmtP(b.price) + '</td><td>' + Math.round(b.size).toLocaleString() + '</td><td>Bid</td></tr>';
      }).join('');
      rows = askRows + bidRows;
      rows += '<tr><td colspan="3" class="small muted">Sim spread ' + (ob.spread != null ? fmtP(ob.spread) : '—') + ' · mid ' + (ev.price != null ? fmtP(ev.price) : '—') + '</td></tr>';
    }
    el.innerHTML = '<tr><th>Price</th><th>Contracts available</th><th>Side</th></tr>' + rows;
  }

  function onAlert(a) { prependChat($('allChat'), a, false); if (a.highRoi) prependChat($('roiChat'), a, true); renderAlertsTable(); }

  function prependChat(ul, a, roi) {
    if (!ul) return;
    var li = document.createElement('li');
    var dir = a.delta >= 0 ? '▲ +' : '▼ ';
    var cats = (a.catalysts || []).map(function (c) { return '<a href="' + esc(c.url) + '" target="_blank" rel="noopener">' + esc(c.label) + '</a>'; }).join(' · ');
    var modelStr = (a.modelProb !== null && a.modelProb !== undefined) ? (' · Model ' + fmtP(a.modelProb) + ' · Edge ' + (a.edge >= 0 ? '+' : '') + fmtP(a.edge) + ' · ROI ' + ((a.roi || 0) * 100).toFixed(0) + '%') : ' · Model: n/a (no live model)';
    var src = a.source === 'LIVE' ? '<span class="badge live" style="font-size:.65rem">LIVE</span> ' : '<span class="badge sim" style="font-size:.65rem">SIM</span> ';
    var titleHtml = a.url ? '<a href="' + esc(a.url) + '" target="_blank" rel="noopener">' + esc(a.title) + '</a>' : esc(a.title);
    li.innerHTML = '<time>' + fmtTime(a.time) + '</time> ' + src + '<b>' + dir + fmtP(Math.abs(a.delta)) + '</b> ' + titleHtml +
      '<br><span class="small muted">' + fmtP(a.from) + ' → ' + fmtP(a.to) + modelStr + '</span>' +
      (roi ? '<br><span class="pill up">HIGH ROI</span> ' : '') +
      '<br><span class="small">Topic sources (not causal proof): ' + (cats || '—') + '</span>';
    ul.prepend(li);
    while (ul.children.length > 120) ul.removeChild(ul.lastChild);
  }

  function renderAlertsTable() {
    var el = $('alertsTable'); if (!el) return;
    var rows = state.engine.alerts.slice(0, 40).map(function (a) {
      var cats = (a.catalysts || []).map(function (c) { return '<a href="' + esc(c.url) + '" target="_blank" rel="noopener">' + esc(c.label) + '</a>'; }).join('<br>');
      var roi = (a.roi === null || a.roi === undefined) ? '—' : ((a.roi * 100).toFixed(0) + '%');
      var src = a.source === 'LIVE' ? 'LIVE' : 'SIM';
      return '<tr><td>' + esc(fmtTime(a.time)) + '</td><td>' + esc(a.ticker || '') + '</td><td>' + esc(a.title) + '</td><td>' + (a.delta >= 0 ? '+' : '') + fmtP(a.delta) + '</td><td>' + roi + '</td><td>' + src + '</td><td class="small">' + (cats || '—') + '</td></tr>';
    }).join('');
    el.innerHTML = '<tr><th>Time</th><th>Ticker</th><th>Event</th><th>Swing</th><th>ROI</th><th>Source</th><th>Topic source links (not causal proof)</th></tr>' + rows;
  }

  function renderStrategies() {
    var el = $('strategyList'); if (!el) return;
    el.innerHTML = Object.keys(S.STRATEGIES).map(function (k) {
      var s = S.STRATEGIES[k];
      var trs = state.engine.trades.filter(function (t) { return t.strategy === k; });
      var pnl = trs.reduce(function (a, t) { return a + (t.pnl || 0); }, 0);
      var settled = trs.filter(function (t) { return t.status === 'settled'; }).length;
      return '<div class="card"><h3>' + esc(s.label) + '</h3><p class="small muted">' + esc(s.desc) + '</p><p class="small">Trades: ' + trs.length + ' · Settled: ' + settled + ' · Realized P&amp;L: <b>' + fmt$(pnl) + '</b></p></div>';
    }).join('');
  }

  function onTrade() { renderTrades(); renderPortfolio(); renderStrategies(); }
  function onResolve() { renderEvents(); renderResolutions(); renderTrades(); renderPortfolio(); renderStrategies(); }

  function renderTrades() {
    var el = $('tradesTable'); if (!el) return;
    el.innerHTML = '<tr><th>Time</th><th>Strategy</th><th>Ticker</th><th>Side</th><th>Price</th><th>Contracts</th><th>Status</th><th>P&amp;L</th></tr>' +
      state.engine.trades.slice(0, 60).map(function (t) {
        return '<tr><td>' + esc(fmtTime(t.time)) + '</td><td>' + esc(t.strategy) + '</td><td>' + esc(t.ticker) + '</td><td>' + esc(String(t.side).toUpperCase()) + '</td><td>' + fmtP(t.price) + '</td><td>' + t.contracts + '</td><td>' + esc(t.status) + (t.result ? ' (' + esc(t.result) + ')' : '') + '</td><td>' + (t.pnl == null ? '—' : fmt$(t.pnl)) + '</td></tr>';
      }).join('');
  }

  function renderResolutions() {
    var el = $('resolutionsTable'); if (!el) return;
    var events = activeEvents();
    var res = events.filter(function (e) {
      return e.status === 'resolved' || e.status === 'resolved_yes' || e.status === 'resolved_no' || e.result === 'yes' || e.result === 'no';
    });
    el.innerHTML = '<tr><th>Event</th><th>Topic</th><th>Resolved</th><th>Outcome</th><th>Source</th></tr>' +
      (res.length ? res.map(function (e) {
        var outcome = e.result ? String(e.result).toUpperCase() : (e.status === 'resolved_yes' ? 'YES' : e.status === 'resolved_no' ? 'NO' : '—');
        var pillClass = (outcome === 'YES') ? 'yes' : (outcome === 'NO') ? 'no' : '';
        var when = e.resolvedAt ? fmtDate(e.resolvedAt) : '—';
        var src = state.mode === 'SIMULATED' ? 'SIM' : 'Kalshi demo';
        return '<tr><td>' + esc(e.title) + '</td><td>' + esc(S.TOPIC_LABEL[e.topic] || e.topic) + '</td><td>' + esc(when) + '</td><td><span class="pill ' + pillClass + '">' + esc(src === 'SIM' ? 'SIM ' : '') + esc(outcome) + '</span></td><td>' + esc(src) + '</td></tr>';
      }).join('') : '<tr><td colspan="5" class="muted">No resolved events yet.</td></tr>');
  }

  function renderPortfolio() {
    drawEquity();
    var el = $('pnlByTopic'); if (!el) return;
    el.innerHTML = '<tr><th>Topic</th><th>Settled trades (sim)</th><th>P&amp;L (sim)</th></tr>' + S.TOPICS.map(function (t) {
      var trs = state.engine.trades.filter(function (x) { return x.topic === t && x.pnl != null; });
      var pnl = trs.reduce(function (a, x) { return a + x.pnl; }, 0);
      return '<tr><td>' + esc(S.TOPIC_LABEL[t]) + '</td><td>' + trs.length + '</td><td>' + fmt$(pnl) + '</td></tr>';
    }).join('');
  }

  function drawEquity() {
    var c = $('equityChart'); if (!c) return;
    var ctx = c.getContext('2d');
    var W = c.width = c.clientWidth * 2;
    var H = c.height = 240;
    var eq = state.engine.equity || [];
    ctx.clearRect(0, 0, W, H);
    ctx.fillStyle = '#9fb0d0'; ctx.font = '20px sans-serif';
    ctx.fillText('SIMULATED equity: $' + state.engine.bankroll.toFixed(2), 20, 34);
    if (eq.length < 2) return;
    var min = Math.min.apply(null, eq), max = Math.max.apply(null, eq);
    if (max === min) max = min + 1;
    ctx.strokeStyle = '#00b67a'; ctx.lineWidth = 4; ctx.beginPath();
    eq.forEach(function (v, i) {
      var x = 20 + (W - 40) * (i / (eq.length - 1));
      var y = 30 + (H - 50) * (1 - (v - min) / (max - min));
      if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
    });
    ctx.stroke();
  }

  function renderBalance() {
    var el = $('accountPanel'); if (!el) return;
    if (!state.apiBase) {
      el.innerHTML = '<span class="muted small">No backend configured. Set <code>?api=</code> or the API base field to load demo account balance/positions.</span>';
      return;
    }
    var bal = state.balance;
    var pos = state.positions;
    var html = '';
    if (bal && !bal.error) {
      // Kalshi returns balance in cents (integer) and/or balance_dollars
      var dollars = bal.balance_dollars != null ? ('$' + bal.balance_dollars) : (bal.balance != null ? ('$' + (Number(bal.balance) / 100).toFixed(2)) : '—');
      var pv = bal.portfolio_value_dollars != null ? ('$' + bal.portfolio_value_dollars) : (bal.portfolio_value != null ? ('$' + (Number(bal.portfolio_value) / 100).toFixed(2)) : '—');
      html += '<div><b>Demo balance:</b> ' + esc(dollars) + ' · <b>Portfolio value:</b> ' + esc(pv) + ' <span class="small muted">(source: /portfolio/balance)</span></div>';
    } else {
      html += '<div class="small muted">Balance: ' + esc(bal && bal.error ? (bal.error + (bal.detail ? ' — ' + bal.detail : '')) : 'not loaded') + '</div>';
    }
    if (pos && !pos.error) {
      var mpos = pos.market_positions || pos.positions || [];
      html += '<div class="small muted">Positions: ' + mpos.length + ' (source: /portfolio/positions)</div>';
    } else {
      html += '<div class="small muted">Positions: ' + esc(pos && pos.error ? pos.error : 'not loaded') + '</div>';
    }
    if (state.orders && !state.orders.error) {
      var ords = state.orders.orders || [];
      html += '<div class="small muted">Orders: ' + ords.length + ' (source: /portfolio/orders)</div>';
    }
    el.innerHTML = html;
  }

  async function tryLiveFetch(opts) {
    opts = opts || {};
    var api = getApiBase();
    var candidates = [];
    // Prefer explicit backend / user-provided base
    if (api) candidates.push({ base: api, kind: 'backend' });
    // On static hosting (GitHub Pages), try known Vercel backends for this repo.
    if (location.hostname.endsWith('github.io')) {
      candidates.push({ base: 'https://zencoryx1-kalshi-relay.vercel.app/api', kind: 'backend' });
      candidates.push({ base: 'https://zencoryx-kalshi-demo.vercel.app/api', kind: 'backend' });
    }
    // Then try direct public demo (CORS-dependent)
    candidates.push({ base: state.directDemo, kind: 'public' });

    var lastErr = null;
    for (var i = 0; i < candidates.length; i++) {
      var c = candidates[i];
      try {
        var url = c.base + '/markets?status=open&limit=200';
        var j = await fetchJson(url, 12000);
        var markets = normalizeMarketsResponse(j);
        if (!markets.length) {
          // maybe the response is nested differently or it's an error
          if (j && j.error) throw new Error(typeof j.error === 'string' ? j.error : (j.error.message || 'API error'));
          // try without status filter (some proxies differ)
          var j2 = await fetchJson(c.base + '/markets?limit=200', 12000);
          markets = normalizeMarketsResponse(j2);
        }
        if (!markets.length) throw new Error('No markets returned');
        // Success
        state.apiBase = (c.kind === 'backend') ? c.base : null;
        state.mode = (c.kind === 'backend') ? 'LIVE_BACKEND' : 'LIVE_PUBLIC';
        state.liveError = null;
        state.liveLastFetch = nowIso();
        mergeLiveMarkets(markets);
        // select a top market
        if (!state.selectedTicker && state.liveMarkets.length) state.selectedTicker = state.liveMarkets[0].ticker;
        render();
        // fetch orderbook for selected
        fetchOrderbookForSelected();
        // also fetch portfolio if backend
        if (state.apiBase) { fetchPortfolio(); }
        return { ok: true, mode: state.mode, count: markets.length };
      } catch (e) {
        lastErr = e;
        // try alternate path shapes for backend candidates
        if (c.kind === 'backend') {
          try {
            // maybe it's the /api/kalshi passthrough style
            var alt = c.base.replace(/\/api\/?$/, '') + '/api/kalshi';
            var j3 = await fetchJson(alt + '/markets?status=open&limit=200', 12000);
            var markets3 = normalizeMarketsResponse(j3);
            if (markets3.length) {
              state.apiBase = alt;
              state.mode = 'LIVE_BACKEND';
              state.liveError = null;
              state.liveLastFetch = nowIso();
              mergeLiveMarkets(markets3);
              if (!state.selectedTicker && state.liveMarkets.length) state.selectedTicker = state.liveMarkets[0].ticker;
              render();
              fetchOrderbookForSelected();
              fetchPortfolio();
              return { ok: true, mode: state.mode, count: markets3.length };
            }
          } catch (e2) { lastErr = e2; }
        }
      }
    }
    state.liveError = (lastErr && lastErr.message) ? lastErr.message : String(lastErr);
    // stay in SIMULATED mode
    state.mode = 'SIMULATED';
    render();
    return { ok: false, error: state.liveError };
  }

  async function refreshLive() {
    if (state.mode === 'SIMULATED') return tryLiveFetch();
    // refresh using the same source that worked
    var base = (state.mode === 'LIVE_BACKEND' && state.apiBase) ? state.apiBase : state.directDemo;
    try {
      var j = await fetchJson(base + '/markets?status=open&limit=200', 12000);
      var markets = normalizeMarketsResponse(j);
      if (markets.length) {
        state.liveLastFetch = nowIso();
        state.liveError = null;
        mergeLiveMarkets(markets);
        render();
        // refresh selected orderbook periodically (lightweight)
        fetchOrderbookForSelected();
        if (state.apiBase) fetchPortfolio();
      }
    } catch (e) {
      state.liveError = e.message || String(e);
      renderMode();
    }
  }

  async function fetchOrderbookForSelected() {
    var ev = getSelected();
    if (!ev || state.mode === 'SIMULATED') return;
    var base = (state.mode === 'LIVE_BACKEND' && state.apiBase) ? state.apiBase : state.directDemo;
    var ticker = encodeURIComponent(ev.ticker);
    var urls = [
      base + '/markets/' + ticker + '/orderbook',
      base + '/orderbook/' + ticker
    ];
    for (var i = 0; i < urls.length; i++) {
      try {
        var j = await fetchJson(urls[i], 10000);
        var book = orderbookToRows(ev, j);
        ev.orderbook = book;
        renderBook();
        return;
      } catch (e) { /* try next */ }
    }
  }

  async function fetchPortfolio() {
    if (!state.apiBase) return;
    // balance
    try {
      state.balance = await fetchJson(state.apiBase + '/balance', 10000);
    } catch (e1) {
      try { state.balance = await fetchJson(state.apiBase + '/portfolio/balance', 10000); }
      catch (e2) { state.balance = { error: 'unavailable', detail: e2.message }; }
    }
    // positions
    try {
      state.positions = await fetchJson(state.apiBase + '/positions?limit=50', 10000);
    } catch (e1) {
      try { state.positions = await fetchJson(state.apiBase + '/portfolio/positions?limit=50', 10000); }
      catch (e2) { state.positions = { error: 'unavailable', detail: e2.message }; }
    }
    // orders
    try {
      state.orders = await fetchJson(state.apiBase + '/orders?limit=50', 10000);
    } catch (e1) {
      try { state.orders = await fetchJson(state.apiBase + '/portfolio/orders?limit=50', 10000); }
      catch (e2) { state.orders = { error: 'unavailable', detail: e2.message }; }
    }
    renderBalance();
  }

  async function placeDemoOrder() {
    var msg = $('orderMsg');
    function say(t, ok) { if (msg) { msg.textContent = t; msg.style.color = ok ? '#7dffd4' : '#ffb3c0'; } }
    if (!state.apiBase) { say('No backend configured. Deploy server and set ?api=... to place demo orders.', false); return; }
    var ev = getSelected();
    if (!ev) { say('No market selected.', false); return; }
    var side = ($('orderSide') && $('orderSide').value) || 'yes';
    var action = ($('orderAction') && $('orderAction').value) || 'buy';
    var count = parseInt(($('orderCount') && $('orderCount').value) || '1', 10);
    var priceCents = Math.round(parseFloat(($('orderPrice') && $('orderPrice').value) || '0') * 100);
    if (!count || count < 1) { say('Count must be >= 1.', false); return; }
    if (!priceCents || priceCents < 1 || priceCents > 99) { say('Price must be between 0.01 and 0.99.', false); return; }
    // Confirm
    var ok = window.confirm('Place DEMO order?\n' + action.toUpperCase() + ' ' + count + ' ' + side.toUpperCase() + ' @ ' + (priceCents/100).toFixed(2) + ' on ' + ev.ticker + '\n\nThis sends a real order to the Kalshi DEMO API via your backend.');
    if (!ok) { say('Cancelled.', false); return; }
    // Send a payload our backends normalize to Kalshi Create Order V2:
    // POST /portfolio/events/orders (official)
    // https://docs.kalshi.com/api-reference/orders/create-order-v2
    // V2 quotes from YES side: bid=buy YES, ask=sell YES.
    var payload = {
      ticker: ev.ticker,
      side: side,            // 'yes'|'no' (UI convenience; backend maps to bid/ask)
      action: action,        // 'buy'|'sell'
      count: count,
      type: 'limit',
      yes_price: side === 'yes' ? priceCents : undefined,
      no_price: side === 'no' ? priceCents : undefined,
      // Also include explicit V2 fields for backends that pass through directly.
      time_in_force: 'good_till_canceled',
      self_trade_prevention_type: 'taker_at_cross',
      client_order_id: 'zencoryx-' + Date.now()
    };
    say('Sending demo order...', true);
    try {
      var res = await fetch(state.apiBase + '/orders', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload)
      });
      var j = await res.json().catch(function () { return null; });
      if (!res.ok) {
        // try server/server.js route
        var res2 = await fetch(state.apiBase.replace(/\/api\/?$/, '') + '/api/portfolio/orders', {
          method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload)
        });
        var j2 = await res2.json().catch(function () { return null; });
        if (!res2.ok) {
          say('Order failed: ' + (j2 && (j2.error && (j2.error.message || j2.error) || j2.message) || (j && (j.error && (j.error.message || j.error) || j.message)) || ('HTTP ' + res.status)), false);
          return;
        }
        j = j2;
      }
      say('Order response: ' + JSON.stringify(j).slice(0, 300), true);
      fetchPortfolio();
    } catch (e) {
      say('Order error: ' + e.message, false);
    }
  }

  function runSimTick() {
    // Only the sim engine ticks in SIMULATED mode.
    if (state.mode === 'SIMULATED') {
      state.engine.step();
      // in sim mode, the engine already emits alert events via on('alert')
    }
    // Auto paper trading: run strategies against whichever event list is active.
    if (state.autoTrade) {
      runStrategiesOnActive();
    }
  }

  function runStrategiesOnActive() {
    var events = activeEvents();
    // The sim engine's placeSimTrade looks up in engine.events. For live mode we need to
    // temporarily swap or use a compatible approach. We'll do a lightweight inline version.
    if (state.mode === 'SIMULATED') {
      S.runStrategies(state.engine);
      return;
    }
    // Live mode: run the same strategy rules against live events as paper trades.
    events.forEach(function (ev) {
      if (!(ev.status === 'live' || ev.status === 'active')) return;
      if (ev.price === null || ev.price === undefined) return;
      Object.keys(S.STRATEGIES).forEach(function (name) {
        var open = state.engine.trades.some(function (t) { return t.ticker === ev.ticker && t.strategy === name && t.status === 'open'; });
        if (open) return;
        // Build a fake event object compatible with strategySignal
        var fake = {
          ticker: ev.ticker, topic: ev.topic, title: ev.title,
          price: ev.price, prevPrice: ev.prevPrice || ev.price,
          history: ev.history || [],
          modelProb: ev.modelProb != null ? ev.modelProb : ev.price, // no model => neutral
          volume: ev.volume, status: 'live'
        };
        // Use a neutral model when none exists: only momentum/fade can fire without model
        var sig = S.strategySignal(name, fake);
        // For value/meanrev in live mode without model, skip (edge is 0)
        if (!sig) return;
        if ((name === 'value' || name === 'meanrev') && ev.modelProb == null) return;
        var contracts = 10;
        var cost = Math.round(contracts * (sig.side === 'yes' ? ev.price : (1 - ev.price)) * 100) / 100;
        if (cost > state.engine.bankroll || cost <= 0) return;
        state.engine.bankroll = Math.round((state.engine.bankroll - cost) * 100) / 100;
        var tr = {
          id: 'T' + (state.engine.trades.length + 1),
          strategy: name, ticker: ev.ticker, topic: ev.topic,
          side: sig.side, contracts: contracts,
          price: sig.side === 'yes' ? ev.price : round4(1 - ev.price),
          cost: cost, reason: sig.reason + ' [live-paper]',
          time: nowIso(), status: 'open', pnl: null, result: null
        };
        state.engine.trades.unshift(tr);
        onTrade();
      });
    });
  }

  function settlePaperTradesAgainstLive() {
    if (state.mode === 'SIMULATED') return;
    // Settle open paper trades when the live market resolves.
    var byTicker = {};
    state.liveMarkets.forEach(function (e) { byTicker[e.ticker] = e; });
    state.engine.trades.forEach(function (tr) {
      if (tr.status !== 'open') return;
      var ev = byTicker[tr.ticker];
      if (!ev) return;
      if (ev.result === 'yes' || ev.result === 'no') {
        var win = (tr.side === 'yes' && ev.result === 'yes') || (tr.side === 'no' && ev.result === 'no');
        tr.status = 'settled';
        tr.settledAt = nowIso();
        tr.result = ev.result;
        tr.pnl = win ? Math.round(tr.contracts * (1 - tr.price) * 100) / 100 : Math.round(-tr.contracts * tr.price * 100) / 100;
        state.engine.bankroll = Math.round((state.engine.bankroll + (win ? tr.contracts : 0)) * 100) / 100;
        state.engine.equity.push(state.engine.bankroll);
      }
    });
  }

  function bindControls() {
    var tabs = document.querySelectorAll('.tabs [data-topic]');
    tabs.forEach(function (b) {
      b.addEventListener('click', function () {
        tabs.forEach(function (x) { x.classList.remove('active'); });
        b.classList.add('active');
        state.topicFilter = b.getAttribute('data-topic') || 'all';
        renderEvents();
      });
    });
    var win = $('windowSel');
    if (win) win.addEventListener('change', function () { state.windowSec = Number(win.value); drawChart(); });
    var at = $('autoTrade');
    if (at) at.addEventListener('change', function () { state.autoTrade = at.checked; });
    var rs = $('resolveSel');
    if (rs) rs.addEventListener('click', function () {
      if (state.mode !== 'SIMULATED') { alert('Resolve-now is only available in SIMULATED mode. Live markets resolve on Kalshi.'); return; }
      state.engine.resolveNow(state.selectedTicker);
    });
    var clr = $('clearChats');
    if (clr) clr.addEventListener('click', function () { if ($('allChat')) $('allChat').innerHTML = ''; if ($('roiChat')) $('roiChat').innerHTML = ''; });
    var apiBtn = $('connectApi');
    if (apiBtn) apiBtn.addEventListener('click', function () {
      apiBtn.disabled = true;
      apiBtn.textContent = 'Connecting...';
      tryLiveFetch().then(function (r) {
        apiBtn.disabled = false;
        apiBtn.textContent = 'Retry live Kalshi demo connection';
        if (!r.ok) { /* error shown in note */ }
      });
    });
    var refreshBtn = $('refreshLive');
    if (refreshBtn) refreshBtn.addEventListener('click', function () { refreshLive(); });
    var bookBtn = $('refreshBook');
    if (bookBtn) bookBtn.addEventListener('click', function () { fetchOrderbookForSelected(); });
    var orderBtn = $('placeOrderBtn');
    if (orderBtn) orderBtn.addEventListener('click', function () { placeDemoOrder(); });
    var acctBtn = $('refreshAccount');
    if (acctBtn) acctBtn.addEventListener('click', function () { fetchPortfolio(); });
    var simBtn = $('backToSim');
    if (simBtn) simBtn.addEventListener('click', function () {
      state.mode = 'SIMULATED';
      state.liveError = null;
      if (!state.selectedTicker && state.engine.events.length) state.selectedTicker = state.engine.events[0].ticker;
      render();
    });
  }

  function saveLocal() {
    try {
      localStorage.setItem('zencoryx1', JSON.stringify({
        bankroll: state.engine.bankroll,
        trades: state.engine.trades.length,
        alerts: state.engine.alerts.length,
        mode: state.mode,
        at: nowIso()
      }));
    } catch (e) {}
  }

  function init() {
    // Dashboard page
    var isDashboard = !!$('eventList');
    var isStrategyPage = !!$('strategyList');
    var isPortfolioPage = !!$('pnlByTopic') || !!$('equityChart');

    // Load persisted sim state for continuity across pages.
    try { state.engine.load(); } catch (e) { /* ignore */ }

    if (isDashboard) {
      state.selectedTicker = state.engine.events[0] ? state.engine.events[0].ticker : null;
      bindControls();
      state.engine.on('alert', onAlert);
      state.engine.on('trade', onTrade);
      state.engine.on('resolve', onResolve);
      state.engine.on('tick', function () { renderLive(); });

      // Start in SIMULATED mode so UI is always alive.
      render();
      drawChart();
      renderBook();

      // Attempt live fetch in background (non-blocking). Keeps sim running either way.
      tryLiveFetch().then(function () { /* render already called */ });

      // Sim tick (1s) drives the sim engine + paper trading.
      state.simTimer = setInterval(function () {
        runSimTick();
        settlePaperTradesAgainstLive();
        saveLocal();
        if (state.mode === 'SIMULATED') { try { state.engine.save(); } catch(e){} }
      }, 1000);

      // Live refresh poll (10s) when in live mode.
      state.pollTimer = setInterval(function () {
        if (state.mode !== 'SIMULATED') refreshLive();
      }, 10000);

      // Also refresh live periodically in case it was SIMULATED but API became available? No — avoid noisy retries.
      renderLive();
      return;
    }

    // Strategy/portfolio pages: render from engine state (sim) and wire minimal updates.
    if (isStrategyPage) {
      renderStrategies();
      // refresh every few seconds
      setInterval(function () { renderStrategies(); }, 2000);
    }
    if (isPortfolioPage) {
      renderPortfolio();
      renderTrades();
      renderResolutions();
      setInterval(function () { renderPortfolio(); renderTrades(); renderResolutions(); }, 2000);
    }
  }

  function renderLive() {
    renderMode();
    renderSelected();
    renderEvents();
    drawChart();
    renderBook();
    drawEquity();
  }

  document.addEventListener('DOMContentLoaded', init);
})();

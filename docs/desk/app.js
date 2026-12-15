/* Zencoryx Kalshi demo desk.
 * Rules enforced in this file:
 *  - Every number shown comes from a Kalshi Trade API response (through /api/*), or is a
 *    clearly-labelled calculation over those numbers. Never filled in by hand.
 *  - Missing fields render as "—". Nothing is inferred from a price.
 *  - Topic classification is keyword-based and labelled as such.
 */
(function () {
  'use strict';

  var params = new URLSearchParams(location.search);
  // The signed proxy is a public Supabase Edge Function. The Vercel function in api/ is a
  // same-repo alternative and is tried as a fallback. Neither ever sees the key in the browser.
  var FN = 'https://feaxzaenefobyfiuyyur.supabase.co/functions/v1/kalshi';
  var CANDIDATES = [params.get('api') || FN, '/api', 'https://zencoryx-kalshi-demo.vercel.app/api']
    .filter(Boolean).map(function (u) { return u.replace(/\/$/, ''); });
  var API = CANDIDATES[0];
  var ENV = params.get('env') || 'prod';
  var SWING = 0.10;               // USD, either direction
  var MODEL_SCORE_MIN = 0.70;     // heuristic threshold, see methodology block in the page
  var POLL_MS = 10000;

  var TOPICS = [
    { id: 'gas', label: 'Gas prices', re: /\b(gas|gasoline|gasolene|natgas|natural gas|crude|oil|opec|wti|brent|diesel|fuel|barrel|pump price|refiner)\b/i },
    { id: 'elections', label: 'Elections', re: /\b(election|elections|president|presidential|senate|house|governor|congress|congressional|vote|voter|votes|primary|ballot|candidate|mayor|parliament|poll|polls|electoral|runoff|caucus)\b/i },
    { id: 'culture', label: 'Culture', re: /\b(culture|movie|film|films|box office|boxoffice|music|album|song|celebrity|tv|television|award|awards|oscar|oscars|grammy|grammys|emmy|emmett|billboard|streaming|netflix|taylor swift|grammys|rotten tomatoes|met gala|kardashian)\b/i },
    { id: 'crypto', label: 'Crypto', re: /\b(crypto|bitcoin|btc|ethereum|eth|solana|sol|xrp|ripple|dogecoin|doge|coinbase|binance|blockchain|stablecoin|usdc|usdt|satoshi|defi|nft)\b/i },
    { id: 'golf', label: 'Golf', re: /\b(golf|pga|lpga|masters|ryder cup|liv golf|the open|open championship|tour championship|fedex cup|birdie|eagle|scottie|scheffler|rory|mcilroy|woods)\b/i }
  ];

  var STRATEGIES = {
    momentum: { label: 'Momentum', rule: 'On a ≥$0.10 rise buy YES, on a ≥$0.10 fall buy NO.', test: function (a) { return true; }, side: function (a) { return a.delta > 0 ? 'yes' : 'no'; } },
    fade: { label: 'Mean reversion', rule: 'Take the opposite side of the swing and hold for the revert window.', test: function (a) { return true; }, side: function (a) { return a.delta > 0 ? 'no' : 'yes'; } },
    value: { label: 'Cheap tail', rule: 'Only act when the moved market is still priced under $0.20 (long-shot YES).', test: function (a) { return a.price < 0.20; }, side: function () { return 'yes'; } },
    fadeRich: { label: 'Rich fade', rule: 'Only act when the market is above $0.80; take NO against the crowd.', test: function (a) { return a.price > 0.80; }, side: function () { return 'no'; } }
  };

  var $ = function (id) { return document.getElementById(id); };
  var money = function (v, d) { return v == null || !isFinite(v) ? '—' : '$' + Number(v).toLocaleString(undefined, { minimumFractionDigits: d == null ? 2 : d, maximumFractionDigits: d == null ? 2 : d }); };
  var pct = function (v) { return v == null || !isFinite(v) ? '—' : (v * 100).toFixed(0) + '%'; };
  var num = function (v) { return v == null || v === '' || !isFinite(Number(v)) ? '—' : Number(v).toLocaleString(undefined, { maximumFractionDigits: 0 }); };
  var time = function (t) { return t ? new Date(t).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' }) : '—'; };
  var esc = function (s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); };

  var state = {
    markets: [], all: [], prev: new Map(), alerts: load('zx-alerts', []),
    selected: null, win: 3600, candles: [], ticks: new Map(), book: null,
    portfolio: null, paper: load('zx-paper', { trades: [], equity: [] }), topic: 'all',
    tickers: [], universeAt: 0, counts: {}, seriesUsed: [], settled: [],
    lastPoll: 0, pollTimer: null, armed: false, apiOk: false, error: null
  };

  function load(k, fallback) { try { var v = JSON.parse(localStorage.getItem(k)); return v == null ? fallback : v; } catch (e) { return fallback; } }
  function save(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) { /* quota */ } }

  /* ---------- Kalshi field readers (dollars first, legacy cents second) ---------- */
  function dstr(m, key) {
    var v = m[key + '_dollars'];
    if (v !== undefined && v !== null && v !== '') { var n = Number(v); if (isFinite(n)) return n; }
    return null;
  }
  function fpn(m, key) {
    var v = m[key + '_fp'];
    if (v !== undefined && v !== null && v !== '') { var n = Number(v); if (isFinite(n)) return n; }
    return null;
  }
  function bid(m) { var v = dstr(m, 'yes_bid'); return v; }
  function ask(m) {
    var a = dstr(m, 'yes_ask');
    if (a != null) return a;
    var noBid = dstr(m, 'no_bid');
    if (noBid != null) return 1 - noBid;   // yes ask == 1 - no bid (orderbook docs)
    return null;
  }
  function last(m) { return dstr(m, 'last_price'); }
  function mark(m) {
    var b = bid(m), a = ask(m);
    if (b != null && a != null) return (b + a) / 2;
    if (last(m) != null) return last(m);
    if (b != null) return b;
    if (a != null) return a;
    return null;
  }
  function vol24(m) { return fpn(m, 'volume_24h') != null ? fpn(m, 'volume_24h') : (m.volume_24h != null ? Number(m.volume_24h) : null); }
  function vol(m) { return fpn(m, 'volume') != null ? fpn(m, 'volume') : (m.volume != null ? Number(m.volume) : null); }
  function oi(m) { return fpn(m, 'open_interest') != null ? fpn(m, 'open_interest') : (m.open_interest != null ? Number(m.open_interest) : null); }
  function topicOf(m) {
    var hay = [m.title, m.subtitle, m.yes_sub_title, m.no_sub_title, m.event_ticker, m.ticker, m.series_ticker].filter(Boolean).join(' ');
    for (var i = 0; i < TOPICS.length; i++) if (TOPICS[i].re.test(hay)) return TOPICS[i].id;
    return null;
  }
  function topicLabel(id) { for (var i = 0; i < TOPICS.length; i++) if (TOPICS[i].id === id) return TOPICS[i].label; return 'unclassified'; }

  /* ---------- API ---------- */
  function withEnv(path) {
    if (!/\/(markets|market|orderbook|candles|events|coverage)\b/.test(path)) return path;
    return path + (path.indexOf('?') >= 0 ? '&' : '?') + 'env=' + encodeURIComponent(ENV);
  }
  function api(path) {
    var idx = CANDIDATES.indexOf(API);
    var url = withEnv(path);
    return fetch(API + url, { cache: 'no-store' }).then(function (r) {
      return r.json().then(function (j) {
        if (!r.ok) {
          var msg = (j && (j.message || j.error)) || ('HTTP ' + r.status);
          if (r.status === 404 && idx + 1 < CANDIDATES.length) { API = CANDIDATES[idx + 1]; return api(path); }
          var e = new Error(typeof msg === 'string' ? msg : JSON.stringify(msg)); e.payload = j; e.status = r.status; throw e;
        }
        return j;
      });
    });
  }

  function setConn(ok, text) {
    var pill = $('connPill'); if (!pill) return;
    pill.className = 'pill ' + (ok ? 'ok' : 'bad');
    $('connText').textContent = text;
  }

  /* ---------- polling ---------- */
  function poll() {
    var t0 = performance.now();
    var needUniverse = !state.tickers.length || (Date.now() - state.universeAt > 300000);
    var req = needUniverse
      ? api('/universe')
      : api('/markets?tickers=' + encodeURIComponent(state.tickers.slice(0, 150).join(',')) + '&limit=1000');
    req.then(function (res) {
      var open, settled = null;
      if (needUniverse) {
        open = res.markets || [];
        settled = res.settled || [];
        state.seriesUsed = res.series_used || [];
        state.counts = res.counts || {};
        state.universeAt = Date.now();
      } else {
        open = res.markets || [];
      }
      var ms = Math.round(performance.now() - t0);
      // Keep the desk readable: top 40 markets per topic by 24h contracts. The cap is shown
      // in the provenance line so nobody mistakes this for the full exchange list.
      var ranked = open.map(enrich).sort(function (a, b) { return (vol24(b) || 0) - (vol24(a) || 0); });
      var kept = [], perTopic = {};
      ranked.forEach(function (m) {
        var t = m.topic || 'other';
        perTopic[t] = perTopic[t] || 0;
        if (perTopic[t] >= 40) return;
        perTopic[t] += 1; kept.push(m);
      });
      state.markets = kept;
      if (needUniverse) {
        // Poll the most active tracked markets so one URL stays small (150 tickers max).
        state.tickers = kept.map(function (m) { return m.ticker; }).slice(0, 150);
      }
      if (settled) state.settled = settled.map(enrich);
      state.apiOk = true; state.error = null;
      state.lastPoll = Date.now();
      $('latencyPill').textContent = ms + ' ms';
      setConn(true, 'live feed · ' + time(Date.now()));
      $('provText').textContent = state.markets.length + ' tracked of ' + open.length + ' open (' +
        'top 40 per topic by 24h contracts) · ' + state.settled.length +
        ' settled · ' + state.seriesUsed.length + ' series tracked from ' +
        (ENV === 'prod' ? 'Kalshi production (public, read-only)' : 'Kalshi demo (signed)') +
        ' at ' + new Date().toLocaleTimeString() + ' · ' + API.replace('https://', '');
      detectSwings();
      renderAll();
      if (!state.selected && state.markets.length) select(state.markets[0].ticker);
      pollPortfolio();
    }).catch(function (e) {
      state.apiOk = false; state.error = e.message;
      setConn(false, e.status === 429 ? 'rate limited' : 'feed error');
      $('provText').textContent = 'Could not read the Kalshi feed: ' + e.message +
        '. Tables stay blank on purpose — no value is invented. Check /health on the proxy (' + API + '/health).';
      renderAll();
    });
  }

  function enrich(m) {
    var t = m.topic || topicOf(m);
    var markP = mark(m);
    var v24 = vol24(m);
    var dollar = (v24 != null && markP != null) ? v24 * markP : null;  // contracts × price, labelled estimate
    return Object.assign({}, m, { topic: t, mark: markP, dollars24: dollar });
  }

  function detectSwings() {
    var now = Date.now();
    state.markets.forEach(function (m) {
      var p = m.mark;
      if (p == null) return;
      var prev = state.prev.get(m.ticker);
      state.prev.set(m.ticker, p);
      var series = state.ticks.get(m.ticker) || [];
      series.push({ t: now, p: p });
      if (series.length > 240) series = series.slice(-240);
      state.ticks.set(m.ticker, series);
      if (prev == null) return;
      var delta = p - prev;
      if (Math.abs(delta) < SWING) return;
      var score = scoreAlert(delta, m);
      state.alerts.unshift({
        id: m.ticker + '-' + now, ticker: m.ticker, title: m.title || m.ticker, topic: m.topic,
        from: prev, to: p, delta: delta, at: now, score: score, fresh: true,
        volume24: vol24(m), url: 'https://kalshi.com/markets/' + encodeURIComponent(String(m.series_ticker || m.event_ticker || m.ticker).toLowerCase()),
        catalysts: catalystsFor(m.topic)
      });
    });
    state.alerts = state.alerts.slice(0, 300);
    save('zx-alerts', state.alerts);
    state.alerts.filter(function (a) { return a.fresh; }).forEach(function (a) { runStrategies(a); a.fresh = false; });
  }

  /* Heuristic only: how big the move is, weighted by how much activity the market has. */
  function scoreAlert(delta, m) {
    var v = vol24(m) || 0;
    var activity = Math.log10(1 + v);
    var liq = (bid(m) != null && ask(m) != null) ? 1 : 0.5;
    return Math.abs(delta) * activity * liq;
  }

  var CATALYSTS = {
    gas: [
      { label: 'EIA gasoline price data', url: 'https://www.eia.gov/petroleum/gasdiesel/' },
      { label: 'EIA weekly petroleum status', url: 'https://www.eia.gov/petroleum/supply/weekly/' }
    ],
    elections: [
      { label: 'FEC filings', url: 'https://www.fec.gov/data/' },
      { label: 'AP election results', url: 'https://apnews.com/hub/election-2024' }
    ],
    culture: [
      { label: 'Box Office Mojo', url: 'https://www.boxofficemojo.com/' },
      { label: 'Billboard charts', url: 'https://www.billboard.com/charts/' }
    ],
    crypto: [
      { label: 'SEC press releases', url: 'https://www.sec.gov/news/pressreleases' },
      { label: 'CFTC press releases', url: 'https://www.cftc.gov/PressRoom/PressReleases' }
    ],
    golf: [
      { label: 'PGA Tour leaderboard', url: 'https://www.pgatour.com/leaderboard' },
      { label: 'LPGA leaderboard', url: 'https://www.lpga.com/tournaments' }
    ]
  };
  function catalystsFor(t) { return CATALYSTS[t] || []; }

  /* ---------- paper trading ---------- */
  function openPaper(a, key) {
    var s = STRATEGIES[key];
    var side = s.side(a);
    var entry = side === 'yes' ? a.to : 1 - a.to;   // YES price vs 1 - YES price for the NO leg
    if (!isFinite(entry) || entry <= 0 || entry >= 1) return;
    state.paper.trades.unshift({
      id: 'p-' + Date.now() + '-' + key, strategy: key, ticker: a.ticker, title: a.title, topic: a.topic,
      side: side, entry: entry, qty: 10, openedAt: Date.now(), mark: entry, pnl: 0, status: 'open', alertDelta: a.delta
    });
    state.paper.trades = state.paper.trades.slice(0, 200);
    save('zx-paper', state.paper);
  }
  function runStrategies(a) {
    var recent = state.paper.trades.filter(function (t) { return t.ticker === a.ticker && t.openedAt > Date.now() - 60000; });
    Object.keys(STRATEGIES).forEach(function (k) {
      if (recent.length >= 4) return;                     // cap churn per market
      if (!STRATEGIES[k].test(a)) return;
      openPaper(a, k);
    });
  }
  function markPaper() {
    var changed = false;
    state.paper.trades.forEach(function (t) {
      var m = state.markets.filter(function (x) { return x.ticker === t.ticker; })[0];
      if (m && m.mark != null) {
        t.mark = t.side === 'yes' ? m.mark : 1 - m.mark;
        t.pnl = (t.mark - t.entry) * t.qty;
        changed = true;
      }
      if (t.status === 'open' && Date.now() - t.openedAt > 15 * 60000) { t.status = 'closed'; changed = true; }
    });
    if (changed) { save('zx-paper', state.paper); }
  }
  function paperTotals() {
    var open = 0, closed = 0, byStrategy = {};
    Object.keys(STRATEGIES).forEach(function (k) { byStrategy[k] = { n: 0, pnl: 0, openN: 0 }; });
    state.paper.trades.forEach(function (t) {
      var b = byStrategy[t.strategy] || (byStrategy[t.strategy] = { n: 0, pnl: 0, openN: 0 });
      b.n += 1; b.pnl += t.pnl || 0;
      if (t.status === 'open') { open += t.pnl || 0; b.openN += 1; } else closed += t.pnl || 0;
    });
    return { open: open, closed: closed, total: open + closed, byStrategy: byStrategy };
  }

  /* ---------- rendering ---------- */
  function renderAll() {
    renderCounts(); renderList(); renderDetail(); renderChats(); renderKPIs();
    renderResolutions(); renderStrategies(); renderPortfolio(); drawChart();
  }

  function renderCounts() {
    var counts = { all: state.markets.length };
    TOPICS.forEach(function (t) { counts[t.id] = state.markets.filter(function (m) { return m.topic === t.id; }).length; });
    Object.keys(counts).forEach(function (k) { var el = $('c-' + k); if (el) el.textContent = counts[k]; });
  }

  function visible() {
    var q = ($('search').value || '').toLowerCase();
    var list = state.markets.filter(function (m) {
      if (state.topic !== 'all' && m.topic !== state.topic) return false;
      if (!q) return true;
      return (String(m.title || '') + ' ' + m.ticker + ' ' + (m.event_ticker || '')).toLowerCase().indexOf(q) >= 0;
    });
    var sort = $('sortSel').value;
    list.sort(function (a, b) {
      if (sort === 'contracts') return (vol24(b) || 0) - (vol24(a) || 0);
      if (sort === 'move') return Math.abs((b.mark || 0) - (last(b) || 0)) - Math.abs((a.mark || 0) - (last(a) || 0));
      if (sort === 'close') return new Date(a.close_time || 8.64e15) - new Date(b.close_time || 8.64e15);
      return (b.dollars24 || 0) - (a.dollars24 || 0);
    });
    return list;
  }

  function renderList() {
    var list = visible(), host = $('eventList');
    if (!list.length) {
      host.innerHTML = '<div class="empty">' + (state.apiOk
        ? 'No open markets in this topic matched the filter. Kalshi may simply have nothing open; nothing is substituted.'
        : 'Feed unavailable — <code>' + esc(state.error || '') + '</code>') + '</div>';
      return;
    }
    var groups = {};
    list.forEach(function (m) {
      var g = state.topic === 'all' ? (m.topic || 'other') : 'one';
      (groups[g] = groups[g] || []).push(m);
    });
    var html = '';
    Object.keys(groups).forEach(function (g) {
      if (state.topic === 'all') html += '<div class="group-head">' + esc(topicLabel(g)) + ' <em>' + groups[g].length + '</em></div>';
      groups[g].forEach(function (m) {
        var b = bid(m), a = ask(m), l = last(m);
        html += '<button class="event' + (m.ticker === state.selected ? ' sel' : '') + '" data-ticker="' + esc(m.ticker) + '">' +
          '<span class="ev-main"><b>' + esc(m.title || m.ticker) + '</b><small>' + esc(m.ticker) + ' · closes ' + (m.close_time ? new Date(m.close_time).toLocaleDateString() : '—') + '</small></span>' +
          '<span class="ev-quote"><b>' + (m.mark != null ? money(m.mark) : '—') + '</b><small>' + (b != null ? money(b) : '—') + ' / ' + (a != null ? money(a) : '—') + '</small></span>' +
          '<span class="ev-vol"><b>' + (m.dollars24 != null ? '$' + Math.round(m.dollars24).toLocaleString() : '—') + '</b><small>' + num(vol24(m)) + ' contracts</small></span>' +
          '<span class="ev-oi"><b>' + num(oi(m)) + '</b><small>open interest</small></span>' +
          '</button>';
      });
    });
    host.innerHTML = html;
    Array.prototype.forEach.call(host.querySelectorAll('.event'), function (el) {
      el.addEventListener('click', function () { select(el.getAttribute('data-ticker')); });
    });
  }

  function select(ticker) {
    state.selected = ticker;
    var m = find(ticker);
    if (m) {
      $('kalshiLink').href = 'https://kalshi.com/markets/' + encodeURIComponent(String(m.series_ticker || m.event_ticker || m.ticker).toLowerCase());
      $('ordTicker').value = m.ticker;
      setOrderPrice();
    }
    renderList(); renderDetail(); loadCandles(); loadBook(); drawChart();
  }
  function find(t) { return state.markets.filter(function (m) { return m.ticker === t; })[0] || state.settled && state.settled.filter(function (m) { return m.ticker === t; })[0]; }

  function renderDetail() {
    var m = state.selected ? find(state.selected) : null;
    if (!m) { $('detTitle').textContent = 'Select a market'; $('detSub').textContent = '—'; $('detChips').innerHTML = ''; return; }
    $('detTitle').textContent = m.title || m.ticker;
    $('detSub').innerHTML = esc(m.ticker) + ' · ' + esc(topicLabel(m.topic)) + ' · status <b>' + esc(m.status || '—') + '</b>' +
      (m.result ? ' · result <b>' + esc(m.result) + '</b>' : '') +
      '<br><span class="fine">' + esc((m.rules_primary || '').slice(0, 220)) + (m.rules_primary && m.rules_primary.length > 220 ? '…' : '') + '</span>';
    var b = bid(m), a = ask(m);
    var chips = [
      ['YES bid', money(b)], ['YES ask', money(a)], ['Last', money(last(m))],
      ['Spread', (a != null && b != null) ? money(a - b) : '—'],
      ['24h volume', num(vol24(m)) + ' contracts'],
      ['24h $ volume (est.)', m.dollars24 != null ? '$' + Math.round(m.dollars24).toLocaleString() : '—'],
      ['Open interest', num(oi(m))],
      ['Closes', m.close_time ? new Date(m.close_time).toLocaleString() : '—']
    ];
    $('detChips').innerHTML = chips.map(function (c) { return '<span class="chip"><i>' + esc(c[0]) + '</i>' + esc(c[1]) + '</span>'; }).join('');
    setOrderPrice();
  }

  function setOrderPrice() {
    var m = state.selected ? find(state.selected) : null; if (!m) return;
    var side = $('ordSide').value, b = bid(m), a = ask(m);
    var px = side === 'bid' ? a : b;
    if (px != null) $('ordPrice').value = px.toFixed(2);
  }

  function renderKPIs() {
    $('kMarkets').textContent = state.markets.length || '0';
    $('kAlerts').textContent = state.alerts.length;
    var lastHour = state.alerts.filter(function (al) { return al.at > Date.now() - 3600000; }).length;
    $('kAlertsSub').textContent = lastHour + ' in the last hour';
    var big = state.alerts.slice().sort(function (x, y) { return Math.abs(y.delta) - Math.abs(x.delta); })[0];
    $('kBiggest').textContent = big ? (big.delta > 0 ? '+' : '−') + money(Math.abs(big.delta)) : '—';
    $('kBiggestSub').textContent = big ? (big.title || big.ticker).slice(0, 44) : 'no threshold crossings yet';
    var tot = paperTotals();
    $('kPaper').textContent = (tot.total >= 0 ? '+' : '−') + money(Math.abs(tot.total));
    $('kPaper').className = tot.total >= 0 ? 'pos' : 'neg';
    $('kPaperSub').textContent = state.paper.trades.filter(function (t) { return t.status === 'open'; }).length + ' open paper legs';
  }

  function renderChats() {
    var all = state.alerts;
    var model = all.filter(function (a) { return a.score >= MODEL_SCORE_MIN; });
    draw('chatAll', all, false);
    draw('chatModel', model, true);
    function draw(id, arr, isModel) {
      var host = $(id);
      if (!arr.length) {
        host.innerHTML = '<li class="chat-empty">' + (state.apiOk
          ? 'No swing ≥ $0.10 yet. Baselines are set on the first poll; alerts need two observations of the same market.'
          : 'Waiting for the feed.') + '</li>';
        return;
      }
      host.innerHTML = arr.slice(0, 120).map(function (a) {
        var dir = a.delta > 0 ? '▲' : '▼';
        var roi = a.delta > 0 ? (1 - a.to) / Math.max(a.to, 0.01) : a.to / Math.max(1 - a.to, 0.01);
        var cat = (a.catalysts || []).map(function (c) { return '<a href="' + c.url + '" target="_blank" rel="noopener">' + esc(c.label) + '</a>'; }).join(' · ');
        return '<li class="chat-row ' + (a.delta > 0 ? 'up' : 'down') + '">' +
          '<time>' + time(a.at) + '</time>' +
          '<span class="chat-body"><b>' + dir + ' ' + money(Math.abs(a.delta)) + '</b> ' + esc(a.title) +
          '<small>' + esc(topicLabel(a.topic)) + ' · ' + esc(a.ticker) + ' · ' + money(a.from) + ' → ' + money(a.to) +
          (isModel ? ' · score ' + a.score.toFixed(2) + ' · max ROI if correct ' + pct(roi) : '') + '</small></span>' +
          '<span class="chat-src">' + (cat ? '<span class="src-label">possible catalysts:</span> ' + cat : '') + '</span>' +
          '</li>';
      }).join('');
    }
  }

  function renderResolutions() {
    var rows = (state.settled || []).filter(function (m) { return m.result === 'yes' || m.result === 'no'; });
    $('resMeta').textContent = rows.length + ' settled markets returned';
    if (!rows.length) { $('resRows').innerHTML = '<tr><td colspan="4" class="empty">No settled markets returned by the API for the requested page.</td></tr>'; return; }
    $('resRows').innerHTML = rows.slice(0, 40).map(function (m) {
      var link = 'https://kalshi.com/markets/' + encodeURIComponent(String(m.series_ticker || m.event_ticker || m.ticker).toLowerCase());
      var when = m.settlement_ts || m.close_time || m.expiration_time;
      return '<tr><td><a href="' + link + '" target="_blank" rel="noopener">' + esc((m.title || m.ticker).slice(0, 46)) + '</a><small>' + esc(m.ticker) + '</small></td>' +
        '<td><span class="res ' + esc(m.result) + '">' + esc(String(m.result).toUpperCase()) + '</span></td>' +
        '<td>' + (when ? new Date(when).toLocaleString() : '—') + '</td>' +
        '<td><a href="https://docs.kalshi.com/api-reference/market/get-markets" target="_blank" rel="noopener">result field</a></td></tr>';
    }).join('');
  }

  function renderStrategies() {
    var tot = paperTotals();
    $('strategyCards').innerHTML = Object.keys(STRATEGIES).map(function (k) {
      var s = STRATEGIES[k], b = tot.byStrategy[k] || { n: 0, pnl: 0, openN: 0 };
      return '<div class="strat"><div class="strat-head"><b>' + esc(s.label) + '</b><span class="' + (b.pnl >= 0 ? 'pos' : 'neg') + '">' + (b.pnl >= 0 ? '+' : '−') + money(Math.abs(b.pnl)) + '</span></div>' +
        '<small>' + esc(s.rule) + '</small><div class="strat-meta">' + b.n + ' legs · ' + b.openN + ' open</div></div>';
    }).join('');
    drawEquity();
  }

  function renderPortfolio() {
    var p = state.portfolio;
    var bal = p && p.balance && p.balance.balance != null ? Number(p.balance.balance) : null;
    $('kCash').textContent = bal != null ? money(bal / 100) : '—';
    $('kCashSub').textContent = p && p.balance && p.balance.error ? 'balance unavailable' : 'portfolio/balance';
    var pos = (p && p.positions && p.positions.market_positions) || [];
    $('kPos').textContent = p && p.positions ? pos.length : '—';
    var rows = pos.slice(0, 25).map(function (x) {
      var mk = state.markets.filter(function (m) { return m.ticker === x.ticker; })[0];
      return '<tr><td>' + esc((x.ticker || '').slice(0, 30)) + '</td><td>' + num(x.position) + '</td><td>' + (x.market_exposure != null ? money(Number(x.market_exposure) / 100) : '—') + '</td><td>' + (mk && mk.mark != null ? money(mk.mark) : '—') + '</td></tr>';
    }).join('');
    $('posRows').innerHTML = rows || '<tr><td colspan="4" class="empty">No positions returned for this demo account.</td></tr>';
    $('posMeta').textContent = p && p.positions ? pos.length + ' positions' : 'portfolio/positions';

    var fills = (p && p.fills && (p.fills.fills || p.fills.trades)) || [];
    $('fillRows').innerHTML = fills.slice(0, 20).map(function (f) {
      return '<tr><td>' + time(f.created_time || f.ts) + '</td><td>' + esc((f.ticker || f.market_ticker || '').slice(0, 24)) + '</td><td>' + num(f.count || f.qty) + '</td><td>' + (f.yes_price != null ? money(Number(f.yes_price) / 100) : (f.price_dollars ? money(Number(f.price_dollars)) : '—')) + '</td></tr>';
    }).join('') || '<tr><td colspan="4" class="empty">No fills returned.</td></tr>';
    $('fillMeta').textContent = p && p.fills ? fills.length + ' fills' : 'portfolio/fills';
  }

  function pollPortfolio() {
    api('/portfolio').then(function (p) { state.portfolio = p; renderPortfolio(); })
      .catch(function (e) {
        // Signed account routes are locked unless the server sets DESK_ACCESS_TOKEN (F-45-01, 2026-12-15).
        var msg = (e && e.status === 403) ? 'demo account locked: server requires DESK_ACCESS_TOKEN' : (e && e.message) || 'unavailable';
        state.portfolio = { balance: { error: msg }, positions: { error: msg }, fills: { error: msg } };
        renderPortfolio();
      });
  }

  /* ---------- order book ---------- */
  function loadBook() {
    if (!state.selected) return;
    api('/orderbook?ticker=' + encodeURIComponent(state.selected) + '&depth=20').then(function (j) {
      state.book = j; renderBook();
    }).catch(function (e) {
      $('bookRows').innerHTML = '<tr><td colspan="4" class="empty">Order book unavailable: ' + esc(e.message) + '</td></tr>';
    });
  }

  function renderBook() {
    var j = state.book, m = find(state.selected);
    if (!j || !j.orderbook_fp) { return; }
    var yes = (j.orderbook_fp.yes_dollars || []).map(function (l) { return { price: Number(l[0]), count: Number(l[1]) }; }).filter(function (l) { return isFinite(l.price) && isFinite(l.count); });
    var no = (j.orderbook_fp.no_dollars || []).map(function (l) { return { price: Number(l[0]), count: Number(l[1]) }; }).filter(function (l) { return isFinite(l.price) && isFinite(l.count); });
    // asks are derived: yes ask = 1 - no bid (documented equivalence)
    var asks = no.map(function (l) { return { price: 1 - l.price, count: l.count, derived: true }; })
      .sort(function (a, b) { return a.price - b.price; });
    var besBids = yes.sort(function (a, b) { return b.price - a.price; });
    var rows = '';
    var cumA = 0;
    asks.slice(0, 8).forEach(function (l) { cumA += l.count; rows += row(l.count, l.price, 'ask (derived)', cumA, 'ask'); });
    var cumB = 0;
    besBids.slice(0, 8).forEach(function (l) { cumB += l.count; rows += row(l.count, l.price, 'yes bid', cumB, 'bid'); });
    $('bookRows').innerHTML = rows || '<tr><td colspan="4" class="empty">The API returned an empty book (no resting bids).</td></tr>';
    var best = besBids[0], bestAsk = asks[0];
    $('bookMeta').textContent = (best ? 'best bid ' + money(best.price) : 'no bid') + ' · ' +
      (bestAsk ? 'best ask ' + money(bestAsk.price) : 'no ask') +
      (best && bestAsk ? ' · spread ' + money(bestAsk.price - best.price) : '') +
      ' · ' + ((yes.length + no.length)) + ' price levels';
    if (m) {
      var px = $('ordSide').value === 'bid' ? (bestAsk ? bestAsk.price : ask(m)) : (best ? best.price : bid(m));
      if (px != null && isFinite(px)) $('ordPrice').value = Number(px).toFixed(2);
    }
    function row(count, price, side, cum, cls) {
      return '<tr class="' + cls + '"><td>' + num(count) + '</td><td>' + money(price) + '</td><td>' + side + '</td><td>' + num(cum) + '</td></tr>';
    }
  }

  /* ---------- candles + live chart ---------- */
  function loadCandles() {
    var m = state.selected ? find(state.selected) : null;
    if (!m) return;
    var series = m.series_ticker || m.event_ticker;
    if (!series) { $('chartNote').textContent = 'series ticker not returned — candles unavailable'; return; }
    var period = state.win <= 3600 ? 1 : (state.win <= 21600 ? 1 : 60);
    var span = Math.max(state.win, 600);
    api('/candles?series=' + encodeURIComponent(series) + '&ticker=' + encodeURIComponent(m.ticker) + '&period=' + period + '&span=' + span)
      .then(function (j) {
        state.candles = (j.candlesticks || []).map(function (c) {
          var p = c.price || {};
          var close = Number(p.close);
          return { t: Number(c.end_period_ts) * 1000, p: isFinite(close) ? close : null, vol: Number(c.volume_fp) };
        }).filter(function (c) { return c.p != null; });
        $('chartNote').textContent = period + '-minute candles · ' + state.candles.length + ' periods returned';
        drawChart();
      }).catch(function (e) {
        state.candles = [];
        $('chartNote').textContent = 'candles unavailable: ' + e.message;
        drawChart();
      });
  }

  function drawChart() {
    var c = $('priceChart'); if (!c) return;
    var ctx = c.getContext('2d');
    var dpr = window.devicePixelRatio || 1;
    var w = c.clientWidth || 600, h = 260;
    c.width = w * dpr; c.height = h * dpr;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, w, h);
    var padL = 46, padR = 10, padT = 12, padB = 26;
    var now = Date.now(), from = now - state.win * 1000;
    var pts = state.candles.filter(function (p) { return p.t >= from; }).map(function (p) { return { t: p.t, p: p.p, live: false }; });
    var ticks = (state.ticks.get(state.selected) || []).filter(function (p) { return p.t >= from; }).map(function (p) { return { t: p.t, p: p.p, live: true }; });
    pts = pts.concat(ticks).sort(function (a, b) { return a.t - b.t; });

    ctx.strokeStyle = '#1e2a3d'; ctx.fillStyle = '#7f90ab'; ctx.font = '10px ui-monospace, monospace';
    for (var i = 0; i <= 5; i++) {
      var y = padT + (h - padT - padB) * (i / 5);
      ctx.beginPath(); ctx.moveTo(padL, y); ctx.lineTo(w - padR, y); ctx.stroke();
      ctx.fillText('$' + (1 - i / 5).toFixed(1), 6, y + 3);
    }
    var m = state.selected ? find(state.selected) : null;
    if (m) {
      ctx.fillStyle = '#9fb0d0';
      ctx.fillText((m.title || m.ticker).slice(0, 72), padL + 4, 10);
    }
    if (pts.length < 2) {
      ctx.fillStyle = '#6b7c96';
      ctx.fillText('no price observations in this window yet', padL + 8, h / 2);
      return;
    }
    var X = function (t) { return padL + (w - padL - padR) * ((t - from) / (state.win * 1000)); };
    var Y = function (p) { return padT + (h - padT - padB) * (1 - Math.max(0, Math.min(1, p))); };
    ctx.beginPath();
    pts.forEach(function (p, idx) { idx ? ctx.lineTo(X(p.t), Y(p.p)) : ctx.moveTo(X(p.t), Y(p.p)); });
    ctx.strokeStyle = '#4ade80'; ctx.lineWidth = 1.6; ctx.stroke();

    // swing markers from the alert log
    state.alerts.filter(function (a) { return a.ticker === state.selected && a.at >= from; }).forEach(function (a) {
      var x = X(a.at), y = Y(a.to);
      ctx.beginPath(); ctx.arc(x, y, 3.5, 0, 7);
      ctx.fillStyle = a.delta > 0 ? '#f59e0b' : '#ef4444'; ctx.fill();
    });
    var lastPt = pts[pts.length - 1];
    ctx.beginPath(); ctx.arc(X(lastPt.t), Y(lastPt.p), 4, 0, 7); ctx.fillStyle = '#60a5fa'; ctx.fill();

    ctx.fillStyle = '#7f90ab';
    ctx.fillText(time(from), padL, h - 8);
    ctx.fillText('now', w - padR - 24, h - 8);
    ctx.fillText('$' + lastPt.p.toFixed(2), w - padR - 46, Y(lastPt.p) - 6);
  }

  function drawEquity() {
    var c = $('equityChart'); if (!c) return;
    var ctx = c.getContext('2d'), dpr = window.devicePixelRatio || 1;
    var w = c.clientWidth || 300, h = 110;
    c.width = w * dpr; c.height = h * dpr; ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, w, h);
    var eq = state.paper.equity.slice(-120);
    ctx.fillStyle = '#7f90ab'; ctx.font = '10px ui-monospace, monospace';
    ctx.fillText('paper equity, marked to mid (cumulative $)', 4, 10);
    if (eq.length < 2) { ctx.fillText('collecting…', 4, h / 2); return; }
    var min = Math.min.apply(null, eq), max = Math.max.apply(null, eq);
    if (max === min) { max = min + 1; }
    ctx.beginPath();
    eq.forEach(function (v, i) {
      var x = 4 + (w - 8) * (i / (eq.length - 1));
      var y = 16 + (h - 24) * (1 - (v - min) / (max - min));
      i ? ctx.lineTo(x, y) : ctx.moveTo(x, y);
    });
    ctx.strokeStyle = eq[eq.length - 1] >= 0 ? '#4ade80' : '#ef4444'; ctx.lineWidth = 1.5; ctx.stroke();
  }

  /* ---------- orders ---------- */
  function sendOrder() {
    if (!state.armed) return;
    if (ENV !== 'demo') {
      $('ordOut').innerHTML = 'Order strip is bound to the <b>demo</b> environment. Switch the market feed to DEMO to place orders — a production price is not a demo fill price.';
      return;
    }
    var body = {
      ticker: $('ordTicker').value,
      side: $('ordSide').value,
      count: Number($('ordCount').value),
      price: Number($('ordPrice').value),
      time_in_force: 'immediate_or_cancel'
    };
    $('ordOut').textContent = 'Sending…';
    fetch(API + '/order', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
      .then(function (r) { return r.json().then(function (j) { return { ok: r.ok, status: r.status, j: j }; }); })
      .then(function (res) {
        $('ordOut').innerHTML = '<b>' + (res.ok ? 'Accepted (HTTP ' + res.status + ')' : 'Rejected (HTTP ' + res.status + ')') + '</b> ' +
          '<code>' + esc(JSON.stringify(res.j.response || res.j).slice(0, 400)) + '</code>';
        pollPortfolio();
      })
      .catch(function (e) { $('ordOut').textContent = 'Order request failed: ' + e.message; });
  }

  /* ---------- wiring ---------- */
  function init() {
    document.querySelectorAll('#topicTabs [data-topic]').forEach(function (b) {
      b.addEventListener('click', function () {
        document.querySelectorAll('#topicTabs [data-topic]').forEach(function (x) { x.classList.remove('active'); });
        b.classList.add('active'); state.topic = b.getAttribute('data-topic'); renderList();
        var first = visible()[0]; if (first) select(first.ticker);
      });
    });
    document.querySelectorAll('#windows [data-win]').forEach(function (b) {
      b.addEventListener('click', function () {
        document.querySelectorAll('#windows [data-win]').forEach(function (x) { x.classList.remove('active'); });
        b.classList.add('active'); state.win = Number(b.getAttribute('data-win')); loadCandles(); drawChart();
      });
    });
    $('search').addEventListener('input', renderList);
    $('sortSel').addEventListener('change', renderList);
    $('refreshBtn').addEventListener('click', poll);
    $('ordSide').addEventListener('change', setOrderPrice);
    $('armOrders').addEventListener('change', function () {
      state.armed = this.checked;
      $('ordSend').disabled = !state.armed;
      $('ordOut').textContent = state.armed
        ? 'Armed: orders go to the Kalshi demo account through POST /portfolio/events/orders. Demo money only.'
        : 'Locked.';
    });
    $('ordSend').addEventListener('click', sendOrder);
    document.querySelectorAll('#envSeg [data-env]').forEach(function (b) {
      b.addEventListener('click', function () {
        document.querySelectorAll('#envSeg [data-env]').forEach(function (x) { x.classList.remove('active'); });
        b.classList.add('active');
        ENV = b.getAttribute('data-env');
        state.prev.clear(); state.ticks.clear();
        poll();
      });
    });
    var envDefault = $('envSeg').querySelector('[data-env="' + ENV + '"]');
    if (envDefault) { document.querySelectorAll('#envSeg [data-env]').forEach(function (x) { x.classList.remove('active'); }); envDefault.classList.add('active'); }
    window.addEventListener('resize', function () { drawChart(); drawEquity(); });
    setInterval(function () { $('clock').textContent = new Date().toLocaleTimeString(); }, 1000);

    poll();
    state.pollTimer = setInterval(function () {
      poll();
      markPaper();
      state.paper.equity.push(paperTotals().total);
      if (state.paper.equity.length > 500) state.paper.equity = state.paper.equity.slice(-500);
      save('zx-paper', state.paper);
      renderChats(); renderKPIs(); renderStrategies();
    }, POLL_MS);

    if (state.alerts.length) renderChats();
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();

/* Zencoryx A9 public-data dashboard. No credentials, no order submission. */
(function () {
  'use strict';
  const PROXY = 'https://feaxzaenefobyfiuyyur.supabase.co/functions/v1/kalshi-public-proxy';
  const VERCEL = 'https://zencoryx-kalshi-demo-2d7bhlgvy-vercx.vercel.app/api/kalshi';
  const DIRECT = 'https://external-api.demo.kalshi.co/trade-api/v2';
  const DOCS_MARKET = 'https://docs.kalshi.com/api-reference/market/get-market';
  const DOCS_ORDERBOOK = 'https://docs.kalshi.com/api-reference/market/get-market-orderbook';
  const MARKET_PATH = '/markets?limit=200&status=open&mve_filter=exclude';
  const TOPICS = {
    'gas-prices': /\b(gas prices?|gasoline|diesel|fuel|crude oil|oil prices?|eia|petroleum)\b/i,
    'elections': /election|politic|president|senate|governor|congress|vote|primary|nato|pope/i,
    'culture': /movie|music|album|billboard|oscar|emmy|grammy|celebrity|culture|box office|entertainment|rotten|wuthering/i,
    'crypto': /\b(bitcoin|btc|ethereum|eth|crypto(currency)?|solana|doge(coin)?|coinbase)\b/i,
    'golf': /golf|pga|masters|ryder cup|lpga/i
  };
  const TOPIC_LABEL = {
    'gas-prices': 'Gas prices', 'elections': 'Elections', 'culture': 'Culture', 'crypto': 'Crypto', 'golf': 'Golf'
  };
  const STRATEGIES = ['momentum', 'mean_reversion', 'breakout'];
  const state = {
    markets: [], byTicker: {}, history: {}, alerts: [], resolutions: [],
    topic: 'all', selected: '', period: 300000, feedLabel: 'Connecting…',
    simTrades: load('a9_sim_trades', []), autoSim: true, autoCount: 0, timer: null
  };

  function load(k, fallback) { try { return JSON.parse(localStorage.getItem(k)) || fallback; } catch (e) { return fallback; } }
  function save(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) {} }
  function esc(v) { return String(v == null ? '' : v).replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c])); }
  function num(v) { if (v === '' || v == null) return null; const n = Number(v); return Number.isFinite(n) ? n : null; }
  function fmt(v) { const n = num(v); return n == null ? '—' : String(v); }
  function dollars(v) { const n = num(v); return n == null ? '—' : '$' + n.toFixed(2); }
  function source(url, label) { return '<a class="source" href="' + esc(url) + '" target="_blank" rel="noreferrer">' + esc(label || 'official source') + '</a>'; }
  function marketUrl(m) { return DIRECT + '/markets/' + encodeURIComponent(m.ticker); }
  function blank(text) { return '<span class="blank-cell"></span> <span class="flag">' + esc(text || 'unverified — blank') + '</span>'; }
  function setText(id, text) { const el = document.getElementById(id); if (el) el.textContent = text; }
  function setHtml(id, html) { const el = document.getElementById(id); if (el) el.innerHTML = html; }
  function statusPill(label, cls) { setHtml('dataStatus', '<span class="badge ' + (cls || '') + '">' + esc(label) + '</span>'); }
  function classify(m) {
    const hay = [m.category, m.series_ticker, m.event_ticker, m.ticker, m.title, m.subtitle, m.yes_sub_title].filter(Boolean).join(' ');
    for (const key of Object.keys(TOPICS)) if (TOPICS[key].test(hay)) return key;
    if (/Elections|Politics/i.test(m.category || '')) return 'elections';
    if (/Entertainment/i.test(m.category || '')) return 'culture';
    return '';
  }
  function topicName(m) { const k = classify(m); return k ? TOPIC_LABEL[k] : ''; }

  async function getData(path) {
    const urls = [
      [PROXY + '?path=' + encodeURIComponent(path), 'Supabase public proxy'],
      [VERCEL + '?path=' + encodeURIComponent(path), 'Vercel public proxy'],
      [DIRECT + path, 'Kalshi public REST (direct)']
    ];
    const attempts = urls.map(async ([url, label]) => {
      const r = await fetch(url, { cache: 'no-store', headers: { Accept: 'application/json' } });
      if (!r.ok) throw new Error(label + ' HTTP ' + r.status);
      return { data: await r.json(), label: label, url: url };
    });
    return await Promise.any(attempts);
  }

  function updateMarketState(markets, label) {
    const now = Date.now();
    for (const m of markets || []) {
      if (!m || !m.ticker) continue;
      const prev = state.byTicker[m.ticker];
      const price = num(m.last_price_dollars);
      if (price != null) {
        const h = state.history[m.ticker] || (state.history[m.ticker] = []);
        h.push({ t: now, p: price, source: marketUrl(m) });
        state.history[m.ticker] = h.filter(x => now - x.t <= 3600000).slice(-400);
        if (prev && prev.price != null && Math.abs(price - prev.price) >= 0.10) {
          state.alerts.push({ t: now, ticker: m.ticker, title: m.title || m.ticker, from: prev.price, to: price, delta: price - prev.price, source: marketUrl(m), causal: '' });
        }
      }
      if (m.result === 'yes' || m.result === 'no') {
        const existing = state.resolutions.find(r => r.ticker === m.ticker);
        if (!existing) state.resolutions.push({ t: now, ticker: m.ticker, title: m.title || m.ticker, result: m.result, source: marketUrl(m) });
      }
      state.byTicker[m.ticker] = { price: price, market: m };
    }
    state.markets = markets || [];
    state.feedLabel = label;
    state.alerts = state.alerts.slice(-100);
    save('a9_history', state.history);
    save('a9_alerts', state.alerts);
    save('a9_resolutions', state.resolutions);
  }

  function marketRows() {
    let list = state.markets.slice();
    if (state.topic !== 'all') list = list.filter(m => classify(m) === state.topic);
    return list.sort((a, b) => (num(b.volume_24h_fp) || -1) - (num(a.volume_24h_fp) || -1));
  }

  function renderMarketTable(containerId) {
    const el = document.getElementById(containerId); if (!el) return;
    const list = marketRows().slice(0, 60);
    if (!list.length) { el.innerHTML = '<div class="unverified">No verified markets available for this view. Values are intentionally blank. ' + source(DOCS_MARKET, 'official Get Markets') + '</div>'; return; }
    const rows = list.map(m => {
      const t = topicName(m);
      return '<tr><td>' + esc(m.ticker) + '</td><td>' + esc(m.title || m.ticker) + '</td><td>' + (t ? esc(t) : blank('topic heuristic unclassified')) + '</td><td>' + esc(fmt(m.last_price_dollars)) + '</td><td>' + esc(fmt(m.yes_bid_dollars)) + '</td><td>' + esc(fmt(m.yes_ask_dollars)) + '</td><td>' + esc(fmt(m.volume_24h_fp)) + '</td><td>' + blank('no official traded-dollar total') + '</td><td>' + esc(m.status || '') + '</td><td>' + source(marketUrl(m), 'market') + ' · ' + source(DOCS_MARKET, 'docs') + '</td></tr>';
    }).join('');
    el.innerHTML = '<div class="table-wrap"><table><thead><tr><th>Ticker</th><th>Event / market</th><th>Topic (heuristic)</th><th>Last price</th><th>Yes bid</th><th>Yes ask</th><th>24h contracts</th><th>Dollar amount</th><th>Status</th><th>Official source</th></tr></thead><tbody>' + rows + '</tbody></table></div><p class="small muted">Ranking uses official <code>volume_24h_fp</code> contract count, not traded dollars. REST responses are cached and may lag. ' + source(DOCS_MARKET, 'official Get Markets') + '</p>';
  }

  function renderSelect() {
    const sel = document.getElementById('marketSelect'); if (!sel) return;
    const list = marketRows();
    sel.innerHTML = list.map(m => '<option value="' + esc(m.ticker) + '">' + esc((m.title || m.ticker).slice(0, 90)) + '</option>').join('');
    if (state.selected && list.some(m => m.ticker === state.selected)) sel.value = state.selected;
    else state.selected = list.length ? list[0].ticker : '';
  }

  function renderChart() {
    const el = document.getElementById('priceChart'); if (!el) return;
    const h = (state.history[state.selected] || []).filter(x => Date.now() - x.t <= state.period);
    if (h.length < 2) { el.innerHTML = '<div class="unverified">No verified price history yet. The chart starts after two official REST observations. ' + source(DOCS_MARKET, 'official Get Markets') + '</div>'; return; }
    const W = 760, H = 220, L = 46, R = 12, T = 12, B = 30;
    const t0 = h[0].t, t1 = h[h.length - 1].t, span = Math.max(1, t1 - t0);
    const pts = h.map(x => [L + (x.t - t0) / span * (W - L - R), H - B - Math.max(0, Math.min(1, x.p)) * (H - T - B)]);
    const poly = pts.map(p => p[0].toFixed(1) + ',' + p[1].toFixed(1)).join(' ');
    el.innerHTML = '<svg viewBox="0 0 ' + W + ' ' + H + '" role="img" aria-label="Contract price over time"><line x1="' + L + '" y1="' + T + '" x2="' + L + '" y2="' + (H - B) + '"/><line x1="' + L + '" y1="' + (H - B) + '" x2="' + (W - R) + '" y2="' + (H - B) + '"/><text x="4" y="18">$1.00</text><text x="4" y="' + (H - B) + '">$0.00</text><text x="' + (W - 145) + '" y="' + (H - 6) + '">time →</text><polyline fill="none" stroke="#1769aa" stroke-width="2.5" points="' + poly + '"/></svg><p class="small muted">Y = official <code>last_price_dollars</code>; X = observation time. ' + source(h[h.length - 1].source, 'selected market') + ' · ' + source(DOCS_MARKET, 'field docs') + '</p>';
  }

  function renderChats() {
    const all = document.getElementById('chatAll'); if (!all) return;
    const rows = state.alerts.slice().reverse().map(a => '<div class="chat-row"><b>' + esc(new Date(a.t).toLocaleTimeString()) + '</b> · ' + esc(a.title) + '<br><span class="' + (a.delta >= 0 ? 'badge live' : 'badge warn') + '">' + (a.delta >= 0 ? '+' : '') + '$' + a.delta.toFixed(2) + '</span> from $' + a.from.toFixed(2) + ' to $' + a.to.toFixed(2) + '<br>Causal website link: ' + blank('unverified — blank') + ' · ' + source(a.source, 'market') + '</div>').join('');
    all.innerHTML = rows || '<div class="chat-row">No verified ≥ $0.10 swing observed yet. ' + source(DOCS_MARKET, 'official price field') + '</div>';
    const high = document.getElementById('chatHigh');
    if (high) high.innerHTML = '<div class="chat-row"><b>High-ROI model filter is intentionally blank.</b><br>' + blank('model undefined; ROI not inferred') + '<br>Define and validate a model probability before ranking. ' + source(DOCS_MARKET, 'official market fields') + '</div>';
  }

  function renderResolutions() {
    const el = document.getElementById('resolutionTable'); if (!el) return;
    const pending = state.markets.slice(0, 20).map(m => ({ ticker: m.ticker, title: m.title || m.ticker, result: m.result || '', source: marketUrl(m), t: '' }));
    const all = state.resolutions.concat(pending).filter((v, i, a) => a.findIndex(x => x.ticker === v.ticker) === i);
    const rows = all.map(r => '<tr><td>' + esc(r.ticker) + '</td><td>' + esc(r.title) + '</td><td>' + (r.result ? esc(r.result) : blank('not resolved')) + '</td><td>' + esc(r.t || '—') + '</td><td>' + source(r.source, 'market') + ' · ' + source(DOCS_MARKET, 'result docs') + '</td></tr>').join('');
    el.innerHTML = '<div class="table-wrap"><table><thead><tr><th>Ticker</th><th>Event</th><th>Yes / No outcome</th><th>Recorded</th><th>Official source</th></tr></thead><tbody>' + (rows || '<tr><td colspan="5">' + blank('no verified events') + ' ' + source(DOCS_MARKET, 'official Get Markets') + '</td></tr>') + '</tbody></table></div>';
  }

  async function renderOrderbook() {
    const el = document.getElementById('orderbookTable'); if (!el) return;
    const m = state.byTicker[state.selected] && state.byTicker[state.selected].market;
    if (!m) { el.innerHTML = '<div class="unverified">Select a verified market first. ' + source(DOCS_ORDERBOOK, 'official order-book docs') + '</div>'; return; }
    const path = '/markets/' + encodeURIComponent(m.ticker) + '/orderbook?depth=10';
    let data;
    try { data = (await getData(path)).data; } catch (e) { el.innerHTML = '<div class="unverified">Order book unavailable; values blank. ' + source(DOCS_ORDERBOOK, 'official order-book docs') + '</div>'; return; }
    const ob = (data && data.orderbook_fp) || {};
    const yes = ob.yes_dollars || [], no = ob.no_dollars || [];
    const rows = [];
    yes.slice().reverse().forEach(([p, q]) => rows.push(['YES bid', p, q, 'API bid', marketUrl(m)]));
    no.slice().reverse().forEach(([p, q]) => rows.push(['NO bid', p, q, 'API bid', marketUrl(m)]));
    no.slice().reverse().forEach(([p, q]) => { const n = num(p); rows.push(['YES ask (derived)', n == null ? '' : (1 - n).toFixed(4), q, 'derived: 1 − NO bid', marketUrl(m)]); });
    const html = rows.map(r => '<tr><td>' + esc(r[0]) + '</td><td>' + esc(r[1]) + '</td><td>' + esc(r[2]) + '</td><td>' + esc(r[3]) + '</td><td>' + source(r[4], 'market') + ' · ' + source(DOCS_ORDERBOOK, 'docs') + '</td></tr>').join('');
    el.innerHTML = '<div class="table-wrap"><table><thead><tr><th>Side</th><th>Price</th><th>Contracts</th><th>Basis</th><th>Official source</th></tr></thead><tbody>' + (html || '<tr><td colspan="5">' + blank('no order-book levels') + ' ' + source(marketUrl(m), 'market') + '</td></tr>') + '</tbody></table></div><p class="small muted">The API returns bids only. Current visible bid sizes: YES ' + esc(fmt(m.yes_bid_size_fp)) + ', NO ' + esc(fmt(m.no_bid_size_fp)) + '. Exact liquidity dollars: ' + blank('no official REST value in this view') + ' ' + source(DOCS_ORDERBOOK, 'order-book docs') + '</p>';
  }

  function settleSimTrades() {
    let changed = false;
    state.simTrades.forEach(t => {
      const m = state.byTicker[t.ticker] && state.byTicker[t.ticker].market;
      if (!m || t.status !== 'open') return;
      const mark = num(m.last_price_dollars);
      t.mark = mark;
      t.markPnl = mark == null ? null : (mark - t.entry) * t.count;
      if (m.result === 'yes' || m.result === 'no') {
        const payout = m.result === 'yes' ? 1 : 0;
        t.status = 'settled'; t.result = m.result; t.realized = (payout - t.entry) * t.count; t.mark = payout;
      }
      changed = true;
    });
    if (changed) save('a9_sim_trades', state.simTrades);
  }

  function runSimulation(auto) {
    const m = state.byTicker[state.selected] && state.byTicker[state.selected].market;
    if (!m) return;
    const entry = num(m.yes_ask_dollars);
    if (entry == null || entry <= 0 || entry >= 1) return;
    const strategy = auto ? STRATEGIES[state.autoCount % STRATEGIES.length] : (document.getElementById('strategySelect') || {}).value || 'momentum';
    const t = { id: 'SIM-' + Date.now() + '-' + Math.random().toString(16).slice(2, 7), t: Date.now(), ticker: m.ticker, title: m.title || m.ticker, side: 'yes', count: 1, entry: entry, strategy: strategy, status: 'open', mark: entry, markPnl: 0, realized: null, source: marketUrl(m), label: 'SIMULATED' };
    state.simTrades.push(t); state.autoCount += 1; save('a9_sim_trades', state.simTrades);
    renderSim();
  }

  function renderSim() {
    settleSimTrades();
    const tradesEl = document.getElementById('simTrades'); if (tradesEl) {
      const rows = state.simTrades.slice().reverse().map(t => '<tr><td>' + esc(t.id) + '</td><td>' + esc(t.title) + '</td><td>' + esc(t.strategy) + '</td><td>' + dollars(t.entry) + '</td><td>' + (t.mark == null ? blank('no mark') : dollars(t.mark)) + '</td><td>' + (t.realized == null ? (t.markPnl == null ? blank('no P&L') : '$' + t.markPnl.toFixed(2)) : '$' + t.realized.toFixed(2)) + '</td><td>' + esc(t.status) + '</td><td><span class="badge warn">SIMULATED</span></td><td>' + source(t.source, 'market') + ' · ' + source(DOCS_MARKET, 'docs') + '</td></tr>').join('');
      tradesEl.innerHTML = '<div class="table-wrap"><table><thead><tr><th>Sim ID</th><th>Event</th><th>Strategy type</th><th>Entry</th><th>Mark</th><th>P&L</th><th>Status</th><th>Type</th><th>Official source</th></tr></thead><tbody>' + (rows || '<tr><td colspan="9">' + blank('no simulated trades') + ' ' + source(DOCS_MARKET, 'official Get Markets') + '</td></tr>') + '</tbody></table></div>';
    }
    const perfEl = document.getElementById('strategyPerformance'); if (perfEl) {
      const rows = STRATEGIES.map(s => {
        const list = state.simTrades.filter(t => t.strategy === s);
        const closed = list.filter(t => t.status === 'settled');
        const pnl = list.reduce((a, t) => a + (t.realized == null ? (t.markPnl || 0) : t.realized), 0);
        return '<tr><td>' + esc(s) + '</td><td>' + list.length + '</td><td>' + (closed.length ? (closed.filter(t => t.realized > 0).length / closed.length * 100).toFixed(1) + '%' : blank('no settled trades')) + '</td><td>' + (list.length ? '$' + pnl.toFixed(2) : blank('no trades')) + '</td><td><span class="badge warn">SIMULATED</span></td><td>' + source('https://docs.kalshi.com/getting_started/quick_start_create_order', 'order lifecycle docs') + '</td></tr>';
      }).join('');
      perfEl.innerHTML = '<div class="table-wrap"><table><thead><tr><th>Strategy type</th><th>Sim trades</th><th>Sim win rate</th><th>Sim P&L</th><th>Type</th><th>Official source</th></tr></thead><tbody>' + rows + '</tbody></table></div>';
    }
    const acctEl = document.getElementById('demoAccount'); if (acctEl) acctEl.innerHTML = '<div class="table-wrap"><table><thead><tr><th>Field</th><th>Value</th><th>Status</th><th>Official source</th></tr></thead><tbody><tr><td>Demo account balance</td><td>' + blank('not connected') + '</td><td><span class="badge blank">disabled</span></td><td>' + source('https://docs.kalshi.com/api-reference/portfolio/get-balance', 'Get Balance') + '</td></tr><tr><td>Exchange fills / order IDs</td><td>' + blank('no orders submitted') + '</td><td><span class="badge blank">disabled</span></td><td>' + source('https://docs.kalshi.com/getting_started/quick_start_create_order', 'Create Order') + '</td></tr><tr><td>Simulated portfolio P&L</td><td>' + (state.simTrades.length ? '$' + state.simTrades.reduce((a, t) => a + (t.realized == null ? (t.markPnl || 0) : t.realized), 0).toFixed(2) : blank('no simulated trades')) + '</td><td><span class="badge warn">SIMULATED</span></td><td>' + source(DOCS_MARKET, 'Get Markets') + '</td></tr></tbody></table></div>';
  }

  function renderTopicPage() {
    const topic = document.body.dataset.topic; if (!topic) return;
    const el = document.getElementById('topicMarkets'); if (!el) return;
    const list = state.markets.filter(m => classify(m) === topic);
    if (!list.length) { el.innerHTML = '<div class="unverified">No verified live markets matched this topic in the current official feed. Values remain blank. ' + source(DIRECT + MARKET_PATH, 'official demo markets') + '</div>'; return; }
    const groups = {};
    list.forEach(m => { const k = m.event_ticker || m.ticker; (groups[k] || (groups[k] = [])).push(m); });
    let html = '';
    Object.keys(groups).sort().forEach(k => {
      html += '<h3>Event group: ' + esc(k) + '</h3><div class="table-wrap"><table><thead><tr><th>Ticker</th><th>Title</th><th>Last price</th><th>Yes bid / ask</th><th>24h contracts</th><th>Outcome</th><th>Official source</th></tr></thead><tbody>';
      groups[k].forEach(m => { html += '<tr><td>' + esc(m.ticker) + '</td><td>' + esc(m.title || m.ticker) + '</td><td>' + esc(fmt(m.last_price_dollars)) + '</td><td>' + esc(fmt(m.yes_bid_dollars)) + ' / ' + esc(fmt(m.yes_ask_dollars)) + '</td><td>' + esc(fmt(m.volume_24h_fp)) + '</td><td>' + (m.result ? esc(m.result) : blank('pending')) + '</td><td>' + source(marketUrl(m), 'market') + ' · ' + source(DOCS_MARKET, 'docs') + '</td></tr>'; });
      html += '</tbody></table></div>';
    });
    el.innerHTML = html + '<p class="small muted">Topic assignment is a documented heuristic over official market fields and is flagged unverified; events are grouped by official <code>event_ticker</code>. ' + source('https://docs.kalshi.com/api-reference/events/get-events', 'Get Events') + '</p>';
  }

  function renderCounters() {
    setText('marketCount', state.markets.length ? String(state.markets.length) : '—');
    setText('alertCount', state.alerts.length ? String(state.alerts.length) : '—');
    setText('lastUpdated', state.markets.length ? new Date().toLocaleTimeString() : '—');
    setText('feedName', state.feedLabel || '—');
  }

  function renderAll() {
    renderCounters(); renderSelect(); renderMarketTable('marketTable'); renderChart(); renderChats(); renderResolutions(); renderSim(); renderTopicPage(); renderOrderbook();
  }

  async function poll() {
    try {
      const r = await getData(MARKET_PATH);
      updateMarketState(r.data && r.data.markets, r.label);
      statusPill(r.label, 'live');
      renderAll();
      if (state.autoSim && state.simTrades.length < 12) runSimulation(true);
    } catch (e) {
      statusPill('Feed unavailable — no values invented', 'warn');
      setText('feedName', 'unavailable');
      renderAll();
    }
  }

  function bind() {
    document.querySelectorAll('[data-topic-filter]').forEach(b => b.addEventListener('click', () => {
      state.topic = b.dataset.topicFilter;
      document.querySelectorAll('[data-topic-filter]').forEach(x => x.classList.toggle('active', x === b));
      renderAll();
    }));
    const sel = document.getElementById('marketSelect'); if (sel) sel.addEventListener('change', () => { state.selected = sel.value; renderChart(); renderOrderbook(); });
    const per = document.getElementById('periodSelect'); if (per) per.addEventListener('change', () => { state.period = Number(per.value); renderChart(); });
    const refresh = document.getElementById('refreshBtn'); if (refresh) refresh.addEventListener('click', poll);
    const sim = document.getElementById('simBtn'); if (sim) sim.addEventListener('click', () => runSimulation(false));
    const clear = document.getElementById('clearSimBtn'); if (clear) clear.addEventListener('click', () => { state.simTrades = []; save('a9_sim_trades', []); renderSim(); });
    const auto = document.getElementById('autoSimBtn'); if (auto) auto.addEventListener('click', () => { state.autoSim = !state.autoSim; auto.textContent = state.autoSim ? 'Auto simulation: ON' : 'Auto simulation: OFF'; });
  }

  function init() {
    state.history = load('a9_history', {});
    state.alerts = load('a9_alerts', []);
    state.resolutions = load('a9_resolutions', []);
    bind();
    if (document.body.dataset.live === '1') { poll(); state.timer = setInterval(poll, 10000); }
    else { renderSim(); renderTopicPage(); }
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init); else init();
})();

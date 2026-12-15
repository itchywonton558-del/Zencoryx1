/* Zencoryx1 — Kalshi DEMO live desk (static site JS, no dependencies).
 *
 * Data sources:
 *   ./data/*.json  — written by the GitHub Actions collector (scripts/kalshi/collect.mjs)
 *                    from the PUBLIC Kalshi demo REST API (unauthenticated market data).
 *   live polling   — the browser polls https://external-api.demo.kalshi.co/trade-api/v2
 *                    directly every 15 s for the watched tickers. The collector's
 *                    cors-probe.json records the measured CORS headers showing the demo
 *                    API echoes Access-Control-Allow-Origin for public GETs. If the
 *                    browser cannot reach the API (offline / blocked), the page keeps
 *                    showing the last collected snapshot and says so — no invented prices.
 *
 * Everything shown is DEMO data (demo.kalshi.co). Simulated trades are paper-only.
 */
(function () {
  'use strict';
  const API = 'https://external-api.demo.kalshi.co/trade-api/v2';
  const TOPICS = ['gas', 'elections', 'culture', 'crypto', 'golf'];
  const TOPIC_LABELS = { gas: 'Gas prices', elections: 'Elections', culture: 'Culture', crypto: 'Crypto', golf: 'Golf' };
  const THRESHOLD = 0.10;
  const POLL_MS = 15000;
  const state = {
    page: (document.body && document.body.dataset.page) || 'dashboard',
    topic: (document.body && document.body.dataset.topic) || '',
    data: {},
    live: { ok: null, lastTs: null, err: null, ticks: {} },   // in-session price points
    liveAlerts: [],                                            // session-live alerts (browser-detected)
    baselines: {},                                             // last observed per ticker (for swing detection)
    selectedTicker: null,
    chartWindowSec: 3600,
    pollTimer: null,
    marketIndex: {},
  };

  // ---------- formatting helpers ----------
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const n = (x) => (typeof x === 'number' ? x : parseFloat(x));
  const fmtC = (p) => (p == null || !isFinite(n(p)) ? '—' : (n(p) * 100).toFixed(1) + '¢');
  const fmtD = (d) => (d == null || !isFinite(n(d)) ? '—' : (n(d) >= 0 ? '+' : '−') + '$' + Math.abs(n(d)).toFixed(2));
  const fmtUsd = (v, digits) => {
    const x = n(v);
    if (!isFinite(x)) return '—';
    const d = digits == null ? 2 : digits;
    // Sign before the dollar sign: -$1.82, not $-1.82.
    const body = Math.abs(x).toLocaleString('en-US', { minimumFractionDigits: d, maximumFractionDigits: d });
    return (x < 0 ? '-$' : '$') + body;
  };
  const fmtInt = (v) => { const x = n(v); return isFinite(x) ? x.toLocaleString('en-US', { maximumFractionDigits: 0 }) : '—'; };
  const fmtNum = (v, d) => { const x = n(v); return isFinite(x) ? x.toLocaleString('en-US', { maximumFractionDigits: d == null ? 1 : d }) : '—'; };
  const fmtTs = (sec) => {
    if (sec == null) return '—';
    const t = typeof sec === 'number' ? sec * 1000 : Date.parse(sec);
    if (!isFinite(t)) return '—';
    const d = new Date(t);
    return d.toLocaleString('en-US', { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit', timeZone: 'UTC' }) + ' UTC';
  };
  const ago = (sec) => {
    if (sec == null) return '';
    const t = typeof sec === 'number' ? sec * 1000 : Date.parse(sec);
    if (!isFinite(t)) return '';
    const s = Math.max(0, Math.round((Date.now() - t) / 1000));
    if (s < 60) return s + 's ago';
    if (s < 3600) return Math.round(s / 60) + 'm ago';
    if (s < 86400) return Math.round(s / 3600) + 'h ago';
    return Math.round(s / 86400) + 'd ago';
  };
  const topicTag = (t) => `<span class="tag ${esc(t || '')}">${esc(TOPIC_LABELS[t] || t || 'other')}</span>`;
  const topicPage = (t) => (t === 'gas' ? 'gas-prices.html' : t + '.html');
  const dirClass = (d) => (d > 0 ? 'up' : d < 0 ? 'down' : 'flat');
  const safeUrl = (u) => (/^https?:\/\//i.test(String(u || '')) ? String(u) : '');
  const kalshiEventUrl = (ticker, base) => (base && safeUrl(base)) || ('https://kalshi.com/events/' + encodeURIComponent(ticker || ''));
  const apiMarketUrl = (ticker) => API + '/markets/' + encodeURIComponent(ticker);
  const $ = (sel, root) => (root || document).querySelector(sel);
  const $$ = (sel, root) => Array.from((root || document).querySelectorAll(sel));
  const setHtml = (el, html) => { if (el) el.innerHTML = html; };

  async function loadJson(name) {
    try {
      const res = await fetch('data/' + name + '.json', { cache: 'no-store' });
      if (!res.ok) return null;
      return await res.json();
    } catch (e) { return null; }
  }

  // ---------- shared chrome ----------
  const NAV = [
    ['index.html', 'Home'], ['dashboard.html', 'Live dashboard'], ['topics.html', 'Topics'],
    ['portfolio.html', 'Portfolio'], ['strategies.html', 'Strategies'], ['strategy-lab.html', 'Strategy lab'],
    ['strategy-testing.html', 'Strategy testing'],
    ['demo-account.html', 'Demo account'], ['hypothesis.html', 'Hypothesis'],
    ['resolutions.html', 'Resolutions'],
    ['executive-summary.html', 'Executive summary'], ['flagged.html', 'Flagged for review'],
    ['sources.html', 'Sources & verification'], ['connections.html', 'Connections'],
    ['suggestions.html', 'Make it more live'], ['session-597ed386.html', 'Snapshot audit'],
    ['session-b9015610.html', 'z7 revival b9015610'],
    ['integrations.html', 'Integrations'], ['review-log.html', 'Review log'],

  ];
  function renderChrome() {
    const host = $('#nav');
    if (host) {
      const here = (location.pathname.split('/').pop() || 'index.html');
      host.innerHTML = NAV.map(([href, label]) => `<a href="${href}" class="${href === here ? 'active' : ''}">${esc(label)}</a>`).join('');
    }
    const foot = $('#foot');
    if (foot) {
      foot.innerHTML = `Demo environment only (demo.kalshi.co) — no real money, no live-account orders. Simulated trades are paper-only and labelled SIMULATED.
        Every external value links to its official source (Kalshi demo API response or docs.kalshi.com). Unverifiable values are blank and flagged.
        Not financial advice. <a href="flagged.html">Flagged for review</a> · <a href="sources.html">Sources &amp; verification</a>`;
    }
  }

  async function loadAll() {
    const names = ['meta', 'markets', 'events', 'ticks', 'alerts', 'resolutions', 'portfolio', 'strategies', 'orderbooks', 'runs', 'cors-probe', 'robustness'];
    const results = await Promise.all(names.map((nm) => loadJson(nm)));
    names.forEach((nm, i) => { state.data[nm] = results[i]; });
    (state.data.markets || []).forEach((m) => { state.marketIndex[m.ticker] = m; });
    return state.data;
  }

  // ---------- live polling (browser) ----------
  function watchTickers() {
    const out = new Set();
    (state.data.markets || []).forEach((m) => out.add(m.ticker));
    if (state.page === 'topic' && state.topic) {
      return [...out].filter((t) => (state.marketIndex[t] || {}).topic === state.topic).slice(0, 60);
    }
    return [...out].slice(0, 120);
  }

  async function pollOnce() {
    const tickers = watchTickers();
    if (!tickers.length) { state.live.ok = false; state.live.err = 'no watched tickers'; return; }
    try {
      const url = API + '/markets?tickers=' + encodeURIComponent(tickers.join(',')) + '&limit=1000';
      const res = await fetch(url, { headers: { Accept: 'application/json' }, cache: 'no-store' });
      if (!res.ok) throw new Error('HTTP ' + res.status);
      const json = await res.json();
      const now = Math.floor(Date.now() / 1000);
      state.live.ok = true; state.live.lastTs = now; state.live.err = null;
      for (const m of json.markets || []) {
        processLiveMarket(m, now);
      }
      renderLiveStatus();
      if (state.page === 'dashboard' || state.page === 'topic') {
        renderChats(); renderMarketTable(); renderLiveTape();
        if (state.page === 'dashboard') { renderChart(); renderOrderbook(); renderKpis(); renderEventLeaders(); }
      }
    } catch (e) {
      state.live.ok = false; state.live.err = String(e.message || e);
      renderLiveStatus();
    }
  }

  function processLiveMarket(m, now) {
    const ticker = m.ticker;
    const cur = { last: n(m.last_price_dollars) || 0, bid: n(m.yes_bid_dollars) || 0, ask: n(m.yes_ask_dollars) || 0, t: now };
    // record live session tick
    (state.live.ticks[ticker] = state.live.ticks[ticker] || []).push([now, cur.last, cur.bid, cur.ask]);
    if (state.live.ticks[ticker].length > 400) state.live.ticks[ticker].shift();
    const prev = state.baselines[ticker];
    state.baselines[ticker] = cur;
    // update in-memory market row
    const row = state.marketIndex[ticker];
    if (row) {
      row.last = cur.last; row.yes_bid = cur.bid; row.yes_ask = cur.ask;
      row.no_bid = n(m.no_bid_dollars) || row.no_bid; row.no_ask = n(m.no_ask_dollars) || row.no_ask;
      row.volume = n(m.volume_fp) || row.volume; row.open_interest = n(m.open_interest_fp) || row.open_interest;
      row.live = true;
    }
    if (!prev) return;
    const moves = [];
    if (prev.last > 0 && cur.last > 0) moves.push(['last_price', prev.last, cur.last]);
    if (prev.bid > 0 && prev.ask > 0 && prev.ask < 1 && cur.bid > 0 && cur.ask > 0 && cur.ask < 1) {
      moves.push(['quote_mid', (prev.bid + prev.ask) / 2, (cur.bid + cur.ask) / 2]);
    }
    for (const [basis, from, to] of moves) {
      const delta = Math.round((to - from) * 10000) / 10000;
      if (Math.abs(delta) + 1e-9 < THRESHOLD) continue;
      const model = modelScore(to, delta);
      const meta = state.marketIndex[ticker] || {};
      const alert = {
        id: 'live|' + ticker + '|' + basis + '|' + now, ts: now, iso: new Date(now * 1000).toISOString(),
        ticker, event_ticker: meta.event_ticker, topic: meta.topic, title: meta.title || ticker,
        kalshi_url: meta.kalshi_url, source_url: apiMarketUrl(ticker),
        basis, from: Math.round(from * 10000) / 10000, to: Math.round(to * 10000) / 10000, delta,
        direction: delta > 0 ? 'up' : 'down',
        model, catalysts: [], live: true,
      };
      state.liveAlerts.unshift(alert);
      if (state.liveAlerts.length > 200) state.liveAlerts.pop();
    }
  }

  // Mirror of scripts/kalshi/lib.mjs modelScore (heuristic, not predictive).
  function modelScore(to, delta) {
    const toP = n(to), d = n(delta);
    if (!(toP > 0 && toP < 1) || !d) return { side: null, modelProb: null, price: null, edge: 0, roi: 0, highRoi: false };
    const side = d > 0 ? 'no' : 'yes';
    const fairYes = Math.min(0.99, Math.max(0.01, toP - 0.35 * d));
    const priceSide = side === 'yes' ? toP : 1 - toP;
    const fairSide = side === 'yes' ? fairYes : 1 - fairYes;
    const edge = Math.round((fairSide - priceSide) * 10000) / 10000;
    const roi = priceSide > 0 ? Math.round((edge / priceSide) * 10000) / 10000 : 0;
    return { side, modelProb: Math.round(fairYes * 10000) / 10000, price: Math.round(priceSide * 10000) / 10000, edge, roi, highRoi: priceSide > 0 && priceSide < 1 && edge >= 0.05 - 1e-9 && roi >= 0.25 - 1e-9 };
  }

  function startPolling() {
    pollOnce();
    if (state.pollTimer) clearInterval(state.pollTimer);
    state.pollTimer = setInterval(pollOnce, POLL_MS);
  }

  function renderLiveStatus() {
    const el = $('#liveStatus');
    if (!el) return;
    const meta = state.data.meta || {};
    const collected = meta.generatedIso ? `collector snapshot ${ago(meta.generatedIso)}` : 'no collector snapshot';
    if (state.live.ok === true) {
      el.innerHTML = `<span class="badge live">● LIVE BROWSER POLL</span> <span class="muted small">demo API polled ${ago(state.live.lastTs)} · ${collected} · refreshes every ${POLL_MS / 1000}s</span>`;
    } else if (state.live.ok === false) {
      el.innerHTML = `<span class="badge off">○ LIVE POLL BLOCKED</span> <span class="muted small">browser could not reach the demo API (${esc(state.live.err || 'network')}) — showing the last collected snapshot · ${esc(collected)}</span>`;
    } else {
      el.innerHTML = `<span class="badge demo">… connecting</span> <span class="muted small">${esc(collected)}</span>`;
    }
  }

  // ---------- alerts / chats ----------
  function allAlerts() {
    const stored = ((state.data.alerts || {}).alerts || []).map((a) => ({ ...a, live: false }));
    return [...state.liveAlerts, ...stored];
  }

  function alertMsg(a) {
    const model = a.model || {};
    const cls = dirClass(a.delta);
    const when = fmtTs(a.ts) + (a.live ? ' · session-live' : '');
    const cand = (a.catalysts || []).slice(0, 3).map((c) => `<a href="${esc(safeUrl(c.url))}" target="_blank" rel="noopener noreferrer">${esc((c.title || 'headline').slice(0, 110))}</a>`).join('<br>');
    const links = [
      `<a href="${esc(safeUrl(a.kalshi_url))}" target="_blank" rel="noopener noreferrer">Kalshi event ↗</a>`,
      `<a href="${esc(safeUrl(a.source_url) || apiMarketUrl(a.ticker))}" target="_blank" rel="noopener noreferrer">API source ↗</a>`,
      state.page === 'dashboard' ? `<a href="#" data-chart-ticker="${esc(a.ticker)}">chart</a>` : '',
    ].filter(Boolean).join(' · ');
    const absD = Math.abs(n(a.delta) || 0);
    const extremePin = n(a.from) <= 0.02 || n(a.from) >= 0.98 || n(a.to) <= 0.02 || n(a.to) >= 0.98;
    const isFlicker = absD >= 0.60 || (absD >= 0.40 && extremePin);
    const ob = a.orderbook || ((state.data.orderbooks || {}).orderbooks || {})[a.ticker];
    const obTwoSided = ob && ob.bestYesBid != null && ob.impliedYesAsk != null && n(ob.impliedYesAsk) >= n(ob.bestYesBid);
    const obSpread = obTwoSided ? n(ob.impliedYesAsk) - n(ob.bestYesBid) : null;
    const qualityBadge = isFlicker
      ? '<span class="tag down" title="Extreme jump / pin bounce — likely dead-book print flicker">flicker?</span>'
      : (obTwoSided && obSpread <= 0.08 + 1e-9
        ? `<span class="tag up" title="Two-sided spread ≤ $0.08">spread $${obSpread.toFixed(2)}</span>`
        : (ob && !obTwoSided ? '<span class="tag" title="Orderbook missing one side">1-sided book</span>' : ''));
    return `<div class="msg" data-ticker="${esc(a.ticker)}">
      <div class="top">${topicTag(a.topic)}<b class="${cls}">${fmtD(a.delta)}</b>
        <span class="mono">${fmtC(a.from)} → ${fmtC(a.to)}</span>
        <span class="tag">${esc(a.basis || '')}</span>
        ${a.origin === 'candlestick' ? '<span class="tag">official candle history</span>' : ''}
        ${qualityBadge}
        ${model.highRoi ? '<span class="tag hi">HIGH ROI (heuristic)</span>' : ''}
        <span class="when">${esc(when)}</span></div>
      <div><b>${esc(a.title || a.ticker)}</b> <span class="mono dim">${esc(a.ticker)}</span></div>
      ${model.side ? `<div class="small muted">Heuristic model: ${esc(String(model.side).toUpperCase())} · edge ${fmtC(model.edge)} · ROI ${(n(model.roi) * 100).toFixed(0)}% · fair YES ${fmtC(model.modelProb)} — reversion heuristic, not predictive</div>` : ''}
      ${cand ? `<div class="small">Candidate headlines (Google News RSS · causality NOT established):<br>${cand}</div>` : ''}
      <div class="links">${links}</div>
    </div>`;
  }

  function renderChats() {
    const allEl = $('#chatAll'), roiEl = $('#chatRoi');
    if (!allEl && !roiEl) return;
    const alerts = allAlerts().sort((a, b) => b.ts - a.ts);
    const high = alerts.filter((a) => a.model && a.model.highRoi);
    if (allEl) {
      setHtml(allEl, alerts.length
        ? alerts.slice(0, 120).map(alertMsg).join('')
        : `<div class="empty">No price swings ≥ $${THRESHOLD.toFixed(2)} recorded yet. The collector checks every 15 minutes and this page also polls live while open — alerts appear here the moment a watched market moves ≥ $0.10 either direction (last price, or two-sided quote midpoint).</div>`);
    }
    if (roiEl) {
      setHtml(roiEl, high.length
        ? high.slice(0, 120).map(alertMsg).join('')
        : `<div class="empty">No high-ROI model picks yet. Filter: heuristic edge ≥ $0.05 AND ROI ≥ 25% on a ≥ $0.10 swing (reversion heuristic — a transparent rule, not a trained model).</div>`);
    }
    const cAll = $('#countAll'), cRoi = $('#countRoi');
    if (cAll) cAll.textContent = alerts.length;
    if (cRoi) cRoi.textContent = high.length;
  }

  // ---------- market table ----------
  function marketRowHtml(m) {
    const cls = m.result === 'yes' ? 'up' : m.result === 'no' ? 'down' : '';
    const status = m.result ? `resolved ${esc(String(m.result).toUpperCase())}` : esc(m.status || '');
    return `<tr data-ticker="${esc(m.ticker)}">
      <td><b>${esc(m.title || m.ticker)}</b><div class="small muted mono">${esc(m.ticker)}</div></td>
      <td class="num">${fmtC(m.last)}</td>
      <td class="num">${fmtC(m.yes_bid)} / ${fmtC(m.yes_ask)}</td>
      <td class="num">${fmtNum(m.volume, 0)}</td>
      <td class="num">${fmtUsd(m.est_traded_dollars, 0)}</td>
      <td class="num">${fmtUsd(m.volume_notional, 0)}</td>
      <td class="num">${fmtUsd(m.oi_notional, 0)}</td>
      <td>${status ? `<span class="tag ${cls}">${status}</span>` : ''}</td>
      <td class="small"><a href="${esc(safeUrl(m.kalshi_url))}" target="_blank" rel="noopener noreferrer">Kalshi ↗</a> · <a href="${esc(safeUrl(m.api_url) || apiMarketUrl(m.ticker))}" target="_blank" rel="noopener noreferrer">API ↗</a></td>
    </tr>`;
  }

  function renderMarketTable() {
    const host = $('#marketTable');
    if (!host) return;
    let rows = (state.data.markets || []).slice();
    if (state.page === 'topic' && state.topic) rows = rows.filter((m) => m.topic === state.topic);
    const q = ($('#marketSearch') && $('#marketSearch').value || '').trim().toLowerCase();
    if (q) rows = rows.filter((m) => (m.title + ' ' + m.ticker + ' ' + (m.event_title || '')).toLowerCase().includes(q));
    const sortBy = ($('#marketSort') && $('#marketSort').value) || 'est_traded_dollars';
    rows.sort((a, b) => (n(b[sortBy]) || 0) - (n(a[sortBy]) || 0));
    const limit = state.page === 'topic' ? 150 : 120;
    const shown = rows.slice(0, limit);
    const tbody = rows.length
      ? shown.map(marketRowHtml).join('')
      : `<tr><td colspan="9" class="muted">No watched markets for this filter. The collector publishes the top-dollar events per topic plus any market it has alerted on or holds a simulated position in.</td></tr>`;
    host.innerHTML = `<table><thead><tr>
        <th>Market</th><th class="num">Last</th><th class="num">YES bid / ask</th><th class="num">Volume</th>
        <th class="num">Est. traded $ (vol × last)</th><th class="num">Vol × $1 notional</th><th class="num">Open interest $</th>
        <th>Status</th><th>Source</th></tr></thead><tbody>${tbody}</tbody></table>`;
    const cnt = $('#marketCount');
    if (cnt) cnt.textContent = `${rows.length} watched market${rows.length === 1 ? '' : 's'}${rows.length > limit ? ` (showing top ${limit})` : ''}`;
  }

  // ---------- event-level dollar leaders ----------
  function eventResult(ev) {
    for (const m of (ev && ev.markets) || []) {
      if (m.result === 'yes' || m.result === 'no') return m.result;
    }
    return '';
  }

  function renderEventLeaders() {
    const host = $('#eventLeaders');
    if (!host) return;
    const topics = ((state.data.events || {}).topics || {});
    const rows = [];
    for (const t of Object.keys(topics)) {
      for (const ev of (topics[t].events || [])) {
        if (!ev || !isFinite(n(ev.est_traded_dollars))) continue;
        rows.push({ topic: ev.topic || topics[t].topic || t, ev });
      }
    }
    rows.sort((a, b) => (n(b.ev.est_traded_dollars) || 0) - (n(a.ev.est_traded_dollars) || 0));
    const top = rows.slice(0, 12);
    if (!top.length) {
      host.innerHTML = '<div class="muted small" style="padding:10px">No event-level dollar estimates in the latest snapshot. The collector publishes <code>est_traded_dollars</code> per event; this table fills in as soon as a sweep completes.</div>';
      return;
    }
    host.innerHTML = `<table><thead><tr>
        <th>#</th><th>Topic</th><th>Event</th><th class="num">Est. traded $ (vol × last)</th><th class="num">Volume (contracts)</th><th class="num">Open interest $</th><th>Resolution</th><th>Source</th>
      </tr></thead><tbody>${top.map((r, i) => {
        const ev = r.ev;
        const res = eventResult(ev);
        const status = res ? `<span class="tag ${res === 'yes' ? 'up' : 'down'}">resolved ${res.toUpperCase()}</span>` : '<span class="muted">open</span>';
        return `<tr><td class="num">${i + 1}</td><td>${topicTag(r.topic)}</td>
          <td><b>${esc(ev.title || ev.event_ticker)}</b><div class="small muted mono">${esc(ev.event_ticker || '')}</div></td>
          <td class="num">${fmtUsd(ev.est_traded_dollars, 0)}</td><td class="num">${fmtNum(ev.volume, 0)}</td><td class="num">${fmtUsd(ev.oi_notional, 0)}</td>
          <td>${status}</td>
          <td class="small"><a href="${esc(safeUrl(ev.kalshi_url))}" target="_blank" rel="noopener noreferrer">Kalshi ↗</a> · <a href="${esc(safeUrl(ev.api_url) || apiMarketUrl(ev.event_ticker))}" target="_blank" rel="noopener noreferrer">API ↗</a></td></tr>`;
      }).join('')}</tbody></table>`;
  }

  function renderLiveTape() {
    const host = $('#liveTape');
    if (!host) return;
    const items = [];
    for (const t of Object.keys(state.live.ticks)) {
      const arr = state.live.ticks[t];
      if (!arr.length) continue;
      const meta = state.marketIndex[t] || {};
      const first = arr[0], last = arr[arr.length - 1];
      const delta = (last[1] || 0) - (first[1] || 0);
      items.push({ ticker: t, meta, last: last[1], delta, ts: last[0], n: arr.length });
    }
    items.sort((a, b) => Math.abs(b.delta) - Math.abs(a.delta));
    if (!items.length) { host.innerHTML = `<div class="muted small">Waiting for the first live poll…</div>`; return; }
    host.innerHTML = `<table><thead><tr><th>Market</th><th class="num">Last</th><th class="num">Δ since page opened</th><th class="num">Polls</th></tr></thead><tbody>${
      items.slice(0, 12).map((it) => `<tr><td>${topicTag(it.meta.topic)} ${esc((it.meta.title || it.ticker).slice(0, 70))}<div class="small mono dim">${esc(it.ticker)}</div></td>
        <td class="num">${fmtC(it.last)}</td><td class="num ${dirClass(it.delta)}">${fmtD(it.delta)}</td><td class="num">${it.n}</td></tr>`).join('')
    }</tbody></table>`;
  }

  // ---------- chart ----------
  function seriesFor(ticker) {
    const ticks = (state.data.ticks || {}).ticks || {};
    const staticPts = (ticks[ticker] || []).map((p) => ({ t: p[0], last: p[1], bid: p[2], ask: p[3], src: 'collector' }));
    const livePts = (state.live.ticks[ticker] || []).map((p) => ({ t: p[0], last: p[1], bid: p[2], ask: p[3], src: 'live' }));
    const all = [...staticPts, ...livePts].sort((a, b) => a.t - b.t);
    const dedup = [];
    for (const p of all) {
      const prev = dedup[dedup.length - 1];
      if (prev && prev.t === p.t) dedup[dedup.length - 1] = p; else dedup.push(p);
    }
    return dedup;
  }

  function renderChart() {
    const canvas = $('#priceChart');
    if (!canvas) return;
    const ticker = state.selectedTicker || (state.data.markets || [])[0] && state.data.markets[0].ticker;
    if (!ticker) return;
    const meta = state.marketIndex[ticker] || {};
    const titleEl = $('#chartTitle'), subEl = $('#chartSub');
    if (titleEl) titleEl.textContent = meta.title || ticker;
    if (subEl) subEl.innerHTML = `${topicTag(meta.topic)} <span class="mono">${esc(ticker)}</span> · X = time (window: ${windowLabel(state.chartWindowSec)}) · Y = YES contract price in cents ($0–$1) · <a href="${esc(safeUrl(meta.kalshi_url))}" target="_blank" rel="noopener noreferrer">Kalshi ↗</a> · <a href="${esc(apiMarketUrl(ticker))}" target="_blank" rel="noopener noreferrer">API source ↗</a>`;
    const pts = seriesFor(ticker);
    const now = Math.floor(Date.now() / 1000);
    const cutoff = now - state.chartWindowSec;
    const win = pts.filter((p) => p.t >= cutoff);
    const dpr = window.devicePixelRatio || 1;
    const cssW = canvas.clientWidth || 800, cssH = canvas.clientHeight || 300;
    canvas.width = Math.max(320, Math.round(cssW * dpr)); canvas.height = Math.round(cssH * dpr);
    const ctx = canvas.getContext('2d');
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, cssW, cssH);
    const padL = 44, padR = 12, padT = 12, padB = 26;
    const W = cssW - padL - padR, H = cssH - padT - padB;
    // grid: price 0..1
    ctx.strokeStyle = '#1f2a3d'; ctx.lineWidth = 1; ctx.fillStyle = '#8b9cb3'; ctx.font = '11px ui-monospace, monospace';
    for (let i = 0; i <= 4; i++) {
      const y = padT + H * (i / 4);
      ctx.beginPath(); ctx.moveTo(padL, y); ctx.lineTo(padL + W, y); ctx.stroke();
      ctx.fillText((100 - i * 25) + '¢', 6, y + 4);
    }
    // alert markers within window
    const alerts = allAlerts().filter((a) => a.ticker === ticker && a.ts >= cutoff);
    const startT = win.length ? Math.min(cutoff, win[0].t) : cutoff;
    const endT = Math.max(now, win.length ? win[win.length - 1].t : now);
    const span = Math.max(1, endT - startT);
    const xOf = (t) => padL + W * ((t - startT) / span);
    const yOf = (price) => padT + H * (1 - Math.min(1, Math.max(0, price)));
    // x ticks
    const ticks = 4;
    for (let i = 0; i <= ticks; i++) {
      const t = startT + span * (i / ticks);
      const x = xOf(t);
      ctx.strokeStyle = '#16202f'; ctx.beginPath(); ctx.moveTo(x, padT); ctx.lineTo(x, padT + H); ctx.stroke();
      const d = new Date(t * 1000);
      const lab = state.chartWindowSec <= 120 ? d.toISOString().slice(14, 19) : state.chartWindowSec <= 7200 ? d.toISOString().slice(11, 16) : d.toISOString().slice(5, 16).replace('T', ' ');
      ctx.fillStyle = '#64748b'; ctx.fillText(lab, Math.min(padL + W - 34, x - 14), cssH - 8);
    }
    if (!win.length) {
      ctx.fillStyle = '#8b9cb3'; ctx.font = '13px system-ui, sans-serif';
      ctx.fillText('No price points in this window yet — the collector records a point when a watched market changes, and the live poll adds one every 15s while this page is open.', padL + 8, padT + 22);
      return;
    }
    // price line (last price, step style)
    const draw = (getter, color, width, dashed) => {
      ctx.beginPath(); let started = false;
      for (const p of win) {
        const v = getter(p); if (v == null || !isFinite(v) || v <= 0) continue;
        const x = xOf(p.t), y = yOf(v);
        if (!started) { ctx.moveTo(x, y); started = true; } else { ctx.lineTo(x, y); }
      }
      if (!started) return;
      ctx.strokeStyle = color; ctx.lineWidth = width; ctx.setLineDash(dashed ? [4, 3] : []);
      ctx.stroke(); ctx.setLineDash([]);
    };
    draw((p) => p.bid, '#22c55e', 1.5, true);
    draw((p) => p.ask, '#ef4444', 1.5, true);
    draw((p) => p.last, '#38bdf8', 2.2, false);
    // last point marker + label
    const last = win[win.length - 1];
    if (last && last.last > 0) {
      const x = xOf(last.t), y = yOf(last.last);
      ctx.fillStyle = last.src === 'live' ? '#67e8f9' : '#38bdf8';
      ctx.beginPath(); ctx.arc(x, y, 4, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = '#e5edf7'; ctx.font = 'bold 12px ui-monospace, monospace';
      ctx.fillText(fmtC(last.last), Math.min(padL + W - 44, x + 7), Math.max(padT + 12, y - 6));
    }
    // alert markers
    for (const a of alerts) {
      const x = xOf(a.ts);
      ctx.strokeStyle = a.delta > 0 ? '#22c55e' : '#ef4444'; ctx.lineWidth = 1.5;
      ctx.beginPath(); ctx.moveTo(x, padT); ctx.lineTo(x, padT + H); ctx.stroke();
      ctx.fillStyle = a.delta > 0 ? '#86efac' : '#fca5a5'; ctx.font = '10px ui-monospace, monospace';
      ctx.fillText((a.delta > 0 ? '▲' : '▼') + fmtD(a.delta), Math.min(padL + W - 52, Math.max(padL + 2, x - 16)), padT + 10);
    }
    // legend
    ctx.font = '11px ui-monospace, monospace';
    const lg = [['#38bdf8', 'last price'], ['#22c55e', 'YES bid'], ['#ef4444', 'YES ask']];
    let lx = padL + 6;
    for (const [c, label] of lg) {
      ctx.fillStyle = c; ctx.fillRect(lx, cssH - 12, 10, 3); lx += 14;
      ctx.fillStyle = '#8b9cb3'; ctx.fillText(label, lx, cssH - 8); lx += ctx.measureText(label).width + 16;
    }
  }

  function windowLabel(sec) {
    if (sec < 60) return sec + 's';
    if (sec < 3600) return Math.round(sec / 60) + 'm';
    if (sec < 86400) return Math.round(sec / 3600) + 'h';
    return Math.round(sec / 86400) + 'd';
  }

  function renderChartControls() {
    const sel = $('#chartMarket');
    if (sel && !sel.options.length) {
      const rows = (state.data.markets || []).slice().sort((a, b) => (n(b.est_traded_dollars) || 0) - (n(a.est_traded_dollars) || 0));
      sel.innerHTML = rows.map((m) => `<option value="${esc(m.ticker)}">${esc((m.title || m.ticker).slice(0, 80))} · ${esc(TOPIC_LABELS[m.topic] || m.topic || '')} · ${esc(m.ticker)}</option>`).join('');
      // default selection: highest-dollar market that has visible order-book depth, else highest-dollar overall
      if (rows.length && !state.selectedTicker) {
        const books = (state.data.orderbooks || {}).orderbooks || {};
        const withDepth = rows.find((m) => {
          const ob = books[m.ticker];
          return ob && ((ob.yesBids || []).length || (ob.noBids || []).length);
        });
        state.selectedTicker = (withDepth || rows[0]).ticker;
      }
      if (rows.length) sel.value = state.selectedTicker;
      sel.addEventListener('change', () => { state.selectedTicker = sel.value; renderChart(); renderOrderbook(); });
    }
    $$('#chartWindows button').forEach((btn) => {
      btn.classList.toggle('active', Number(btn.dataset.sec) === state.chartWindowSec);
      btn.addEventListener('click', () => {
        state.chartWindowSec = Number(btn.dataset.sec);
        $$('#chartWindows button').forEach((b) => b.classList.toggle('active', b === btn));
        renderChart();
      });
    });
    document.addEventListener('click', (ev) => {
      const a = ev.target.closest && ev.target.closest('[data-chart-ticker]');
      if (!a) return;
      ev.preventDefault();
      state.selectedTicker = a.getAttribute('data-chart-ticker');
      const sel2 = $('#chartMarket'); if (sel2) sel2.value = state.selectedTicker;
      renderChart(); renderOrderbook();
      const card = $('#chartCard'); if (card) card.scrollIntoView({ behavior: 'smooth', block: 'start' });
    });
  }

  // ---------- orderbook / liquidity ----------
  function renderOrderbook() {
    const host = $('#orderbook');
    if (!host) return;
    const ticker = state.selectedTicker;
    if (!ticker) { host.innerHTML = '<div class="muted small">Select a market to see its order book.</div>'; return; }
    const ob = ((state.data.orderbooks || {}).orderbooks || {})[ticker];
    const m = state.marketIndex[ticker] || {};
    const liveBid = m.yes_bid, liveAsk = m.yes_ask;
    if (!ob) {
      host.innerHTML = `<div class="muted small">No order-book snapshot captured for this market yet. The collector captures the book for markets that alert and for the top-dollar watch markets (bids only — Kalshi returns YES bids and NO bids; YES ask = 1 − best NO bid).
        <div style="margin-top:6px">Current quote from the market data: YES bid ${fmtC(liveBid)} / YES ask ${fmtC(liveAsk)}.</div>
        <div class="src" style="margin-top:6px">Official endpoint: <a href="${esc(apiMarketUrl(ticker) + '/orderbook')}" target="_blank" rel="noopener noreferrer">${esc(apiMarketUrl(ticker) + '/orderbook')}</a> · docs: <a href="https://docs.kalshi.com/api-reference/market/get-market-orderbook" target="_blank" rel="noopener noreferrer">Get Market Orderbook</a></div></div>`;
      return;
    }
    const yesB = (ob.yesBids || []).slice(0, 8), noB = (ob.noBids || []).slice(0, 8);
    const emptyBook = !yesB.length && !noB.length;
    const maxQ = Math.max(1, ...yesB.map((x) => n(x.count)), ...noB.map((x) => n(x.count)));
    const lvl = (x, cls) => `<div class="lvl"><span class="${cls}">${fmtC(x.price)}</span><span>${fmtNum(x.count, 0)} contracts</span></div><div class="bar"><i style="width:${Math.round(100 * n(x.count) / maxQ)}%"></i></div>`;
    host.innerHTML = `
      <div class="row small" style="margin-bottom:8px">
        <span>Best YES bid <b class="bid">${fmtC(ob.bestYesBid)}</b></span>
        <span>Best NO bid <b class="ask">${fmtC(ob.bestNoBid)}</b> → implied YES ask <b>${fmtC(ob.impliedYesAsk)}</b></span>
        <span class="muted">captured ${esc(ago(ob.fetchedAt))}</span>
      </div>
      ${emptyBook ? `<div class="notice warn small" style="margin:6px 0">The captured order book for this market was <b>empty</b> at snapshot time — it is a one-sided or inactive demo market (currently YES bid ${fmtC(liveBid)} / YES ask ${fmtC(liveAsk)}). Pick another market in the selector above to see a populated book. This is real demo-exchange data, not an error.</div>` : ''}
      <div class="ob">
        <div><div class="small muted" style="margin-bottom:4px">YES bids — price · contracts available</div>${yesB.length ? yesB.map((x) => lvl(x, 'bid')).join('') : '<div class="muted small">no YES bids</div>'}</div>
        <div><div class="small muted" style="margin-bottom:4px">NO bids — price · contracts available</div>${noB.length ? noB.map((x) => lvl(x, 'ask')).join('') : '<div class="muted small">no NO bids</div>'}</div>
      </div>
      <div class="src" style="margin-top:8px">Order book retrieved from <a href="${esc(safeUrl(ob.source_url) || apiMarketUrl(ticker) + '/orderbook')}" target="_blank" rel="noopener noreferrer">${esc(ob.source_url || apiMarketUrl(ticker) + '/orderbook')}</a> · <a href="https://docs.kalshi.com/api-reference/market/get-market-orderbook" target="_blank" rel="noopener noreferrer">API docs</a>.
        Kalshi order books list bids only: a YES bid at price X equals a NO ask at 100−X.</div>`;
  }

  // ---------- KPI row ----------
  function renderKpis() {
    const host = $('#kpis');
    if (!host) return;
    const meta = state.data.meta || {};
    const c = meta.counts || {};
    const pf = state.data.portfolio || {};
    const s = pf.summary || {};
    const alerts = allAlerts();
    const high = alerts.filter((a) => a.model && a.model.highRoi).length;
    const k = (label, val, sub) => `<div class="k"><label>${label}</label><b>${val}</b><div class="small muted">${sub || ''}</div></div>`;
    host.innerHTML = [
      k('Watched markets (5 topics)', fmtInt(c.watch), `${fmtInt(c.events)} events classified · ${fmtInt(c.markets)} open markets scanned`),
      k('Swing alerts ≥ $0.10', fmtInt(alerts.length), `${high} high-ROI (heuristic) · ${state.liveAlerts.length} session-live`),
      k('Simulated equity (paper)', fmtUsd(s.equity, 2), `start ${fmtUsd(s.start, 0)} · realized ${fmtUsd(s.realizedPnl, 2)} · unrl ${fmtUsd(s.unrealizedPnl, 2)}`),
      k('Simulated positions', `${fmtInt(s.openPositions)} open`, `${fmtInt(s.closedTrades)} closed · ${s.winRate == null ? '—' : Math.round(s.winRate * 100) + '% win rate'}`),
    ].join('');
  }

  // ---------- topic pages ----------
  function renderTopicPage() {
    const t = state.topic;
    if (!t) return;
    const meta = state.data.meta || {};
    const tinfo = (meta.topics || []).find((x) => x.topic === t) || {};
    const eventsData = ((state.data.events || {}).topics || {})[t] || { events: [], counts: {} };
    const label = TOPIC_LABELS[t] || t;
    const titleEl = $('#topicTitle'); if (titleEl) titleEl.textContent = label;
    document.title = `${label} · Kalshi Demo live desk`;
    const descEl = $('#topicDesc');
    if (descEl) descEl.textContent = `Highest-dollar live Kalshi demo events and markets classified under ${label}. Events are grouped first, then their markets; every row links to the Kalshi event page and the API endpoint it came from.`;
    const kHost = $('#topicKpis');
    if (kHost) {
      kHost.innerHTML = [
        `<div class="k"><label>Open events scanned</label><b>${fmtInt(tinfo.events)}</b></div>`,
        `<div class="k"><label>Open markets scanned</label><b>${fmtInt(tinfo.markets)}</b></div>`,
        `<div class="k"><label>Est. traded $ (vol × last)</label><b>${fmtUsd(tinfo.est_traded_dollars, 0)}</b></div>`,
        `<div class="k"><label>Open interest $ (OI × $1 notional)</label><b>${fmtUsd(tinfo.oi_notional, 0)}</b></div>`,
      ].join('');
    }
    const evHost = $('#topicEvents');
    if (evHost) {
      const evs = eventsData.events || [];
      if (!evs.length) {
        evHost.innerHTML = `<tr><td colspan="8" class="muted">No open Kalshi demo events classified under <b>${esc(label)}</b> in the latest collector sweep.
          This is a real gap in the demo exchange inventory, not hidden data: the collector scanned every open event page it could page through and the ${esc(label)} series sweep returned nothing to classify. See <a href="flagged.html">Flagged for review</a> for the note on topic coverage and the classifier rules.</td></tr>`;
      } else {
        evHost.innerHTML = evs.map((ev) => {
          const mrows = (ev.markets || []).map((m) => `<tr>
            <td class="small">${esc(m.title || m.yes_sub_title || m.ticker)}<div class="mono dim">${esc(m.ticker)}</div></td>
            <td class="num">${fmtC(m.last)}</td><td class="num">${fmtC(m.yes_bid)} / ${fmtC(m.yes_ask)}</td>
            <td class="num">${fmtNum(m.volume, 0)}</td><td class="num">${fmtUsd(m.est_traded_dollars, 0)}</td>
            <td class="small"><a href="${esc(apiMarketUrl(m.ticker))}" target="_blank" rel="noopener noreferrer">API ↗</a></td></tr>`).join('');
          return `<tr class="evrow">
            <td><b>${esc(ev.title)}</b><div class="small muted mono">${esc(ev.event_ticker)}</div><div class="small muted">${esc(ev.sub_title || '')} ${ev.category ? '· ' + esc(ev.category) : ''}</div></td>
            <td class="num">${fmtNum(ev.volume, 0)}</td>
            <td class="num">${fmtUsd(ev.est_traded_dollars, 0)}</td>
            <td class="num">${fmtUsd(ev.volume_notional, 0)}</td>
            <td class="num">${fmtUsd(ev.oi_notional, 0)}</td>
            <td class="small"><a href="${esc(safeUrl(ev.kalshi_url))}" target="_blank" rel="noopener noreferrer">Kalshi event ↗</a></td>
            <td class="small" colspan="2"><details><summary>${(ev.markets || []).length} market${(ev.markets || []).length === 1 ? '' : 's'}</summary>
              <div class="tblwrap short"><table><thead><tr><th>Market</th><th class="num">Last</th><th class="num">Bid / ask</th><th class="num">Vol</th><th class="num">Est. traded $</th><th>Source</th></tr></thead><tbody>${mrows}</tbody></table></div>
              ${(ev.settlement_sources || []).length ? `<div class="small muted" style="margin-top:4px">Settlement sources named in the Kalshi event: ${(ev.settlement_sources || []).map((s) => `<a href="${esc(safeUrl(s.url))}" target="_blank" rel="noopener noreferrer">${esc(s.name || s.url)}</a>`).join(' · ')}</div>` : ''}
            </details></td></tr>`;
        }).join('');
      }
    }
    renderChats(); renderMarketTable(); renderLiveTape();
  }

  // ---------- portfolio / strategies / resolutions ----------
  function renderTradeTypes(pf) {
    const host = $('#tradesByType');
    if (!host) return;
    const trades = (pf && pf.closedTrades) || [];
    const dims = [
      ['Side', 'side'],
      ['Signal basis', 'basis'],
      ['Exit reason', 'exitReason'],
      ['Trade type', 'base'],
    ];
    const rows = [];
    for (const [label, key] of dims) {
      const groups = new Map();
      for (const t of trades) {
        const v = String(t[key] == null || t[key] === '' ? 'unknown' : t[key]);
        const g = groups.get(v) || { trades: 0, wins: 0, losses: 0, cost: 0, pnl: 0 };
        g.trades++;
        if (n(t.pnl) > 0) g.wins++; else if (n(t.pnl) < 0) g.losses++;
        g.cost += n(t.cost) || 0;
        g.pnl += n(t.pnl) || 0;
        groups.set(v, g);
      }
      for (const [v, g] of Array.from(groups.entries()).sort((a, b) => b[1].trades - a[1].trades)) {
        rows.push({ label, type: v, trades: g.trades, wins: g.wins, losses: g.losses, cost: g.cost, pnl: g.pnl, roi: g.cost > 0 ? g.pnl / g.cost : null });
      }
    }
    host.innerHTML = rows.length
      ? rows.map((r) => `<tr><td>${esc(r.label)}</td><td class="mono">${esc(r.type)}</td><td class="num">${fmtInt(r.trades)}</td><td class="num">${fmtInt(r.wins)}/${fmtInt(r.losses)}</td><td class="num">${fmtUsd(r.cost, 2)}</td><td class="num ${r.pnl >= 0 ? 'up' : 'down'}">${fmtUsd(r.pnl, 2)}</td><td class="num">${r.roi == null ? '—' : (r.roi * 100).toFixed(1) + '%'}</td></tr>`).join('')
      : '<tr><td colspan="7" class="muted">No closed trades to categorize yet.</td></tr>';
  }

  function renderPortfolio() {
    const pf = state.data.portfolio;
    const host = $('#portfolioKpis');
    if (!host || !pf) return;
    renderTradeTypes(pf);
    const s = pf.summary || {};
    const k = (label, val, sub) => `<div class="k"><label>${label}</label><b>${val}</b><div class="small muted">${sub || ''}</div></div>`;
    host.innerHTML = [
      k('Equity (paper)', fmtUsd(s.equity, 2), `start ${fmtUsd(s.start, 0)} · return ${(n(s.totalReturnPct) * 100).toFixed(2)}%`),
      k('Cash', fmtUsd(s.cash, 2), `${fmtInt(s.openPositions)} open positions (${fmtUsd(s.openValue, 2)} mark)`),
      k('Realized P&L', fmtUsd(s.realizedPnl, 2), `${fmtInt(s.closedTrades)} closed · ${fmtInt(s.wins)}W / ${fmtInt(s.losses)}L · win rate ${s.winRate == null ? '—' : Math.round(s.winRate * 100) + '%'}`),
      k('Unrealized P&L', fmtUsd(s.unrealizedPnl, 2), 'marked at last traded YES price from the demo API'),
    ].join('');
    const bs = pf.byStrategy || {};
    const bsHost = $('#byStrategy');
    if (bsHost) {
      bsHost.innerHTML = Object.keys(bs).map((id) => {
        const x = bs[id];
        return `<tr><td><b>${esc(id)}</b></td><td class="num">${fmtUsd(x.equity, 2)}</td><td class="num ${x.realizedPnl >= 0 ? 'up' : 'down'}">${fmtUsd(x.realizedPnl, 2)}</td><td class="num ${x.unrealizedPnl >= 0 ? 'up' : 'down'}">${fmtUsd(x.unrealizedPnl, 2)}</td>
          <td class="num">${fmtInt(x.openPositions)}</td><td class="num">${fmtInt(x.closedTrades)}</td><td class="num">${x.winRate == null ? '—' : Math.round(x.winRate * 100) + '%'}</td><td class="num">${(n(x.returnPct) * 100).toFixed(2)}%</td></tr>`;
      }).join('');
    }
    const op = $('#openPositions');
    if (op) {
      const rows = pf.openPositions || [];
      op.innerHTML = rows.length ? rows.map((p) => `<tr>
        <td>${topicTag(p.topic)} <b>${esc((p.title || p.ticker).slice(0, 70))}</b><div class="small mono dim">${esc(p.ticker)}</div></td>
        <td>${esc(p.strategy)}</td><td>${esc(String(p.side || '').toUpperCase())}</td>
        <td class="num">${fmtC(p.entryPrice)}</td><td class="num">${fmtC(p.markSide)}</td>
        <td class="num">${fmtUsd(p.cost, 2)}</td><td class="num ${p.unrealized >= 0 ? 'up' : 'down'}">${fmtUsd(p.unrealized, 2)}</td>
        <td class="small">${esc(ago(p.openedIso))}</td>
        <td class="small"><a href="${esc(safeUrl(p.kalshi_url))}" target="_blank" rel="noopener noreferrer">Kalshi ↗</a> · <a href="${esc(safeUrl(p.source_url) || apiMarketUrl(p.ticker))}" target="_blank" rel="noopener noreferrer">API ↗</a></td></tr>`).join('')
        : `<tr><td colspan="9" class="muted">No open simulated positions yet. Strategies open paper trades automatically when an alert matches their rule (see <a href="strategies.html">Strategies</a>).</td></tr>`;
    }
    const cl = $('#closedTrades');
    if (cl) {
      const rows = pf.closedTrades || [];
      cl.innerHTML = rows.length ? rows.map((t) => `<tr>
        <td>${topicTag(t.topic)} <b>${esc((t.title || t.ticker).slice(0, 70))}</b><div class="small mono dim">${esc(t.ticker)}</div></td>
        <td>${esc(t.strategy)}</td><td>${esc(String(t.side || '').toUpperCase())}</td>
        <td class="num">${fmtC(t.entryPrice)}</td><td class="num">${fmtC(t.exitPrice)}</td>
        <td class="num">${fmtUsd(t.cost, 2)}</td><td class="num ${t.pnl >= 0 ? 'up' : 'down'}">${fmtUsd(t.pnl, 2)}</td>
        <td>${esc(String(t.resolution || '').toUpperCase())}</td><td class="small">${esc(ago(t.closedIso))}</td>
        <td class="small"><a href="${esc(safeUrl(t.kalshi_url))}" target="_blank" rel="noopener noreferrer">Kalshi ↗</a></td></tr>`).join('')
        : `<tr><td colspan="10" class="muted">No closed simulated trades yet. A position closes when its market settles on the demo exchange (result YES/NO).</td></tr>`;
    }
    const bd = $('#breakdown');
    if (bd) {
      bd.innerHTML = (pf.breakdown || []).slice(0, 60).map((g) => `<tr><td>${esc(g.kind)}</td><td class="mono">${esc(g.key)}</td><td class="num">${fmtInt(g.trades)}</td><td class="num">${fmtInt(g.wins)}/${fmtInt(g.losses)}</td><td class="num">${fmtUsd(g.cost, 2)}</td><td class="num ${g.pnl >= 0 ? 'up' : 'down'}">${fmtUsd(g.pnl, 2)}</td><td class="num">${(n(g.roi) * 100).toFixed(1)}%</td></tr>`).join('')
        || '<tr><td colspan="7" class="muted">No closed trades to break down yet.</td></tr>';
    }
    drawEquityCurve();
  }

  function drawEquityCurve() {
    const canvas = $('#equityChart');
    if (!canvas) return;
    const curve = ((state.data.portfolio || {}).equityCurve || []);
    const dpr = window.devicePixelRatio || 1;
    const cssW = canvas.clientWidth || 800, cssH = canvas.clientHeight || 260;
    canvas.width = Math.max(320, Math.round(cssW * dpr)); canvas.height = Math.round(cssH * dpr);
    const ctx = canvas.getContext('2d'); ctx.setTransform(dpr, 0, 0, dpr, 0, 0); ctx.clearRect(0, 0, cssW, cssH);
    const padL = 56, padR = 12, padT = 14, padB = 24, W = cssW - padL - padR, H = cssH - padT - padB;
    ctx.fillStyle = '#8b9cb3'; ctx.font = '11px ui-monospace, monospace';
    if (curve.length < 2) { ctx.font = '13px system-ui, sans-serif'; ctx.fillText('Equity curve appears after two or more collector runs.', padL, padT + 24); return; }
    const vals = curve.map((p) => p.equity);
    const min = Math.min(...vals), max = Math.max(...vals);
    const lo = min === max ? min - 1 : min - (max - min) * 0.1, hi = min === max ? max + 1 : max + (max - min) * 0.1;
    const t0 = curve[0].t, t1 = curve[curve.length - 1].t, span = Math.max(1, t1 - t0);
    ctx.strokeStyle = '#1f2a3d';
    for (let i = 0; i <= 3; i++) { const y = padT + H * (i / 3); ctx.beginPath(); ctx.moveTo(padL, y); ctx.lineTo(padL + W, y); ctx.stroke(); ctx.fillStyle = '#8b9cb3'; ctx.fillText('$' + (hi - (hi - lo) * (i / 3)).toFixed(0), 4, y + 4); }
    ctx.beginPath();
    curve.forEach((p, i) => { const x = padL + W * ((p.t - t0) / span), y = padT + H * (1 - (p.equity - lo) / (hi - lo)); if (!i) ctx.moveTo(x, y); else ctx.lineTo(x, y); });
    ctx.strokeStyle = '#38bdf8'; ctx.lineWidth = 2; ctx.stroke();
    ctx.fillStyle = '#8b9cb3'; ctx.fillText(new Date(t0 * 1000).toISOString().slice(11, 16), padL, cssH - 6);
    ctx.fillText(new Date(t1 * 1000).toISOString().slice(11, 16), padL + W - 34, cssH - 6);
  }

  function renderStrategies() {
    const host = $('#strategyTable');
    if (!host) return;
    const data = state.data.strategies || {};
    const stats = data.stats || {};
    const list = data.strategies || [];
    host.innerHTML = list.map((s) => {
      const st = stats[s.id] || {};
      return `<tr><td><b>${esc(s.name)}</b><div class="small mono dim">${esc(s.id)}</div></td><td>${esc(s.tradeType)}</td><td class="small">${esc(s.trigger)}</td><td class="small">${esc(s.entry)}</td><td class="small">${esc(s.exit)}</td><td class="small">${esc(s.sizing)}</td>
        <td class="num">${fmtUsd(st.equity, 2)}</td><td class="num ${st.realizedPnl >= 0 ? 'up' : 'down'}">${fmtUsd(st.realizedPnl, 2)}</td><td class="num">${fmtInt(st.openPositions)} / ${fmtInt(st.closedTrades)}</td><td class="num">${st.winRate == null ? '—' : Math.round(st.winRate * 100) + '%'}</td></tr>`;
    }).join('');
    const tt = $('#tradeTypes');
    if (tt) {
      const types = data.tradeTypes || {};
      tt.innerHTML = Object.keys(types).map((id) => `<tr><td class="mono">${esc(id)}</td><td>${esc(types[id])}</td></tr>`).join('');
    }
  }

  function renderHypothesis() {
    const r = state.data.robustness;
    const kpis = $('#robustKpis');
    const table = $('#robustTable');
    const alertsHost = $('#robustAlerts');
    const feesHost = $('#robustFees');
    if (!r) {
      if (table) table.innerHTML = '<tr><td colspan="9" class="muted">robustness.json not found — run <code>node scripts/kalshi/robustness.mjs</code> and commit the output.</td></tr>';
      return;
    }
    const o = r.overall || {};
    const verdict = r.verdict || 'insufficient-sample';
    // Keep the critique prose pinned to the snapshot instead of hand-typed numbers.
    const bySTmp = r.byStrategy || {};
    const posIds = Object.keys(bySTmp).filter((id) => (bySTmp[id].n || 0) > 0 && bySTmp[id].totalPnl > 0);
    const topicTxt = Object.keys(r.byTopic || {}).map((t) => `${t} n=${fmtInt(r.byTopic[t].n)}`).join('; ') || 'none';
    const setTxt = (id, txt) => { const el = document.getElementById(id); if (el) el.textContent = txt; };
    setTxt('c1Head', fmtInt(o.n));
    setTxt('c1Body', `Overall win rate ${o.winRate == null ? '—' : Math.round(o.winRate * 100) + '%'} (${fmtInt(o.wins)}W/${fmtInt(o.losses)}L); Wilson 95% CI spans ${o.wilson95 && o.wilson95.lo != null ? Math.round(o.wilson95.lo * 100) + '%–' + Math.round(o.wilson95.hi * 100) + '%' : '—'}; breakeven rate ${o.breakevenWinRate == null ? '—' : Math.round(o.breakevenWinRate * 100) + '%'}.`);
    setTxt('c2Body', `By-topic breakdown: ${topicTxt}.`);
    setTxt('c3Body', posIds.length
      ? `${posIds.map((id) => `${id} is the only positive strategy (${fmtUsd(bySTmp[id].totalPnl, 2)} on n=${fmtInt(bySTmp[id].n)})`).join('; ')}.`
      : 'No strategy is positive on closed trades yet.');

    if (kpis) {
      const k = (label, val, sub) => `<div class="k"><label>${label}</label><b>${val}</b><div class="small muted">${sub || ''}</div></div>`;
      kpis.innerHTML = [
        k('Verdict', esc(verdict), `snapshot ${esc(r.generatedIso || 'n/a')} · min n = ${fmtInt(r.minNForClaim)}`),
        k('Closed paper trades', fmtInt(o.n), `${fmtInt(o.wins)}W / ${fmtInt(o.losses)}L · win rate ${o.winRate == null ? '—' : Math.round(o.winRate * 100) + '%'}`),
        k('Expectancy / trade', fmtUsd(o.expectancy, 2), `total ${fmtUsd(o.totalPnl, 2)} · ROI on cost ${o.roiOnCost == null ? '—' : (o.roiOnCost * 100).toFixed(1) + '%'}`),
        k('Equity max drawdown', o && r.equityCurve ? (r.equityCurve.maxDrawdown * 100).toFixed(2) + '%' : '—', `${fmtInt(r.equityCurve && r.equityCurve.points)} curve points (paper)`),
      ].join('');
    }
    if (table) {
      const byS = r.byStrategy || {};
      const names = { 'swing-reversion': 'Swing Reversion (fade)', 'model-high-roi': 'High-ROI Model Picks', 'momentum': 'Swing Momentum', 'resolution-hold': 'Favorite Hold' };
      table.innerHTML = Object.keys(byS).map((id) => {
        const s = byS[id];
        const ci = s.wilson95 || {};
        const ciTxt = (ci.lo == null) ? '—' : `${Math.round(ci.lo * 100)}%–${Math.round(ci.hi * 100)}%`;
        const wr = s.winRate == null ? '—' : Math.round(s.winRate * 100) + '%';
        const be = s.breakevenWinRate == null ? '—' : Math.round(s.breakevenWinRate * 100) + '%';
        const v = (s.n < (r.minNForClaim || 30)) ? 'insufficient-sample' : (s.clearsBreakeven ? 'clears-breakeven-on-paper' : 'does-not-clear');
        return `<tr><td><b>${esc(names[id] || id)}</b><div class="small mono dim">${esc(id)}</div></td><td class="num">${fmtInt(s.n)} (${fmtInt(s.wins)}/${fmtInt(s.losses)})</td><td class="num">${wr} [${ciTxt}]</td><td class="num">${be}</td><td class="num ${s.expectancy >= 0 ? 'up' : 'down'}">${fmtUsd(s.expectancy, 2)}</td><td class="num ${s.totalPnl >= 0 ? 'up' : 'down'}">${fmtUsd(s.totalPnl, 2)}</td><td class="num">${s.roiOnCost == null ? '—' : (s.roiOnCost * 100).toFixed(1) + '%'}</td><td class="num">${fmtInt(s.open)}</td><td class="small">${esc(v)}</td></tr>`;
      }).join('');
    }
    if (alertsHost) {
      const a = r.alerts || {};
      const rows = [
        ['All swing alerts (≥ $0.10)', a.total, 'collector + candle history'],
        ['High-ROI heuristic picks', a.highRoi, 'edge ≥ $0.05 and ROI ≥ 25%'],
      ];
      Object.keys(a.byTopic || {}).forEach((t) => rows.push([`Topic: ${t}`, a.byTopic[t], 'alerts by topic']));
      Object.keys(a.byBasis || {}).forEach((b) => rows.push([`Basis: ${b}`, a.byBasis[b], 'alerts by price basis']));
      alertsHost.innerHTML = rows.map(([g, c, s]) => `<tr><td>${esc(g)}</td><td class="num">${fmtInt(c)}</td><td class="small muted">${esc(s)}</td></tr>`).join('');
    }
    if (feesHost) {
      const f = r.feeSensitivity || {};
      const row = (label, x) => `<tr><td>${esc(label)}</td><td class="num ${x.totalPnl >= 0 ? 'up' : 'down'}">${fmtUsd(x.totalPnl, 2)}</td><td class="num ${x.expectancy >= 0 ? 'up' : 'down'}">${fmtUsd(x.expectancy, 2)}</td><td class="num">${(x.roiOnCost * 100).toFixed(1)}%</td></tr>`;
      feesHost.innerHTML = (f.at01 ? row('$0.01 / contract (hypothetical)', f.at01) : '') + (f.at02 ? row('$0.02 / contract (hypothetical)', f.at02) : '');
    }
  }

  function renderResolutions() {
    const host = $('#resolutions');
    if (!host) return;
    const rows = ((state.data.resolutions || {}).resolutions || []);
    const q = ($('#resFilter') && $('#resFilter').value || '').trim().toLowerCase();
    const filtered = q ? rows.filter((r) => (r.ticker + ' ' + (r.title || '') + ' ' + (r.topic || '')).toLowerCase().includes(q)) : rows;
    host.innerHTML = filtered.length ? filtered.slice(0, 400).map((r) => `<tr>
      <td>${topicTag(r.topic)} <b>${esc((r.title || r.ticker).slice(0, 80))}</b><div class="small mono dim">${esc(r.ticker)}</div></td>
      <td><span class="tag ${r.result === 'yes' ? 'up' : 'down'}">${esc(String(r.result || '').toUpperCase())}</span></td>
      <td class="num">${r.settlementValue == null ? '—' : (r.settlementValue > 0.5 ? '$1.00' : '$0.00')}</td>
      <td class="small">${esc(fmtTs(r.settlementTs))}</td>
      <td class="small">${r.firstTrackedAt ? esc(ago(new Date(r.firstTrackedAt * 1000).toISOString())) : '<span class="dim">not tracked before resolution</span>'}</td>
      <td class="small"><a href="${esc(safeUrl(r.kalshi_url))}" target="_blank" rel="noopener noreferrer">Kalshi event ↗</a> · <a href="${esc(safeUrl(r.source_url) || apiMarketUrl(r.ticker))}" target="_blank" rel="noopener noreferrer">API source ↗</a></td></tr>`).join('')
      : `<tr><td colspan="6" class="muted">No resolved markets recorded yet.</td></tr>`;
    const c = $('#resCount'); if (c) c.textContent = `${filtered.length} resolved market${filtered.length === 1 ? '' : 's'}`;
  }

  function renderIndexBits() {
    // landing KPIs + topic cards
    const k = $('#homeKpis');
    if (k) {
      const meta = state.data.meta || {}, c = meta.counts || {}, pf = (state.data.portfolio || {}).summary || {};
      k.innerHTML = [
        `<div class="k"><label>Open demo markets scanned</label><b>${fmtInt(c.markets)}</b><div class="small muted">${fmtInt(c.events)} open events classified into 5 topics</div></div>`,
        `<div class="k"><label>Watched markets</label><b>${fmtInt(c.watch)}</b><div class="small muted">top-dollar events per topic + alerts + positions</div></div>`,
        `<div class="k"><label>Alerts ≥ $0.10</label><b>${fmtInt(c.alerts)}</b><div class="small muted">${fmtInt(c.highRoiAlerts)} high-ROI (heuristic)</div></div>`,
        `<div class="k"><label>Simulated equity</label><b>${fmtUsd(pf.equity, 2)}</b><div class="small muted">${fmtInt(pf.openPositions)} open · ${fmtInt(pf.closedTrades)} closed paper trades</div></div>`,
      ].join('');
    }
    const tc = $('#topicCards');
    if (tc) {
      const meta = state.data.meta || {};
      const topics = meta.topics || [];
      tc.innerHTML = topics.map((t) => `<a class="card" style="display:block;color:inherit" href="${esc(topicPage(t.topic))}">
        <h3>${topicTag(t.topic)} ${esc(TOPIC_LABELS[t.topic] || t.topic)}</h3>
        <div class="small muted">${fmtInt(t.events)} open events · ${fmtInt(t.markets)} markets</div>
        <div class="small" style="margin-top:6px">Est. traded <b>${fmtUsd(t.est_traded_dollars, 0)}</b> · OI <b>${fmtUsd(t.oi_notional, 0)}</b></div>
      </a>`).join('');
    }
    const st = $('#homeStatus');
    if (st) {
      const meta = state.data.meta || {};
      const probe = state.data['cors-probe'] || {};
      st.innerHTML = `Collector snapshot: <b>${esc(meta.generatedIso || 'n/a')}</b> · exchange active: <b>${meta.exchange ? (meta.exchange.exchange_active ? 'yes' : 'no') : 'unknown'}</b> · browser CORS measured: <b>${probe.browserReadable ? 'public reads allowed' : 'not measured'}</b> · runs: <b>${fmtInt((meta.counts || {}).runs)}</b>`;
    }
    renderTopicSummaryTable();
  }

  function renderTopicSummaryTable() {
    const host = $('#topicSummary');
    if (!host) return;
    const meta = state.data.meta || {};
    const topics = meta.topics || [];
    host.innerHTML = topics.map((t) => `<tr>
      <td>${topicTag(t.topic)} <a href="${esc(topicPage(t.topic))}">${esc(TOPIC_LABELS[t.topic] || t.topic)}</a></td>
      <td class="num">${fmtInt(t.events)}</td><td class="num">${fmtInt(t.markets)}</td>
      <td class="num">${fmtUsd(t.est_traded_dollars, 0)}</td><td class="num">${fmtUsd(t.volume_notional, 0)}</td><td class="num">${fmtUsd(t.oi_notional, 0)}</td>
      <td class="small"><a href="https://external-api.demo.kalshi.co/trade-api/v2/events?status=open&limit=200" target="_blank" rel="noopener noreferrer">Kalshi demo API ↗</a> · <a href="https://docs.kalshi.com/api-reference/events/get-events" target="_blank" rel="noopener noreferrer">docs ↗</a></td></tr>`).join('');
  }

  function renderSources() {
    const probeHost = $('#corsProbe');
    if (probeHost) {
      const p = state.data['cors-probe'];
      if (!p) probeHost.innerHTML = '<div class="muted small">No probe recorded yet.</div>';
      else probeHost.innerHTML = `<div class="small" style="margin-bottom:6px"><b>Measured ${esc(p.generatedAt || '')}</b> against <code>${esc(p.apiBase || '')}</code> from a GitHub Actions runner (open internet). Raw headers recorded verbatim.</div>
        <table><thead><tr><th>Origin</th><th>Request</th><th class="num">Status</th><th>access-control-allow-origin</th><th>vary</th></tr></thead><tbody>
        ${(p.readProbes || []).map((r) => `<tr><td class="mono small">${esc(r.origin)}</td><td class="mono small">${esc(r.path)}</td><td class="num">${esc(r.status)}</td><td class="mono small">${esc((r.headers || {})['access-control-allow-origin'] || '—')}</td><td class="mono small">${esc((r.headers || {}).vary || '—')}</td></tr>`).join('')}
        ${(p.preflights || []).map((r) => `<tr><td class="mono small">${esc(r.origin)}</td><td class="mono small">OPTIONS ${esc(r.path)} (signed headers preflight)</td><td class="num">${esc(r.status)}</td><td colspan="2" class="small muted">allow-headers: ${esc(((r.headers || {})['access-control-allow-headers'] || '—').slice(0, 160))}${((r.headers || {})['access-control-allow-headers'] || '').length > 160 ? '…' : ''} — the KALSHI-ACCESS-* signing headers are NOT in the list, so signed account/portfolio calls are impossible from a browser and stay server-side only.</td></tr>`).join('')}
        </tbody></table>`;
    }
    const runsHost = $('#collectorRuns');
    if (runsHost) {
      const runs = ((state.data.runs || {}).runs || []).slice().reverse();
      runsHost.innerHTML = runs.length ? runs.map((r) => `<tr><td class="small">${esc(r.iso || '')}</td><td class="num">${fmtInt(r.seen)}</td><td class="num">${fmtInt(r.newAlerts)}</td><td class="num">${fmtInt(r.newResolutions)}</td><td class="num">${fmtInt(r.opened)}</td><td class="num">${fmtInt(r.settled)}</td><td class="num">${fmtUsd(r.equity, 2)}</td></tr>`).join('') : '<tr><td colspan="7" class="muted">No collector runs recorded yet.</td></tr>';
    }
  }

  // ---------- boot ----------
  async function boot() {
    renderChrome();
    await loadAll();
    renderLiveStatus();
    if (state.page === 'dashboard') {
      renderKpis(); renderChartControls(); renderOrderbook(); renderChart(); renderChats(); renderMarketTable(); renderLiveTape(); renderEventLeaders();
      const rt = $('#runInfo');
      if (rt) {
        const m = state.data.meta || {};
        rt.innerHTML = `Collector: last run ${esc(m.generatedIso || 'n/a')} · ${fmtInt((m.lastRun || {}).seen)} watch markets seen · ${fmtInt((m.lastRun || {}).newAlerts)} new alerts · ${fmtInt((m.lastRun || {}).newTicks)} price points · ${fmtInt((m.lastRun || {}).newResolutions)} resolutions this run. Schedule: every 15 min on GitHub Actions. This page also polls the demo API every 15 s while open.`;
      }
    } else if (state.page === 'topic') {
      renderTopicPage(); renderKpis();
    } else if (state.page === 'portfolio') {
      renderPortfolio(); renderKpis();
    } else if (state.page === 'strategies') {
      renderStrategies();
    } else if (state.page === 'hypothesis') {
      renderHypothesis();
    } else if (state.page === 'resolutions') {
      renderResolutions();
      const f = $('#resFilter'); if (f) f.addEventListener('input', renderResolutions);
    } else if (state.page === 'sources') {
      renderSources();
    } else if (state.page === 'index') {
      renderIndexBits();
    }
    const ms = $('#marketSearch'); if (ms) ms.addEventListener('input', renderMarketTable);
    const mso = $('#marketSort'); if (mso) mso.addEventListener('change', renderMarketTable);
    window.addEventListener('resize', () => { if (state.page === 'dashboard') renderChart(); if (state.page === 'portfolio') drawEquityCurve(); });
    // start live polling on data pages (dashboard, topic pages, portfolio)
    if (['dashboard', 'topic', 'portfolio'].includes(state.page)) startPolling();
    // periodic chat tick for "ago" labels
    setInterval(() => { if (state.page === 'dashboard' || state.page === 'topic') { renderLiveStatus(); } }, 15000);
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot); else boot();
})();

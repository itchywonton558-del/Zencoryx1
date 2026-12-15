/* session eed557b7 sub-site app — no external dependencies.
 * All numbers come from committed snapshots under data/ or from live Kalshi
 * DEMO REST attempted directly from the browser; when live fetch is
 * unavailable the UI says so explicitly (never pretends to be live). */
(() => {
  'use strict';
  const API = 'https://external-api.demo.kalshi.co/trade-api/v2';
  const DOCS = {
    markets: 'https://docs.kalshi.com/api-reference/market/get-markets',
    orderbook: 'https://docs.kalshi.com/api-reference/market/get-market-orderbook',
    candles: 'https://docs.kalshi.com/api-reference/market/get-market-candlesticks',
    demoEnv: 'https://docs.kalshi.com/getting_started/demo_env',
    fee: 'https://kalshi.com/docs/kalshi-fee-schedule.pdf',
  };
  const TOPIC_LABELS = { gas: 'Gas prices', elections: 'Elections', culture: 'Culture', crypto: 'Crypto', golf: 'Golf' };
  const PAGE = document.body.dataset.page || '';
  const FIXED_TOPIC = document.body.dataset.topic || '';

  // ------------------------------------------------------------------ utils
  const $ = (id) => document.getElementById(id);
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const money = (v) => (v == null || !Number.isFinite(Number(v))) ? '—' : `$${Number(v).toFixed(2)}`;
  const price = (v) => (v == null || !Number.isFinite(Number(v))) ? '—' : `$${Number(v).toFixed(2)}`;
  const pct = (v) => (v == null || !Number.isFinite(Number(v))) ? '—' : `${(Number(v) * 100).toFixed(1)}%`;
  const num = (v) => (v == null || !Number.isFinite(Number(v))) ? '—' : Number(v).toLocaleString('en-US');
  const when = (ts) => {
    const d = typeof ts === 'number' ? new Date(ts * 1000) : new Date(ts);
    if (Number.isNaN(d.getTime())) return '—';
    return d.toISOString().replace('T', ' ').slice(0, 19) + 'Z';
  };
  const ago = (ts) => {
    const ms = Date.now() - (typeof ts === 'number' ? ts * 1000 : Date.parse(ts));
    if (!Number.isFinite(ms)) return '—';
    const s = Math.floor(ms / 1000);
    if (s < 60) return `${s}s ago`;
    if (s < 3600) return `${Math.floor(s / 60)}m ago`;
    if (s < 86400) return `${Math.floor(s / 3600)}h ago`;
    return `${Math.floor(s / 86400)}d ago`;
  };
  const marketUrl = (t) => `${API}/markets/${encodeURIComponent(t)}`;
  const kalshiUrl = (t, ev) => `https://kalshi.com/events/${encodeURIComponent(ev || t)}`;
  async function load(file) {
    const r = await fetch(`data/${file}`, { cache: 'no-store' });
    if (!r.ok) throw new Error(`${file}: HTTP ${r.status}`);
    return r.json();
  }
  function srcLinks(ticker, eventTicker) {
    return `<span class="linkrow"><a href="${esc(marketUrl(ticker))}" target="_blank" rel="noopener">Demo API ↗</a><a href="${esc(kalshiUrl(ticker, eventTicker))}" target="_blank" rel="noopener">Kalshi event ↗</a></span>`;
  }

  // ------------------------------------------------------------------ status chip
  function setFeed(mode, detail) {
    const el = $('feedStatus');
    if (!el) return;
    if (mode === 'live') el.innerHTML = `<span class="chip ok">Live demo REST</span> <span class="badge-source">${esc(detail || '')}</span>`;
    else if (mode === 'loading') el.innerHTML = `<span class="chip">Checking live demo REST…</span>`;
    else el.innerHTML = `<span class="chip warn">Published snapshot</span> <span class="badge-source">${esc(detail || '')} — browser could not reach the demo API (network/CORS). Numbers are the committed snapshot, not live.</span>`;
  }

  // ------------------------------------------------------------------ markets table
  function marketRows(markets, topic, limit) {
    let list = markets.filter((m) => m && m.ticker);
    if (topic) list = list.filter((m) => m.topic === topic);
    list.sort((a, b) => (Number(b.volume24h) || 0) - (Number(a.volume24h) || 0));
    if (limit) list = list.slice(0, limit);
    if (!list.length) return `<tr><td colspan="7" class="empty">No market in this topic in the snapshot.</td></tr>`;
    return list.map((m) => {
      const spread = Number.isFinite(Number(m.yes_bid)) && Number.isFinite(Number(m.yes_ask)) ? Number(m.yes_ask) - Number(m.yes_bid) : null;
      const result = ['yes', 'no'].includes(m.result) ? `<span class="chip ${m.result === 'yes' ? 'up' : 'down'}">${m.result.toUpperCase()}</span>` : `<span class="chip">open</span>`;
      return `<tr>
        <td><strong>${esc(m.title || m.ticker)}</strong><br><span class="mono">${esc(m.ticker)}</span></td>
        <td><span class="chip">${esc(TOPIC_LABELS[m.topic] || m.topic || '—')}</span></td>
        <td class="num">${price(m.last)}<br><span class="badge-source">bid ${price(m.yes_bid)} · ask ${price(m.yes_ask)}${spread != null ? ` · spread ${price(spread)}` : ''}</span></td>
        <td class="num">${num(m.volume24h)}<br><span class="badge-source">24h contracts</span></td>
        <td class="num">${num(m.open_interest)}</td>
        <td>${result}</td>
        <td>${srcLinks(m.ticker, m.event_ticker)}</td>
      </tr>`;
    }).join('');
  }
  function renderMarketTable(markets, topic, limit, tableId, countId) {
    const tb = $(tableId || 'marketRows');
    if (!tb) return;
    tb.innerHTML = marketRows(markets, topic, limit);
    const count = $(countId || 'marketCount');
    if (count) {
      const n = markets.filter((m) => (!topic || m.topic === topic)).length;
      count.textContent = `${n} market${n === 1 ? '' : 's'}${topic ? ` · ${TOPIC_LABELS[topic]}` : ' · all five topics'}`;
    }
  }

  // ------------------------------------------------------------------ chats
  function msgHtml(a) {
    const up = a.direction === 'up';
    const roi = a.model && a.model.highRoi;
    return `<div class="msg">
      <div class="row1">
        <span class="tick">${esc(a.ticker)}</span>
        <span class="delta ${up ? 'up' : 'down'}">${up ? '▲' : '▼'} ${Number(a.delta) >= 0 ? '+' : ''}${Number(a.delta).toFixed(2)}</span>
        <span>${price(a.from)} → ${price(a.to)}</span>
        <span class="chip">${esc(TOPIC_LABELS[a.topic] || a.topic || '—')}</span>
        ${roi ? '<span class="chip warn">high-ROI (heuristic)</span>' : ''}
      </div>
      <div class="meta">${esc(a.title || '')}<br>
        ${when(a.ts)} (${ago(a.ts)}) · model side <b>${esc(a.model && a.model.side ? a.model.side : '—')}</b>
        edge ${a.model && a.model.edge != null ? price(a.model.edge) : '—'} · ROI ${a.model && a.model.roi != null ? pct(a.model.roi) : '—'}
        · <a href="${esc(a.source_url || marketUrl(a.ticker))}" target="_blank" rel="noopener">source ↗</a>
        · <a href="${esc(a.kalshi_url || kalshiUrl(a.ticker, a.event_ticker))}" target="_blank" rel="noopener">event ↗</a>
      </div>
    </div>`;
  }
  function renderChats(alerts, topic) {
    const list = topic ? alerts.filter((a) => a.topic === topic) : alerts;
    const sorted = [...list].sort((a, b) => (b.ts || 0) - (a.ts || 0));
    const all = $('chatAll');
    const roi = $('chatRoi');
    if (all) {
      all.innerHTML = sorted.length ? sorted.slice(0, 120).map(msgHtml).join('') : '<div class="empty">No published ≥$0.10 swing in this scope yet.</div>';
      const c = $('countAll'); if (c) c.textContent = String(sorted.length);
    }
    if (roi) {
      const sel = sorted.filter((a) => a.model && a.model.highRoi);
      roi.innerHTML = sel.length ? sel.slice(0, 120).map(msgHtml).join('') : '<div class="empty">No heuristic high-ROI alerts in this scope yet.</div>';
      const c = $('countRoi'); if (c) c.textContent = String(sel.length);
    }
  }

  // ------------------------------------------------------------------ resolutions
  function renderResolutions(resDoc, topic, limit) {
    const tb = $('resolutionRows');
    if (!tb) return;
    const list = (resDoc.resolutions || []).filter((r) => (!topic || r.topic === topic));
    list.sort((a, b) => Date.parse(b.settlementTs || 0) - Date.parse(a.settlementTs || 0));
    const rows = list.slice(0, limit || 15);
    tb.innerHTML = rows.length ? rows.map((r) => `<tr>
      <td><strong>${esc(r.title || r.ticker)}</strong><br><span class="mono">${esc(r.ticker)}</span></td>
      <td><span class="chip">${esc(TOPIC_LABELS[r.topic] || r.topic || '—')}</span></td>
      <td>${['yes', 'no'].includes(r.result) ? `<span class="chip ${r.result === 'yes' ? 'up' : 'down'}">${r.result.toUpperCase()}</span>` : '<span class="blank">unverified — blank</span>'}</td>
      <td class="mono">${esc(r.settlementTs || '—')}</td>
      <td>${srcLinks(r.ticker, r.event_ticker)}</td>
    </tr>`).join('') : `<tr><td colspan="5" class="empty">No recorded resolution in scope.</td></tr>`;
    const c = $('resolutionCount');
    if (c) c.textContent = `${list.length} recorded resolution${list.length === 1 ? '' : 's'} (Kalshi-reported only, never inferred)`;
  }

  // ------------------------------------------------------------------ chart
  const chartState = { ticker: null, window: 3600, alerts: [], history: {}, candles: null, source: null };
  const RANGE_LABEL = { 60: 'seconds', 300: 'minutes', 3600: 'hours', 21600: 'hours', 86400: 'hours' };

  function fitCanvas(canvas) {
    const dpr = window.devicePixelRatio || 1;
    const rect = canvas.getBoundingClientRect();
    canvas.width = Math.max(300, Math.floor(rect.width * dpr));
    canvas.height = Math.floor(300 * dpr);
    const ctx = canvas.getContext('2d');
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    return { ctx, w: rect.width, h: 300 };
  }
  function drawChart() {
    const canvas = $('priceChart');
    if (!canvas) return;
    const { ctx, w, h } = fitCanvas(canvas);
    ctx.clearRect(0, 0, w, h);
    const pad = { l: 46, r: 12, t: 14, b: 30 };
    const iw = w - pad.l - pad.r, ih = h - pad.t - pad.b;
    // axes
    ctx.strokeStyle = '#263243'; ctx.fillStyle = '#8ea3bb'; ctx.font = '11px system-ui';
    ctx.strokeRect(pad.l, pad.t, iw, ih);
    for (let i = 0; i <= 5; i++) {
      const y = pad.t + (ih * i) / 5;
      ctx.fillText(`$${(1 - i / 5).toFixed(2)}`, 6, y + 4);
      ctx.globalAlpha = 0.35; ctx.beginPath(); ctx.moveTo(pad.l, y); ctx.lineTo(w - pad.r, y); ctx.stroke(); ctx.globalAlpha = 1;
    }
    const now = Date.now();
    const from = now - chartState.window * 1000;
    const to = now;
    const xOf = (ts) => pad.l + ((ts - from) / (to - from)) * iw;
    // x labels per range (seconds / minutes / hours)
    const steps = { 60: 6, 300: 5, 3600: 6, 21600: 6, 86400: 6, 604800: 7 }[chartState.window] || 6;
    for (let i = 0; i <= steps; i++) {
      const ts = from + ((to - from) * i) / steps;
      const x = xOf(ts);
      const d = new Date(ts);
      let lbl;
      if (chartState.window <= 60) lbl = `${String(d.getUTCSeconds()).padStart(2, '0')}s`;
      else if (chartState.window <= 3600) lbl = `${String(d.getUTCMinutes()).padStart(2, '0')}:${String(d.getUTCSeconds()).padStart(2, '0')}`;
      else if (chartState.window <= 86400) lbl = `${String(d.getUTCHours()).padStart(2, '0')}:${String(d.getUTCMinutes()).padStart(2, '0')}`;
      else lbl = `${d.getUTCDate()}/${d.getUTCMonth() + 1}`;
      ctx.fillText(lbl, Math.min(x, w - pad.r - 26), h - 10);
      ctx.globalAlpha = 0.25; ctx.beginPath(); ctx.moveTo(x, pad.t); ctx.lineTo(x, pad.t + ih); ctx.stroke(); ctx.globalAlpha = 1;
    }
    // series: live candles > committed ticks (engine-state history) > empty
    const yOf = (p) => pad.t + (1 - Math.max(0, Math.min(1, p))) * ih;
    let series = [];
    if (chartState.candles && chartState.candles.length) {
      series = chartState.candles.filter((c) => c.ts * 1000 >= from).map((c) => [c.ts * 1000, c.close]);
      chartState.source = 'live candlesticks (official demo REST)';
    } else if (chartState.history[chartState.ticker]) {
      series = chartState.history[chartState.ticker].filter((p) => p[0] * 1000 >= from).map((p) => [p[0] * 1000, p[1]]);
      chartState.source = 'committed tick snapshot (data/live/engine-state.json)';
    }
    if (series.length >= 2) {
      ctx.strokeStyle = '#4da3ff'; ctx.lineWidth = 2; ctx.beginPath();
      series.forEach(([ts, p], i) => { const x = xOf(ts), y = yOf(p); if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y); });
      ctx.stroke(); ctx.lineWidth = 1;
      const last = series[series.length - 1];
      ctx.fillStyle = '#4da3ff'; ctx.beginPath(); ctx.arc(xOf(last[0]), yOf(last[1]), 3.5, 0, Math.PI * 2); ctx.fill();
    } else {
      ctx.fillStyle = '#8ea3bb'; ctx.fillText('No price series for this market in range — pick another market or widen the window.', pad.l + 10, pad.t + ih / 2);
    }
    // alert markers (correlation label, never causal)
    const inRange = chartState.alerts.filter((a) => a.ticker === chartState.ticker && a.ts * 1000 >= from && a.ts * 1000 <= to);
    for (const a of inRange) {
      const x = xOf(a.ts * 1000), y = yOf(a.to);
      ctx.fillStyle = a.direction === 'up' ? '#35c28d' : '#ef6b73';
      ctx.beginPath(); ctx.arc(x, y, 5, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = '#f0b64c'; ctx.font = '10.5px system-ui';
      ctx.fillText(`Δ${Number(a.delta).toFixed(2)} (correlation)`, Math.min(x + 7, w - 130), Math.max(y - 8, pad.t + 10));
      ctx.font = '11px system-ui';
    }
    const src = $('chartSource');
    if (src) {
      src.innerHTML = chartState.source
        ? `Source: ${esc(chartState.source)} · <a href="${esc(DOCS.candles)}" target="_blank" rel="noopener">candlestick docs ↗</a> · <a href="${esc(marketUrl(chartState.ticker))}" target="_blank" rel="noopener">market ↗</a>`
        : 'Source: —';
    }
    const note = $('chartNote');
    if (note) note.textContent = inRange.length
      ? `${inRange.length} ≥$0.10 alert marker(s) in range. Markers show co-occurrence in time (correlation only) — they are not evidence that the alert caused the move.`
      : 'No alert markers in range. Markers, when present, show co-occurrence in time (correlation only) — never causation.';
  }
  async function loadCandles(ticker) {
    chartState.candles = null;
    const el = $('chartNote');
    try {
      const seriesTicker = ticker.split('-')[0];
      const end = Math.floor(Date.now() / 1000);
      const period = { 60: 60, 300: 60, 3600: 300, 21600: 3600, 86400: 3600, 604800: 21600 }[chartState.window] || 3600;
      const start = end - chartState.window;
      const url = `${API}/series/${encodeURIComponent(seriesTicker)}/markets/${encodeURIComponent(ticker)}/candlesticks?start_ts=${start}&end_ts=${end}&period_interval=${period}`;
      const r = await fetch(url, { headers: { Accept: 'application/json' } });
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      const j = await r.json();
      chartState.candles = (j.candlesticks || []).map((c) => ({ ts: Number(c.start_ts || c.ts), close: Number(c.close != null ? c.close : c.mid) })).filter((c) => Number.isFinite(c.ts) && Number.isFinite(c.close));
      drawChart();
    } catch {
      drawChart(); // falls back to committed ticks, labelled in the legend
    }
  }
  async function refreshChart() {
    if (!$('priceChart') || !chartState.ticker) return;
    drawChart();
    await loadCandles(chartState.ticker);
  }
  function bindChartControls(markets, alerts, history) {
    chartState.alerts = alerts;
    chartState.history = history || {};
    const sel = $('chartMarket');
    if (!sel) return;
    const top = [...markets].sort((a, b) => (Number(b.volume24h) || 0) - (Number(a.volume24h) || 0)).slice(0, 60);
    sel.innerHTML = top.map((m) => `<option value="${esc(m.ticker)}">${esc(m.title || m.ticker)}</option>`).join('');
    if (FIXED_TOPIC) {
      const first = top.find((m) => m.topic === FIXED_TOPIC);
      if (first) sel.value = first.ticker;
    }
    chartState.ticker = sel.value;
    sel.addEventListener('change', () => { chartState.ticker = sel.value; refreshChart(); });
    document.querySelectorAll('.range button').forEach((b) => {
      b.addEventListener('click', () => {
        document.querySelectorAll('.range button').forEach((x) => x.classList.remove('active'));
        b.classList.add('active');
        chartState.window = Number(b.dataset.window);
        refreshChart();
      });
    });
    refreshChart();
    window.addEventListener('resize', () => drawChart());
  }

  // ------------------------------------------------------------------ liquidity ladder
  function renderLadder(book, ticker, sourceLabel) {
    const box = $('orderbook');
    if (!box) return;
    const yesBids = (book && book.yesBids) || [];
    const noBids = (book && book.noBids) || [];
    const yesAsk = book && book.impliedYesAsk != null ? book.impliedYesAsk : (noBids.length ? 1 - Number(noBids[0].price) : null);
    const rows = [];
    rows.push(`<div class="side">Implied YES ask${sourceLabel ? ` · ${esc(sourceLabel)}` : ''}</div>`);
    rows.push(`<div class="lvl"><span>${yesAsk != null ? price(yesAsk) : '<span class="blank">blank — book one-sided</span>'}</span><span>${yesAsk != null ? '= $1 − best NO bid' : 'unavailable'}</span></div>`);
    rows.push('<div class="side">YES bids</div>');
    if (yesBids.length) {
      const max = Math.max(...yesBids.map((b) => Number(b.count) || 0), 1);
      for (const b of yesBids.slice(0, 8)) {
        const c = Number(b.count) || 0;
        rows.push(`<div class="lvl"><span>${price(b.price)}</span><span>${num(c)} contracts ${'█'.repeat(Math.max(1, Math.round((c / max) * 8)))}</span></div>`);
      }
    } else rows.push('<div class="lvl"><span class="blank">blank — no bids in snapshot</span><span>—</span></div>');
    rows.push('<div class="side">NO bids (buy YES = 1 − NO bid)</div>');
    if (noBids.length) {
      for (const b of noBids.slice(0, 8)) rows.push(`<div class="lvl"><span>${price(b.price)}</span><span>${num(Number(b.count) || 0)} contracts</span></div>`);
    } else rows.push('<div class="lvl"><span class="blank">blank — no NO bids in snapshot</span><span>—</span></div>');
    box.innerHTML = `<div class="ladder">${rows.join('')}</div>
      <div class="small badge-source">Depth is bids-only in the committed snapshot (Kalshi returns yes bids + no bids). Official order-book docs: <a href="${esc(DOCS.orderbook)}" target="_blank" rel="noopener">get-market-orderbook ↗</a> · <a href="${esc(marketUrl(ticker))}" target="_blank" rel="noopener">this market ↗</a></div>`;
  }
  async function refreshLadder(ticker, books) {
    try {
      const r = await fetch(`${API}/markets/${encodeURIComponent(ticker)}/orderbook?depth=10`, { headers: { Accept: 'application/json' } });
      if (!r.ok) throw new Error(String(r.status));
      const j = await r.json();
      const book = j.orderbook || j;
      renderLadder({
        yesBids: (book.yes_bids || book.yesBids || []).map((b) => ({ price: Number(b.price), count: Number(b.count) })),
        noBids: (book.no_bids || book.noBids || []).map((b) => ({ price: Number(b.price), count: Number(b.count) })),
        impliedYesAsk: book.implied_yes_ask != null ? Number(book.implied_yes_ask) : null,
      }, ticker, 'live demo REST');
    } catch {
      renderLadder(books[ticker] || null, ticker, books[ticker] ? 'committed snapshot' : 'no snapshot for this ticker');
    }
  }

  // ------------------------------------------------------------------ live poll
  async function pollLive(markets, alerts) {
    setFeed('loading');
    try {
      const probe = await fetch(`${API}/markets?status=open&limit=5`, { headers: { Accept: 'application/json' }, signal: AbortSignal.timeout(12000) });
      if (!probe.ok) throw new Error(String(probe.status));
      const j = await probe.json();
      const live = j.markets || [];
      setFeed('live', `fetched ${live.length} open market(s) just now · ${DOCS.demoEnv}`);
      // light-touch KPI update with live prices for tickers we already show
      if (live.length) {
        const byT = new Map(live.map((m) => [m.ticker, m]));
        document.querySelectorAll('[data-live-ticker]').forEach((el) => {
          const m = byT.get(el.dataset.liveTicker);
          if (m && Number.isFinite(Number(m.last_price))) el.textContent = price(m.last_price);
        });
      }
      return true;
    } catch (e) {
      setFeed('snapshot', `checked ${when(Math.floor(Date.now() / 1000))}`);
      return false;
    }
  }

  // ------------------------------------------------------------------ pages
  async function initDashboard() {
    const [marketsDoc, alertsDoc, resDoc, obDoc, engine] = await Promise.all([
      load('markets.json'), load('alerts.json'), load('resolutions.json'),
      load('orderbooks.json').catch(() => ({ orderbooks: {} })),
      load('engine-state.json').catch(() => ({ history: {} })),
    ]);
    const markets = Array.isArray(marketsDoc) ? marketsDoc : marketsDoc.markets || [];
    const alerts = alertsDoc.alerts || [];
    let topic = FIXED_TOPIC;
    const tabs = $('topicTabs');
    if (tabs && !FIXED_TOPIC) {
      tabs.addEventListener('click', (e) => {
        const b = e.target.closest('button[data-topic]');
        if (!b) return;
        tabs.querySelectorAll('button').forEach((x) => x.classList.remove('active'));
        b.classList.add('active');
        topic = b.dataset.topic === 'all' ? '' : b.dataset.topic;
        refresh();
      });
    } else if (tabs && FIXED_TOPIC) {
      tabs.querySelectorAll('button').forEach((b) => b.classList.toggle('active', b.dataset.topic === FIXED_TOPIC));
      tabs.querySelectorAll('button').forEach((b) => { b.disabled = b.dataset.topic !== FIXED_TOPIC && b.dataset.topic !== 'all'; });
    }
    function refresh() {
      const scoped = topic ? markets.filter((m) => m.topic === topic) : markets;
      renderMarketTable(markets, topic, 60);
      renderChats(alerts, topic);
      renderResolutions(resDoc, topic, 20);
      const k1 = $('kpiMarkets'); if (k1) k1.textContent = String(scoped.length);
      const k2 = $('kpiAlerts'); if (k2) k2.textContent = String(alerts.filter((a) => !topic || a.topic === topic).length);
      const k3 = $('kpiHighRoi'); if (k3) k3.textContent = String(alerts.filter((a) => a.model && a.model.highRoi && (!topic || a.topic === topic)).length);
      const k4 = $('kpiResolved'); if (k4) k4.textContent = String((resDoc.resolutions || []).filter((r) => !topic || r.topic === topic).length);
    }
    refresh();
    bindChartControls(markets, alerts, engine.history || {});
    const sel = $('chartMarket');
    const bookTicker = () => (sel && sel.value) || null;
    const t0 = bookTicker();
    if (t0) refreshLadder(t0, obDoc.orderbooks || {});
    if (sel) sel.addEventListener('change', () => refreshLadder(sel.value, obDoc.orderbooks || {}));
    pollLive(markets, alerts);
    setInterval(() => pollLive(markets, alerts), 60000);
    setInterval(() => { const t = bookTicker(); if (t) refreshLadder(t, obDoc.orderbooks || {}); }, 90000);
    const stamp = $('snapshotStamp');
    if (stamp) stamp.textContent = `Snapshot generatedAt ${when(alertsDoc.generatedAt || Math.floor(Date.now() / 1000))} · markets ${markets.length} · alerts ${alerts.length} · resolutions ${(resDoc.resolutions || []).length}`;
  }

  async function initStrategy() {
    const res = await load('results.json');
    const box = $('strategyBody');
    if (!box) return;
    const h1 = res.hypotheses.find((h) => h.id === 'H-EED-1');
    const h2 = res.hypotheses.find((h) => h.id === 'H-EED-2');
    const verdictLine = (h) => h ? `<span class="verdict ${h.verdict}">${h.verdict}</span> · n=${h.base.n} · net ${money(h.base.net)} · mean/trade ${money(h.base.meanPerTrade)}` : '—';
    const set = (id, html) => { const el = $(id); if (el) el.innerHTML = html; };
    set('kpiH1', verdictLine(h1));
    set('kpiH2', verdictLine(h2));
    set('kpiGen', res.generatedIso);
    const gatesTable = (h) => `<table class="data"><thead><tr><th>Gate (frozen)</th><th>Result</th></tr></thead><tbody>${
      Object.entries(h.gates).map(([k, v]) => `<tr><td>${esc(k)}</td><td>${v ? '<span class="chip ok">pass</span>' : '<span class="chip bad">fail</span>'}</td></tr>`).join('')}</tbody></table>`;
    const batteryRows = (h) => {
      const b = h.battery;
      const rows = [
        ['Bootstrap 95% CI (mean/trade)', `$${b.bootstrap.ci95[0]} … $${b.bootstrap.ci95[1]} (seed ${b.bootstrap.seed}, ${b.bootstrap.reps} reps)`],
        ['Permutation p (coin-flip side)', `${b.permutation.p} (actual $${b.permutation.actual}, null mean $${b.permutation.nullMean}, seed ${b.permutation.seed})`],
        ['Walk-forward halves', `train n=${b.walkForward.trainN} net $${b.walkForward.trainNet} → test n=${b.walkForward.testN} net $${b.walkForward.testNet}`],
        ['Leave-one-topic-out', b.leaveOneTopicOut.signFlipsWhenRemoved.length ? `sign flips when removing: ${b.leaveOneTopicOut.signFlipsWhenRemoved.join(', ')}` : 'no sign flips'],
        ['Topic breadth', `${JSON.stringify(b.topicBreadth.byTopic)} · max share ${b.topicBreadth.maxShare}`],
        ['Cost stress +$0.01 / +$0.02 per side', `$${b.costStress.slip1.net} / $${b.costStress.slip2.net}`],
      ];
      if (b.filterRobustness) rows.push(['Filter robustness (fold tercile)', `full OOS $${b.filterRobustness.fullDataOos.net} (n=${b.filterRobustness.fullDataOos.n}) vs fold OOS $${b.filterRobustness.foldDerivedOos.net} (n=${b.filterRobustness.foldDerivedOos.n}) · sign flipped: ${b.filterRobustness.signFlipped}`]);
      return `<table class="data"><thead><tr><th>Battery item</th><th>Result</th></tr></thead><tbody>${rows.map(([a, b2]) => `<tr><td>${esc(a)}</td><td class="mono">${esc(String(b2))}</td></tr>`).join('')}</tbody></table>`;
    };
    const controlsTable = (h) => `<table class="data"><thead><tr><th>Control</th><th class="num">n</th><th class="num">net</th><th class="num">mean</th><th class="num">win rate</th><th>Note</th></tr></thead><tbody>${
      Object.entries(h.controls).map(([k, v]) => {
        if (v && typeof v === 'object' && 'n' in v) return `<tr><td>${esc(k)}</td><td class="num">${v.n}</td><td class="num">${money(v.net)}</td><td class="num">${money(v.meanPerTrade)}</td><td class="num">${pct(v.winRate)}</td><td class="badge-source">${esc(v.note || '')}</td></tr>`;
        return `<tr><td>${esc(k)}</td><td colspan="5" class="badge-source">${esc(typeof v === 'string' ? v : JSON.stringify(v))}</td></tr>`;
      }).join('')}</tbody></table>`;
    const tradesTable = (h) => `<table class="data"><thead><tr><th>Ticker</th><th>Topic</th><th>Side</th><th class="num">Entry</th><th class="num">Fee</th><th class="num">Payout</th><th class="num">Net</th><th>Result</th><th>Source</th></tr></thead><tbody>${
      h.trades.map((t) => `<tr>
        <td class="mono">${esc(t.ticker)}</td><td>${esc(t.topic)}</td><td>${esc(t.side)}</td>
        <td class="num">${price(t.entry)}</td><td class="num">${price(t.fee)}</td>
        <td class="num">${t.payout}</td><td class="num">${money((t.payout - t.entry - t.fee))}</td>
        <td>${esc(t.result || '—')}</td>
        <td>${t.api_url ? `<a href="${esc(t.api_url)}" target="_blank" rel="noopener">API ↗</a>` : (t.source_url ? `<a href="${esc(t.source_url)}" target="_blank" rel="noopener">API ↗</a>` : '<span class="blank">blank — flagged</span>')}</td>
      </tr>`).join('') || '<tr><td colspan="9" class="empty">No trades.</td></tr>'}</tbody></table>`;
    const inputsTable = `<table class="data"><thead><tr><th>Input file</th><th>SHA-256</th></tr></thead><tbody>${
      res.inputs.map((i) => `<tr><td class="mono">${esc(i.path)}</td><td class="hash">${esc(i.sha256)}</td></tr>`).join('')}</tbody></table>`;
    const hypBlock = (h, title) => h ? `
      <h2>${esc(title)}</h2>
      <p class="lead">${esc(h.claim)}</p>
      <p>Verdict: <span class="verdict ${h.verdict}">${h.verdict}</span> — n=${h.base.n}, wins ${h.base.wins}/${h.base.n} (Wilson95 ${h.base.wilson95.lo ?? '—'}–${h.base.wilson95.hi ?? '—'}), net ${money(h.base.net)}, fees ${money(h.base.totalFees)}, ROI on stake ${pct(h.base.roiOnStake)}.</p>
      ${h.agreement && h.agreement.structuralNote ? `<div class="notice"><b>Structural finding:</b> ${esc(h.agreement.structuralNote)}</div>` : ''}
      <h3>Universe accounting</h3><p class="mono">${esc(JSON.stringify(h.universe))}</p>
      <h3>Gates</h3>${gatesTable(h)}
      <h3>Robustness battery</h3>${batteryRows(h)}
      <h3>Controls</h3>${controlsTable(h)}
      <h3>Scored trades (every row source-linked)</h3>${tradesTable(h)}` : '';
    set('strategyBody', `
      <div class="notice">Pre-registration: <span class="path">scripts/session-eed557b7/HYPOTHESIS.md</span> — frozen before the first run (SHA-256 below). Generated ${esc(res.generatedIso)} with fixed seeds. Environment: Kalshi <b>demo</b>. Fee formula: ${esc(res.feeFormula)}.</div>
      <div class="grid kpis">
        <div class="card kpi"><small>H-EED-1 consensus fade</small><strong class="verdict" id="kpiH1">—</strong></div>
        <div class="card kpi"><small>H-EED-2 liquidity-filtered fade</small><strong class="verdict" id="kpiH2">—</strong></div>
        <div class="card kpi"><small>Lab generated</small><strong>${esc(res.generatedIso)}</strong></div>
      </div>
      <h2>Inputs (frozen SHA-256)</h2>${inputsTable}
      ${hypBlock(h1, 'H-EED-1 — Two-signal consensus fade (primary)')}
      ${hypBlock(h2, 'H-EED-2 — Liquidity-filtered swing fade (secondary)')}
      <h2>Vigorous critique</h2><ul class="tight">${res.critique.map((c) => `<li>${esc(c)}</li>`).join('')}</ul>
      <h2>Prior art in this repository</h2><ul class="tight">${Object.entries(res.priorArt).map(([k, v]) => `<li><span class="path">${esc(k)}</span> — ${esc(v)}</li>`).join('')}</ul>
      <h2>Official sources</h2><ul class="tight">
        <li><a href="${esc(res.officialDocs.demo_env)}" target="_blank" rel="noopener">Kalshi demo environment ↗</a></li>
        <li><a href="${esc(res.officialDocs.fee_schedule)}" target="_blank" rel="noopener">Kalshi fee schedule (PDF) ↗</a></li>
        <li><a href="${esc(res.officialDocs.markets)}" target="_blank" rel="noopener">Get markets API ↗</a></li>
        <li><a href="${esc(res.officialDocs.candles)}" target="_blank" rel="noopener">Get market candlesticks API ↗</a></li>
        <li>Full run report: <span class="path">data/session-eed557b7/report.md</span></li>
      </ul>`);
  }

  async function initPortfolio() {
    const [ledger, account, portfolio, strategies] = await Promise.all([
      load('paper-ledger.json').catch(() => ({ trades: [] })),
      load('demo-account.json').catch(() => ({})),
      load('portfolio.json').catch(() => ({})),
      load('strategies.json').catch(() => ({ strategies: [] })),
    ]);
    const trades = ledger.trades || [];
    const s = ledger.summary || {};
    const set = (id, html) => { const el = $(id); if (el) el.innerHTML = html; };
    set('kpiRealized', money(s.realizedPnl));
    set('kpiOpen', `${s.open ?? 0} / ${s.total ?? 0}`);
    set('kpiSettled', String(s.settled ?? 0));
    set('kpiFees', money(s.totalFees));
    const cat = (obj, label) => obj ? `<table class="data"><thead><tr><th>${esc(label)}</th><th class="num">n</th><th class="num">open</th><th class="num">settled</th><th class="num">wins</th><th class="num">realized P&L</th><th class="num">fees</th></tr></thead><tbody>${
      Object.entries(obj).map(([k, v]) => `<tr><td>${esc(k)}</td><td class="num">${v.n}</td><td class="num">${v.open}</td><td class="num">${v.settled}</td><td class="num">${v.wins}</td><td class="num">${money(v.pnl)}</td><td class="num">${money(v.fees)}</td></tr>`).join('') || '<tr><td colspan="7" class="empty">No rows.</td></tr>'}</tbody></table>` : '';
    set('catStrategy', cat(s.byStrategy, 'Strategy'));
    set('catTopic', cat(s.byTopic, 'Topic'));
    set('catSide', cat(s.bySide, 'Side'));
    set('catStatus', cat(s.byStatus, 'Status'));
    set('tradeRows', trades.length ? trades.map((t) => `<tr>
      <td class="mono">${esc(t.ticker)}</td><td>${esc(t.strategyLabel || t.strategy)}</td>
      <td>${esc(TOPIC_LABELS[t.topic] || t.topic || '—')}</td><td>${esc(t.side)}</td>
      <td class="num">${price(t.entry)}</td><td class="num">${price(t.fee)}</td>
      <td class="num">${t.status === 'settled' ? money(t.pnl) : '—'}</td>
      <td>${t.status === 'settled' ? `<span class="chip ${t.pnl > 0 ? 'up' : t.pnl < 0 ? 'down' : ''}">${esc(t.result || '')}</span>` : '<span class="chip warn">open</span>'}</td>
      <td class="mono">${esc(t.iso || '—')}</td>
      <td>${t.sources && t.sources.market ? `<a href="${esc(t.sources.market)}" target="_blank" rel="noopener">API ↗</a>` : '<span class="blank">blank — flagged</span>'}</td>
    </tr>`).join('') : '<tr><td colspan="10" class="empty">No forward paper trades yet — the loop opens its first positions when new ≥$0.10 swings are observed on unresolved markets.</td></tr>');
    // signed demo account snapshot (attributed; blank stays blank)
    const bal = account.balance;
    set('accountTable', `<table class="data"><thead><tr><th>Field</th><th>Value</th><th>Source</th></tr></thead><tbody>
      <tr><td>status</td><td>${esc(account.mode || '—')}</td><td class="badge-source">data/live/demo-account.json (collector run ${esc(account.generated_at || '—')})</td></tr>
      <tr><td>balance</td><td>${bal && (bal.balance_dollars != null || bal.balance != null) ? money(bal.balance_dollars ?? bal.balance / 100) : '<span class="blank">blank — unverified, never inferred</span>'}</td><td><a href="https://docs.kalshi.com/api-reference/portfolio/get-balance" target="_blank" rel="noopener">get-balance docs ↗</a></td></tr>
      <tr><td>portfolio value</td><td>${bal && (bal.portfolio_value_dollars != null || bal.portfolio_value != null) ? money(bal.portfolio_value_dollars ?? bal.portfolio_value / 100) : '<span class="blank">blank — unverified</span>'}</td><td><a href="https://docs.kalshi.com/api-reference/portfolio/get-positions" target="_blank" rel="noopener">positions docs ↗</a></td></tr>
      <tr><td>positions / orders recorded</td><td>${(account.positions || []).length} / ${(account.orders || []).length}</td><td class="badge-source">signed reads when configured; otherwise not attempted</td></tr>
      <tr><td>errors</td><td>${(account.errors || []).length ? esc(JSON.stringify(account.errors).slice(0, 200)) : 'none'}</td><td class="badge-source">recorded verbatim</td></tr>
    </tbody></table>`);
    set('engineNote', `Engine simulation reference (other session's simulator, not this loop): start cash ${money(portfolio.startCash)} · strategies ${(portfolio.strategies || []).length} · source <span class="path">data/live/portfolio.json</span>. Registered strategies: ${(strategies.strategies || []).map((x) => esc(x.name)).join(' · ') || '—'}.`);
    set('ledgerStamp', `Ledger source: ${esc(ledger.source || '—')} · generated ${esc(ledger.generatedIso || '—')} · rule: H-EED-1 fade held to resolution, 1 contract, official taker fee. Nothing here is a profitability claim — see the <a href="strategy.html">strategy lab</a>.`);
  }

  // ------------------------------------------------------------------ boot
  document.addEventListener('DOMContentLoaded', () => {
    try {
      if (PAGE === 'dashboard' || PAGE === 'topic') initDashboard().catch((e) => { console.error(e); setFeed('snapshot', String(e.message || e)); });
      else if (PAGE === 'strategy') initStrategy().catch(console.error);
      else if (PAGE === 'portfolio') initPortfolio().catch(console.error);
      else if (PAGE === 'index') {
        // light KPIs from results.json
        load('results.json').then((res) => {
          const h1 = res.hypotheses.find((h) => h.id === 'H-EED-1');
          const h2 = res.hypotheses.find((h) => h.id === 'H-EED-2');
          const line = (h) => h ? `${h.verdict} · n=${h.base.n} · net ${money(h.base.net)}` : '—';
          const a = $('kpiH1'), b = $('kpiH2');
          if (a) { a.textContent = line(h1); a.className = `verdict ${h1 ? h1.verdict : ''}`; }
          if (b) { b.textContent = line(h2); b.className = `verdict ${h2 ? h2.verdict : ''}`; }
          const g = $('kpiGen'); if (g) g.textContent = res.generatedIso;
        }).catch(console.error);
      }
    } catch (e) { console.error(e); }
  });
})();

(function () {
  'use strict';
  const A = window.StrategyLab;
  if (!A) return;
  const $ = (id) => document.getElementById(id);
  const esc = (value) => String(value == null ? '' : value).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const source = (url, label = 'Official source') => `<a href="${esc(safeUrl(url, A.SOURCES.markets))}" target="_blank" rel="noopener noreferrer">${esc(label)}</a>`;
  const safeUrl = (url, fallback) => { try { const u = new URL(url); return u.protocol === 'https:' ? u.href : fallback; } catch { return fallback; } };
  const money = (v) => v == null || v === '' || !Number.isFinite(Number(v)) ? '—' : `${Number(v) < 0 ? '−' : ''}$${Math.abs(Number(v)).toFixed(2)}`;
  const num = (v) => v == null || v === '' || !Number.isFinite(Number(v)) ? '—' : Number(v).toLocaleString(undefined, { maximumFractionDigits: 2 });
  const pct = (v) => v == null || !Number.isFinite(Number(v)) ? '—' : `${(Number(v) * 100).toFixed(1)}%`;
  const iso = (v) => { const t = A.timestamp(v); return t === null ? '—' : new Date(t).toISOString().replace('T', ' ').replace('.000Z', ' UTC'); };
  const cls = (v) => Number(v) > 0 ? 'good' : Number(v) < 0 ? 'bad' : '';
  const table = (heads, rows, empty, sourceUrl = A.SOURCES.markets) => `<div class="table-wrap"><table><thead><tr>${heads.map(h => `<th scope="col">${esc(h)}</th>`).join('')}</tr></thead><tbody>${rows.length ? rows.join('') : `<tr><td colspan="${heads.length - 1}">${esc(empty)}</td><td>${source(sourceUrl)}</td></tr>`}</tbody></table></div>`;
  const row = (cells, url = A.SOURCES.markets, label = 'Official source') => `<tr>${cells.map(c => `<td>${c}</td>`).join('')}<td>${source(url, label)}</td></tr>`;
  const set = (id, value) => { const el = $(id); if (el) el.textContent = value; };
  const html = (id, value) => { const el = $(id); if (el) el.innerHTML = value; };
  const page = document.body.dataset.page;
  const state = { paper: null, alerts: null, ticks: null, events: null, resolutions: null, markets: [], books: {}, demo: null, range: 3600, selected: '', live: {}, liveBooks: {}, liveAlerts: [], liveStatus: '', failures: [] };

  async function load(primary, fallback) {
    for (const url of [primary, fallback].filter(Boolean)) {
      try { const r = await fetch(url, { cache: 'no-store', headers: { Accept: 'application/json' } }); if (!r.ok) throw new Error(`HTTP ${r.status}`); return await r.json(); } catch (e) { state.failures.push(`${url}: ${e.message || e}`); }
    }
    return null;
  }
  async function loadDemo() {
    const local = await load('data/demo.json'); if (local && local.status !== 'not_run') return local;
    try {
      const r = await fetch('https://api.github.com/repos/itchywonton558-del/Zencoryx1/contents/docs/session-94307ecf/data/demo.json?ref=main', { cache: 'no-store', headers: { Accept: 'application/vnd.github+json' } });
      if (!r.ok) return local;
      const j = await r.json(); if (j && j.schema === 1) return j;
      if (j && j.encoding === 'base64' && typeof j.content === 'string') return JSON.parse(atob(j.content.replace(/\s/g, '')));
    } catch (e) { state.failures.push(`GitHub demo status: ${e.message || e}`); }
    return local;
  }
  const paperRows = () => state.paper && Array.isArray(state.paper.closedTrades) ? state.paper.closedTrades : [];
  function selectedFilters() { return { strategy: $('strategyFilter') ? $('strategyFilter').value : 'all', topic: $('topicFilter') ? $('topicFilter').value : 'all', friction: $('friction') ? Number($('friction').value) / 100 : 0.02 }; }
  function snapshotNote() { return state.paper && state.paper.generatedAt ? `Published paper snapshot: ${iso(state.paper.generatedAt)} · simulation only` : 'Paper snapshot unavailable; no values are inferred.'; }
  function renderEvidence() {
    if (!state.paper) { set('evidenceStatus', 'Paper snapshot unavailable; no values are inferred.'); return; }
    const filters = selectedFilters(), stats = A.analyze(paperRows(), filters);
    set('paperClosed', stats.trades ? String(stats.trades) : '—'); set('paperEvents', stats.events ? String(stats.events) : '—'); set('paperNet', stats.trades ? money(stats.net) : '—');
    set('evidenceTime', snapshotNote()); set('evidenceStatus', `${stats.status === 'insufficient_evidence' ? 'Insufficient evidence' : 'Candidate for forward validation'} · ${stats.events} event group(s), ${stats.topics} topic(s), ${stats.days} settlement date(s). Open positions are excluded.`);
    const ids = filters.strategy && filters.strategy !== 'all' ? [filters.strategy] : Object.keys(A.STRATEGIES);
    const strategyRows = ids.map(id => {
      const s = A.analyze(paperRows(), { ...filters, strategy: id }); const first = paperRows().find(t => t.strategy === id && (!filters.topic || filters.topic === 'all' || t.topic === filters.topic));
      return row([esc(A.STRATEGIES[id] || id), s.trades ? num(s.trades) : '—', s.events ? num(s.events) : '—', s.trades ? `<span class="${cls(s.gross)}">${money(s.gross)}</span>` : '—', s.trades ? `<span class="${cls(s.net)}">${money(s.net)}</span>` : '—', s.leaveOneOut == null ? '—' : `<span class="${cls(s.leaveOneOut)}">${money(s.leaveOneOut)}</span>`], first ? A.marketUrl(first.ticker) : A.SOURCES.markets, first ? 'Market API' : 'Official source');
    });
    html('strategyRows', table(['Strategy', 'Closed', 'Events', 'Gross', 'Net', 'Without best', 'Source'], strategyRows, 'No settled paper rows for this selection.', A.SOURCES.markets));
    const eventRows = stats.eventsDetail.map(e => row([esc(e.event), esc(A.TOPIC_LABELS[e.topic] || e.topic || '—'), num(e.trades), money(e.gross), `<span class="${cls(e.net)}">${money(e.net)}</span>`], e.source, 'Market API'));
    html('eventRows', table(['Event', 'Topic', 'Trades', 'Gross', 'Net', 'Source'], eventRows, 'No event groups available for this selection.', A.SOURCES.markets));
    renderPnlChart(filters);
  }
  function svgChart(el, points, { yLabel = 'USD', xLabel = 'time', min = null, max = null, color = 'var(--accent)' } = {}) {
    if (!el) return;
    if (!points.length) { el.innerHTML = '<div class="empty">No verified observations in this window.</div>'; return; }
    const w = 620, h = 190, left = 52, right = 16, top = 14, bottom = 34, width = w - left - right, height = h - top - bottom;
    const xs = points.map(p => p.t), ys = points.map(p => p.v), xMin = Math.min(...xs), xMax = Math.max(...xs), yMin = min == null ? Math.min(...ys) : min, yMax = max == null ? Math.max(...ys) : max;
    const x = t => xMax === xMin ? left + width / 2 : left + (t - xMin) / (xMax - xMin) * width;
    const y = v => yMax === yMin ? top + height / 2 : top + (yMax - v) / (yMax - yMin) * height;
    const path = points.map((p, i) => `${i ? 'L' : 'M'}${x(p.t).toFixed(1)},${y(p.v).toFixed(1)}`).join(' ');
    const labels = [0, 0.5, 1].map(f => { const t = xMin + (xMax - xMin) * f; const stamp = new Date(t).toISOString(), span = xMax - xMin; const text = span > 86400000 ? stamp.slice(5, 10) + ' ' + stamp.slice(11, 16) : span < 60000 ? stamp.slice(11, 19) : stamp.slice(11, 16); return `<text x="${x(t)}" y="${h - 10}" text-anchor="${f === 0 ? 'start' : f === 1 ? 'end' : 'middle'}">${text} UTC</text>`; }).join('');
    const yLabels = [0, 0.5, 1].map(f => { const v = yMin + (yMax - yMin) * f; return `<line class="grid" x1="${left}" y1="${y(v)}" x2="${w - right}" y2="${y(v)}"/><text x="${left - 7}" y="${y(v) + 3}" text-anchor="end">${yLabel === 'price' ? '$' + v.toFixed(2) : '$' + v.toFixed(2)}</text>`; }).join('');
    el.innerHTML = `<svg viewBox="0 0 ${w} ${h}" preserveAspectRatio="none" role="img" aria-label="${esc(yLabel)} versus ${esc(xLabel)}"><title>${esc(yLabel)} versus ${esc(xLabel)}</title>${yLabels}<line class="grid" x1="${left}" y1="${top}" x2="${left}" y2="${h - bottom}"/><path class="line" d="${path}" style="stroke:${color}"/>${points.map(p => `<circle class="point" cx="${x(p.t)}" cy="${y(p.v)}" r="2.5"><title>${new Date(p.t).toISOString()} · ${yLabel === 'price' ? '$' : '$'}${p.v.toFixed(2)}</title></circle>`).join('')}${labels}</svg>`;
  }
  function renderPnlChart(filters) {
    const rows = A.cleanTrades(paperRows()).trades.filter(t => (!filters.strategy || filters.strategy === 'all' || t.strategy === filters.strategy) && (!filters.topic || filters.topic === 'all' || t.topic === filters.topic));
    const sorted = rows.filter(t => A.timestamp(t.closedIso || t.closedAt) !== null).sort((a, b) => A.timestamp(a.closedIso || a.closedAt) - A.timestamp(b.closedIso || b.closedAt));
    let sum = 0; const points = sorted.map(t => { sum += t.pnl - filters.friction * t.contracts; return { t: A.timestamp(t.closedIso || t.closedAt), v: A.round(sum) }; });
    svgChart($('equityChart'), points, { yLabel: 'USD', xLabel: 'settlement timestamp' });
  }
  function topicFilter() { const el = $('topicFilter'); return el ? el.value : 'all'; }
  function renderRanking() {
    if (!$('rankingRows')) return;
    const topics = state.events && state.events.topics ? state.events.topics : {}, filter = topicFilter(), rows = [];
    for (const topic of A.TOPICS) {
      if (filter !== 'all' && filter !== topic) continue;
      const group = topics[topic], events = group && Array.isArray(group.events) ? group.events : [];
      const sorted = [...events].filter(e => e && e.event_ticker).sort((a, b) => (A.finite(b.est_traded_dollars) ?? -1) - (A.finite(a.est_traded_dollars) ?? -1) || (A.finite(b.volume_notional) ?? -1) - (A.finite(a.volume_notional) ?? -1));
      for (const e of sorted.slice(0, 3)) {
        const eventLink = `${source(A.eventUrl(e.event_ticker), e.title || e.event_ticker)}<br><small>${esc(e.event_ticker)}</small>`;
        const api = A.DEMO + '/events/' + encodeURIComponent(e.event_ticker);
        rows.push(row([esc(A.TOPIC_LABELS[topic]), eventLink, money(e.est_traded_dollars), money(e.volume_notional)], api, 'Event API'));
      }
    }
    html('rankingRows', table(['Topic', 'Event', 'Est. traded $', '$1 notional', 'Source'], rows, 'No published event ranking for this selection.', A.SOURCES.markets));
    set('rankingTime', state.events && state.events.generatedAt ? 'Published: ' + iso(state.events.generatedAt) : 'Ranking snapshot unverified');
  }
  function renderResolution() {
    if (!$('resolutionRows')) return;
    const filter = topicFilter(), rows = [], published = state.resolutions && Array.isArray(state.resolutions.resolutions) ? state.resolutions.resolutions : [];
    const selected = state.markets.find(m => m && m.ticker === state.selected);
    if (selected && (filter === 'all' || filter === selected.topic)) {
      const result = ['yes', 'no'].includes(selected.result) ? selected.result.toUpperCase() : selected.status === 'active' || selected.status === 'open' ? 'Open / unresolved in snapshot' : 'Unverified';
      rows.push(row([esc(A.TOPIC_LABELS[selected.topic] || selected.topic || '—'), esc(selected.title || selected.ticker), esc(result), iso(selected.settlement_ts || selected.resolved_ts),], A.marketUrl(selected.ticker), 'Market API'));
    }
    for (const r of published.filter(r => r && A.TOPICS.includes(r.topic) && ['yes', 'no'].includes(r.result) && (filter === 'all' || filter === r.topic) && (!selected || r.ticker !== selected.ticker)).slice(0, 6)) rows.push(row([esc(A.TOPIC_LABELS[r.topic]), esc(r.title || r.ticker), `<span class="${r.result === 'yes' ? 'good' : 'bad'}">${r.result.toUpperCase()}</span>`, iso(r.settlementTs || r.settlement_ts)], A.marketUrl(r.ticker), 'Market API'));
    html('resolutionRows', table(['Topic', 'Contract', 'Official status', 'Settlement UTC', 'Source'], rows, 'No official resolution or selected contract status published for this selection.', A.SOURCES.markets));
  }
  function renderFeeds() {
    const published = state.alerts && Array.isArray(state.alerts.alerts) ? state.alerts.alerts : [];
    const filter = topicFilter(), combined = [...state.liveAlerts, ...published];
    const all = combined.filter(a => a && a.ticker && A.TOPICS.includes(a.topic) && (filter === 'all' || filter === a.topic) && A.finite(a.delta) !== null && Math.abs(a.delta) >= 0.10 - 1e-9).sort((a, b) => (A.timestamp(b.iso || b.ts) || 0) - (A.timestamp(a.iso || a.ts) || 0));
    const model = all.filter(a => a.model && a.model.highRoi === true);
    set('allCount', String(all.length)); set('modelCount', String(model.length));
    const list = (items) => items.length ? items.slice(0, 60).map(a => {
      const direction = a.delta > 0 ? '↑' : '↓', basis = a.origin === 'browser' ? 'browser last price' : a.origin === 'candlestick' ? 'historical candle' : a.basis === 'quote_mid' ? 'quote midpoint' : 'last trade';
      const context = Array.isArray(a.catalysts) ? a.catalysts.slice(0, 2).filter(c => c && c.url).map(c => source(c.url, c.title || 'Candidate headline')).join(' ') : '';
      const event = a.event_ticker ? ' · ' + source(A.eventUrl(a.event_ticker), 'Event') : '';
      return `<li><div class="feed-title"><strong>${esc(a.title || a.ticker)}</strong><span class="${a.delta > 0 ? 'good' : 'bad'}">${direction} ${money(Math.abs(a.delta))}</span></div><div class="feed-meta">${esc(iso(a.iso || a.ts))} · ${esc(A.TOPIC_LABELS[a.topic] || a.topic || '—')} · ${esc(basis)} · ${source(A.marketUrl(a.ticker), 'Market API')}${event}${context ? ' · ' + context : ' · no verified catalyst'}</div></li>`;
    }).join('') : `<li>No verified alert loaded. ${source(A.SOURCES.markets)}</li>`;
    html('allFeed', list(all)); html('modelFeed', list(model));
  }
  function history(ticker) {
    const rows = state.ticks && state.ticks.ticks && Array.isArray(state.ticks.ticks[ticker]) ? state.ticks.ticks[ticker] : [];
    return rows.filter(p => Array.isArray(p) && A.finite(p[0]) !== null && A.finite(p[1]) !== null && p[1] > 0).map(p => ({ t: Number(p[0]) * 1000, v: Number(p[1]) }));
  }
  function marketOptions() {
    const ticks = state.ticks && state.ticks.ticks ? state.ticks.ticks : {};
    const alerts = state.alerts && Array.isArray(state.alerts.alerts) ? state.alerts.alerts : [];
    const filter = topicFilter(), byTicker = new Map(state.markets.filter(m => m && m.ticker).map(m => [m.ticker, m]));
    const map = new Map();
    for (const [ticker, rows] of Object.entries(ticks)) {
      const m = byTicker.get(ticker); if (filter !== 'all' && (!m || m.topic !== filter)) continue;
      const last = Array.isArray(rows) && rows.length ? rows[rows.length - 1][0] * 1000 : 0; map.set(ticker, { ticker, time: last, label: m && m.title ? m.title : ticker });
    }
    for (const a of alerts.slice(0, 25)) if (a && a.ticker && (filter === 'all' || filter === a.topic) && !map.has(a.ticker)) map.set(a.ticker, { ticker: a.ticker, time: A.timestamp(a.iso || a.ts) || 0, label: a.title || a.ticker });
    if (filter !== 'all') for (const m of state.markets) if (m && m.ticker && m.topic === filter && ['active', 'open'].includes(m.status) && !map.has(m.ticker)) map.set(m.ticker, { ticker: m.ticker, time: 0, label: m.title || m.ticker });
    return Array.from(map.values()).sort((a, b) => b.time - a.time).slice(0, 60);
  }
  function renderPriceOptions() {
    const select = $('priceMarket'); if (!select) return;
    const options = marketOptions(); const old = state.selected; select.innerHTML = '<option value="">Select a market with history</option>' + options.map(m => `<option value="${esc(m.ticker)}">${esc(m.label)}</option>`).join('');
    state.selected = old && options.some(m => m.ticker === old) ? old : options[0] ? options[0].ticker : '';
    if (state.selected) select.value = state.selected;
    renderPrice();
  }
  function renderPrice() {
    const ticker = state.selected; if (!ticker) { svgChart($('priceChart'), []); return; }
    const base = history(ticker), live = state.live[ticker] || [], all = [...base, ...live].sort((a, b) => a.t - b.t);
    const unique = all.filter((p, i) => i === 0 || p.t !== all[i - 1].t);
    const anchor = unique.length ? unique[unique.length - 1].t : null;
    const points = anchor === null ? [] : unique.filter(p => p.t >= anchor - state.range * 1000);
    svgChart($('priceChart'), points, { yLabel: 'price', xLabel: 'time', min: 0, max: 1 });
    set('priceMeta', anchor ? `X: ${state.range < 60 ? 'seconds' : state.range < 3600 ? 'minutes' : 'hours'}; anchor ${iso(anchor / 1000)}. Y: YES price ($0–$1). ${points.length} point(s); snapshot zeros are not assumed to be trades.` : 'No verified price history for this contract. The browser may still fetch a fresh public quote.');
    const linkEl = $('priceSource'); if (linkEl) { linkEl.href = A.marketUrl(ticker); linkEl.textContent = 'Official market ↗'; }
    renderLiquidity(ticker); renderResolution();
  }
  function renderLiquidity(ticker) {
    const book = state.liveBooks[ticker] || (state.books && state.books[ticker]); if (!book) { html('liquidity', `<p class="muted small">No order-book snapshot for this contract. ${source(A.DEMO + '/markets/' + encodeURIComponent(ticker) + '/orderbook', 'Official order book')}</p>`); return; }
    const levels = [];
    for (const [side, rows] of [['YES bid', book.yesBids || []], ['NO bid', book.noBids || []]]) for (const r of rows.slice(0, 5)) if (r && A.finite(r.price) !== null && A.finite(r.count) !== null) levels.push(row([side, money(r.price), num(r.count), money(r.price * r.count)], A.DEMO + '/markets/' + encodeURIComponent(ticker) + '/orderbook', 'Order book API'));
    html('liquidity', table(['Side', 'Price', 'Contracts', 'Cash depth', 'Source'], levels, 'No displayed bids; empty is not a zero-liquidity guarantee.', A.DEMO + '/markets/' + encodeURIComponent(ticker) + '/orderbook'));
  }
  function observe(ticker, m) {
    if (!m || m.ticker !== ticker || m.last_price_dollars == null) return;
    const v = A.finite(m.last_price_dollars); if (v === null || v < 0 || v > 1) return;
    const at = A.timestamp(m.updated_time) || Date.now(), previous = state.live[ticker] || [], prior = previous[previous.length - 1];
    if (prior && prior.t === at && prior.v === v) return;
    const point = { t: at, v }; state.live[ticker] = [...previous, point].slice(-100); state.liveStatus = 'Public browser quote';
    const meta = state.markets.find(x => x && x.ticker === ticker); if (!meta || !A.TOPICS.includes(meta.topic) || !prior || v <= 0 || prior.v <= 0 || at - prior.t <= 0 || at - prior.t > 900000) return;
    const delta = A.round(v - prior.v); if (Math.abs(delta) < 0.10 - 1e-9) return;
    const side = delta > 0 ? 'no' : 'yes', fair = Math.max(0.01, Math.min(0.99, v - 0.35 * delta)), price = side === 'yes' ? v : 1 - v, edge = A.round((side === 'yes' ? fair : 1 - fair) - price), roi = price > 0 ? edge / price : 0;
    const id = `browser:${ticker}:${at}`;
    if (!state.liveAlerts.some(a => a.id === id)) state.liveAlerts.unshift({ id, ticker, event_ticker: meta.event_ticker, topic: meta.topic, title: meta.title || ticker, iso: new Date(at).toISOString(), ts: at / 1000, basis: 'last_price', origin: 'browser', from: prior.v, to: v, delta, direction: delta > 0 ? 'up' : 'down', model: { side, modelProb: A.round(fair), price, edge, roi: A.round(roi), highRoi: price > 0 && price < 1 && edge >= 0.05 - 1e-9 && roi >= 0.25 - 1e-9 }, catalysts: [] });
    state.liveAlerts = state.liveAlerts.slice(0, 50); renderFeeds();
  }
  async function refreshLive() {
    const ticker = state.selected; if (!ticker) return;
    const controller = new AbortController(); const timer = setTimeout(() => controller.abort(), 8000);
    try {
      const r = await fetch(A.marketUrl(ticker), { cache: 'no-store', signal: controller.signal, headers: { Accept: 'application/json' } }); if (!r.ok) throw new Error(`HTTP ${r.status}`); const j = await r.json(), m = j.market || j;
      observe(ticker, m);
      const b = await fetch(A.DEMO + '/markets/' + encodeURIComponent(ticker) + '/orderbook?depth=10', { cache: 'no-store', signal: controller.signal, headers: { Accept: 'application/json' } }); if (b.ok) { const j2 = await b.json(), fp = j2.orderbook_fp || {}; state.liveBooks[ticker] = { yesBids: (fp.yes_dollars || []).map(x => ({ price: Number(x[0]), count: Number(x[1]) })), noBids: (fp.no_dollars || []).map(x => ({ price: Number(x[0]), count: Number(x[1]) })) }; }
      set('priceStatus', state.liveStatus || 'Public snapshot'); renderPrice();
    } catch (e) { set('priceStatus', 'Snapshot only · browser API unavailable'); } finally { clearTimeout(timer); }
  }
  function renderGates() {
    if (!$('gateTable')) return;
    if (!state.paper) { html('gateTable', table(['Gate', 'Requirement', 'Current', 'Source'], [row(['Evidence', 'Published paper ledger required', 'Unverified — unavailable'], A.SOURCES.markets)], 'Paper evidence unavailable.', A.SOURCES.markets)); return; }
    const stats = A.analyze(paperRows(), { friction: 0.02 });
    const gates = [ ['Event clusters', '≥30 independent events', `${stats.events}/30`, stats.checks.events, A.SOURCES.markets], ['Settled trades', '≥100 resolved paper trades', `${stats.trades}/100`, stats.checks.trades, A.SOURCES.markets], ['Topic diversity', '≥3 of the five topics', `${stats.topics}/3`, stats.checks.topics, A.SOURCES.markets], ['Settlement dates', '≥7 distinct UTC dates', `${stats.days}/7`, stats.checks.days, A.SOURCES.markets], ['Cost sensitivity', 'Positive after 2¢ per contract', stats.trades ? money(stats.net) : '—', stats.checks.net, A.SOURCES.fees], ['Event concentration', 'Positive after removing the best event', stats.leaveOneOut == null ? '—' : money(stats.leaveOneOut), stats.checks.leaveOneOut, A.SOURCES.markets], ['Cluster confidence', '95% event-cluster bootstrap lower bound > 0', stats.interval.low == null ? '—' : money(stats.interval.low), stats.checks.confidence, A.SOURCES.markets] ];
    html('gateTable', table(['Gate', 'Requirement', 'Current', 'Source'], gates.map(g => row([esc(g[0]), esc(g[1]), `<span class="${g[3] ? 'good' : 'warn-text'}">${esc(g[2])} · ${g[3] ? 'pass' : 'not met'}</span>`], g[4])), 'No paper data available.', A.SOURCES.markets));
  }
  function renderFixtures() {
    if (!$('fixtureTable')) return;
    const rows = [];
    for (const strategy of ['fade', 'momentum']) for (const delay of [0, 1, 2]) { const r = A.replay(undefined, { strategy, delay, friction: 0.02, slippage: 0.01 }); rows.push(row([strategy === 'fade' ? 'Fade (synthetic)' : 'Momentum (synthetic)', `${delay} observation(s)`, '2¢ / contract', '1¢ adverse', `<span class="${cls(r.net)}">${money(r.net)}</span>`], A.SOURCES.candles, 'Candle docs')); }
    html('fixtureTable', table(['Strategy', 'Delay', 'Extra cost', 'Slippage', 'Net', 'Source'], rows, 'Synthetic fixtures unavailable.', A.SOURCES.candles));
  }
  function renderPortfolio() {
    if (!state.paper) return;
    set('paperOpen', Array.isArray(state.paper.openPositions) ? String(state.paper.openPositions.length) : '—'); set('paperClosed', Array.isArray(state.paper.closedTrades) ? String(state.paper.closedTrades.length) : '—');
    const rows = (state.paper.openPositions || []).slice(0, 50).map(p => row([esc(p.ticker), esc(A.STRATEGIES[p.strategy] || p.strategy), esc(p.side), num(p.contracts), money(p.entryPrice), money(p.markSide),], A.marketUrl(p.ticker), 'Market API'));
    html('paperPositions', table(['Ticker', 'Strategy', 'Side', 'Contracts', 'Entry', 'Mark', 'Source'], rows, 'No open paper positions in the published snapshot.', A.SOURCES.markets));
  }
  function renderDemo() {
    const d = state.demo; if (!d) { set('accountState', 'Unverified'); set('demoStatus', 'Sanitized account status unavailable; no account values are inferred.'); return; }
    const status = d.status || 'unverified'; set('accountState', status.replaceAll('_', ' ')); set('demoStatus', `${d.message || status} ${d.checked_at ? 'Checked ' + iso(d.checked_at) + '.' : 'No account request was made from this session.'}`);
    if (d.balance) { set('demoCash', d.balance.balance_dollars == null ? (d.balance.balance == null ? '—' : money(Number(d.balance.balance) / 100)) : money(d.balance.balance_dollars)); set('demoValue', d.balance.portfolio_value_dollars == null ? (d.balance.portfolio_value == null ? '—' : money(Number(d.balance.portfolio_value) / 100)) : money(d.balance.portfolio_value_dollars)); }
    const pos = d.positions && Array.isArray(d.positions.rows) ? d.positions.rows : [];
    if (d.positions && d.positions.complete && pos.length && pos.every(p => A.finite(p.realized_pnl_dollars) !== null)) set('demoRealized', money(pos.reduce((sum, p) => sum + A.finite(p.realized_pnl_dollars), 0)));
    html('positionsTable', table(['Ticker', 'Position', 'Exposure', 'Realized P&L', 'Fees', 'Source'], pos.map(p => row([esc(p.ticker), esc(p.position_fp), money(p.market_exposure_dollars), money(p.realized_pnl_dollars), money(p.fees_paid_dollars)], A.SOURCES.positions, 'Positions API')), 'No verified account positions; unavailable is not zero.', A.SOURCES.positions));
    const fills = d.fills && Array.isArray(d.fills.rows) ? d.fills.rows : [];
    html('fillsTable', table(['Ticker', 'Side', 'Contracts', 'Price', 'Fee', 'Source'], fills.map(f => row([esc(f.ticker), esc(f.outcome_side), esc(f.count_fp), money(f.outcome_side === 'no' ? f.no_price_dollars : f.yes_price_dollars), money(f.fee_cost)], A.SOURCES.fills, 'Fills API')), 'No verified account fills; unavailable is not zero.', A.SOURCES.fills));
    const attempts = Array.isArray(d.attempts) ? d.attempts : [];
    html('attemptsTable', table(['Ticker', 'Outcome side', 'Status', 'Fill count', 'Checked', 'Source'], attempts.map(a => row([esc(a.ticker), esc(a.outcome_side), esc(a.status), a.fill_count == null ? '—' : num(a.fill_count), esc(iso(a.checked_at))], A.SOURCES.order, 'V2 order API')), 'No account order attempts were verified.', A.SOURCES.order));
  }
  function renderSummary() { if (!$('summaryEvidence')) return; if (!state.paper) { set('summaryEvidence', 'Paper snapshot unavailable; no performance values are inferred.'); return; } const stats = A.analyze(paperRows(), { friction: 0.02 }); set('summaryEvidence', `${snapshotNote()}. ${stats.trades} closed paper trades, ${stats.events} event groups, ${stats.topics} topic(s), ${stats.days} settlement date(s). Net after hypothetical 2¢/contract: ${stats.trades ? money(stats.net) : 'unavailable'}. No profitability claim.`); }
  function bind() {
    for (const id of ['strategyFilter', 'topicFilter', 'friction']) { const el = $(id); if (el) el.addEventListener('input', () => { set('frictionValue', `${$('friction') ? $('friction').value : '2'}¢`); renderEvidence(); if (id === 'topicFilter') { renderRanking(); renderFeeds(); renderPriceOptions(); refreshLive(); } }); }
    const reset = $('resetFilters'); if (reset) reset.addEventListener('click', () => { if ($('strategyFilter')) $('strategyFilter').value = 'all'; if ($('topicFilter')) $('topicFilter').value = 'all'; if ($('friction')) $('friction').value = '2'; set('frictionValue', '2¢'); renderEvidence(); renderRanking(); renderFeeds(); renderPriceOptions(); refreshLive(); });
    const select = $('priceMarket'); if (select) select.addEventListener('change', () => { state.selected = select.value; renderPrice(); refreshLive(); });
    document.querySelectorAll('[data-window]').forEach(b => b.addEventListener('click', () => { state.range = Number(b.dataset.window); document.querySelectorAll('[data-window]').forEach(x => { x.classList.toggle('selected', x === b); x.setAttribute('aria-pressed', String(x === b)); }); renderPrice(); }));
  }
  async function refreshSnapshots() {
    const [alerts, ticks, events, markets, books, resolutions] = await Promise.all([
      load('../kalshi-live/data/alerts.json', '../../data/live/alerts.json'), load('../kalshi-live/data/ticks.json'), load('../kalshi-live/data/events.json', '../../data/live/events.json'), load('../kalshi-live/data/markets.json', '../../data/live/markets.json'), load('../kalshi-live/data/orderbooks.json', '../../data/live/orderbooks.json'), load('../kalshi-live/data/resolutions.json', '../../data/live/resolutions.json'),
    ]);
    if (alerts) state.alerts = alerts; if (ticks) state.ticks = ticks; if (events) state.events = events; if (Array.isArray(markets)) state.markets = markets; if (books && books.orderbooks) state.books = books.orderbooks; if (resolutions) state.resolutions = resolutions;
    renderRanking(); renderFeeds(); renderPriceOptions(); renderResolution();
  }
  async function boot() {
    bind();
    const [paper, alerts, ticks, events, markets, books, resolutions, demo] = await Promise.all([
      load('../kalshi-live/data/portfolio.json', '../../data/live/portfolio.json'), load('../kalshi-live/data/alerts.json', '../../data/live/alerts.json'), load('../kalshi-live/data/ticks.json'), load('../kalshi-live/data/events.json', '../../data/live/events.json'), load('../kalshi-live/data/markets.json', '../../data/live/markets.json'), load('../kalshi-live/data/orderbooks.json', '../../data/live/orderbooks.json'), load('../kalshi-live/data/resolutions.json', '../../data/live/resolutions.json'), loadDemo(),
    ]);
    state.paper = paper; state.alerts = alerts; state.ticks = ticks; state.events = events; state.markets = Array.isArray(markets) ? markets : []; state.books = books && books.orderbooks ? books.orderbooks : {}; state.resolutions = resolutions; state.demo = demo;
    renderEvidence(); renderRanking(); renderFeeds(); renderPriceOptions(); renderResolution(); renderGates(); renderFixtures(); renderPortfolio(); renderDemo(); renderSummary();
    if (page === 'overview') { refreshLive(); setInterval(refreshLive, 15000); setInterval(refreshSnapshots, 60000); }
  }
  boot();
})();

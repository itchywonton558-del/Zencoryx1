/* Canonical Kalshi demo dashboard.
 * Verified point-in-time data is loaded from data/verified-snapshot.json.
 * Every generated table row includes sourceLink(row.source) or an equivalent official-source anchor.
 * No private key, authenticated account call, order placement, or fabricated market value is used.
 */
(function () {
  'use strict';
  const scriptUrl = document.currentScript ? document.currentScript.src : window.location.href;
  const dataUrl = new URL('../data/verified-snapshot.json', scriptUrl).toString();
  const officialBase = 'https://external-api.demo.kalshi.co';
  const topics = ['gas prices', 'elections', 'culture', 'crypto', 'golf'];
  const icons = { 'gas prices': '⛽', elections: '▤', culture: '✦', crypto: '₿', golf: '⛳' };
  let data = null;
  let activeRange = 'days';

  const $ = (selector) => document.querySelector(selector);
  const esc = (value) => String(value == null ? '' : value)
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  const blank = (value) => (value === '' || value == null ? '<span class="blank">—</span>' : esc(value));
  const num = (value) => Number(value);
  const fmtTime = (ts) => new Date(Number(ts) * 1000).toISOString().replace('T', ' ').replace('.000Z', 'Z');
  const fmtDateTime = (value) => (value ? esc(value) : '<span class="blank">—</span>');
  const safeHref = (url) => /^https:\/\//i.test(String(url || '')) ? String(url) : 'https://docs.kalshi.com/';
  const sourceLink = (url, label = 'Official source') =>
    `<a class="source-link" href="${esc(safeHref(url))}" target="_blank" rel="noopener">${esc(label)}</a>`;
  const contextLink = (url) => url
    ? `<a href="${esc(safeHref(url))}" target="_blank" rel="noopener">Possible context (not cause)</a>`
    : '<span class="blank">No verified context link</span>';

  function relayUrl(path) {
    const configured = (window.KALSHI_RELAY || '').trim();
    const input = $('#relay-url');
    const relay = configured || (input ? input.value.trim() : '');
    if (!relay) return officialBase + path;
    const separator = relay.includes('?') ? (relay.endsWith('?') || relay.endsWith('&') ? '' : '&') : '?';
    return relay + separator + 'path=' + encodeURIComponent(path);
  }

  function apiUrl(path) {
    const relay = (window.KALSHI_RELAY || '').trim() || ($('#relay-url') ? $('#relay-url').value.trim() : '');
    return relay ? relayUrl(path) : officialBase + path;
  }

  function setStatus(message, ok, source) {
    const el = $('#feed-status');
    if (!el) return;
    const dot = ok ? '<span class="dot ok"></span>' : '<span class="dot"></span>';
    el.innerHTML = `${dot}<span>${esc(message)}</span>${source ? ' ' + sourceLink(source, 'Endpoint') : ''}`;
  }

  function tableRows(target, rows) {
    const el = $(target);
    if (el) el.innerHTML = rows.join('');
  }

  function renderMeta() {
    $('#snapshot-time').textContent = data.meta.generatedAt;
    $('#snapshot-base').textContent = data.meta.baseUrl;
    $('#snapshot-note').textContent = data.meta.note;
    setStatus('Verified snapshot loaded; live WebSocket stream not connected.', false, data.meta.source);
  }

  function renderMarkets() {
    const rows = data.markets.slice().sort((a, b) => num(b.volumeFp) - num(a.volumeFp)).map((m, index) => `
      <tr>
        <td>${index + 1}</td>
        <td><span class="tag">${esc(m.topic)}</span></td>
        <td><strong>${esc(m.title)}</strong><br><span class="mono">${esc(m.ticker)}</span></td>
        <td>$${esc(m.lastPriceDollars)}</td>
        <td>${esc(m.volumeFp)}<br><span class="small muted">contracts</span></td>
        <td><span class="blank">—</span><br><span class="small muted">not in response</span></td>
        <td><span class="tag ${esc(m.status)}">${esc(m.status)}</span></td>
        <td>${sourceLink(m.source, 'Kalshi event API')}</td>
      </tr>`);
    tableRows('#market-rows', rows);
    $('#market-count').textContent = String(data.markets.length);
    $('#topic-count').textContent = String(topics.length);
  }

  function renderSeries() {
    const rows = data.categorySeries.map((s) => `
      <tr>
        <td>${icons[s.topic] || ''} ${esc(s.topic)}</td>
        <td class="mono">${esc(s.seriesTicker)}</td>
        <td>${esc(s.title)}</td>
        <td>${esc(s.category)}</td>
        <td><a href="${esc(safeHref(s.settlementSource))}" target="_blank" rel="noopener">Settlement source</a></td>
        <td>${sourceLink(s.source, 'Kalshi series API')}</td>
      </tr>`);
    tableRows('#series-rows', rows);
  }

  function chartAlerts(points, source, context) {
    const alerts = [];
    for (let i = 1; i < points.length; i += 1) {
      const from = points[i - 1];
      const to = points[i];
      const delta = num(to.price) - num(from.price);
      if (Math.abs(delta) >= 0.10) {
        alerts.push({
          fromTs: from.ts, toTs: to.ts, from: num(from.price), to: num(to.price),
          delta, source: source || to.source || data.chart.source,
          context: context || to.context || data.markets.find((m) => m.ticker === data.chart.marketTicker)?.context
        });
      }
    }
    return alerts;
  }

  function renderFeeds() {
    const alerts = chartAlerts(data.chart.points, data.chart.source);
    const all = alerts.map((a) => `
      <div class="feed-item">
        <div class="time">${esc(fmtTime(a.fromTs))} → ${esc(fmtTime(a.toTs))}</div>
        <strong>${esc(data.chart.marketTicker)}</strong>
        <span class="delta ${a.delta >= 0 ? 'up' : 'down'}">${a.delta >= 0 ? '+' : ''}$${a.delta.toFixed(2)}</span>
        <span class="small muted">$${a.from.toFixed(2)} → $${a.to.toFixed(2)}</span><br>
        ${sourceLink(a.source, 'Candlestick API')} · ${contextLink(a.context)}
      </div>`).join('') || '<div class="feed-item">No verified ≥ $0.10 swings in the loaded snapshot.</div>';
    $('#all-feed').innerHTML = all;

    const liked = alerts.filter((a) => Math.abs(a.delta) >= 0.50).map((a) => `
      <div class="feed-item">
        <div class="time">${esc(fmtTime(a.fromTs))} → ${esc(fmtTime(a.toTs))}</div>
        <strong>SIMULATED model watchlist · heuristic only</strong>
        <span class="delta ${a.delta >= 0 ? 'up' : 'down'}">${a.delta >= 0 ? '+' : ''}$${a.delta.toFixed(2)}</span>
        <div class="small muted">Rule: absolute move ≥ $0.50. This is not a validated high-ROI model.</div>
        ${sourceLink(a.source, 'Candlestick API')} · ${contextLink(a.context)}
      </div>`).join('') || '<div class="feed-item">No heuristic watchlist entries. High-ROI model unavailable and flagged.</div>';
    $('#liked-feed').innerHTML = liked;
    $('#alert-count').textContent = String(alerts.length);
    $('#watchlist-count').textContent = String(alerts.filter((a) => Math.abs(a.delta) >= 0.50).length);
  }

  function renderAlertTables() {
    const alerts = chartAlerts(data.chart.points, data.chart.source);
    const rows = alerts.map((a) => `
      <tr>
        <td>${esc(fmtTime(a.fromTs))} → ${esc(fmtTime(a.toTs))}</td>
        <td class="mono">${esc(data.chart.marketTicker)}</td>
        <td>$${a.from.toFixed(2)} → $${a.to.toFixed(2)}</td>
        <td class="${a.delta >= 0 ? '' : 'blank'}">${a.delta >= 0 ? '+' : ''}$${a.delta.toFixed(2)}</td>
        <td>${contextLink(a.context)}</td>
        <td>${sourceLink(a.source, 'Candlestick API')}</td>
      </tr>`);
    tableRows('#alert-rows', rows.length ? rows : ['<tr><td colspan="6"><span class="blank">No verified threshold crossings in this snapshot.</span> ' + sourceLink(data.chart.source, 'Candlestick API') + '</td></tr>']);
  }

  function renderOrderbook() {
    const rows = data.orderbook.rows.map((r) => `
      <tr>
        <td>${esc(r.side)}</td>
        <td>$${esc(r.priceDollars)}</td>
        <td>${esc(r.contractsFp)}</td>
        <td><span class="blank">—</span><br><span class="small muted">dollar liquidity not in response</span></td>
        <td>${sourceLink(r.source, 'Orderbook API')}</td>
      </tr>`);
    tableRows('#orderbook-rows', rows);
    $('#empty-book-note').innerHTML = `${esc(data.orderbook.emptyExample.note)} ${sourceLink(data.orderbook.emptyExample.source, 'Empty-book API')}`;
  }

  function renderResolutions() {
    const rows = data.resolutions.map((r) => `
      <tr>
        <td class="mono">${esc(r.ticker)}</td>
        <td>${esc(r.topic)}</td>
        <td><span class="tag ${esc(r.status)}">${esc(r.status)}</span></td>
        <td>${r.result ? `<span class="tag ${esc(r.result)}">${esc(r.result.toUpperCase())}</span>` : '<span class="blank">—</span>'}</td>
        <td>${fmtDateTime(r.settledAt)}</td>
        <td>${sourceLink(r.source, 'Kalshi market API')}</td>
      </tr>`);
    tableRows('#resolution-rows', rows);
  }

  function buildSimulatedTrades(points) {
    const trades = [];
    const source = data.chart.source;
    for (let i = 1; i < points.length; i += 1) {
      const previous = points[i - 1];
      const current = points[i];
      const next = points[i + 1];
      const delta = num(current.price) - num(previous.price);
      if (Math.abs(delta) < 0.10) continue;
      if (delta > 0) {
        trades.push({
          strategy: 'Momentum', type: 'Trend follow', side: 'YES', contracts: 1,
          entryTs: previous.ts, exitTs: current.ts, entry: num(previous.price), exit: num(current.price),
          pnl: num(current.price) - num(previous.price), status: 'settled (sim)', source
        });
      } else {
        trades.push({
          strategy: 'Mean reversion', type: 'Buy after drop', side: 'YES', contracts: 1,
          entryTs: current.ts, exitTs: next ? next.ts : '', entry: num(current.price), exit: next ? num(next.price) : null,
          pnl: next ? num(next.price) - num(current.price) : null, status: next ? 'settled (sim)' : 'open (sim)', source
        });
      }
      if (Math.abs(delta) >= 0.50) {
        trades.push({
          strategy: 'Swing follow', type: 'Large-move continuation', side: delta > 0 ? 'YES' : 'NO', contracts: 1,
          entryTs: current.ts, exitTs: next ? next.ts : '', entry: num(current.price), exit: next ? num(next.price) : null,
          pnl: next ? (delta > 0 ? num(next.price) - num(current.price) : num(current.price) - num(next.price)) : null,
          status: next ? 'settled (sim)' : 'open (sim)', source
        });
      }
    }
    return trades;
  }

  function renderSimulation() {
    const trades = buildSimulatedTrades(data.chart.points);
    const rows = trades.map((t) => `
      <tr>
        <td><span class="tag sim">SIMULATED</span></td>
        <td>${esc(t.strategy)}<br><span class="small muted">${esc(t.type)}</span></td>
        <td>${esc(t.side)}</td>
        <td>${esc(fmtTime(t.entryTs))}</td>
        <td>$${t.entry.toFixed(2)}</td>
        <td>${t.exit == null ? '<span class="blank">—</span>' : '$' + t.exit.toFixed(2)}</td>
        <td>${t.pnl == null ? '<span class="blank">—</span>' : (t.pnl >= 0 ? '+' : '') + '$' + t.pnl.toFixed(2)}</td>
        <td>${esc(t.status)}</td>
        <td>${sourceLink(t.source, 'Candlestick API')}</td>
      </tr>`);
    tableRows('#trade-rows', rows.length ? rows : ['<tr><td colspan="9"><span class="blank">No simulated trades generated.</span> ' + sourceLink(data.chart.source, 'Candlestick API') + '</td></tr>']);
    const settled = trades.filter((t) => t.pnl != null);
    const pnl = settled.reduce((sum, t) => sum + t.pnl, 0);
    $('#sim-pnl').textContent = `${pnl >= 0 ? '+' : ''}$${pnl.toFixed(2)}`;
    $('#sim-trade-count').textContent = String(trades.length);
    const strategies = ['Momentum', 'Mean reversion', 'Swing follow', 'Liquidity fade'];
    const summaryRows = strategies.map((name) => {
      const subset = trades.filter((t) => t.strategy === name);
      const value = subset.filter((t) => t.pnl != null).reduce((sum, t) => sum + t.pnl, 0);
      return `<tr><td>${esc(name)}</td><td>${subset.length}</td><td>${value >= 0 ? '+' : ''}$${value.toFixed(2)}</td><td>${subset.length ? 'Backtested on verified demo candlesticks' : 'No verified order-book history for this strategy'}</td><td>${sourceLink(data.chart.source, 'Candlestick API')}</td></tr>`;
    });
    tableRows('#strategy-rows', summaryRows);
  }

  function drawChart(points) {
    const canvas = $('#price-chart');
    const shell = $('#chart-shell');
    if (!canvas || !shell) return;
    const ctx = canvas.getContext('2d');
    const dpr = window.devicePixelRatio || 1;
    const width = canvas.clientWidth || 600;
    const height = canvas.clientHeight || 260;
    canvas.width = Math.round(width * dpr);
    canvas.height = Math.round(height * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, width, height);
    if (!points.length) {
      shell.classList.add('empty');
      return;
    }
    shell.classList.remove('empty');
    const pad = { left: 48, right: 16, top: 18, bottom: 34 };
    const plotW = width - pad.left - pad.right;
    const plotH = height - pad.top - pad.bottom;
    ctx.strokeStyle = '#dce6e9';
    ctx.fillStyle = '#5f6f79';
    ctx.lineWidth = 1;
    ctx.font = '11px system-ui, sans-serif';
    for (let i = 0; i <= 4; i += 1) {
      const y = pad.top + (plotH * i) / 4;
      const price = 1 - i / 4;
      ctx.beginPath(); ctx.moveTo(pad.left, y); ctx.lineTo(width - pad.right, y); ctx.stroke();
      ctx.fillText('$' + price.toFixed(2), 6, y + 4);
    }
    const minTs = Math.min(...points.map((p) => num(p.ts)));
    const maxTs = Math.max(...points.map((p) => num(p.ts)));
    const span = maxTs - minTs || 1;
    const xy = points.map((p) => ({
      x: pad.left + ((num(p.ts) - minTs) / span) * plotW,
      y: pad.top + (1 - num(p.price)) * plotH
    }));
    ctx.strokeStyle = '#087f6e';
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    xy.forEach((p, i) => { if (i === 0) ctx.moveTo(p.x, p.y); else ctx.lineTo(p.x, p.y); });
    ctx.stroke();
    ctx.fillStyle = '#087f6e';
    xy.forEach((p) => { ctx.beginPath(); ctx.arc(p.x, p.y, 3.5, 0, Math.PI * 2); ctx.fill(); });
    ctx.fillStyle = '#5f6f79';
    ctx.fillText(new Date(minTs * 1000).toISOString().slice(0, 10), pad.left, height - 10);
    const lastLabel = new Date(maxTs * 1000).toISOString().slice(0, 10);
    ctx.fillText(lastLabel, width - pad.right - ctx.measureText(lastLabel).width, height - 10);
    ctx.fillText('time →', width / 2 - 18, height - 10);
    ctx.save(); ctx.translate(13, height / 2 + 30); ctx.rotate(-Math.PI / 2); ctx.fillText('YES contract price', 0, 0); ctx.restore();
  }

  function renderChartTable(points, source) {
    const rows = points.map((p) => `
      <tr>
        <td>${esc(fmtTime(p.ts))}</td>
        <td>$${num(p.price).toFixed(2)}</td>
        <td>${sourceLink(source || p.source || data.chart.source, 'Candlestick API')}</td>
      </tr>`);
    tableRows('#chart-rows', rows.length ? rows : ['<tr><td colspan="3"><span class="blank">No verified close prices for this interval.</span> ' + sourceLink(source || data.chart.source, 'Candlestick API') + '</td></tr>']);
  }

  function setRange(range, points, source, message) {
    activeRange = range;
    document.querySelectorAll('[data-range]').forEach((button) => {
      button.classList.toggle('active', button.getAttribute('data-range') === range);
    });
    const empty = $('#chart-empty');
    if (empty) empty.innerHTML = message || 'No verified price history for this interval.';
    drawChart(points || []);
    renderChartTable(points || [], source || data.chart.intervalSources[range] || data.chart.source);
    $('#chart-source').innerHTML = sourceLink(source || data.chart.intervalSources[range] || data.chart.source, 'Official chart source');
  }

  async function fetchCandles(range, period, windowSeconds) {
    const end = Math.floor(Date.now() / 1000);
    const start = end - windowSeconds;
    const path = `/trade-api/v2/series/KXSOLD26/markets/KXSOLD26-27JAN0100-T99.99/candlesticks?start_ts=${start}&end_ts=${end}&period_interval=${period}`;
    const official = officialBase + path;
    try {
      const response = await fetch(apiUrl(path), { cache: 'no-store' });
      if (!response.ok) throw new Error('HTTP ' + response.status);
      const json = await response.json();
      const points = (json.candlesticks || [])
        .filter((c) => c.price && c.price.close_dollars != null)
        .map((c) => ({ ts: Number(c.end_period_ts), price: Number(c.price.close_dollars), source: official }));
      setRange(range, points, official,
        points.length ? '' : 'No verified close prices for this interval. The official response had no close_dollars values; no values were inferred.');
      setStatus(points.length ? `Live ${range} candlesticks fetched: ${points.length} verified points.` : `Live ${range} fetch returned no close prices.`, !!points.length, official);
    } catch (error) {
      setRange(range, [], official, `Direct browser fetch unavailable (${esc(error.message)}). Use a read-only relay; no values were inferred.`);
      setStatus(`Direct ${range} fetch unavailable: ${error.message}`, false, official);
    }
  }

  function bindControls() {
    document.querySelectorAll('[data-range]').forEach((button) => {
      button.addEventListener('click', () => {
        const range = button.getAttribute('data-range');
        if (range === 'days') {
          setRange('days', data.chart.points, data.chart.source, '');
          setStatus('Verified daily candlestick snapshot loaded.', false, data.chart.source);
        } else if (range === 'seconds') {
          setRange('seconds', [], data.chart.intervalSources.seconds,
            'No verified second-level candlestick endpoint is documented; use an authenticated WebSocket ticker stream. No values were inferred.');
          setStatus('Second-level view unavailable from verified REST candlesticks.', false, data.chart.intervalSources.seconds);
        } else if (range === 'minutes') {
          fetchCandles('minutes', 1, 86400);
        } else if (range === 'hours') {
          fetchCandles('hours', 60, 604800);
        }
      });
    });
    $('#refresh-markets').addEventListener('click', async () => {
      const path = '/trade-api/v2/markets?limit=200&status=open';
      const official = officialBase + path;
      try {
        const response = await fetch(apiUrl(path), { cache: 'no-store' });
        if (!response.ok) throw new Error('HTTP ' + response.status);
        const json = await response.json();
        const count = Array.isArray(json.markets) ? json.markets.length : 0;
        setStatus(`Public market refresh succeeded: ${count} open markets returned. Verified snapshot tables remain unchanged.`, true, official);
      } catch (error) {
        setStatus(`Public market refresh unavailable: ${error.message}`, false, official);
      }
    });
  }

  async function init() {
    try {
      const response = await fetch(dataUrl, { cache: 'no-store' });
      if (!response.ok) throw new Error('HTTP ' + response.status);
      data = await response.json();
      renderMeta();
      renderMarkets();
      renderSeries();
      renderFeeds();
      renderAlertTables();
      renderOrderbook();
      renderResolutions();
      renderSimulation();
      setRange('days', data.chart.points, data.chart.source, '');
      bindControls();
    } catch (error) {
      setStatus('Could not load verified snapshot: ' + error.message, false, 'https://docs.kalshi.com/getting_started/quick_start_market_data');
      const shell = $('#chart-shell');
      if (shell) shell.classList.add('empty');
    }
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();

/* session 65cd7724 — self-contained canvas price chart.
 * Reads the JSON embedded in #chartData by site.mjs (committed snapshot data;
 * no external requests, no dependencies). Draws official bar-end last/bid/ask
 * lines, paper-entry markers and candidate-headline flags. */
(function () {
  'use strict';
  if (document.body.dataset.page !== 'charts') return;
  var el = document.getElementById('chartData');
  if (!el) return;
  var payload;
  try { payload = JSON.parse(el.textContent || '{}'); } catch (e) { payload = { tickers: [], candles: {}, events: [] }; }
  var tickers = payload.tickers || [];
  var candles = payload.candles || {};
  var events = payload.events || [];
  var select = document.getElementById('tickerSelect');
  var canvas = document.getElementById('priceChart');
  var notice = document.getElementById('chartNotice');
  var sourceEl = document.getElementById('chartSource');
  var range = 24;
  var current = tickers[0] || null;

  if (!tickers.length) {
    if (notice) notice.textContent = 'No candle series captured yet. The loop only fetches candles for tickers it has entered, so this page fills in once the first paper position opens.';
    if (select) select.disabled = true;
    if (canvas) {
      var c0 = canvas.getContext('2d');
      c0.fillStyle = '#121821'; c0.fillRect(0, 0, canvas.width, canvas.height);
      c0.fillStyle = '#8ea3bb'; c0.font = '15px system-ui'; c0.fillText('Awaiting first paper entry', 30, 40);
    }
    return;
  }

  tickers.forEach(function (t) {
    var o = document.createElement('option');
    o.value = t; o.textContent = t;
    select.appendChild(o);
  });
  select.addEventListener('change', function () { current = select.value; draw(); });
  Array.prototype.forEach.call(document.querySelectorAll('#rangeBtns button'), function (btn) {
    btn.addEventListener('click', function () {
      Array.prototype.forEach.call(document.querySelectorAll('#rangeBtns button'), function (b) { b.classList.remove('active'); });
      btn.classList.add('active');
      range = Number(btn.dataset.range) || 24;
      draw();
    });
  });

  function draw() {
    if (!current) return;
    var series = (candles[current] && candles[current].points) || [];
    var ctx = canvas.getContext('2d');
    var W = canvas.width, H = canvas.height;
    ctx.clearRect(0, 0, W, H);
    ctx.fillStyle = '#121821'; ctx.fillRect(0, 0, W, H);
    if (!series.length) {
      ctx.fillStyle = '#8ea3bb'; ctx.font = '14px system-ui'; ctx.fillText('No candle points captured for ' + current, 24, 40);
      return;
    }
    var lastT = series[series.length - 1].t;
    var minT = lastT - range * 3600;
    var pts = series.filter(function (p) { return p.t >= minT; });
    if (pts.length < 2) pts = series.slice(-2);
    var padL = 46, padR = 16, padT = 18, padB = 28;
    var plotW = W - padL - padR, plotH = H - padT - padB;
    function xOf(t) { return padL + ((t - minT) / Math.max(1, lastT - minT)) * plotW; }
    function yOf(p) { return padT + (1 - p) * plotH; }
    // grid + y axis 0..1
    ctx.strokeStyle = '#263243'; ctx.lineWidth = 1;
    ctx.font = '11px ui-monospace, monospace'; ctx.fillStyle = '#8ea3bb';
    [0, 0.25, 0.5, 0.75, 1].forEach(function (v) {
      var y = yOf(v);
      ctx.beginPath(); ctx.moveTo(padL, y); ctx.lineTo(W - padR, y); ctx.stroke();
      ctx.fillText(v.toFixed(2), 8, y + 4);
    });
    // lines
    function line(field, color) {
      ctx.strokeStyle = color; ctx.lineWidth = 1.5; ctx.beginPath();
      var started = false;
      pts.forEach(function (p) {
        var v = p[field];
        if (v == null || !isFinite(v)) return;
        var x = xOf(p.t), y = yOf(v);
        if (!started) { ctx.moveTo(x, y); started = true; } else ctx.lineTo(x, y);
      });
      ctx.stroke();
    }
    line('bid', '#35c28d');
    line('ask', '#ef6b73');
    line('last', '#4da3ff');
    // entry markers + headline flags for this ticker
    events.filter(function (e) { return e.ticker === current && e.openedTs; }).forEach(function (e) {
      var t = e.openedTs * 1000 > 1e12 ? e.openedTs : e.openedTs;
      var x = xOf(t);
      if (x < padL || x > W - padR) return;
      ctx.strokeStyle = '#f0b64c'; ctx.setLineDash([4, 4]); ctx.beginPath();
      ctx.moveTo(x, padT); ctx.lineTo(x, H - padB); ctx.stroke(); ctx.setLineDash([]);
      var y = yOf(e.entryPrice || 0);
      ctx.fillStyle = '#f0b64c'; ctx.beginPath(); ctx.arc(x, y, 4, 0, Math.PI * 2); ctx.fill();
      var label = 'entry $' + Number(e.entryPrice || 0).toFixed(2);
      ctx.fillStyle = '#f0b64c'; ctx.font = '11px ui-monospace, monospace';
      ctx.fillText(label, Math.min(x + 6, W - 110), Math.max(padT + 12, y - 8));
      // headline flag
      if (e.catalysts && e.catalysts.length) {
        ctx.fillStyle = '#ff8b3d';
        ctx.beginPath(); ctx.moveTo(x, H - padB - 2); ctx.lineTo(x - 5, H - padB + 8); ctx.lineTo(x + 5, H - padB + 8); ctx.closePath(); ctx.fill();
        ctx.font = '10px system-ui';
        ctx.fillText('V ' + e.catalysts.length + ' candidate headline(s)', Math.min(x + 8, W - 170), H - 8);
      }
    });
    // x labels
    ctx.fillStyle = '#8ea3bb'; ctx.font = '11px ui-monospace, monospace';
    ctx.fillText(new Date(minT * 1000).toISOString().slice(5, 16).replace('T', ' '), padL, H - 8);
    ctx.fillText(new Date(lastT * 1000).toISOString().slice(5, 16).replace('T', ' '), W - padR - 78, H - 8);
    if (sourceEl) {
      var s = candles[current];
      sourceEl.textContent = s && s.url ? ('official candles: ' + s.url.replace('https://external-api.demo.kalshi.co/trade-api/v2', 'demo API')) : '';
      sourceEl.title = s && s.url ? s.url : '';
    }
  }
  draw();
})();

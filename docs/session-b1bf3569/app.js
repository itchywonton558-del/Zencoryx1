/* Session b1bf3569 — shared helpers, charts and header status. No dependencies.
   All text from data files or the API is inserted with textContent, never as HTML. */
window.XA = (function () {
  'use strict';
  var DATA = '../../data/session-b1bf3569/';
  var API = 'https://external-api.demo.kalshi.co/trade-api/v2';
  var HYP_COLORS = { 'XA-H1': '#0d6b62', 'XA-H2': '#2a4d8f', 'XA-H3': '#a8261d', 'XA-H4': '#a2540a', 'XA-H5': '#6b3fa0', 'XA-H6': '#1c7440', total: '#17202e' };
  var CAT_LABEL = { perps: 'All perps', stocks: 'Stocks & indices', commodities: 'Commodities', futures: 'Futures-linked', crypto: 'Crypto', macro: 'FX & rates', other: 'Other' };
  var CAT_PAGE = { perps: 'perps.html', stocks: 'stocks.html', commodities: 'commodities.html', futures: 'futures.html', crypto: 'crypto.html', macro: 'macro.html' };

  function el(tag, attrs) {
    var e = document.createElement(tag), k, i, c;
    if (attrs) for (k in attrs) {
      if (attrs[k] === null || attrs[k] === undefined || attrs[k] === false) continue;
      if (k === 'class') e.className = attrs[k];
      else if (k === 'text') e.textContent = attrs[k];
      else if (k.slice(0, 2) === 'on') e.addEventListener(k.slice(2), attrs[k]);
      else e.setAttribute(k, attrs[k] === true ? '' : attrs[k]);
    }
    for (i = 2; i < arguments.length; i += 1) {
      c = arguments[i];
      if (c === null || c === undefined || c === false) continue;
      if (Array.isArray(c)) c.forEach(function (x) { if (x !== null && x !== undefined && x !== false) e.appendChild(typeof x === 'object' ? x : document.createTextNode(String(x))); });
      else e.appendChild(typeof c === 'object' ? c : document.createTextNode(String(c)));
    }
    return e;
  }
  function clear(node) { while (node && node.firstChild) node.removeChild(node.firstChild); return node; }
  function $(sel, root) { return (root || document).querySelector(sel); }

  var isNum = function (x) { return typeof x === 'number' && isFinite(x); };
  var fmt = {
    num: function (x, dp) { return isNum(x) ? x.toLocaleString('en-US', { minimumFractionDigits: dp === undefined ? 2 : dp, maximumFractionDigits: dp === undefined ? 2 : dp }) : '—'; },
    int: function (x) { return isNum(x) ? Math.round(x).toLocaleString('en-US') : '—'; },
    px: function (x) { return isNum(x) ? x.toFixed(4) : '—'; },
    usd: function (x, dp) { return isNum(x) ? (x < 0 ? '−$' : '$') + Math.abs(x).toLocaleString('en-US', { minimumFractionDigits: dp === undefined ? 2 : dp, maximumFractionDigits: dp === undefined ? 2 : dp }) : '—'; },
    susd: function (x, dp) { return isNum(x) ? (x > 0 ? '+$' : x < 0 ? '−$' : '$') + Math.abs(x).toLocaleString('en-US', { minimumFractionDigits: dp === undefined ? 2 : dp, maximumFractionDigits: dp === undefined ? 2 : dp }) : '—'; },
    compact: function (x) { if (!isNum(x)) return '—'; var a = Math.abs(x); return (x < 0 ? '−' : '') + '$' + (a >= 1e9 ? (a / 1e9).toFixed(2) + 'B' : a >= 1e6 ? (a / 1e6).toFixed(2) + 'M' : a >= 1e3 ? (a / 1e3).toFixed(1) + 'k' : a.toFixed(0)); },
    pct: function (x, dp) { return isNum(x) ? (x > 0 ? '+' : x < 0 ? '−' : '') + Math.abs(x * 100).toFixed(dp === undefined ? 2 : dp) + '%' : '—'; },
    upct: function (x, dp) { return isNum(x) ? (x * 100).toFixed(dp === undefined ? 1 : dp) + '%' : '—'; },
    bps: function (x) { return isNum(x) ? x.toFixed(1) + ' bp' : '—'; },
    time: function (t) { if (t === null || t === undefined) return '—'; var d = typeof t === 'number' ? new Date(t * 1000) : new Date(t); if (isNaN(d)) return '—'; return d.toISOString().slice(0, 16).replace('T', ' ') + 'Z'; },
    day: function (t) { var d = typeof t === 'number' ? new Date(t * 1000) : new Date(t); return isNaN(d) ? '—' : d.toISOString().slice(5, 10); },
    ago: function (sec) { if (!isNum(sec)) return '—'; if (sec < 90) return Math.max(0, Math.round(sec)) + ' s ago'; if (sec < 5400) return Math.round(sec / 60) + ' min ago'; if (sec < 172800) return (sec / 3600).toFixed(1) + ' h ago'; return (sec / 86400).toFixed(1) + ' d ago'; }
  };
  function signClass(x) { return !isNum(x) || x === 0 ? 'mut' : x > 0 ? 'pos' : 'neg'; }
  function cssVar(name) { try { return getComputedStyle(document.documentElement).getPropertyValue(name).trim() || '#888'; } catch (e) { return '#888'; } }

  function load(path) {
    return fetch(DATA + path + (path.indexOf('?') < 0 ? '?v=' + Math.floor(Date.now() / 60000) : ''), { cache: 'no-store' }).then(function (r) {
      if (!r.ok) throw new Error(path + ' → HTTP ' + r.status);
      return r.json();
    });
  }
  function tryLoad(path) { return load(path).catch(function () { return null; }); }
  /** Public, unauthenticated GET straight from the browser to the Kalshi DEMO API (CORS-allowed for this origin). */
  function api(path) {
    var ctl = typeof AbortController !== 'undefined' ? new AbortController() : null;
    var timer = ctl ? setTimeout(function () { ctl.abort(); }, 9000) : null;
    return fetch(API + path, { headers: { accept: 'application/json' }, signal: ctl ? ctl.signal : undefined })
      .then(function (r) { if (timer) clearTimeout(timer); return r.ok ? r.json() : null; })
      .catch(function () { if (timer) clearTimeout(timer); return null; });
  }

  // ---- tables ---------------------------------------------------------------
  /** columns: [{ key, label, num, render(row) → node|string, sort(row) → value, cls }] */
  function table(columns, rows, opts) {
    opts = opts || {};
    var state = { key: opts.sortKey || null, dir: opts.sortDir || -1 };
    var wrap = el('div', { class: 'tablewrap' }), tbl = el('table'), thead = el('thead'), tbody = el('tbody');
    var hr = el('tr');
    columns.forEach(function (c) {
      var th = el('th', { class: (c.num ? 'num ' : '') + (c.sort ? 'sortable' : ''), scope: 'col', title: c.title || null, text: c.label });
      if (c.sort) th.addEventListener('click', function () { state.dir = state.key === c.key ? -state.dir : (c.num ? -1 : 1); state.key = c.key; draw(); });
      hr.appendChild(th);
    });
    thead.appendChild(hr); tbl.appendChild(thead); tbl.appendChild(tbody); wrap.appendChild(tbl);
    if (opts.maxHeight) { wrap.style.maxHeight = opts.maxHeight; wrap.style.overflowY = 'auto'; }
    function draw() {
      clear(tbody);
      var list = rows.slice();
      var col = columns.filter(function (c) { return c.key === state.key; })[0];
      if (col && col.sort) list.sort(function (a, b) {
        var x = col.sort(a), y = col.sort(b);
        if (x === null || x === undefined) return 1; if (y === null || y === undefined) return -1;
        return (x < y ? -1 : x > y ? 1 : 0) * state.dir;
      });
      if (opts.limit) list = list.slice(0, opts.limit);
      if (!list.length) { tbody.appendChild(el('tr', null, el('td', { colspan: columns.length, class: 'empty', text: opts.empty || 'Nothing to show yet.' }))); return; }
      list.forEach(function (r) {
        var tr = el('tr');
        columns.forEach(function (c) {
          var v = c.render ? c.render(r) : r[c.key];
          var td = el('td', { class: (c.num ? 'num ' : '') + (c.cls || '') });
          if (v !== null && v !== undefined && typeof v === 'object') td.appendChild(v); else td.textContent = v === null || v === undefined ? '—' : String(v);
          tr.appendChild(td);
        });
        tbody.appendChild(tr);
      });
    }
    draw();
    return wrap;
  }

  // ---- charts ---------------------------------------------------------------
  function sparkline(values, color) {
    var NS = 'http://www.w3.org/2000/svg', svg = document.createElementNS(NS, 'svg');
    svg.setAttribute('class', 'spark'); svg.setAttribute('viewBox', '0 0 84 22'); svg.setAttribute('aria-hidden', 'true');
    var pts = (values || []).map(function (v, i) { return [i, v]; }).filter(function (p) { return isNum(p[1]); });
    if (pts.length < 2) return svg;
    var lo = Math.min.apply(null, pts.map(function (p) { return p[1]; })), hi = Math.max.apply(null, pts.map(function (p) { return p[1]; })), n = values.length - 1 || 1;
    var d = pts.map(function (p, i) { return (i ? 'L' : 'M') + (2 + p[0] / n * 80).toFixed(1) + ' ' + (hi === lo ? 11 : 20 - (p[1] - lo) / (hi - lo) * 18).toFixed(1); }).join(' ');
    var path = document.createElementNS(NS, 'path');
    path.setAttribute('d', d); path.setAttribute('fill', 'none'); path.setAttribute('stroke-width', '1.5');
    path.setAttribute('stroke', color || (pts[pts.length - 1][1] >= pts[0][1] ? cssVar('--good') : cssVar('--bad')));
    svg.appendChild(path);
    return svg;
  }

  function canvasIn(container, height) {
    clear(container); container.classList.add('chart');
    var cv = el('canvas', { role: 'img' }), tip = el('div', { class: 'tip' });
    container.appendChild(cv); container.appendChild(tip);
    var w = Math.max(280, container.clientWidth || 800), dpr = window.devicePixelRatio || 1, ctx = null;
    cv.width = Math.round(w * dpr); cv.height = Math.round(height * dpr); cv.style.height = height + 'px';
    try { ctx = cv.getContext && cv.getContext('2d'); } catch (e) { ctx = null; }
    if (ctx) ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    return { cv: cv, ctx: ctx, tip: tip, w: w, h: height };
  }
  function niceTicks(lo, hi, n) {
    if (!(hi > lo)) { hi = lo + 1; lo = lo - 1; }
    var raw = (hi - lo) / n, mag = Math.pow(10, Math.floor(Math.log(raw) / Math.LN10)), norm = raw / mag;
    var stepSize = (norm < 1.5 ? 1 : norm < 3 ? 2 : norm < 7 ? 5 : 10) * mag, out = [], v;
    for (v = Math.ceil(lo / stepSize) * stepSize; v <= hi + 1e-12; v += stepSize) out.push(+v.toPrecision(12));
    return out;
  }
  function showTip(c, x, y, text) {
    c.tip.textContent = text; c.tip.style.opacity = '1';
    var left = Math.min(c.w - 180, Math.max(4, x + 12));
    c.tip.style.left = left + 'px'; c.tip.style.top = Math.max(4, y - 10) + 'px';
  }

  /** series: [{ name, color, points: [[tsSeconds, value], ...] }] */
  function lineChart(container, o) {
    var draw = function () {
      var c = canvasIn(container, o.height || 260), ctx = c.ctx;
      var series = (o.series || []).filter(function (s) { return s.points && s.points.length; });
      c.cv.setAttribute('aria-label', o.label || 'Line chart');
      if (!ctx) return;
      if (!series.length) { ctx.fillStyle = cssVar('--muted'); ctx.font = '13px sans-serif'; ctx.fillText(o.empty || 'No data yet.', 14, 28); return; }
      var all = [].concat.apply([], series.map(function (s) { return s.points; }));
      var x0 = Math.min.apply(null, all.map(function (p) { return p[0]; })), x1 = Math.max.apply(null, all.map(function (p) { return p[0]; }));
      var y0 = Math.min.apply(null, all.map(function (p) { return p[1]; })), y1 = Math.max.apply(null, all.map(function (p) { return p[1]; }));
      if (o.zero !== false) { y0 = Math.min(y0, 0); y1 = Math.max(y1, 0); }
      if (x1 === x0) x1 = x0 + 1; if (y1 === y0) { y1 += 1; y0 -= 1; }
      var padY = (y1 - y0) * 0.08; y0 -= padY; y1 += padY;
      var L = 58, R = 12, T = 10, B = 24, W = c.w - L - R, Hh = c.h - T - B;
      var X = function (x) { return L + (x - x0) / (x1 - x0) * W; }, Y = function (y) { return T + (1 - (y - y0) / (y1 - y0)) * Hh; };
      var yf = o.yFmt || function (v) { return fmt.num(v, Math.abs(y1 - y0) < 5 ? 2 : 0); };
      ctx.font = '11px ui-monospace, Menlo, monospace'; ctx.textBaseline = 'middle';
      niceTicks(y0, y1, 5).forEach(function (v) {
        ctx.strokeStyle = cssVar('--line-soft'); ctx.lineWidth = 1; ctx.beginPath(); ctx.moveTo(L, Y(v)); ctx.lineTo(L + W, Y(v)); ctx.stroke();
        ctx.fillStyle = cssVar('--muted'); ctx.textAlign = 'right'; ctx.fillText(yf(v), L - 6, Y(v));
      });
      if (y0 < 0 && y1 > 0) { ctx.strokeStyle = cssVar('--muted'); ctx.setLineDash([3, 3]); ctx.beginPath(); ctx.moveTo(L, Y(0)); ctx.lineTo(L + W, Y(0)); ctx.stroke(); ctx.setLineDash([]); }
      ctx.textAlign = 'center'; ctx.fillStyle = cssVar('--muted');
      [0, 0.5, 1].forEach(function (f) { var xv = x0 + f * (x1 - x0); ctx.textAlign = f === 0 ? 'left' : f === 1 ? 'right' : 'center'; ctx.fillText((o.xFmt || fmt.time)(xv).slice(0, o.xLen || 16), X(xv), c.h - 10); });
      series.forEach(function (s) {
        ctx.strokeStyle = s.color || cssVar('--accent'); ctx.lineWidth = s.width || 1.6; ctx.beginPath();
        s.points.forEach(function (p, i) { if (i) ctx.lineTo(X(p[0]), Y(p[1])); else ctx.moveTo(X(p[0]), Y(p[1])); });
        ctx.stroke();
        if (s.points.length === 1) { ctx.fillStyle = s.color; ctx.beginPath(); ctx.arc(X(s.points[0][0]), Y(s.points[0][1]), 3, 0, 6.3); ctx.fill(); }
      });
      c.cv.onmousemove = function (ev) {
        var rect = c.cv.getBoundingClientRect(), mx = ev.clientX - rect.left, xv = x0 + (mx - L) / W * (x1 - x0), lines = [];
        var ref = null;
        series.forEach(function (s) {
          var best = s.points[0], i;
          for (i = 1; i < s.points.length; i += 1) if (Math.abs(s.points[i][0] - xv) < Math.abs(best[0] - xv)) best = s.points[i];
          if (!ref) ref = best[0];
          lines.push((s.name + '              ').slice(0, 9) + yf(best[1]));
        });
        showTip(c, mx, ev.clientY - rect.top, (o.xFmt || fmt.time)(ref) + '\n' + lines.join('\n'));
      };
      c.cv.onmouseleave = function () { c.tip.style.opacity = '0'; };
    };
    draw();
    var t = null; window.addEventListener('resize', function () { clearTimeout(t); t = setTimeout(draw, 150); });
  }

  /** candles: [{ t, o, h, l, c }]; markers: [{ t, color, letter, text }]; lines: [{ value, color, label }] */
  function candleChart(container, o) {
    var draw = function () {
      var c = canvasIn(container, o.height || 380), ctx = c.ctx;
      var cs = (o.candles || []).filter(function (k) { return isNum(k.c); });
      c.cv.setAttribute('aria-label', o.label || 'Price chart');
      if (!ctx) return;
      if (!cs.length) { ctx.fillStyle = cssVar('--muted'); ctx.font = '13px sans-serif'; ctx.fillText(o.empty || 'No price data for this range.', 14, 28); return; }
      var lo = Infinity, hi = -Infinity;
      cs.forEach(function (k) { lo = Math.min(lo, isNum(k.l) ? k.l : k.c); hi = Math.max(hi, isNum(k.h) ? k.h : k.c); });
      // demo books print stray quotes; clamp the axis to the bulk of closes so one bad wick cannot flatten the chart
      var closes = cs.map(function (k) { return k.c; }).sort(function (a, b) { return a - b; });
      var q = function (f) { return closes[Math.min(closes.length - 1, Math.floor(f * closes.length))]; };
      var span = Math.max(1e-9, q(0.99) - q(0.01));
      lo = Math.max(lo, q(0.01) - span * 0.6); hi = Math.min(hi, q(0.99) + span * 0.6);
      var pad = (hi - lo) * 0.06 || 0.01; lo -= pad; hi += pad;
      var L = 8, R = 62, T = 10, B = 24, W = c.w - L - R, Hh = c.h - T - B, n = cs.length, bw = W / n;
      var X = function (i) { return L + (i + 0.5) * bw; }, Y = function (v) { return T + (1 - (Math.max(lo, Math.min(hi, v)) - lo) / (hi - lo)) * Hh; };
      ctx.font = '11px ui-monospace, Menlo, monospace'; ctx.textBaseline = 'middle';
      niceTicks(lo, hi, 6).forEach(function (v) {
        ctx.strokeStyle = cssVar('--line-soft'); ctx.beginPath(); ctx.moveTo(L, Y(v)); ctx.lineTo(L + W, Y(v)); ctx.stroke();
        ctx.fillStyle = cssVar('--muted'); ctx.textAlign = 'left'; ctx.fillText((o.priceFmt || fmt.px)(v), L + W + 6, Y(v));
      });
      var up = cssVar('--good'), dn = cssVar('--bad');
      cs.forEach(function (k, i) {
        var open = isNum(k.o) ? k.o : k.c, col = k.c >= open ? up : dn, x = X(i);
        ctx.strokeStyle = col; ctx.fillStyle = col; ctx.lineWidth = 1;
        if (isNum(k.h) && isNum(k.l)) { ctx.beginPath(); ctx.moveTo(x, Y(k.h)); ctx.lineTo(x, Y(k.l)); ctx.stroke(); }
        var y1 = Y(open), y2 = Y(k.c), bh = Math.max(1, Math.abs(y2 - y1));
        ctx.fillRect(x - Math.max(0.5, bw * 0.32), Math.min(y1, y2), Math.max(1, bw * 0.64), bh);
      });
      ctx.fillStyle = cssVar('--muted');
      [0, Math.floor(n / 2), n - 1].forEach(function (i, j) { ctx.textAlign = j === 0 ? 'left' : j === 2 ? 'right' : 'center'; ctx.fillText(fmt.time(cs[i].t), X(i), c.h - 10); });
      (o.lines || []).forEach(function (ln) {
        if (!isNum(ln.value) || ln.value < lo || ln.value > hi) return;
        ctx.strokeStyle = ln.color || cssVar('--info'); ctx.setLineDash([5, 4]); ctx.beginPath(); ctx.moveTo(L, Y(ln.value)); ctx.lineTo(L + W, Y(ln.value)); ctx.stroke(); ctx.setLineDash([]);
        ctx.fillStyle = ln.color || cssVar('--info'); ctx.textAlign = 'left'; ctx.fillText(ln.label || '', L + 4, Y(ln.value) - 8);
      });
      // markers snapped to the candle that contains them
      var t0 = cs[0].t, t1 = cs[n - 1].t, stepSec = n > 1 ? (cs[1].t - cs[0].t) : 3600, byIdx = {};
      (o.markers || []).forEach(function (m) {
        if (!isNum(m.t) || m.t < t0 - stepSec || m.t > t1 + stepSec) return;
        var best = 0, i; for (i = 1; i < n; i += 1) if (Math.abs(cs[i].t - m.t) < Math.abs(cs[best].t - m.t)) best = i;
        (byIdx[best] = byIdx[best] || []).push(m);
      });
      Object.keys(byIdx).forEach(function (i) {
        var list = byIdx[i], x = X(+i);
        ctx.strokeStyle = list[0].color || cssVar('--info'); ctx.globalAlpha = 0.45; ctx.setLineDash([2, 3]); ctx.beginPath(); ctx.moveTo(x, T); ctx.lineTo(x, T + Hh); ctx.stroke(); ctx.setLineDash([]); ctx.globalAlpha = 1;
        list.slice(0, 3).forEach(function (m, j) {
          ctx.fillStyle = m.color || cssVar('--info'); ctx.beginPath(); ctx.arc(x, T + 8 + j * 15, 6.5, 0, 6.3); ctx.fill();
          ctx.fillStyle = '#fff'; ctx.textAlign = 'center'; ctx.font = 'bold 9px ui-monospace, Menlo, monospace'; ctx.fillText(m.letter || '•', x, T + 8.5 + j * 15); ctx.font = '11px ui-monospace, Menlo, monospace';
        });
      });
      c.cv.onmousemove = function (ev) {
        var rect = c.cv.getBoundingClientRect(), mx = ev.clientX - rect.left, i = Math.max(0, Math.min(n - 1, Math.floor((mx - L) / bw))), k = cs[i];
        var txt = fmt.time(k.t) + '\nO ' + fmt.px(k.o) + '  H ' + fmt.px(k.h) + '\nL ' + fmt.px(k.l) + '  C ' + fmt.px(k.c) + (isNum(k.v) ? '\nvol ' + fmt.compact(k.v) : '');
        (byIdx[i] || []).forEach(function (m) { txt += '\n' + (m.letter || '•') + ' ' + m.text; });
        showTip(c, mx, ev.clientY - rect.top, txt);
      };
      c.cv.onmouseleave = function () { c.tip.style.opacity = '0'; };
    };
    draw();
    var t = null; window.addEventListener('resize', function () { clearTimeout(t); t = setTimeout(draw, 150); });
  }

  function legend(items) { return el('div', { class: 'legend' }, items.map(function (it) { var i = el('i'); i.style.background = it.color; return el('span', null, i, it.name); })); }

  // ---- header status --------------------------------------------------------
  function header() {
    var box = $('#xa-status'); if (!box) return Promise.resolve(null);
    return tryLoad('live/status.json').then(function (s) {
      clear(box);
      if (!s) { box.appendChild(el('span', { class: 'pill warn', text: 'bot data not published yet' })); return null; }
      var age = (Date.now() - Date.parse(s.generated_at)) / 1000;
      var staleAfter = (s.schedule && s.schedule.stale_after_seconds) || 7200;
      var live = s.enabled !== false && age < staleAfter;
      box.appendChild(el('span', { class: 'pill ' + (s.enabled === false ? 'bad' : live ? 'ok' : 'warn'), title: 'Last bot cycle ' + fmt.time(s.generated_at), text: s.enabled === false ? 'bot switched off' : live ? 'bot live' : 'bot stale' }));
      box.appendChild(el('span', { text: 'cycle ' + (s.cycle || '—') + ' · ' + fmt.ago(age) }));
      box.appendChild(el('span', { class: 'pill plain ' + (s.executor && s.executor.mode === 'trade' ? 'ok' : s.executor && s.executor.mode === 'read' ? 'info' : 'warn'), title: 'Authenticated DEMO executor', text: 'demo orders: ' + (s.executor ? (s.executor.mode === 'trade' ? 'on' : s.executor.mode === 'read' ? 'read-only' : 'blocked') : '—') }));
      return s;
    });
  }

  function chip(text, cls) { return el('span', { class: 'chip ' + (cls || String(text).split(' ')[0]), text: String(text).replace(/_/g, ' ') }); }
  function marketLink(t) { return el('a', { href: 'market.html?t=' + encodeURIComponent(t), text: t }); }
  function sideText(s) { return s === 1 || s === 'long' ? 'long' : s === -1 || s === 'short' ? 'short' : '—'; }
  function ext(url, text) { return el('a', { href: url, target: '_blank', rel: 'noopener noreferrer', text: text || url }); }
  function evidenceList(urls) { return el('ul', { class: 'clean small' }, (urls || []).map(function (u) { return el('li', null, ext(u, u.replace('https://', ''))); })); }

  return { DATA: DATA, API: API, HYP_COLORS: HYP_COLORS, CAT_LABEL: CAT_LABEL, CAT_PAGE: CAT_PAGE, el: el, clear: clear, $: $, fmt: fmt, isNum: isNum, signClass: signClass, cssVar: cssVar,
    load: load, tryLoad: tryLoad, api: api, table: table, sparkline: sparkline, lineChart: lineChart, candleChart: candleChart, legend: legend, header: header, chip: chip, marketLink: marketLink, sideText: sideText, ext: ext, evidenceList: evidenceList };
}());

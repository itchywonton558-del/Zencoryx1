/* Session b1bf3569 — page renderers. Each page declares itself with <body data-page="...">. */
(function () {
  'use strict';
  var X = window.XA, el = X.el, $ = X.$, fmt = X.fmt, clear = X.clear, isNum = X.isNum;
  var VERDICT_TEXT = { SUPPORTED_ON_DEMO: 'supported on demo', INCONCLUSIVE: 'inconclusive', REJECTED_NET: 'rejected (net loss)', INSUFFICIENT_SAMPLE: 'insufficient sample' };
  function put(id, node) { var h = document.getElementById(id); if (!h) return null; clear(h); if (node) (Array.isArray(node) ? node : [node]).forEach(function (n) { if (n) h.appendChild(n); }); return h; }
  function kpi(k, v, s, cls) { return el('div', { class: 'card kpi' }, el('div', { class: 'k', text: k }), el('div', { class: 'v ' + (cls || ''), text: v }), s ? el('div', { class: 's', text: s }) : null); }
  function fail(id, what) { put(id, el('div', { class: 'empty', text: what + ' is not published yet. The bot writes it on its next cycle.' })); }
  function hypName(R, id) { var h = R && (R.hypotheses || []).filter(function (x) { return x.id === id; })[0]; return h ? h.name : id; }
  function money(x) { return el('span', { class: X.signClass(x), text: fmt.susd(x) }); }
  function reasonCell(e) {
    var d = el('details'), s = el('summary', { text: e.text || e.text_in || e.code });
    d.appendChild(s);
    d.appendChild(el('div', { class: 'small' }, 'code ', el('code', { text: e.code || e.code_in })));
    if (e.inputs || e.inputs_in) d.appendChild(el('pre', { text: JSON.stringify(e.inputs || e.inputs_in, null, 1) }));
    if (e.evidence && e.evidence.length) { d.appendChild(el('div', { class: 'small', text: 'Check the inputs at the official public endpoints:' })); d.appendChild(X.evidenceList(e.evidence)); }
    return d;
  }

  // ------------------------------------------------------------------ dashboard
  function dashboard() {
    Promise.all([X.tryLoad('live/status.json'), X.tryLoad('live/snapshot.json'), X.tryLoad('live/equity.json'), X.tryLoad('live/forward.json'), X.tryLoad('live/decisions.json'), X.tryLoad('research/results.json'), X.tryLoad('live/positions.json')]).then(function (a) {
      var S = a[0], SN = a[1], EQ = a[2], FW = a[3], DEC = a[4], R = a[5], POS = a[6];
      if (S) {
        var t = S.totals || {}, closed = t.closed_trades || 0, wins = 0;
        Object.keys(S.sleeves || {}).forEach(function (k) { wins += S.sleeves[k].wins || 0; });
        put('kpis', [
          kpi('Paper P&L since start', fmt.susd(t.equity), 'simulated · $' + S.paper.notional_per_leg_usd + ' per leg · fees assumed ' + (S.paper.fee_rate_assumed * 1e4).toFixed(0) + ' bp', X.signClass(t.equity)),
          kpi('Today (UTC)', fmt.susd(t.day_pnl), 'all six rule sleeves', X.signClass(t.day_pnl)),
          kpi('Open paper positions', fmt.int(t.open_positions), 'max ' + S.paper.max_open_per_sleeve + ' per sleeve'),
          kpi('Closed paper trades', fmt.int(closed), closed ? 'hit rate ' + fmt.upct(wins / closed) : 'none closed yet'),
          kpi('Markets watched', fmt.int(S.universe.eligible), fmt.int(S.universe.open_now) + ' open now · ' + Object.keys(S.universe.by_asset_class).length + ' asset classes'),
          kpi('Demo account orders', S.executor.mode === 'trade' ? 'ON' : S.executor.mode === 'read' ? 'READ-ONLY' : 'BLOCKED', S.executor.mode === 'off' ? 'no demo key in GitHub secrets — see Demo account' : 'see Demo account', S.executor.mode === 'trade' ? 'pos' : 'neg')
        ]);
      } else fail('kpis', 'Bot status');

      if (EQ && EQ.rows && EQ.rows.length) {
        var cols = EQ.columns.slice(1), series = cols.map(function (cname, i) { return { name: cname, color: X.HYP_COLORS[cname] || '#888', width: cname === 'total' ? 2.4 : 1.3, points: EQ.rows.map(function (r) { return [r[0], r[i + 1]]; }) }; });
        X.lineChart(document.getElementById('equity'), { series: series, height: 280, yFmt: function (v) { return fmt.usd(v, Math.abs(v) < 10 ? 2 : 0); }, label: 'Paper equity by rule sleeve' });
        put('equity-legend', X.legend(series.map(function (s) { return { name: s.name === 'total' ? 'total' : s.name + ' ' + hypName(R, s.name), color: s.color }; })));
      } else fail('equity', 'Equity series');

      if (SN) {
        var by = {};
        SN.markets.forEach(function (m) { m.cats.forEach(function (c) { var r = by[c] = by[c] || { n: 0, open: 0, vol: 0, up: 0, down: 0 }; r.n += 1; if (m.open) r.open += 1; r.vol += m.vol24h || 0; if (m.chg24h > 0) r.up += 1; else if (m.chg24h < 0) r.down += 1; }); });
        var pnl = {};
        ((POS && POS.positions) || []).forEach(function (p) { (p.categories || []).forEach(function (c) { pnl[c] = (pnl[c] || 0) + p.value; }); });
        var desc = { stocks: 'Single-stock, ETF and index perps', commodities: 'Metals and energy perps', futures: 'Perps on front-month futures indices', crypto: '24/7 crypto perps', macro: 'FX pairs and the US 10-year', perps: 'Every market on the exchange' };
        put('cats', ['stocks', 'commodities', 'futures', 'crypto', 'macro', 'perps'].map(function (c) {
          var r = by[c] || { n: 0, open: 0, vol: 0, up: 0, down: 0 };
          return el('a', { class: 'card tile', href: X.CAT_PAGE[c] },
            el('div', { class: 't', text: X.CAT_LABEL[c] }), el('div', { class: 'd', text: desc[c] }),
            el('div', { class: 'row' }, el('span', { text: r.n + ' markets' }), el('span', { text: r.open + ' open' })),
            el('div', { class: 'row' }, el('span', { class: 'mut', text: '24h vol ' + fmt.compact(r.vol) }), el('span', null, el('span', { class: 'pos', text: '▲' + r.up }), ' ', el('span', { class: 'neg', text: '▼' + r.down }))),
            el('div', { class: 'row' }, el('span', { class: 'mut', text: 'open paper P&L' }), money(pnl[c] || 0)));
        }));
        var movers = SN.markets.filter(function (m) { return isNum(m.chg24h); }).sort(function (x, y) { return Math.abs(y.chg24h) - Math.abs(x.chg24h); }).slice(0, 10);
        var colsM = [
          { key: 't', label: 'Market', cls: 'tk', render: function (m) { return X.marketLink(m.t); } },
          { key: 'ac', label: 'Class' },
          { key: 'mid', label: 'Mid', num: true, render: function (m) { return fmt.px(m.mid); } },
          { key: 'chg', label: '24h', num: true, render: function (m) { return el('span', { class: X.signClass(m.chg24h), text: fmt.pct(m.chg24h) }); } },
          { key: 'sp', label: '48h', render: function (m) { return X.sparkline(m.spark); } },
          { key: 'vol', label: '24h volume', num: true, render: function (m) { return fmt.compact(m.vol24h); } }
        ];
        put('movers', X.table(colsM, movers));
        put('active', X.table(colsM, SN.markets.slice().sort(function (x, y) { return (y.vol24h || 0) - (x.vol24h || 0); }).slice(0, 10)));
      } else { fail('cats', 'Market snapshot'); fail('movers', 'Market snapshot'); fail('active', 'Market snapshot'); }

      if (R) {
        put('verdicts', X.table([
          { key: 'id', label: 'Rule', render: function (h) { return el('span', null, el('b', { text: h.id }), ' ', h.name); } },
          { key: 'v', label: 'History verdict', render: function (h) { var r = R.results[h.id]; return r ? X.chip(VERDICT_TEXT[r.published_verdict], r.published_verdict) : X.chip('forward only', 'COLLECTING'); } },
          { key: 'net', label: 'History net', num: true, title: 'Net P&L on 100 USD legs over the history window, amendment A1 applied', render: function (h) { var r = R.results[h.id]; return r ? money(r.total_net) : '—'; } },
          { key: 'why', label: 'Why not supported', cls: 'wrap', render: function (h) { var r = R.results[h.id]; return r ? (r.failed_gates.length ? r.failed_gates.slice(0, 3).join('; ') + (r.failed_gates.length > 3 ? '; +' + (r.failed_gates.length - 3) + ' more' : '') : 'all gates passed') : 'no public history of the reference price'; } },
          { key: 'fw', label: 'Forward paper', render: function (h) { var f = FW && FW.hypotheses[h.id]; return f ? el('span', null, f.closed_trades + ' closed · ', money(f.equity)) : '—'; } }
        ], R.hypotheses));
      } else fail('verdicts', 'Research results');

      if (DEC && DEC.events) {
        put('latest', X.table([
          { key: 'ts', label: 'Time (UTC)', render: function (e) { return fmt.time(e.ts); } },
          { key: 'cat', label: 'Category', render: function (e) { return X.chip(e.category); } },
          { key: 'hyp', label: 'Rule' },
          { key: 'ticker', label: 'Market', cls: 'tk', render: function (e) { return e.ticker ? X.marketLink(e.ticker) : '—'; } },
          { key: 'side', label: 'Side' },
          { key: 'text', label: 'Reason', cls: 'wrap' }
        ], DEC.events.slice(-12).reverse(), { empty: 'No decisions recorded yet.' }));
      } else fail('latest', 'Decision feed');
    });
  }

  // ------------------------------------------------------------------ category
  function category() {
    var cat = document.body.getAttribute('data-category');
    Promise.all([X.tryLoad('live/snapshot.json'), X.tryLoad('live/positions.json'), X.tryLoad('research/results.json'), X.tryLoad('live/trades.json')]).then(function (a) {
      var SN = a[0], POS = a[1], R = a[2], TR = a[3];
      if (!SN) { fail('cat-table', 'Market snapshot'); return; }
      var rows = SN.markets.filter(function (m) { return m.cats.indexOf(cat) >= 0; });
      var vol = rows.reduce(function (s, m) { return s + (m.vol24h || 0); }, 0), oi = rows.reduce(function (s, m) { return s + (m.oi || 0); }, 0);
      var sp = rows.map(function (m) { return m.spread_bps; }).filter(isNum).sort(function (x, y) { return x - y; });
      var pos = ((POS && POS.positions) || []).filter(function (p) { return (p.categories || []).indexOf(cat) >= 0; });
      var closed = ((TR && TR.trades) || []).filter(function (t) { return (t.categories || []).indexOf(cat) >= 0; });
      put('cat-kpis', [
        kpi('Markets', fmt.int(rows.length), rows.filter(function (m) { return m.open; }).length + ' open now'),
        kpi('24h volume (notional)', fmt.compact(vol), 'demo exchange'),
        kpi('Open interest', fmt.compact(oi), 'demo exchange'),
        kpi('Median quoted spread', sp.length ? fmt.bps(sp[Math.floor(sp.length / 2)]) : '—', 'at the last bot cycle'),
        kpi('Open paper positions', fmt.int(pos.length), fmt.susd(pos.reduce(function (s, p) { return s + p.value; }, 0)) + ' open P&L'),
        kpi('Closed paper trades', fmt.int(closed.length), fmt.susd(closed.reduce(function (s, t) { return s + t.net; }, 0)) + ' realised')
      ]);
      var q = $('#cat-search'), cls = $('#cat-class'), list = rows;
      var classes = {}; rows.forEach(function (m) { classes[m.ac] = 1; });
      if (cls) Object.keys(classes).sort().forEach(function (c) { cls.appendChild(el('option', { value: c, text: c })); });
      function draw() {
        var term = q ? q.value.trim().toUpperCase() : '', c = cls ? cls.value : '';
        list = rows.filter(function (m) { return (!term || m.t.indexOf(term) >= 0 || String(m.title || '').toUpperCase().indexOf(term) >= 0 || String(m.u || '').toUpperCase().indexOf(term) >= 0) && (!c || m.ac === c); });
        put('cat-table', X.table([
          { key: 't', label: 'Market', cls: 'tk', sort: function (m) { return m.t; }, render: function (m) { return X.marketLink(m.t); } },
          { key: 'title', label: 'Contract', render: function (m) { return el('span', null, m.title || '', ' ', el('span', { class: 'small', text: m.ac })); } },
          { key: 'st', label: 'Session', sort: function (m) { return m.open ? 1 : 0; }, render: function (m) { return X.chip(m.open ? (m.always_open ? '24/7' : 'open') : 'closed', m.open ? 'pass' : 'fail'); } },
          { key: 'bid', label: 'Bid', num: true, render: function (m) { return fmt.px(m.bid); } },
          { key: 'ask', label: 'Ask', num: true, render: function (m) { return fmt.px(m.ask); } },
          { key: 'spread', label: 'Spread', num: true, sort: function (m) { return m.spread_bps; }, render: function (m) { return fmt.bps(m.spread_bps); } },
          { key: 'chg', label: '24h', num: true, sort: function (m) { return m.chg24h; }, render: function (m) { return el('span', { class: X.signClass(m.chg24h), text: fmt.pct(m.chg24h) }); } },
          { key: 'sp', label: '48h', render: function (m) { return X.sparkline(m.spark); } },
          { key: 'prem', label: 'vs index', num: true, title: 'Quoted mid versus the reference index price', sort: function (m) { return m.premium_bps; }, render: function (m) { return el('span', { class: X.signClass(m.premium_bps), text: fmt.bps(m.premium_bps) }); } },
          { key: 'fund', label: 'Last funding', num: true, title: 'Latest funding print (rate per funding period)', sort: function (m) { return m.last_funding ? m.last_funding.rate : null; }, render: function (m) { return m.last_funding ? el('span', { class: X.signClass(m.last_funding.rate), text: fmt.pct(m.last_funding.rate, 4) }) : '—'; } },
          { key: 'vol', label: '24h vol', num: true, sort: function (m) { return m.vol24h; }, render: function (m) { return fmt.compact(m.vol24h); } },
          { key: 'oi', label: 'Open int.', num: true, sort: function (m) { return m.oi; }, render: function (m) { return fmt.compact(m.oi); } }
        ], list, { sortKey: 'vol', sortDir: -1, empty: 'No market matches the filter.' }));
        var cnt = $('#cat-count'); if (cnt) cnt.textContent = list.length + ' of ' + rows.length + ' markets · snapshot ' + fmt.time(SN.generated_at);
      }
      if (q) q.addEventListener('input', draw); if (cls) cls.addEventListener('change', draw);
      draw();

      if (R) {
        var hrows = R.hypotheses.filter(function (h) { return R.results[h.id]; }).map(function (h) { var r = R.results[h.id], c = cat === 'perps' ? { legs: r.legs_total, net: r.total_net, price: r.decomposition.price, funding: r.decomposition.funding, fees: -r.decomposition.fees, impact: -r.decomposition.impact } : r.by_category[cat]; return { h: h, r: r, c: c }; });
        put('cat-backtest', X.table([
          { key: 'id', label: 'Rule', render: function (x) { return el('span', null, el('b', { text: x.h.id }), ' ', x.h.name); } },
          { key: 'legs', label: 'Legs here', num: true, render: function (x) { return x.c ? fmt.int(x.c.legs) : '0'; } },
          { key: 'net', label: 'Net here', num: true, render: function (x) { return x.c ? money(x.c.net) : '—'; } },
          { key: 'price', label: 'Price', num: true, render: function (x) { return x.c ? money(x.c.price) : '—'; } },
          { key: 'fund', label: 'Funding', num: true, render: function (x) { return x.c ? money(x.c.funding) : '—'; } },
          { key: 'cost', label: 'Fees + impact', num: true, render: function (x) { return x.c ? money(-(x.c.fees + x.c.impact)) : '—'; } },
          { key: 'v', label: 'Overall verdict', render: function (x) { return X.chip(VERDICT_TEXT[x.r.published_verdict], x.r.published_verdict); } }
        ], hrows));
      } else fail('cat-backtest', 'Research results');

      put('cat-positions', X.table([
        { key: 'ticker', label: 'Market', cls: 'tk', render: function (p) { return X.marketLink(p.ticker); } },
        { key: 'hyp', label: 'Rule' },
        { key: 'side', label: 'Side', render: function (p) { return X.sideText(p.side); } },
        { key: 'qty', label: 'Qty', num: true, render: function (p) { return fmt.num(p.qty); } },
        { key: 'entry', label: 'Entry', num: true, render: function (p) { return fmt.px(p.entry_px); } },
        { key: 'mark', label: 'Mark', num: true, render: function (p) { return fmt.px(p.mark); } },
        { key: 'value', label: 'Open P&L', num: true, render: function (p) { return money(p.value); } },
        { key: 'why', label: 'Why it was opened', cls: 'wrap', render: function (p) { return p.text_in; } }
      ], pos, { empty: 'No open paper position in this category.' }));
    });
  }

  // ------------------------------------------------------------------ market
  function market() {
    var params = new URLSearchParams(location.search), t = (params.get('t') || 'KXBTCPERP1').toUpperCase().replace(/[^A-Z0-9-]/g, '');
    document.title = t + ' · cross-asset perps desk';
    put('mk-title', document.createTextNode(t));
    var state = { interval: 60, candles: [], src: '', row: null };
    var RANGES = { 1: 6 * 3600, 60: 10 * 86400, 1440: 200 * 86400 };

    Promise.all([X.tryLoad('live/snapshot.json'), X.tryLoad('live/events.json'), X.tryLoad('live/decisions.json'), X.tryLoad('live/trades.json'), X.tryLoad('live/positions.json'), X.tryLoad('research/results.json')]).then(function (a) {
      var SN = a[0], EV = a[1], DEC = a[2], TR = a[3], POS = a[4], R = a[5];
      var row = SN && SN.markets.filter(function (m) { return m.t === t; })[0];
      state.row = row;
      if (row) {
        put('mk-sub', document.createTextNode((row.title || '') + ' · ' + row.ac + (row.u ? ' · underlying ' + row.u : '')));
        put('mk-cats', row.cats.filter(function (c) { return c !== 'perps'; }).map(function (c) { return el('a', { class: 'chip info', href: X.CAT_PAGE[c] || 'perps.html', text: X.CAT_LABEL[c] }); }));
        put('mk-specs', el('dl', { class: 'spec' },
          el('dt', { text: 'Contract size' }), el('dd', { text: row.cs + ' × multiplier ' + row.um }),
          el('dt', { text: 'Tick / min quantity' }), el('dd', { text: row.tick + ' / ' + row.minq + (row.frac ? ' (fractional)' : ' (whole contracts)') }),
          el('dt', { text: 'Trading session' }), el('dd', { text: row.always_open ? '24/7 (schedule is null)' : row.open ? 'open · next close ' + fmt.time(row.next_close_ts) : 'closed · next open ' + fmt.time(row.next_open_ts) }),
          el('dt', { text: 'Leverage estimate' }), el('dd', { text: isNum(row.lev) ? row.lev.toFixed(2) + '×' : '—' }),
          el('dt', { text: 'Funding cap' }), el('dd', { text: isNum(row.funding_cap) ? fmt.upct(row.funding_cap, 2) + ' per period' : '—' }),
          el('dt', { text: 'Has an expiry?' }), el('dd', { text: 'No. Perpetual contract; a "FUTURE" ticker tracks a front-month futures index.' })));
      } else put('mk-sub', document.createTextNode('Not in the last bot snapshot (it may be inactive or a test listing). Live data below comes straight from the public API.'));
      put('mk-links', el('ul', { class: 'clean' },
        el('li', null, X.ext(X.API + '/margin/markets/' + t, 'Market (official public API)')),
        el('li', null, X.ext(X.API + '/margin/markets/' + t + '/orderbook', 'Order book')),
        el('li', null, X.ext(X.API + '/margin/funding_rates/historical?ticker=' + t, 'Funding prints')),
        el('li', null, X.ext(X.API + '/margin/funding_rates/estimate?ticker=' + t, 'Funding estimate and next funding time')),
        el('li', null, X.ext(X.API + '/margin/corporate_actions?ticker=' + t, 'Corporate actions')),
        el('li', null, X.ext('https://docs.kalshi.com/margin', 'Perps API overview (official documentation)'))));

      // events with their sources
      var events = [];
      ((EV && EV.corporate_actions) || []).filter(function (e) { return e.ticker === t && e.ts; }).forEach(function (e) { events.push({ t: e.ts, letter: 'C', color: X.cssVar('--warn'), kind: 'Corporate action', text: String(e.type).replace(/_/g, ' ') + (e.detail ? ' — ' + e.detail : '') + ' (' + e.status + ')', url: e.source_url }); });
      ((EV && EV.scheduled_closures) || []).filter(function (e) { return e.ticker === t; }).forEach(function (e) { events.push({ t: e.ts, letter: 'H', color: X.cssVar('--muted'), kind: 'Scheduled closure', text: e.detail + ' (until ' + fmt.time(e.until) + ')', url: e.source_url }); });
      ((R && R.amendment_A1 && R.amendment_A1.events) || []).filter(function (e) { return e.ticker === t; }).forEach(function (e) { events.push({ t: e.bar_end_ts, letter: 'R', color: X.cssVar('--bad'), kind: 'Ten-fold re-denomination', text: 'Contract re-denominated (observed ratio ' + e.observed_ratio + '); earlier prices are scaled in the research data', url: 'robustness.html#a1' }); });
      ((DEC && DEC.events) || []).filter(function (e) { return e.ticker === t && (e.category === 'ENTRY' || (e.category === 'EXIT' && e.pnl)); }).forEach(function (e) { events.push({ t: Date.parse(e.ts) / 1000, letter: e.category === 'ENTRY' ? (e.side === 'long' ? 'B' : 'S') : 'X', color: e.category === 'ENTRY' ? X.cssVar('--good') : X.cssVar('--info'), kind: 'Paper ' + e.category.toLowerCase() + ' · ' + e.hyp, text: e.side + ' ' + e.qty + ' @ ' + fmt.px(e.price) + ' — ' + e.text, url: 'trades.html' }); });
      state.events = events;

      var mine = ((POS && POS.positions) || []).filter(function (p) { return p.ticker === t; });
      var done = ((TR && TR.trades) || []).filter(function (x) { return x.ticker === t; }).reverse();
      put('mk-trades', [
        el('h3', { text: 'Open paper positions' }),
        X.table([{ key: 'hyp', label: 'Rule' }, { key: 'side', label: 'Side', render: function (p) { return X.sideText(p.side); } }, { key: 'qty', label: 'Qty', num: true }, { key: 'e', label: 'Entry', num: true, render: function (p) { return fmt.px(p.entry_px); } }, { key: 'v', label: 'Open P&L', num: true, render: function (p) { return money(p.value); } }, { key: 'w', label: 'Why', cls: 'wrap', render: function (p) { return p.text_in; } }], mine, { empty: 'None.' }),
        el('h3', { text: 'Closed paper trades' }),
        X.table([{ key: 'hyp', label: 'Rule' }, { key: 'side', label: 'Side', render: function (p) { return X.sideText(p.side); } }, { key: 'in', label: 'In', render: function (p) { return fmt.time(p.entry_ts); } }, { key: 'out', label: 'Out', render: function (p) { return fmt.time(p.exit_ts); } }, { key: 'net', label: 'Net', num: true, render: function (p) { return money(p.net); } }, { key: 'w', label: 'Why in → why out', cls: 'wrap', render: function (p) { return p.text_in + ' → ' + p.text_out; } }], done, { empty: 'None yet.' })
      ]);
      loadChart();
    });

    function fromApi(c) {
      var mid = function (b, a) { var x = parseFloat(b), y = parseFloat(a); return x > 0 && y > x ? (x + y) / 2 : null; };
      var p = c.price || {}, o = parseFloat(p.open), h = parseFloat(p.high), l = parseFloat(p.low), cl = parseFloat(p.close);
      if (!isFinite(cl)) { cl = mid(c.bid && c.bid.close, c.ask && c.ask.close); o = mid(c.bid && c.bid.open, c.ask && c.ask.open); h = Math.max(o || cl, cl); l = Math.min(o || cl, cl); }
      return { t: c.end_period_ts, o: isFinite(o) ? o : cl, h: isFinite(h) ? h : cl, l: isFinite(l) ? l : cl, c: cl, v: parseFloat(c.volume_notional_value_dollars) };
    }
    function loadChart() {
      var now = Math.floor(Date.now() / 1000), start = now - RANGES[state.interval];
      put('mk-src', document.createTextNode('loading…'));
      Promise.all([
        X.api('/margin/markets/' + t + '/candlesticks?start_ts=' + start + '&end_ts=' + now + '&period_interval=' + state.interval),
        X.api('/margin/funding_rates/historical?ticker=' + t + '&start_ts=' + start)
      ]).then(function (r) {
        var live = r[0] && r[0].candlesticks && r[0].candlesticks.length ? r[0].candlesticks.map(fromApi) : null;
        if (live) return { candles: live, funding: (r[1] && r[1].funding_rates || []).map(function (f) { return [Date.parse(f.funding_time) / 1000, f.funding_rate]; }), src: 'live from the official public API' };
        return X.tryLoad('live/charts/' + t + '.json').then(function (f) {
          if (!f) return { candles: [], funding: [], src: 'the public API did not answer from this browser and the bot keeps a saved copy only for the most active markets' };
          var prev = null, cs = f.bars.map(function (b) { var c = isNum(b[3]) ? b[3] : (isNum(b[1]) && isNum(b[2]) ? (b[1] + b[2]) / 2 : null); var o = prev === null ? c : prev; prev = c === null ? prev : c; return { t: b[0], o: o, h: Math.max(o, c), l: Math.min(o, c), c: c }; });
          return { candles: cs, funding: f.funding || [], src: 'saved hourly copy written by the bot at ' + fmt.time(f.generated_at) + ' (the live API did not answer)' };
        });
      }).then(function (d) {
        var markers = (state.events || []).slice();
        d.funding.forEach(function (f) { if (Math.abs(f[1]) >= 0.0005) markers.push({ t: f[0], letter: 'F', color: X.cssVar('--accent'), kind: 'Funding print', text: 'funding ' + fmt.pct(f[1], 4) + ' per period', url: X.API + '/margin/funding_rates/historical?ticker=' + t }); });
        var lines = state.row && isNum(state.row.ref) ? [{ value: state.row.ref, color: X.cssVar('--info'), label: 'reference index ' + fmt.px(state.row.ref) }] : [];
        X.candleChart(document.getElementById('mk-chart'), { candles: d.candles, markers: markers, lines: lines, height: 400, label: t + ' price chart' });
        put('mk-src', document.createTextNode('Chart data: ' + d.src + '. ' + d.candles.length + ' bars.'));
        var t0 = d.candles.length ? d.candles[0].t : 0;
        var vis = markers.filter(function (m) { return m.t >= t0; }).sort(function (x, y) { return y.t - x.t; });
        put('mk-events', X.table([
          { key: 't', label: 'Time (UTC)', render: function (m) { return fmt.time(m.t); } },
          { key: 'l', label: 'Mark', render: function (m) { return X.chip(m.letter, 'info'); } },
          { key: 'k', label: 'Event', render: function (m) { return m.kind; } },
          { key: 'x', label: 'Detail', cls: 'wrap', render: function (m) { return m.text; } },
          { key: 'u', label: 'Source', render: function (m) { return m.url.indexOf('http') === 0 ? X.ext(m.url, 'official endpoint') : el('a', { href: m.url, text: 'this site' }); } }
        ], vis, { limit: 60, empty: 'No event in this range. Funding prints below 0.05% are not marked.' }));
      });
    }
    var seg = $('#mk-interval');
    if (seg) Array.prototype.forEach.call(seg.querySelectorAll('button'), function (b) {
      b.addEventListener('click', function () { state.interval = +b.getAttribute('data-i'); Array.prototype.forEach.call(seg.querySelectorAll('button'), function (x) { x.setAttribute('aria-pressed', x === b ? 'true' : 'false'); }); loadChart(); });
    });

    function quote() {
      Promise.all([X.api('/margin/markets/' + t), X.api('/margin/funding_rates/estimate?ticker=' + t), X.api('/margin/markets/' + t + '/orderbook')]).then(function (r) {
        var m = r[0] && r[0].market, f = r[1], ob = r[2] && r[2].orderbook;
        if (!m) { put('mk-quote', el('div', { class: 'empty', text: 'The public API did not answer from this browser. Values in the tables come from the last bot cycle.' })); return; }
        var bid = parseFloat(m.bid), ask = parseFloat(m.ask), ref = m.reference_price ? parseFloat(m.reference_price.price) : null, mid = (bid + ask) / 2;
        put('mk-quote', [
          kpi('Bid / ask', fmt.px(bid) + ' / ' + fmt.px(ask), 'spread ' + fmt.bps((ask - bid) / mid * 1e4) + ' · live ' + new Date().toISOString().slice(11, 19) + 'Z'),
          kpi('Reference index', fmt.px(ref), isNum(ref) ? 'quote is ' + fmt.pct(mid / ref - 1) + ' vs index' : '—'),
          kpi('Funding estimate', f && isNum(f.funding_rate) ? fmt.pct(f.funding_rate, 4) : '—', f && f.next_funding_time && f.next_funding_time.indexOf('0001') !== 0 ? 'next funding ' + fmt.time(f.next_funding_time) : 'no funding time published', f ? X.signClass(f.funding_rate) : ''),
          kpi('Open interest', fmt.compact(parseFloat(m.open_interest_notional_value_dollars)), '24h volume ' + fmt.compact(parseFloat(m.volume_24h_notional_value_dollars)))
        ]);
        if (ob) {
          var num = function (lv) { return [parseFloat(lv[0]), parseFloat(lv[1])]; };
          var asks = (ob.asks || []).map(num).sort(function (x, y) { return x[0] - y[0]; }).slice(0, 8), bids = (ob.bids || []).map(num).sort(function (x, y) { return y[0] - x[0]; }).slice(0, 8);
          var side = function (name, lv, cls) { return el('div', null, el('div', { class: 'small' }, el('span', { text: name }), el('span', { text: 'contracts' })), lv.map(function (x) { return el('div', null, el('span', { class: cls, text: fmt.px(x[0]) }), el('span', { text: fmt.num(x[1]) })); })); };
          put('mk-book', el('div', { class: 'book' }, side('Bids (best first)', bids, 'pos'), side('Asks (best first)', asks, 'neg')));
        }
      });
    }
    quote(); setInterval(quote, 30000);
  }

  // ------------------------------------------------------------------ trades & reasons
  function trades() {
    Promise.all([X.tryLoad('live/positions.json'), X.tryLoad('live/trades.json'), X.tryLoad('live/decisions.json')]).then(function (a) {
      var POS = a[0], TR = a[1], DEC = a[2];
      put('tr-positions', X.table([
        { key: 'ticker', label: 'Market', cls: 'tk', sort: function (p) { return p.ticker; }, render: function (p) { return X.marketLink(p.ticker); } },
        { key: 'ac', label: 'Class', sort: function (p) { return p.asset_class; }, render: function (p) { return p.asset_class; } },
        { key: 'hyp', label: 'Rule', sort: function (p) { return p.hyp; } },
        { key: 'side', label: 'Side', render: function (p) { return X.sideText(p.side); } },
        { key: 'qty', label: 'Qty', num: true, render: function (p) { return fmt.num(p.qty); } },
        { key: 'in', label: 'Opened', sort: function (p) { return p.entry_ts; }, render: function (p) { return fmt.time(p.entry_ts); } },
        { key: 'entry', label: 'Entry', num: true, render: function (p) { return fmt.px(p.entry_px); } },
        { key: 'mark', label: 'Mark', num: true, render: function (p) { return fmt.px(p.mark); } },
        { key: 'fund', label: 'Funding', num: true, render: function (p) { return money(p.funding); } },
        { key: 'value', label: 'Open P&L', num: true, sort: function (p) { return p.value; }, render: function (p) { return money(p.value); } },
        { key: 'why', label: 'Why it was opened', cls: 'wrap', render: function (p) { return reasonCell({ text: p.text_in, code: p.code_in, inputs: p.inputs_in }); } }
      ], (POS && POS.positions) || [], { sortKey: 'in', sortDir: -1, empty: 'No open paper position.' }));

      put('tr-closed', X.table([
        { key: 'ticker', label: 'Market', cls: 'tk', sort: function (p) { return p.ticker; }, render: function (p) { return X.marketLink(p.ticker); } },
        { key: 'ac', label: 'Class', sort: function (p) { return p.asset_class; }, render: function (p) { return p.asset_class; } },
        { key: 'hyp', label: 'Rule', sort: function (p) { return p.hyp; } },
        { key: 'side', label: 'Side', render: function (p) { return X.sideText(p.side); } },
        { key: 'out', label: 'Closed', sort: function (p) { return p.exit_ts; }, render: function (p) { return fmt.time(p.exit_ts); } },
        { key: 'hold', label: 'Held', num: true, sort: function (p) { return p.hold_hours; }, render: function (p) { return fmt.num(p.hold_hours, 1) + ' h'; } },
        { key: 'price', label: 'Price', num: true, render: function (p) { return money(p.price_pnl); } },
        { key: 'fund', label: 'Funding', num: true, render: function (p) { return money(p.funding_pnl); } },
        { key: 'fees', label: 'Fees', num: true, render: function (p) { return money(-p.fees); } },
        { key: 'net', label: 'Net', num: true, sort: function (p) { return p.net; }, render: function (p) { return money(p.net); } },
        { key: 'why', label: 'Why in → why out', cls: 'wrap', render: function (p) { var d = el('div'); d.appendChild(reasonCell({ text: p.text_in, code: p.code_in, inputs: p.inputs_in })); d.appendChild(reasonCell({ text: p.text_out, code: p.code_out, inputs: p.inputs_out })); return d; } }
      ], (TR && TR.trades) || [], { sortKey: 'out', sortDir: -1, limit: 300, empty: 'No paper trade has closed yet. Rules with multi-hour holds need time.' }));

      var ev = ((DEC && DEC.events) || []).slice().reverse();
      var fc = $('#f-cat'), fh = $('#f-hyp'), fa = $('#f-class'), seen = { c: {}, h: {}, a: {} };
      ev.forEach(function (e) { seen.c[e.category] = 1; if (e.hyp) seen.h[e.hyp] = 1; if (e.asset_class) seen.a[e.asset_class] = 1; });
      [[fc, seen.c], [fh, seen.h], [fa, seen.a]].forEach(function (p) { if (p[0]) Object.keys(p[1]).sort().forEach(function (k) { p[0].appendChild(el('option', { value: k, text: k })); }); });
      if (DEC && DEC.categories) put('tr-cats', el('dl', { class: 'spec' }, [].concat.apply([], Object.keys(DEC.categories).map(function (k) { return [el('dt', null, X.chip(k)), el('dd', { text: DEC.categories[k] })]; }))));
      function draw() {
        var c = fc ? fc.value : '', h = fh ? fh.value : '', ac = fa ? fa.value : '';
        var list = ev.filter(function (e) { return (!c || e.category === c) && (!h || e.hyp === h) && (!ac || e.asset_class === ac); });
        put('tr-feed', X.table([
          { key: 'ts', label: 'Time (UTC)', render: function (e) { return fmt.time(e.ts); } },
          { key: 'cat', label: 'Category', render: function (e) { return X.chip(e.category); } },
          { key: 'hyp', label: 'Rule' },
          { key: 'ticker', label: 'Market', cls: 'tk', render: function (e) { return e.ticker ? X.marketLink(e.ticker) : '—'; } },
          { key: 'side', label: 'Side' },
          { key: 'px', label: 'Fill', num: true, render: function (e) { return isNum(e.price) ? fmt.px(e.price) : '—'; } },
          { key: 'slip', label: 'Depth cost', num: true, title: 'Average fill versus the touch after walking the public order book', render: function (e) { return isNum(e.slip_bps) ? fmt.bps(e.slip_bps) : '—'; } },
          { key: 'net', label: 'Net', num: true, render: function (e) { return e.pnl ? money(e.pnl.net) : '—'; } },
          { key: 'text', label: 'Reason (open for inputs and sources)', cls: 'wrap', render: reasonCell }
        ], list, { limit: 250, empty: 'No decision matches the filter.' }));
        var n = $('#f-count'); if (n) n.textContent = list.length + ' of ' + ev.length + ' recorded decisions (latest 800 kept here; the full ledger is in the repository)';
      }
      [fc, fh, fa].forEach(function (s) { if (s) s.addEventListener('change', draw); });
      draw();
    });
  }

  // ------------------------------------------------------------------ strategies
  function strategies() {
    Promise.all([X.tryLoad('research/results.json'), X.tryLoad('live/forward.json')]).then(function (a) {
      var R = a[0], FW = a[1];
      if (!R) { fail('st-list', 'Research results'); return; }
      var host = put('st-list', null);
      R.hypotheses.forEach(function (h) {
        var r = R.results[h.id], f = FW && FW.hypotheses[h.id];
        var card = el('section', { class: 'card', id: h.id });
        card.appendChild(el('div', { class: 'eyebrow', text: h.id }));
        card.appendChild(el('h2', { text: h.name }));
        card.appendChild(el('p', null, el('b', { text: 'Claim under test. ' }), h.claim));
        card.appendChild(el('p', { class: 'small' }, el('b', { text: 'Frozen rule. ' }), h.rule));
        card.appendChild(el('details', null, el('summary', { text: 'Frozen parameters' }), el('pre', { text: JSON.stringify(h.params, null, 1) })));
        if (r) {
          card.appendChild(el('p', null, 'History verdict: ', X.chip(VERDICT_TEXT[r.published_verdict], r.published_verdict), ' ', el('span', { class: 'small', text: 'as registered: ' + VERDICT_TEXT[r.verdict_as_registered] + ' · with amendment A1: ' + VERDICT_TEXT[r.verdict_amended] })));
          card.appendChild(el('div', { class: 'grid g5' },
            kpi('Net on $100 legs', fmt.susd(r.total_net), r.days + ' days · ' + r.units_closed + ' closed trades', X.signClass(r.total_net)),
            kpi('Mean per day', fmt.susd(r.mean_daily_net), '95% CI ' + fmt.susd(r.bootstrap.ci95_mean_daily[0]) + ' to ' + fmt.susd(r.bootstrap.ci95_mean_daily[1]), X.signClass(r.mean_daily_net)),
            kpi('Adjusted p-value', r.holm_adjusted_p === null ? '—' : r.holm_adjusted_p.toFixed(4), 'Holm across 5 rules · raw ' + r.bootstrap.p_mean_le_zero),
            kpi('Hit rate', fmt.upct(r.per_unit.hit_rate), 'median trade ' + fmt.num(r.per_unit.median_net_bps, 0) + ' bp · held ' + fmt.num(r.per_unit.mean_hold_hours, 1) + ' h'),
            kpi('Worst drawdown', fmt.usd(r.max_drawdown), 'on the daily series')));
          var chartBox = el('div'); card.appendChild(chartBox);
          var cum = 0, pts = r.daily.map(function (d) { cum += d[1]; return [Date.parse(d[0] + 'T00:00:00Z') / 1000, cum]; });
          var cp = 0, cf = 0, ppts = r.daily.map(function (d) { cp += d[2]; return [Date.parse(d[0] + 'T00:00:00Z') / 1000, cp]; }), fpts = r.daily.map(function (d) { cf += d[3]; return [Date.parse(d[0] + 'T00:00:00Z') / 1000, cf]; });
          setTimeout(function () { X.lineChart(chartBox, { series: [{ name: 'net', color: X.HYP_COLORS[h.id], width: 2.2, points: pts }, { name: 'price', color: '#8a8f98', points: ppts }, { name: 'funding', color: '#0d6b62', points: fpts }], height: 220, xLen: 10, yFmt: function (v) { return fmt.usd(v, 0); }, label: h.id + ' cumulative history P&L' }); }, 0);
          card.appendChild(X.legend([{ name: 'net after assumed fees and depth cost', color: X.HYP_COLORS[h.id] }, { name: 'price only', color: '#8a8f98' }, { name: 'funding only', color: '#0d6b62' }]));
          card.appendChild(el('p', { class: 'small' }, el('b', { text: r.failed_gates.length ? 'Gates not passed: ' : 'All gates passed. ' }), r.failed_gates.join(' · '), ' ', el('a', { href: 'robustness.html#' + h.id, text: 'Full robustness table' })));
        } else card.appendChild(el('p', null, 'History verdict: ', X.chip('forward only', 'COLLECTING'), ' ', el('span', { class: 'small', text: h.retrospective_reason || '' })));
        if (f) card.appendChild(el('p', null, el('b', { text: 'Forward paper test (after the freeze): ' }), f.closed_trades + ' closed trades, ' + f.open_positions + ' open, ' + fmt.num(f.forward_days, 1) + ' days, ', money(f.equity), ' — ', X.chip(f.enough_for_any_claim ? 'evaluable' : 'collecting', f.enough_for_any_claim ? 'pass' : 'COLLECTING'), el('span', { class: 'small', text: ' needs 30 closed trades and 20 days before any statement' })));
        host.appendChild(card);
      });
    });
  }

  // ------------------------------------------------------------------ robustness
  function robustness() {
    X.tryLoad('research/results.json').then(function (R) {
      if (!R) { fail('rb-gates', 'Research results'); return; }
      var ids = Object.keys(R.results);
      var gateNames = R.results[ids[0]].gates.map(function (g) { return g.gate; });
      put('rb-gates', X.table([{ key: 'g', label: 'Frozen gate', cls: 'wrap', render: function (g) { return g; } }].concat(ids.map(function (id) {
        return { key: id, label: id, render: function (g) { var x = R.results[id].gates.filter(function (q) { return q.gate === g; })[0]; return el('span', { title: x.value }, X.chip(x.pass ? 'pass' : 'fail', x.pass ? 'pass' : 'fail'), el('div', { class: 'small', text: x.value })); } };
      })), gateNames));
      put('rb-verdicts', X.table([
        { key: 'id', label: 'Rule', render: function (id) { return el('span', { id: id }, el('b', { text: id }), ' ', hypName(R, id)); } },
        { key: 'a', label: 'As registered', render: function (id) { return X.chip(VERDICT_TEXT[R.results[id].verdict_as_registered], R.results[id].verdict_as_registered); } },
        { key: 'an', label: 'Net (raw candles)', num: true, render: function (id) { return money(R.results_as_registered[id].total_net); } },
        { key: 'b', label: 'With amendment A1', render: function (id) { return X.chip(VERDICT_TEXT[R.results[id].verdict_amended], R.results[id].verdict_amended); } },
        { key: 'bn', label: 'Net (A1)', num: true, render: function (id) { return money(R.results[id].total_net); } },
        { key: 'p', label: 'Published', render: function (id) { return X.chip(VERDICT_TEXT[R.results[id].published_verdict], R.results[id].published_verdict); } }
      ], ids));
      var fees = [0, 0.0006, 0.0012, 0.0024];
      put('rb-stress', X.table([{ key: 'id', label: 'Rule', render: function (id) { return id; } }].concat([].concat.apply([], fees.map(function (f) { return [0, 1, 2].map(function (m) { return { key: f + '_' + m, label: (f * 1e4).toFixed(0) + 'bp · ×' + m, num: true, title: 'taker fee ' + (f * 1e4).toFixed(0) + ' bp per side, depth cost ×' + m, render: function (id) { return money(R.results[id].stress['fee_' + f + '_impact_x' + m]); } }; }); }))), ids));
      put('rb-conc', X.table([
        { key: 'id', label: 'Rule', render: function (id) { return id; } },
        { key: 'net', label: 'Net', num: true, render: function (id) { return money(R.results[id].total_net); } },
        { key: 'bm', label: 'Best market', cls: 'tk', render: function (id) { var c = R.results[id].concentration; return c.best_market ? X.marketLink(c.best_market) : '—'; } },
        { key: 'sh', label: 'Its share', num: true, render: function (id) { var c = R.results[id].concentration; return isNum(c.best_market_share) ? fmt.upct(c.best_market_share, 0) : 'n/a'; } },
        { key: 'wo', label: 'Net without it', num: true, render: function (id) { return money(R.results[id].concentration.total_without_best_market); } },
        { key: 'bd', label: 'Best day', render: function (id) { return R.results[id].concentration.best_day; } },
        { key: 'wod', label: 'Net without it', num: true, render: function (id) { return money(R.results[id].concentration.total_without_best_day); } },
        { key: 'h1', label: 'First half', num: true, render: function (id) { return money(R.results[id].halves.first); } },
        { key: 'h2', label: 'Second half', num: true, render: function (id) { return money(R.results[id].halves.second); } },
        { key: 'dl', label: 'One bar late', num: true, title: 'Same rule, every fill one hourly bar later', render: function (id) { return money(R.results[id].delay_one_bar.total_net); } }
      ], ids));
      put('rb-chal', X.table([
        { key: 'id', label: 'Rule', render: function (id) { return id; } },
        { key: 'net', label: 'Actual net', num: true, render: function (id) { return money(R.results[id].total_net); } },
        { key: 'med', label: 'Random direction: median', num: true, render: function (id) { return money(R.results[id].challenger_random_direction.median); } },
        { key: 'p95', label: '95th percentile', num: true, render: function (id) { return money(R.results[id].challenger_random_direction.p95); } },
        { key: 'sh', label: 'Draws ≥ actual', num: true, render: function (id) { return fmt.upct(R.results[id].challenger_random_direction.share_of_draws_at_or_above_actual, 2); } },
        { key: 'al', label: 'Always long', num: true, render: function (id) { return money(R.results[id].challenger_drift.all_long); } },
        { key: 'as', label: 'Always short', num: true, render: function (id) { return money(R.results[id].challenger_drift.all_short); } },
        { key: 'dec', label: 'Price / funding / fees / depth', render: function (id) { var d = R.results[id].decomposition; return fmt.susd(d.price, 0) + ' / ' + fmt.susd(d.funding, 0) + ' / ' + fmt.susd(d.fees, 0) + ' / ' + fmt.susd(d.impact, 0); } }
      ], ids));
      var sens = [];
      ids.forEach(function (id) { sens.push({ id: id, o: 'frozen parameters', legs: R.results[id].legs_total, net: R.results[id].total_net, base: true }); (R.results[id].sensitivity || []).forEach(function (s) { sens.push({ id: id, o: JSON.stringify(s.override).replace(/[{}"]/g, '').replace(/,/g, ', '), legs: s.legs, net: s.total_net }); }); });
      put('rb-sens', X.table([{ key: 'id', label: 'Rule' }, { key: 'o', label: 'Parameters', render: function (s) { return s.base ? el('b', { text: s.o }) : s.o; } }, { key: 'legs', label: 'Legs', num: true, render: function (s) { return fmt.int(s.legs); } }, { key: 'net', label: 'Net', num: true, render: function (s) { return money(s.net); } }], sens));
      var cl = [];
      ids.forEach(function (id) { Object.keys(R.results[id].by_asset_class).forEach(function (k) { var x = R.results[id].by_asset_class[k]; cl.push({ id: id, k: k, legs: x.legs, net: x.net, price: x.price, funding: x.funding, cost: -(x.fees + x.impact) }); }); });
      put('rb-class', X.table([{ key: 'id', label: 'Rule', sort: function (x) { return x.id; } }, { key: 'k', label: 'Asset class', sort: function (x) { return x.k; } }, { key: 'legs', label: 'Legs', num: true, sort: function (x) { return x.legs; }, render: function (x) { return fmt.int(x.legs); } }, { key: 'net', label: 'Net', num: true, sort: function (x) { return x.net; }, render: function (x) { return money(x.net); } }, { key: 'price', label: 'Price', num: true, render: function (x) { return money(x.price); } }, { key: 'funding', label: 'Funding', num: true, render: function (x) { return money(x.funding); } }, { key: 'cost', label: 'Fees + depth', num: true, render: function (x) { return money(x.cost); } }], cl));
      put('rb-a1', X.table([{ key: 'ticker', label: 'Market', cls: 'tk', render: function (e) { return X.marketLink(e.ticker); } }, { key: 't', label: 'First bar after the change', render: function (e) { return fmt.time(e.bar_end_ts); } }, { key: 'p', label: 'Last usable bar before', render: function (e) { return fmt.time(e.previous_usable_bar_ts); } }, { key: 'r', label: 'Observed ratio', num: true, render: function (e) { return e.observed_ratio; } }, { key: 'f', label: 'Earlier prices scaled by', num: true, render: function (e) { return e.factor_applied_to_earlier_prices; } }], R.amendment_A1.events));
      var U = R.universe;
      put('rb-universe', el('dl', { class: 'spec' },
        el('dt', { text: 'History window' }), el('dd', { text: fmt.time(U.grid.start) + ' → ' + fmt.time(U.grid.end) + ' (' + fmt.int(U.grid.hours) + ' hourly slots)' }),
        el('dt', { text: 'Markets used' }), el('dd', { text: U.markets_used + ' of ' + U.markets_in_dataset + ' eligible (needs ≥ ' + U.min_bars + ' hourly bars)' }),
        el('dt', { text: 'By asset class' }), el('dd', { text: Object.keys(U.by_asset_class).map(function (k) { return k + ' ' + U.by_asset_class[k]; }).join(' · ') }),
        el('dt', { text: 'Left out (short history)' }), el('dd', { text: U.excluded_short_history.map(function (x) { return x[0] + ' (' + x[1] + ')'; }).join(', ') || 'none' }),
        el('dt', { text: 'Registry (frozen core)' }), el('dd', { text: 'sha256 ' + R.registry.frozen_core_sha256 }),
        el('dt', { text: 'Dataset' }), el('dd', { text: 'sha256 ' + R.dataset.sha256_gz + ' · collected ' + fmt.time(R.dataset.generated_at) }),
        el('dt', { text: 'Assumed taker fee' }), el('dd', { text: (R.assumptions.taker_fee_rate_per_side * 1e4).toFixed(0) + ' bp per side (assumption, see limitations)' })));
    });
  }

  // ------------------------------------------------------------------ account
  function account() {
    Promise.all([X.tryLoad('live/account.json'), X.tryLoad('live/status.json'), X.tryLoad('live/decisions.json')]).then(function (a) {
      var A = a[0], S = a[1], DEC = a[2];
      if (!A) { fail('ac-mode', 'Account status'); return; }
      var ex = A.executor, mode = ex.mode;
      put('ac-mode', [
        kpi('Authenticated executor', mode === 'trade' ? 'TRADING (demo)' : mode === 'read' ? 'READ-ONLY' : 'BLOCKED', mode === 'off' ? String(ex.code).replace(/_/g, ' ').toLowerCase() : 'checked ' + fmt.time(A.generated_at), mode === 'trade' ? 'pos' : 'neg'),
        kpi('Signed requests this cycle', fmt.int(ex.counters.signed_requests), 'orders sent ' + ex.counters.orders_sent + ' · rejected ' + ex.counters.orders_rejected),
        kpi('Demo orders today', fmt.int(ex.orders_today), 'limit ' + ex.limits.max_orders_per_day + ' per day'),
        kpi('Environment', 'DEMO', A.host.replace('https://', ''))
      ]);
      var flag = function (name, ok, help) { return el('tr', null, el('td', null, el('code', { text: name })), el('td', null, X.chip(ok ? 'present' : 'missing', ok ? 'pass' : 'fail')), el('td', { class: 'small', text: help })); };
      put('ac-flags', el('div', { class: 'tablewrap' }, el('table', null, el('thead', null, el('tr', null, el('th', { text: 'Switch' }), el('th', { text: 'State' }), el('th', { text: 'What it does' }))), el('tbody', null,
        flag('secret KALSHI_DEMO_KEY_ID', ex.key_id_present, 'Demo API key ID. Only its presence is reported, never its value.'),
        flag('secret KALSHI_DEMO_PRIVATE_KEY', ex.private_key_present, 'Demo private key (PEM). Only its presence is reported.'),
        flag('variable KALSHI_DEMO_KEY_ROTATED = 1', ex.rotated_flag, 'Owner confirms the key is a new one, not a key that was pasted into a chat. Required before anything is signed.'),
        flag('variable KALSHI_DEMO_EXECUTION = 1', ex.execution_var, 'Allows order placement (not needed for read-only reconciliation).'),
        flag('control.json demo_execution = true', ex.execution_control, 'Second, in-repository switch for order placement.')))));
      put('ac-steps', el('ol', { class: 'steps' }, (A.how_to_enable || []).map(function (s) { return el('li', { text: s }); })));
      put('ac-limits', el('dl', { class: 'spec' },
        el('dt', { text: 'Order type' }), el('dd', { text: 'limit, immediate-or-cancel, at most ' + (ex.limits.max_price_slip * 100).toFixed(0) + '% through the touch' }),
        el('dt', { text: 'Per order' }), el('dd', { text: '$' + ex.limits.order_notional_usd + ' notional (paper legs are $100; demo mirrors are smaller)' }),
        el('dt', { text: 'Account gross cap' }), el('dd', { text: '$' + ex.limits.max_gross_usd }),
        el('dt', { text: 'Orders' }), el('dd', { text: ex.limits.max_orders_per_cycle + ' per cycle · ' + ex.limits.max_orders_per_day + ' per day' }),
        el('dt', { text: 'Order tag' }), el('dd', { text: 'client_order_id starts with "' + ex.client_order_prefix + '" so this bot\'s orders can be told apart' }),
        el('dt', { text: 'Hosts' }), el('dd', { text: 'demo only; production hosts are refused in code and in tests' })));
      var acc = A.account || {};
      if (acc.available) {
        var bal = acc.balance || {}, sub = (bal.subaccounts || [])[0] || {};
        put('ac-account', [
          el('div', { class: 'grid g4' }, kpi('Perps enabled', acc.margin_enabled === true ? 'yes' : acc.margin_enabled === false ? 'no' : '—'), kpi('Account equity', fmt.usd(sub.account_equity)), kpi('Available balance', fmt.usd(sub.available_balance)), kpi('Taker fee (median)', acc.fee_tiers && isNum(acc.fee_tiers.taker_median) ? (acc.fee_tiers.taker_median * 1e4).toFixed(1) + ' bp' : '—', 'replaces the 12 bp assumption once known')),
          el('h3', { text: 'Exchange positions' }),
          X.table([{ key: 'ticker', label: 'Market', cls: 'tk', render: function (p) { return X.marketLink(p.ticker); } }, { key: 'position', label: 'Position', num: true }, { key: 'entry_price', label: 'Entry', num: true }, { key: 'unrealized_pnl', label: 'Unrealised', num: true, render: function (p) { return money(p.unrealized_pnl); } }], acc.positions || [], { empty: 'No position on the demo exchange.' }),
          acc.errors && acc.errors.length ? el('p', { class: 'small', text: 'Surfaces that failed: ' + acc.errors.map(function (e) { return e.surface + ' (HTTP ' + e.status + ')'; }).join(', ') }) : null
        ]);
      } else put('ac-account', el('div', { class: 'note bad' }, el('b', { text: 'No authenticated account data. ' }), 'This bot has made no signed request. The demo balance, positions, fee tier and funding rows stay blank until the steps above are done. Nothing here is estimated or carried over from older pages.'));
      var execEvents = ((DEC && DEC.events) || []).filter(function (e) { return e.category === 'EXEC'; }).reverse();
      put('ac-events', X.table([{ key: 'ts', label: 'Time (UTC)', render: function (e) { return fmt.time(e.ts); } }, { key: 'code', label: 'Code', render: function (e) { return el('code', { text: e.code }); } }, { key: 'ticker', label: 'Market', render: function (e) { return e.ticker ? X.marketLink(e.ticker) : '—'; } }, { key: 'text', label: 'What happened', cls: 'wrap' }], execEvents, { limit: 60, empty: 'No executor event yet.' }));
    });
  }

  // ------------------------------------------------------------------ sources
  function sources() {
    X.tryLoad('sources.json').then(function (S) {
      if (!S) { fail('src-docs', 'Source register'); return; }
      put('src-docs', X.table([
        { key: 'title', label: 'Official document', render: function (d) { return X.ext(d.url, d.title); } },
        { key: 'used', label: 'Used for', cls: 'wrap', render: function (d) { return d.used_for; } },
        { key: 'at', label: 'Read (UTC)', render: function (d) { return fmt.time(d.fetched_at); } },
        { key: 'sha', label: 'sha256 as served', render: function (d) { return el('code', { title: d.sha256, text: String(d.sha256 || '').slice(0, 12) + '…' }); } },
        { key: 'pin', label: 'Pinned copy', render: function (d) { return d.pinned ? el('a', { href: '../../' + d.pinned, text: d.masked ? 'copy (examples masked)' : 'copy' }) : 'hash only'; } }
      ], S.documents));
      put('src-endpoints', X.table([
        { key: 'path', label: 'Endpoint', render: function (e) { return el('code', { text: e.method + ' ' + e.path }); } },
        { key: 'auth', label: 'Auth', render: function (e) { return X.chip(e.auth ? 'signed' : 'public', e.auth ? 'fail' : 'pass'); } },
        { key: 'used', label: 'Used by', render: function (e) { return e.used_by; } },
        { key: 'what', label: 'What for', cls: 'wrap', render: function (e) { return e.used_for; } },
        { key: 'cors', label: 'Browser access', render: function (e) { return e.cors === true ? 'allowed for this site' : e.cors === false ? 'not allowed' : '—'; } },
        { key: 'ev', label: 'Evidence', render: function (e) { return e.evidence ? el('a', { href: '../../' + e.evidence, text: 'sample' }) : '—'; } }
      ], S.endpoints));
      put('src-other', X.table([
        { key: 'title', label: 'Source', render: function (d) { return X.ext(d.url, d.title); } },
        { key: 'fact', label: 'What was verified', cls: 'wrap', render: function (d) { return d.fact; } },
        { key: 'at', label: 'Read (UTC)', render: function (d) { return d.read_at; } }
      ], S.other));
      var meta = $('#src-meta'); if (meta) meta.textContent = S.documents.length + ' official documents, ' + S.endpoints.length + ' endpoints, ' + S.other.length + ' other official sources · register built ' + fmt.time(S.generated_at);
    });
  }

  function bind() {
    // small live numbers on otherwise static pages: <span data-live="status.cycle">
    var nodes = document.querySelectorAll('[data-live]'); if (!nodes.length) return;
    Promise.all([X.tryLoad('live/status.json'), X.tryLoad('research/results.json')]).then(function (a) {
      var ctx = { status: a[0], results: a[1] };
      Array.prototype.forEach.call(nodes, function (n) {
        var v = n.getAttribute('data-live').split('.').reduce(function (o, k) { return o === null || o === undefined ? o : o[k]; }, ctx);
        if (v === null || v === undefined) return;
        var f = n.getAttribute('data-fmt');
        n.textContent = f === 'usd' ? fmt.susd(v) : f === 'time' ? fmt.time(v) : f === 'int' ? fmt.int(v) : String(v);
      });
    });
  }

  var PAGES = { dashboard: dashboard, category: category, market: market, trades: trades, strategies: strategies, robustness: robustness, account: account, sources: sources };
  function start() { X.header(); bind(); var p = PAGES[document.body.getAttribute('data-page')]; if (p) p(); }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start); else start();
}());

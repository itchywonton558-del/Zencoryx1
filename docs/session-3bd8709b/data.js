/* Session 3bd8709b — isolated live desk client.
 * Loads the committed slim snapshot (data/snapshot.json), built verbatim from
 * data/live/*.json + data/session-3bd8709b/robustness-lab.json by
 * scripts/robustness-lab/build-desk-snapshot.mjs. Nothing here invents values:
 * every panel is rendered from fields present in the snapshot; missing data is
 * shown as blank + an "unverified" marker. Optional live relay read for the
 * demo account summary; on failure the committed snapshot stays displayed.
 * NOTE: session pages avoid inline <script> so the shared live-desk harness
 * (scripts/live-desk-harness.mjs) does not need changes. */
(function () {
  'use strict';
  const GH = 'https://github.com/itchywonton558-del/Zencoryx1/blob/main/';
  const esc = (s) => String(s === null || s === undefined ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const $ = (id) => document.getElementById(id);
  const fmt$ = (v, d = 2) => (Number.isFinite(Number(v)) ? '$' + Number(v).toFixed(d) : '—');
  const pct = (v) => (v === null || v === undefined ? '—' : '');
  const srcLink = (label, href, cls = 'src') => `<a class="${cls}" href="${esc(href)}" target="_blank" rel="noopener">${esc(label)}</a>`;
  const gh = (rel) => GH + rel;
  const utc = (iso) => (iso ? String(iso).replace('T', ' ').replace('.000Z', 'Z').slice(0, 16) + 'Z' : '—');
  const unverified = '<span class="unverified">unverified — blank</span>';
  const dq = (sel) => document.querySelector(sel);
  const dqa = (sel) => Array.from(document.querySelectorAll(sel));

  function loadJson(p) {
    if (typeof fetch !== 'function') return Promise.resolve(null);
    return fetch(p, { cache: 'no-store' }).then((r) => (r.ok ? r.json() : null)).catch(() => null);
  }
  function loadSnapshot() {
    const boot = typeof window !== 'undefined' && window.__DESK_SNAPSHOT__;
    if (boot && typeof boot === 'object') return Promise.resolve(boot);
    return loadJson('data/snapshot.json');
  }

  async function liveAccount() {
    const doc = $('liveAccount');
    if (!doc) return;
    if (typeof fetch !== 'function') { doc.innerHTML = `<p class="small muted">Live relay read unavailable in this environment. Committed snapshot shown below.</p>`; return; }
    try {
      const r = await fetch('https://zencoryx1-kalshi-relay.vercel.app/api/account/summary', { cache: 'no-store' });
      const j = await r.json();
      if (!r.ok || !j || j.ok !== true) throw new Error('relay status ' + r.status);
      const bal = j.balance || {};
      const rows = [
        ['Environment', esc(j.environment)],
        ['Generated at', esc(j.generatedAt)],
        ['Cash (dollars)', esc(bal.cashDollars)],
        ['Portfolio value (dollars)', esc(bal.portfolioValueDollars)],
        ['Positions', esc(j.counts && j.counts.positions)],
        ['Orders returned', esc(j.counts && j.counts.ordersReturned)],
        ['Order statuses', esc(j.counts && JSON.stringify(j.counts.orderStatusCounts || {}))],
        ['Exclusions', esc(j.exclusions)],
      ];
      doc.innerHTML = `<div class="notice ok"><b>Live demo-account summary</b> — signed server-side read from the Kalshi DEMO API via the relay. ${srcLink('source: relay /api/account/summary', 'https://zencoryx1-kalshi-relay.vercel.app/api/account/summary')} · ${srcLink('Get Balance doc', 'https://docs.kalshi.com/api-reference/portfolio/get-balance')}</div>
        <div class="tblwrap"><table><thead><tr><th>Field</th><th>Value (verbatim from relay)</th><th>Source</th></tr></thead><tbody>
        ${rows.map(([k, v]) => `<tr><td>${esc(k)}</td><td class="mono">${v}</td><td>${srcLink('relay JSON', 'https://zencoryx1-kalshi-relay.vercel.app/api/account/summary')} · ${srcLink('official doc', 'https://docs.kalshi.com/api-reference/portfolio/get-positions')}</td></tr>`).join('')}
        </tbody></table></div>`;
    } catch (e) {
      doc.innerHTML = `<p class="small muted">Live relay read failed (${esc(String((e && e.message) || e).slice(0, 120))}). The committed snapshot below is the source of truth for this page.</p>`;
    }
  }

  function ageSeconds(ts, nowIso) {
    const nowMs = nowIso ? Date.parse(nowIso) : Date.now();
    return Math.max(0, Math.round((nowMs / 1000) - Number(ts)));
  }
  function ageText(ts, nowIso) {
    const s = ageSeconds(ts, nowIso);
    if (s < 90) return s + 's ago';
    if (s < 5400) return Math.round(s / 60) + 'm ago';
    if (s < 172800) return (s / 3600).toFixed(1) + 'h ago';
    return (s / 86400).toFixed(1) + 'd ago';
  }

  // ------------------------------------------------------------- KPI header
  function renderKpis(s) {
    const box = $('kpis');
    if (!box) return;
    const m = s.meta || {};
    const p = s.portfolio || {};
    const sum = p.summary || {};
    const lab = s.robustnessLab;
    const verdicts = lab ? Object.entries(lab.verdicts || {}).filter(([k]) => !k.endsWith('_all')).map(([k, v]) => `${k}: ${v}`).join(' · ') : 'not run';
    const count = (s.alerts && s.alerts.total) || 0;
    box.innerHTML = [
      ['Snapshot (collector)', m.generatedIso ? utc(m.generatedIso) : '—', 'data/live/meta.json', 'demo api', m.environment || ''],
      ['Tracked markets', (s.markets || []).length, 'data/live/markets.json', 'markets', 'shown set'],
      ['Swing alerts ≥ ' + (s.alerts.threshold != null ? '$' + Number(s.alerts.threshold).toFixed(2) : '$0.10'), count, 'data/live/alerts.json', 'alerts', (s.alerts.high_roi || 0) + ' high-ROI (heuristic)'],
      ['Resolutions tracked', (s.resolutions.items || []).length, 'data/live/resolutions.json', 'resolutions', ''],
      ['Paper equity (SIMULATED)', fmt$(sum.equity), 'data/live/portfolio.json', 'portfolio', 'start ' + fmt$(sum.start)],
      ['Robustness lab', verdicts, 'data/session-3bd8709b/robustness-lab.json', 'lab', 'pre-registered'],
      ['Demo account', (s.demoAccount && s.demoAccount.mode) || 'unknown', 'data/live/demo-account.json', 'demo', (s.demoAccount && s.demoAccount.gates) ? ('gate: ' + s.demoAccount.gates.reason) : ''],
    ].map(([label, val, file, key, sub]) => `<div class="k" data-kpi="${esc(key)}"><label>${esc(label)}</label><b>${esc(val === null || val === undefined || val === '' ? '—' : val)}</b><div class="small muted">${esc(sub || '')} · ${srcLink(file, gh(file))}</div></div>`).join('');
  }

  // ------------------------------------------------------------- alert helpers
  function topicTag(topic) {
    return `<span class="tag t-${esc(topic)}">${esc(topic)}</span>`;
  }
  function alertMessage(a, nowIso, { hoi = false } = {}) {
    const dirCls = a.direction === 'up' ? 'up' : 'down';
    const sign = a.delta >= 0 ? '+' : '';
    const model = a.model
      ? `<span class="tag">model ${esc(a.model.side.toUpperCase())}</span> <span class="tag">edge ${esc(Number(a.model.edge).toFixed(3))}</span> <span class="tag">ROI ${esc((Number(a.model.roi) * 100).toFixed(1))}%</span>${a.model.highRoi ? ' <span class="tag high">high-ROI</span>' : ''}`
      : '';
    const cat = (a.catalysts || []).map((c) => `<a href="${esc(c.url)}" target="_blank" rel="noopener">${esc(c.title)}</a>${c.source ? ` <span class="muted">(${esc(c.source)})</span>` : ''}`).join(' · ');
    return `<article class="msg ${dirCls}${a.model && a.model.highRoi ? ' hoi' : ''}" data-alert="${esc(a.id)}" data-topic="${esc(a.topic)}" data-ts="${esc(a.ts)}">
      <div class="row1"><span class="tick"><a href="${esc(a.kalshi_url || '#')}" target="_blank" rel="noopener">${esc(a.ticker)}</a></span>${topicTag(a.topic)}
        <span class="delta">${esc(Number(a.from).toFixed(2))} → ${esc(Number(a.to).toFixed(2))} (${sign}${esc(Number(a.delta).toFixed(2))})</span>
        <span class="tag">${esc(a.basis || '')}</span>${model}<span class="age">${esc(ageText(a.ts, nowIso))}</span></div>
      <div class="small">${esc(a.title || '')}</div>
      ${cat ? `<div class="cat">catalyst: ${cat}</div>` : ''}
      <div class="cat">${srcLink('market API', a.source_url || gh('data/live/alerts.json'))} · ${srcLink('Kalshi event', a.kalshi_url || 'https://kalshi.com')} · ${srcLink('alerts.json', gh('data/live/alerts.json'))}</div>
    </article>`;
  }
  function renderChatInline(a, nowIso) {
    const hoi = a.model && a.model.highRoi;
    return alertMessage(a, nowIso, { hoi });
  }

  // Per-topic chats: newest messages first, with a "show more" button.
  function setupChats(s) {
    const nowIso = s.meta && s.meta.generatedIso;
    const alerts = (s.alerts.items || []).slice().sort((x, y) => y.ts - x.ts);
    const topics = ['gas', 'elections', 'culture', 'crypto', 'golf'];
    dqa('.chatbox').forEach((box) => {
      const kind = box.getAttribute('data-chat'); // 'all' | 'roi'
      const topic = box.getAttribute('data-topic'); // topic or 'all'
      const feed = box.querySelector('.feed');
      if (!feed) return;
      let pool = kind === 'roi' ? alerts.filter((a) => a.model && a.model.highRoi) : alerts;
      if (topic && topic !== 'all') pool = pool.filter((a) => a.topic === topic);
      const PAGE = 25;
      let shown = 0;
      const more = box.querySelector('button.more');
      const draw = () => {
        const chunk = pool.slice(shown, shown + PAGE);
        if (!chunk.length && shown === 0) {
          feed.innerHTML = `<div class="empty">No ${kind === 'roi' ? 'high-ROI ' : ''}alerts for ${topic === 'all' ? 'any topic' : topic} in the committed snapshot.</div>`;
          if (more) more.style.display = 'none';
          return;
        }
        feed.insertAdjacentHTML('beforeend', chunk.map((a) => alertMessage(a, nowIso)).join(''));
        shown += chunk.length;
        if (more) more.style.display = shown >= pool.length ? 'none' : '';
        const cnt = box.querySelector('.count');
        if (cnt) cnt.textContent = `${shown} / ${pool.length}`;
      };
      draw();
      if (more) more.addEventListener('click', draw);
    });
  }

  // ------------------------------------------------------------- markets table
  function setupMarkets(s) {
    const body = $('marketRows');
    if (!body) return;
    const nowIso = s.meta && s.meta.generatedIso;
    const rows = s.markets || [];
    const topicSel = $('mTopic');
    const statusSel = $('mStatus');
    const search = $('mSearch');
    const sortSel = $('mSort');
    const table = () => {
      let out = rows.slice();
      const t = topicSel ? topicSel.value : 'all';
      const st = statusSel ? statusSel.value : 'all';
      const q = search ? search.value.trim().toLowerCase() : '';
      if (t !== 'all') out = out.filter((r) => r.topic === t);
      if (st !== 'all') out = out.filter((r) => r.status === st);
      if (q) out = out.filter((r) => (r.ticker + ' ' + (r.title || '') + ' ' + (r.event_title || '')).toLowerCase().includes(q));
      const key = sortSel ? sortSel.value : 'volume24h';
      out.sort((a, b) => {
        if (key === 'close_time') return String(a.close_time || '').localeCompare(String(b.close_time || ''));
        return (Number(b[key]) || 0) - (Number(a[key]) || 0);
      });
      const LIMIT = 150;
      const slice = out.slice(0, LIMIT);
      body.innerHTML = slice.map((r) => {
        const quote = (Number(r.yes_bid) > 0 && Number(r.yes_ask) > 0)
          ? `${Number(r.yes_bid).toFixed(2)} / ${Number(r.yes_ask).toFixed(2)}`
          : unverified;
        const res = r.result ? `<span class="pill ${esc(r.result === 'yes' ? 'yes' : 'no')}">${esc(r.result)}</span>` : '—';
        return `<tr data-ticker="${esc(r.ticker)}" data-topic="${esc(r.topic)}">
          <td><a href="${esc(r.kalshi_url || '#')}" target="_blank" rel="noopener"><b>${esc(r.ticker)}</b></a><div class="small muted">${esc(r.title || r.event_title || '')}</div></td>
          <td>${topicTag(r.topic)}</td>
          <td><span class="pill ${esc(r.status || '')}">${esc(r.status || '—')}</span></td>
          <td class="num">${quote}</td>
          <td class="num">${r.last === null || r.last === undefined ? unverified : esc(Number(r.last).toFixed(2))}</td>
          <td class="num">${Number.isFinite(Number(r.volume24h)) ? esc(Number(r.volume24h).toLocaleString()) : '—'}</td>
          <td class="num">${Number.isFinite(Number(r.open_interest)) ? esc(Number(r.open_interest).toLocaleString()) : '—'}</td>
          <td class="small">${esc(r.close_time ? String(r.close_time).slice(0, 16).replace('T', ' ') : '—')}</td>
          <td>${res}</td>
          <td class="src">${srcLink('market API', r.api_url || gh('data/live/markets.json'))} · ${srcLink('orderbook doc', 'https://docs.kalshi.com/api-reference/market/get-market-orderbook')}</td>
        </tr>`;
      }).join('') || `<tr><td colspan="10" class="empty">No markets match the filters.</td></tr>`;
      const note = $('mCount');
      if (note) note.textContent = `${slice.length} of ${out.length} matching markets (${rows.length} in the snapshot set)`;
    };
    [topicSel, statusSel, sortSel].forEach((el) => el && el.addEventListener('change', table));
    if (search) search.addEventListener('input', table);
    table();
  }

  // ------------------------------------------------------------- chart
  function chartState(s) {
    const tickers = s.history_tickers || [];
    const sel = $('cTicker');
    const alerts = s.alerts.items || [];
    return { tickers, sel, alerts };
  }
  function bucketSeconds(unit) {
    return unit === 's' ? 1 : unit === 'm' ? 60 : 3600;
  }
  function drawChart(s) {
    const canvas = $('priceChart');
    if (!canvas || typeof canvas.getContext !== 'function') return;
    const st = chartState(s);
    if (!st.sel) return;
    const ticker = st.sel.value;
    const unit = ($('cUnit') && $('cUnit').value) || 'm';
    const bucket = bucketSeconds(unit);
    const pts = (s.history && s.history[ticker]) || [];
    const width = canvas.width || 900;
    const height = canvas.height || 300;
    const ctx = canvas.getContext('2d');
    ctx.clearRect(0, 0, width, height);
    const padL = 44, padR = 14, padT = 12, padB = 26;
    const W = width - padL - padR, H = height - padT - padB;
    if (!pts.length) {
      ctx.fillStyle = '#93a0b8'; ctx.font = '12px system-ui'; ctx.fillText('No recorded observations for this market in the committed snapshot.', padL, padT + 20);
      return;
    }
    const idx = pts.map((p, i) => ({ t: Number(p[0]), last: Number(p[1]), bid: Number(p[2]), ask: Number(p[3]), i }));
    const t0 = idx[0].t, t1 = idx[idx.length - 1].t || t0 + 1;
    const x = (t) => padL + ((t - t0) / Math.max(1, t1 - t0)) * W;
    const y = (p) => padT + (1 - p) * H;
    // grid
    ctx.strokeStyle = '#263049'; ctx.lineWidth = 1; ctx.fillStyle = '#93a0b8'; ctx.font = '10px system-ui';
    for (const g of [0, 0.25, 0.5, 0.75, 1]) {
      ctx.beginPath(); ctx.moveTo(padL, y(g)); ctx.lineTo(width - padR, y(g)); ctx.stroke();
      ctx.fillText('$' + g.toFixed(2), 4, y(g) + 3);
    }
    // time axis ticks
    const ticks = 5;
    for (let k = 0; k <= ticks; k++) {
      const t = t0 + ((t1 - t0) * k) / ticks;
      ctx.fillText(new Date(t * 1000).toISOString().slice(11, 16), x(t) - 14, height - 8);
    }
    // alert markers for this ticker >= threshold
    const marks = st.alerts.filter((a) => a.ticker === ticker);
    for (const a of marks) {
      const t = Math.max(t0, Math.min(t1, Number(a.ts)));
      ctx.strokeStyle = a.direction === 'up' ? '#1ec98a' : '#ff5c6c';
      ctx.setLineDash([3, 3]);
      ctx.beginPath(); ctx.moveTo(x(t), padT); ctx.lineTo(x(t), padT + H); ctx.stroke();
      ctx.setLineDash([]);
      ctx.fillStyle = a.direction === 'up' ? '#1ec98a' : '#ff5c6c';
      ctx.beginPath(); ctx.arc(x(t), y(Math.max(0, Math.min(1, Number(a.to)))), 3.5, 0, Math.PI * 2); ctx.fill();
    }
    // bid/ask band
    ctx.strokeStyle = 'rgba(79,140,255,.45)'; ctx.lineWidth = 1;
    ctx.beginPath();
    idx.forEach((p, i) => { const v = p.ask > 0 && p.ask <= 1 ? p.ask : p.last; if (i === 0) ctx.moveTo(x(p.t), y(v)); else ctx.lineTo(x(p.t), y(v)); });
    ctx.stroke();
    ctx.strokeStyle = 'rgba(79,140,255,.25)';
    ctx.beginPath();
    idx.forEach((p, i) => { const v = p.bid > 0 && p.bid < 1 ? p.bid : p.last; if (i === 0) ctx.moveTo(x(p.t), y(v)); else ctx.lineTo(x(p.t), y(v)); });
    ctx.stroke();
    // last price line
    ctx.strokeStyle = '#e6ebf5'; ctx.lineWidth = 1.6;
    ctx.beginPath();
    idx.forEach((p, i) => { if (i === 0) ctx.moveTo(x(p.t), y(Math.max(0, Math.min(1, p.last)))); else ctx.lineTo(x(p.t), y(Math.max(0, Math.min(1, p.last)))); });
    ctx.stroke();
    const meta = $('cMeta');
    if (meta) {
      const span = (t1 - t0);
      meta.innerHTML = `${esc(ticker)} · ${pts.length} recorded observations · span ${(span / 3600).toFixed(1)} h · bucket axis: ${esc(unit === 's' ? 'seconds' : unit === 'm' ? 'minutes' : 'hours')} · ${marks.length} alert marker(s) ≥ $0.10 · ${srcLink('history source (engine-state.json)', gh('data/live/engine-state.json'))} · ${srcLink('candlesticks doc', 'https://docs.kalshi.com/api-reference/market/get-market-candlesticks')}`;
    }
    const latest = $('cLatest');
    if (latest) {
      const last = idx[idx.length - 1];
      latest.innerHTML = `<b>${esc(ticker)}</b> latest observation: last <span class="mono">${esc(last.last.toFixed(2))}</span> · yes bid <span class="mono">${last.bid > 0 ? esc(last.bid.toFixed(2)) : '—'}</span> · yes ask <span class="mono">${last.ask > 0 ? esc(last.ask.toFixed(2)) : '—'}</span> · at <span class="mono">${esc(new Date(last.t * 1000).toISOString().slice(0, 16))}Z</span> (${esc(ageText(last.t, s.meta && s.meta.generatedIso))})`;
    }
  }
  function renderLiquidity(s) {
    const box = $('ladder');
    if (!box) return;
    const sel = $('cTicker');
    const ticker = sel ? sel.value : null;
    const ob = (s.orderbooks && s.orderbooks[ticker]) || null;
    if (!ob) {
      box.innerHTML = `<div class="empty">No order book snapshot captured for <span class="mono">${esc(ticker || '')}</span> in data/live/orderbooks.json (the collector stores books for alert markets and top-dollar watch markets only). ${srcLink('orderbook doc', 'https://docs.kalshi.com/api-reference/market/get-market-orderbook')}</div>`;
      return;
    }
    const rows = [];
    const yes = (ob.yesBids || []).slice(0, 8);
    const no = (ob.noBids || []).slice(0, 8);
    const maxCount = Math.max(1, ...yes.map((r) => Number(r.count) || 0), ...no.map((r) => Number(r.count) || 0));
    const label = $('ladderMeta');
    if (label) label.innerHTML = `Order book captured ${esc(utc(ob.fetchedIso))} (${esc(ageText(ob.fetchedAt, s.meta && s.meta.generatedIso))}) · best YES bid <b>${esc(ob.bestYesBid)}</b> · implied YES ask <b>${esc(ob.impliedYesAsk)}</b> · best NO bid <b>${esc(ob.bestNoBid)}</b> · contracts available at each price shown as the bar width (max ${esc(maxCount)}) · ${srcLink('orderbook API', ob.source_url || 'https://docs.kalshi.com/api-reference/market/get-market-orderbook')} · ${srcLink('orderbooks.json', gh('data/live/orderbooks.json'))}`;
    const row = (side, r) => `<div class="lrow"><span class="px">${side === 'yes' ? 'YES' : 'NO'} ${esc(Number(r.price).toFixed(2))}</span><span class="bar-${side}" style="width:${Math.max(2, Math.round((Number(r.count) / maxCount) * 100))}%"></span><span class="ct">${esc(Number(r.count).toLocaleString())}</span></div>`;
    rows.push('<div class="ladder">');
    rows.push(`<div class="small muted" style="margin:4px 0">YES bids (price · contracts)</div>`);
    rows.push(yes.map((r) => row('yes', r)).join('') || '<div class="empty">No YES bids in the snapshot.</div>');
    rows.push(`<div class="small muted" style="margin:8px 0 4px">NO bids (price · contracts)</div>`);
    rows.push(no.map((r) => row('no', r)).join('') || '<div class="empty">No NO bids in the snapshot.</div>');
    rows.push('</div>');
    box.innerHTML = rows.join('');
  }
  function setupChart(s) {
    const sel = $('cTicker');
    if (!sel) return;
    const tickers = (s.history_tickers || []).slice().sort((a, b) => {
      const ta = (s.alerts.items || []).find((x) => x.ticker === a);
      const tb = (s.alerts.items || []).find((x) => x.ticker === b);
      return (tb ? tb.ts : 0) - (ta ? ta.ts : 0);
    });
    sel.innerHTML = tickers.map((t) => `<option value="${esc(t)}">${esc(t)}</option>`).join('') || '<option value="">no recorded history</option>';
    const unit = $('cUnit');
    if (unit) unit.value = 'm';
    const redraw = () => { drawChart(s); renderLiquidity(s); };
    sel.addEventListener('change', redraw);
    if (unit) unit.addEventListener('change', redraw);
    redraw();
    // Optional live orderbook refresh via the relay proxy (adds rows, never overwrites the snapshot).
    const btn = $('cRefresh');
    if (btn) btn.addEventListener('click', async () => {
      const ticker = sel.value;
      const out = $('cRefreshOut');
      if (!ticker || typeof fetch !== 'function') return;
      if (out) out.textContent = 'fetching…';
      try {
        const r = await fetch('https://zencoryx1-kalshi-relay.vercel.app/api/kalshi/markets/' + encodeURIComponent(ticker) + '/orderbook?depth=10', { cache: 'no-store' });
        const j = await r.json();
        if (!r.ok) throw new Error('relay status ' + r.status);
        if (out) out.innerHTML = `<div class="notice ok small">Live relay orderbook response received for <span class="mono">${esc(ticker)}</span> (verbatim JSON keys: ${esc(Object.keys(j).join(', '))}). ${srcLink('relay URL', 'https://zencoryx1-kalshi-relay.vercel.app/api/kalshi/markets/' + encodeURIComponent(ticker) + '/orderbook?depth=10')} · ${srcLink('official doc', 'https://docs.kalshi.com/api-reference/market/get-market-orderbook')}</div>`;
      } catch (e) {
        if (out) out.innerHTML = `<div class="notice warn small">Live relay refresh failed (${esc(String((e && e.message) || e).slice(0, 140))}). The committed snapshot above remains the displayed source.</div>`;
      }
    });
  }

  // ------------------------------------------------------------- resolutions
  function setupResolutions(s) {
    const body = $('resRows');
    if (!body) return;
    const items = (s.resolutions.items || []).slice().sort((a, b) => (b.resolvedAt || 0) - (a.resolvedAt || 0));
    const filter = $('resFilter');
    const search = $('resSearch');
    const draw = () => {
      let out = items.slice();
      if (filter && filter.value !== 'all') out = out.filter((r) => String(r.result).toLowerCase() === filter.value);
      if (search && search.value.trim()) {
        const q = search.value.trim().toLowerCase();
        out = out.filter((r) => (r.ticker + ' ' + (r.title || '') + ' ' + r.topic).toLowerCase().includes(q));
      }
      const LIMIT = 200;
      const slice = out.slice(0, LIMIT);
      body.innerHTML = slice.map((r) => {
        const yes = String(r.result).toLowerCase() === 'yes';
        return `<tr data-ticker="${esc(r.ticker)}" data-result="${yes ? 'yes' : 'no'}">
          <td><a href="${esc(r.kalshi_url || '#')}" target="_blank" rel="noopener"><b>${esc(r.ticker)}</b></a><div class="small muted">${esc(r.title || '')}</div></td>
          <td>${topicTag(r.topic)}</td>
          <td><span class="pill ${yes ? 'yes' : 'no'}">${esc(r.result)}</span></td>
          <td class="num">${r.settlementValue === null || r.settlementValue === undefined ? unverified : esc(r.settlementValue)}</td>
          <td class="small">${esc(r.settlementTs ? String(r.settlementTs).slice(0, 16).replace('T', ' ') : '—')}</td>
          <td class="small">${esc(r.resolvedAt ? utc(new Date(r.resolvedAt * 1000).toISOString()) : '—')}</td>
          <td class="small">${esc(r.firstTrackedAt ? utc(new Date(r.firstTrackedAt * 1000).toISOString()) : '—')}</td>
          <td class="src">${srcLink('market API', r.source_url || gh('data/live/resolutions.json'))} · ${srcLink('resolutions.json', gh('data/live/resolutions.json'))}</td>
        </tr>`;
      }).join('') || `<tr><td colspan="8" class="empty">No resolutions match the filters.</td></tr>`;
      const cnt = $('resCount');
      if (cnt) cnt.textContent = `${slice.length} of ${out.length} resolutions (${items.length} tracked)`;
    };
    if (filter) filter.addEventListener('change', draw);
    if (search) search.addEventListener('input', draw);
    draw();
  }

  // ------------------------------------------------------------- portfolio
  function setupPortfolio(s) {
    const sumRows = $('pfSummary');
    const stratRows = $('pfStrategies');
    const brkRows = $('pfBreakdown');
    const posRows = $('pfOpen');
    const closedRows = $('pfClosed');
    const p = s.portfolio || {};
    const sum = p.summary || {};
    const pfSrc = srcLink('portfolio.json', gh('data/live/portfolio.json'));
    if (sumRows) {
      const rows = [
        ['Starting cash (SIMULATED)', fmt$(sum.start)],
        ['Cash', fmt$(sum.cash)],
        ['Equity', fmt$(sum.equity)],
        ['Realized P&L', fmt$(sum.realizedPnl)],
        ['Unrealized P&L', fmt$(sum.unrealizedPnl)],
        ['Open positions', sum.openPositions],
        ['Open cost', fmt$(sum.openCost)],
        ['Open value', fmt$(sum.openValue)],
        ['Closed trades', sum.closedTrades],
        ['Win rate', sum.winRate === null || sum.winRate === undefined ? unverified : (Number(sum.winRate) * 100).toFixed(1) + '%'],
        ['Total return %', sum.totalReturnPct === null || sum.totalReturnPct === undefined ? unverified : (Number(sum.totalReturnPct) * 100).toFixed(2) + '%'],
      ];
      sumRows.innerHTML = rows.map(([k, v]) => `<tr><td>${esc(k)}</td><td class="num">${v === null || v === undefined ? unverified : esc(v)}</td><td class="src">${pfSrc} · ${srcLink('desk-core docs', 'https://github.com/itchywonton558-del/Zencoryx1/blob/main/lib/desk-core.mjs')}</td></tr>`).join('');
    }
    if (stratRows) {
      const bs = p.byStrategy || {};
      const names = Object.fromEntries((s.strategies.strategies || []).map((x) => [x.id, x]));
      stratRows.innerHTML = Object.entries(bs).map(([id, v]) => {
        const meta = names[id] || {};
        return `<tr><td><b>${esc(meta.name || id)}</b><div class="small muted">${esc(meta.tradeType || '')} · ${esc(id)}</div></td>
          <td class="num">${esc(v.openPositions)}</td><td class="num">${esc(v.closedTrades)}</td>
          <td class="num ${v.realizedPnl > 0 ? 'pos' : v.realizedPnl < 0 ? 'neg' : ''}">${fmt$(v.realizedPnl)}</td>
          <td class="num">${fmt$(v.unrealizedPnl)}</td><td class="num">${fmt$(v.equity)}</td>
          <td class="num">${v.winRate === null ? '—' : (Number(v.winRate) * 100).toFixed(0) + '%'}</td>
          <td class="src">${pfSrc} · ${srcLink('strategies.json', gh('data/live/strategies.json'))}</td></tr>`;
      }).join('') || `<tr><td colspan="8" class="empty">No strategy records in the snapshot.</td></tr>`;
    }
    if (brkRows) {
      const rows = (p.breakdown || []).filter((b) => b.kind !== 'strategy_topic');
      brkRows.innerHTML = rows.map((b) => `<tr><td>${esc(b.kind)}</td><td>${esc(b.key)}</td><td class="num">${esc(b.trades)}</td><td class="num">${esc(b.wins)}–${esc(b.losses)}</td><td class="num ${b.pnl > 0 ? 'pos' : b.pnl < 0 ? 'neg' : ''}">${fmt$(b.pnl)}</td><td class="num">${b.winRate === null ? '—' : (Number(b.winRate) * 100).toFixed(0) + '%'}</td><td class="num">${Number.isFinite(b.roi) ? (Number(b.roi) * 100).toFixed(1) + '%' : '—'}</td><td class="src">${pfSrc} · ${srcLink('trade categorization', 'https://github.com/itchywonton558-del/Zencoryx1/blob/main/lib/desk-core.mjs')}</td></tr>`).join('') || `<tr><td colspan="8" class="empty">No breakdown rows.</td></tr>`;
    }
    if (posRows) {
      const pos = (p.openPositions || []).slice().sort((a, b) => (b.openedAt || 0) - (a.openedAt || 0));
      posRows.innerHTML = pos.slice(0, 200).map((t) => `<tr>
        <td><b>${esc(t.ticker)}</b><div class="small muted">${esc(t.title || '')}</div></td>
        <td>${topicTag(t.topic)}</td><td class="small">${esc(t.strategy)}</td>
        <td><span class="pill ${t.side === 'yes' ? 'yes' : 'no'}">${esc(t.side)}</span></td>
        <td class="num">${esc(t.contracts)} × ${fmt$(t.entryPrice)}</td><td class="num">${fmt$(t.cost)}</td>
        <td class="small">${esc(t.openedIso ? String(t.openedIso).slice(0, 16).replace('T', ' ') : '—')}</td>
        <td class="src">${pfSrc} · ${srcLink('market API', 'https://external-api.demo.kalshi.co/trade-api/v2/markets/' + encodeURIComponent(t.ticker))}</td></tr>`).join('') || `<tr><td colspan="8" class="empty">No open paper positions.</td></tr>`;
    }
    if (closedRows) {
      const cl = p.closedTrades || [];
      closedRows.innerHTML = cl.slice().reverse().map((t) => `<tr>
        <td><b>${esc(t.ticker)}</b><div class="small muted">${esc(t.title || '')}</div></td><td>${topicTag(t.topic)}</td>
        <td class="small">${esc(t.strategy)}</td><td><span class="pill ${t.side === 'yes' ? 'yes' : 'no'}">${esc(t.side)}</span></td>
        <td class="num">${esc(t.contracts)} × ${fmt$(t.entryPrice)}</td><td class="num">${fmt$(t.exitPrice)}</td>
        <td class="num ${Number(t.pnl) > 0 ? 'pos' : Number(t.pnl) < 0 ? 'neg' : ''}">${fmt$(t.pnl)}</td>
        <td class="small">${esc(t.closedIso ? String(t.closedIso).slice(0, 16).replace('T', ' ') : (t.resolvedIso || '—'))}</td>
        <td class="src">${pfSrc}</td></tr>`).join('') || `<tr><td colspan="9" class="empty">No closed paper trades yet.</td></tr>`;
    }
  }

  // ------------------------------------------------------------- strategies + robustness lab
  function verdictBadge(v) {
    const map = { 'PROVISIONALLY SUPPORTED': 'ok', 'NOT ROBUST': 'warn', 'NOT TESTABLE': 'warn', 'NOT SUPPORTED': 'fail', 'INSUFFICIENT_SAMPLE': 'warn', 'PROMISING_LOW_N': 'warn', 'REJECTED': 'fail' };
    return `<span class="badge ${map[v] || ''}">${esc(v || '—')}</span>`;
  }
  function renderRobustnessLab(s) {
    const box = $('labVerdicts');
    const lab = s.robustnessLab;
    if (!box || !lab) return;
    const rows = Object.entries(lab.results).map(([k, r]) => `<tr>
      <td><b>${esc(k)}</b>${r.mode === 'all' ? ' <span class="tag">all signals (secondary)</span>' : ''}</td>
      <td>${verdictBadge(r.verdict)}</td>
      <td class="num ${r.total_pnl > 0 ? 'pos' : r.total_pnl < 0 ? 'neg' : ''}">${fmt$(r.total_pnl)}</td>
      <td class="num">${fmt$(r.mean_pnl)}</td><td class="num">${esc(r.n)}</td><td class="num">${esc(r.n_events)}</td>
      <td class="num">${r.win_rate === null ? '—' : (Number(r.win_rate) * 100).toFixed(0) + '%'}</td>
      <td class="num">${esc(r.permutation.p_value)}</td>
      <td class="num">[${esc(r.bootstrap.ci95[0])}, ${esc(r.bootstrap.ci95[1])}]</td>
      <td class="num">${esc(r.positive_folds)}/4</td>
      <td class="num">${fmt$(r.stress.slip_0_02_pnl)}</td>
      <td class="num">${fmt$(r.stress.fee_x1_5_pnl)}</td>
      <td class="src">${srcLink('robustness-lab.json', gh('data/session-3bd8709b/robustness-lab.json'))}</td></tr>`).join('');
    box.innerHTML = rows;
    const gates = $('labGates');
    if (gates) {
      gates.innerHTML = Object.entries(lab.results).map(([k, r]) => `<tr><td><b>${esc(k)}</b></td>
        <td class="matrix">${r.power.ok ? '<span class="yes">PASS</span>' : '<span class="no">FAIL</span>'}</td>
        <td class="matrix">${r.gates.permutation ? '<span class="yes">PASS</span>' : '<span class="no">FAIL</span>'}</td>
        <td class="matrix">${r.gates.bootstrap ? '<span class="yes">PASS</span>' : '<span class="no">FAIL</span>'}</td>
        <td class="matrix">${r.gates.walk_forward ? '<span class="yes">PASS</span>' : '<span class="no">FAIL</span>'}</td>
        <td class="matrix">${r.gates.cost_stress ? '<span class="yes">PASS</span>' : '<span class="no">FAIL</span>'}</td>
        <td class="matrix">${r.gates.fee_stress ? '<span class="yes">PASS</span>' : '<span class="no">FAIL</span>'}</td>
        <td class="src">${srcLink('pre-registered rules', gh('scripts/robustness-lab/HYPOTHESIS.md'))}</td></tr>`).join('');
    }
    const meta = $('labMeta');
    if (meta) {
      meta.innerHTML = `Pre-registered in <a href="${gh('scripts/robustness-lab/HYPOTHESIS.md')}" target="_blank" rel="noopener">scripts/robustness-lab/HYPOTHESIS.md</a> at commit <span class="mono">${esc((lab.preregistration.committed_before_first_run || '').slice(0, 7))}</span> before the runner first executed (commit order is in the git history of this branch). Dataset: ${esc(lab.dataset.settled_markets)} settled demo markets, ${esc(lab.dataset.bars_valid)} valid bars of ${esc(lab.dataset.bars_total)} · ${esc(lab.dataset.earliest_settlement)} → ${esc(lab.dataset.latest_settlement)} · ${srcLink('history-dataset.json', gh('docs/strategy-lab/data/history-dataset.json'))} · fees: ${srcLink('official Kalshi fee schedule (effective ' + lab.parameters.fee_schedule.effective + ')', lab.parameters.fee_schedule.url)} · contracts per trade ${esc(lab.parameters.contracts_per_trade)} · reps ${esc(lab.parameters.reps.permutation)} / seed ${esc(lab.parameters.seeds.permutation)} (permutation), ${esc(lab.parameters.reps.bootstrap)} / seed ${esc(lab.parameters.seeds.bootstrap)} (bootstrap).`;
    }
  }
  function renderStrategyLab(s) {
    const body = $('stratLabRows');
    const lab = s.strategyLab;
    if (!body || !lab) return;
    body.innerHTML = (lab.hypotheses || []).map((h) => `<tr>
      <td><b>${esc(h.id)}</b></td><td>${esc(h.name)}</td><td>${verdictBadge(h.verdict)}</td>
      <td class="num ${h.realized_pnl > 0 ? 'pos' : h.realized_pnl < 0 ? 'neg' : ''}">${h.realized_pnl === null || h.realized_pnl === undefined ? '—' : fmt$(h.realized_pnl)}</td>
      <td class="num">${h.trades === null || h.trades === undefined ? '—' : esc(h.trades)}</td>
      <td class="num">${h.permutation_p === null || h.permutation_p === undefined ? '—' : esc(Number(h.permutation_p).toFixed(3))}</td>
      <td class="src">${srcLink('strategy-lab report.json', gh('data/strategy-lab/report.json'))} · ${srcLink('HYPOTHESIS.md', gh('data/strategy-lab/HYPOTHESIS.md'))}</td></tr>`).join('');
  }
  function renderStrategies(s) {
    const body = $('strategyRows');
    if (!body) return;
    const items = s.strategies.strategies || [];
    const stats = s.strategies.stats || {};
    body.innerHTML = items.map((x) => {
      const st = stats[x.id] || {};
      return `<tr><td><b>${esc(x.name)}</b><div class="small muted">${esc(x.id)} · ${esc(x.tradeType)}</div></td>
        <td class="small">${esc(x.trigger)}</td><td class="small">${esc(x.entry)}</td><td class="small">${esc(x.exit)}</td>
        <td class="small">${esc(x.sizing)}</td>
        <td class="num ${st.realizedPnl > 0 ? 'pos' : st.realizedPnl < 0 ? 'neg' : ''}">${st.realizedPnl === undefined ? '—' : fmt$(st.realizedPnl)}</td>
        <td class="num">${st.openPositions === undefined ? '—' : esc(st.openPositions)}</td>
        <td class="src">${srcLink('strategies.json', gh('data/live/strategies.json'))}</td></tr>`;
    }).join('') || `<tr><td colspan="8" class="empty">No strategies recorded.</td></tr>`;
  }

  // ------------------------------------------------------------- demo account + safety gates
  function renderDemo(s) {
    const modeBox = $('demoMode');
    const acc = s.demoAccount || {};
    const tr = s.demoTrades || {};
    if (modeBox) {
      const mode = acc.mode || tr.mode || 'unknown';
      const cls = mode === 'live' ? 'live' : mode === 'read-only' ? 'ro' : 'dry';
      const ex = acc.execution || tr.execution || {};
      const lim = tr.limits || {};
      modeBox.innerHTML = `<span class="badge ${cls}">${esc(String(mode).toUpperCase())}</span> Snapshot <b>${esc(acc.generated_at || tr.generated_at || '—')}</b> · execution.requested <b>${esc(ex.requested ?? '—')}</b> · accountStateOk <b>${esc(ex.accountStateOk ?? '—')}</b> · room <b>${esc(ex.room ?? '—')}</b> · position cap <b>${esc(lim.maxOpenDemoPositions ?? '—')}</b> · blocked candidates <b>${esc((tr.blocked || acc.blocked || []).length)}</b> · ${srcLink('demo-account.json', gh('data/live/demo-account.json'))} · ${srcLink('demo-trades.json', gh('data/live/demo-trades.json'))}`;
    }
    const gateRows = $('demoGates');
    if (gateRows) {
      // Schema from main's dc730210 merged runner (evaluateAccountState / limitRoom /
      // signalFreshness / quoteFreshness / availableSize) — fields are read verbatim,
      // absent fields render as an em dash rather than a guessed value.
      const lim = tr.limits || {};
      const ex = acc.execution || tr.execution || {};
      const blocked = (tr.blocked || acc.blocked || []);
      const reasons = {};
      for (const b of blocked) for (const r of (b.reasons || [])) reasons[r] = (reasons[r] || 0) + 1;
      const rows = [
        ['execution.requested', String(ex.requested ?? '—')],
        ['execution.accountStateOk (fail-closed read gate)', String(ex.accountStateOk ?? '—')],
        ['execution.accountStateErrors', (ex.accountStateErrors || []).join(', ') || '—'],
        ['execution.openPositions / restingOrders', `${ex.openPositions ?? '—'} / ${ex.restingOrders ?? '—'}`],
        ['execution.dailyOrdersToday', String(ex.dailyOrdersToday ?? '—')],
        ['execution.room / positionRoom / dailyRoom', `${ex.room ?? '—'} / ${ex.positionRoom ?? '—'} / ${ex.dailyRoom ?? '—'}`],
        ['execution.blocked', String(ex.blocked ?? '—')],
        ['reads {balance, positions, orders}', JSON.stringify(acc.reads || {})],
        ['limits.maxOpenDemoPositions / maxDailyOrders / maxOrdersPerRun', `${lim.maxOpenDemoPositions ?? '—'} / ${lim.maxDailyOrders ?? '—'} / ${lim.maxOrdersPerRun ?? '—'}`],
        ['limits.maxSignalAgeSeconds / maxQuoteAgeSeconds', `${lim.maxSignalAgeSeconds ?? '—'} / ${lim.maxQuoteAgeSeconds ?? '—'}`],
        ['limits.contractsPerOrder / maxSpread / price bounds', `${lim.contractsPerOrder ?? '—'} / ${lim.maxSpread ?? '—'} / ${lim.minYesPrice ?? '—'}–${lim.maxYesPrice ?? '—'}`],
        ['blocked candidates recorded (this snapshot)', String(blocked.length)],
        ['no-trade reasons (counts)', JSON.stringify(reasons)],
      ];
      gateRows.innerHTML = rows.map(([k, v]) => `<tr><td>${esc(k)}</td><td class="mono">${esc(v)}</td><td class="src">${srcLink('demo-account.json', gh('data/live/demo-account.json'))} · ${srcLink('demo-trades.json', gh('data/live/demo-trades.json'))} · ${srcLink('Create Order V2 doc', 'https://docs.kalshi.com/api-reference/orders/create-order-v2')}</td></tr>`).join('');
    }
    const ledgerBody = $('demoLedger');
    if (ledgerBody) {
      const led = (tr.ledger || []).slice().reverse();
      ledgerBody.innerHTML = led.map((e) => {
        const q = e.quote || {};
        return `<tr>
        <td class="small">${esc(e.iso ? String(e.iso).slice(0, 16).replace('T', ' ') : '—')}</td>
        <td class="small">${esc(e.strategy)}</td>
        <td class="small"><a href="${esc((e.sources && e.sources.kalshi_event) || '#')}" target="_blank" rel="noopener">${esc(e.ticker)}</a></td>
        <td>${esc(e.economic_side ? String(e.economic_side).toUpperCase() : '—')} <span class="small muted">(${esc(e.book_side)})</span></td>
        <td class="num">${Number.isFinite(Number(e.yes_price)) ? fmt$(e.yes_price) : '—'}</td>
        <td class="num">${esc(e.count)}</td>
        <td class="num">${esc(q.available ?? '—')}</td>
        <td class="small"><b>${esc(e.status)}</b></td>
        <td class="small">${esc(q.source || e.lane_policy || '—')}</td>
        <td class="src">${srcLink('market API', (e.sources && e.sources.market) || gh('data/live/demo-trades.json'))} · ${srcLink('order docs', (e.sources && e.sources.order_docs) || 'https://docs.kalshi.com/api-reference/orders/create-order-v2')}</td></tr>`;
      }).join('') || `<tr><td colspan="10" class="empty">Ledger empty.</td></tr>`;
    }
    const attr = $('demoAttribution');
    if (attr) {
      const by = (acc.attribution && acc.attribution.by_strategy) || {};
      attr.innerHTML = Object.entries(by).map(([k, v]) => `<tr><td>${esc(k)}</td><td class="num">${esc(v.orders)}</td><td class="num">${esc(v.filled)}</td><td class="num">${esc(v.unfilled)}</td><td class="num">${esc(v.errors)}</td><td class="num">${esc(v.contracts)}</td><td class="src">${srcLink('demo-account.json', gh('data/live/demo-account.json'))}</td></tr>`).join('') || `<tr><td colspan="7" class="empty">No ledger entries.</td></tr>`;
    }
  }

  // ------------------------------------------------------------- per-topic panels
  function setupTopicPage(s, topic) {
    const alerts = (s.alerts.items || []).filter((a) => a.topic === topic).sort((x, y) => y.ts - x.ts);
    const markets = (s.markets || []).filter((m) => m.topic === topic);
    const res = (s.resolutions.items || []).filter((r) => r.topic === topic);
    const nowIso = s.meta && s.meta.generatedIso;
    const kpi = $('topicKpis');
    if (kpi) {
      const hoi = alerts.filter((a) => a.model && a.model.highRoi).length;
      kpi.innerHTML = [
        ['Swing alerts ≥ $0.10', alerts.length],
        ['High-ROI (heuristic)', hoi],
        ['Markets shown', markets.length],
        ['Resolutions tracked', res.length],
      ].map(([k, v]) => `<div class="k"><label>${esc(k)}</label><b>${esc(v)}</b></div>`).join('');
    }
    const feed = $('topicAlerts');
    if (feed) {
      feed.innerHTML = alerts.slice(0, 150).map((a) => alertMessage(a, nowIso)).join('') || `<div class="empty">No alerts for ${esc(topic)} in the committed snapshot.</div>`;
    }
    const mrows = $('topicMarkets');
    if (mrows) {
      mrows.innerHTML = markets.slice().sort((a, b) => (Number(b.volume24h) || 0) - (Number(a.volume24h) || 0)).slice(0, 120).map((r) => `<tr>
        <td><a href="${esc(r.kalshi_url || '#')}" target="_blank" rel="noopener"><b>${esc(r.ticker)}</b></a><div class="small muted">${esc(r.title || r.event_title || '')}</div></td>
        <td><span class="pill ${esc(r.status || '')}">${esc(r.status || '—')}</span></td>
        <td class="num">${Number(r.yes_bid) > 0 && Number(r.yes_ask) > 0 ? esc(Number(r.yes_bid).toFixed(2)) + ' / ' + esc(Number(r.yes_ask).toFixed(2)) : unverified}</td>
        <td class="num">${Number.isFinite(Number(r.volume24h)) ? esc(Number(r.volume24h).toLocaleString()) : '—'}</td>
        <td class="small">${esc(r.close_time ? String(r.close_time).slice(0, 16).replace('T', ' ') : '—')}</td>
        <td class="src">${srcLink('market API', r.api_url || gh('data/live/markets.json'))}</td></tr>`).join('') || `<tr><td colspan="6" class="empty">No markets shown for ${esc(topic)}.</td></tr>`;
    }
    const rrows = $('topicRes');
    if (rrows) {
      rrows.innerHTML = res.slice().sort((a, b) => (b.resolvedAt || 0) - (a.resolvedAt || 0)).map((r) => `<tr>
        <td><a href="${esc(r.kalshi_url || '#')}" target="_blank" rel="noopener"><b>${esc(r.ticker)}</b></a><div class="small muted">${esc(r.title || '')}</div></td>
        <td><span class="pill ${String(r.result).toLowerCase() === 'yes' ? 'yes' : 'no'}">${esc(r.result)}</span></td>
        <td class="small">${esc(r.resolvedAt ? utc(new Date(r.resolvedAt * 1000).toISOString()) : '—')}</td>
        <td class="src">${srcLink('market API', r.source_url || gh('data/live/resolutions.json'))}</td></tr>`).join('') || `<tr><td colspan="4" class="empty">No resolutions tracked for ${esc(topic)}.</td></tr>`;
    }
  }

  async function main() {
    const page = (document.body && document.body.getAttribute('data-page')) || '';
    if (page === 'session-index') return;
    const s = await loadSnapshot();
    if (!s) {
      dqa('.kpi, .chatbox .feed, #marketRows, #resRows, #pfSummary, #labVerdicts').forEach((el) => { if (el) el.innerHTML = '<div class="empty">Snapshot data/snapshot.json unavailable — run node scripts/robustness-lab/build-desk-snapshot.mjs.</div>'; });
      return;
    }
    if (page === 'desk') {
      renderKpis(s);
      setupChats(s);
      setupChart(s);
      setupMarkets(s);
      setupResolutions(s);
      setupPortfolio(s);
      renderRobustnessLab(s);
      renderStrategyLab(s);
      renderStrategies(s);
      renderDemo(s);
      liveAccount();
    } else if (page === 'topics') {
      setupTopicPage(s, document.body.getAttribute('data-topic'));
    } else if (page === 'resolutions') {
      setupResolutions(s);
    } else if (page === 'portfolio') {
      setupPortfolio(s);
    } else if (page === 'strategies') {
      renderRobustnessLab(s);
      renderStrategyLab(s);
      renderStrategies(s);
      setupPortfolio(s);
    } else if (page === 'demo') {
      renderDemo(s);
      liveAccount();
    } else if (page === 'flagged') {
      // static rows; nothing dynamic
    }
  }

  if (typeof document !== 'undefined') {
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', main);
    else main();
  }
})();

(() => {
  'use strict';
  const TOPICS = { gas: 'Gas prices', elections: 'Elections', culture: 'Culture', crypto: 'Crypto', golf: 'Golf' };
  const DOCS = { markets: 'https://docs.kalshi.com/api-reference/market/get-markets', events: 'https://docs.kalshi.com/api-reference/events/get-events', orderbook: 'https://docs.kalshi.com/api-reference/market/get-market-orderbook', lifecycle: 'https://docs.kalshi.com/getting_started/market_lifecycle', keys: 'https://docs.kalshi.com/getting_started/api_keys', fees: 'https://kalshi.com/fee-schedule' };
  const $ = (id) => document.getElementById(id);
  const page = document.body.dataset.page || 'index', topic = document.body.dataset.topic || null;
  let mode = 'live', report = null, windowSeconds = 3600, selectedTicker = null;
  const fmt = (n, digits = 2) => n == null || !Number.isFinite(Number(n)) ? '' : Number(n).toFixed(digits);
  const dollars = (n) => n == null || !Number.isFinite(Number(n)) ? '' : `$${Number(n).toFixed(2)}`;
  const price = (n) => n == null || !Number.isFinite(Number(n)) ? '' : `$${Number(n).toFixed(4)}`;
  const time = (n) => n == null ? '' : new Date(n * 1000).toISOString().replace('T', ' ').replace('.000Z', ' UTC');
  const shortTime = (n) => n == null ? '' : new Date(n * 1000).toISOString().slice(11, 19);
  const source = (url, label = 'Official source') => { const a = document.createElement('a'); a.href = url || DOCS.markets; a.target = '_blank'; a.rel = 'noopener noreferrer'; a.textContent = label; return a; };
  const node = (tag, text = '', cls = '') => { const e = document.createElement(tag); if (text !== '') e.textContent = text; if (cls) e.className = cls; return e; };
  const cell = (row, value, cls = '') => { const td = row.insertCell(); if (value instanceof Node) td.append(value); else td.textContent = value == null ? '' : String(value); if (cls) td.className = cls; return td; };
  const clear = (id) => { const e = $(id); if (e) e.replaceChildren(); return e; };
  const empty = (id, text) => { const e = clear(id); if (e) e.append(node('div', text, 'empty')); };
  const safeUrl = (url) => typeof url === 'string' && /^https:\/\//i.test(url) ? url : null;
  const marketSource = (m) => mode === 'fixture' ? DOCS.markets : safeUrl(m.sourceUrl) || DOCS.markets;
  const orderbookSource = (m) => mode === 'fixture' ? DOCS.orderbook : safeUrl(m.orderbookUrl) || DOCS.orderbook;
  const marketLink = (m) => source(marketSource(m), mode === 'fixture' ? 'Schema only (fixture)' : 'Kalshi API');
  const eventLink = (m) => mode === 'fixture' || !safeUrl(m.eventUrl) ? null : source(m.eventUrl, 'Kalshi event');
  function topicFilter(rows) { return topic ? rows.filter((r) => r.topic === topic) : rows; }
  function uniqueAlerts(rows) { const out = new Map(); for (const a of rows) { const key = `${a.ticker}|${a.ts}`, prior = out.get(key); if (!prior || (a.basis === 'last_price' && prior.basis !== 'last_price')) out.set(key, a); } return [...out.values()]; }
  function status() {
    const e = $('status'); if (!e) return;
    if (!report) { e.textContent = 'No report loaded. Live values are unverified; no data is inferred.'; return; }
    if (mode === 'fixture') e.textContent = `SYNTHETIC FIXTURE · ${report.generatedIso || ''} · deterministic demonstration only, not Kalshi observations or account activity.`;
    else if (report.status === 'not_run') e.textContent = 'LIVE NOT RUN YET · public demo data and account performance are unverified. Select Fixture to inspect the deterministic demonstration.';
    else e.textContent = `PUBLIC DEMO ${String(report.status).toUpperCase()} · attempted ${report.generatedIso || ''} · successful observation runs ${report.runCount || 0} · ${report.errors?.length || 0} warnings · no authenticated orders by default.`;
  }
  function kpis() {
    const e = $('kpis'); if (!e || !report) return; e.replaceChildren();
    const live = mode === 'live' && report.status !== 'not_run';
    const tracked = topicFilter(report.markets || []).length, alerts = uniqueAlerts(topicFilter(report.alerts || [])).length, closed = topicFilter(report.closed || []).length;
    const items = [ ['Tracked markets', live || mode === 'fixture' ? tracked : 'Not run', mode === 'fixture' ? 'synthetic contracts' : 'public market observations'], ['Swing alerts', live || mode === 'fixture' ? alerts : 'Not run', '≥ $0.10; last price or quote midpoint'], ['Closed paper trades', live || mode === 'fixture' ? closed : 'Not run', 'paired fade/follow; not account fills'], ['Account', report.account?.status === 'verified' ? 'Verified' : 'Unverified', report.account?.status === 'verified' ? 'signed demo account read' : 'no authenticated result shown'] ];
    for (const [label, value, note] of items) { const d = node('div', '', 'kpi'); d.append(node('label', label), node('strong', String(value)), node('small', note)); e.append(d); }
  }
  function topics() {
    const e = $('topicCards'); if (!e || !report) return; e.replaceChildren();
    for (const [id, label] of Object.entries(TOPICS)) { const a = node('a', '', 'topic-card'); a.href = `${id}.html`; a.append(node('strong', label)); const t = report.topics?.[id] || {}; const text = mode === 'fixture' || report.status !== 'not_run' ? `${t.tracked || 0} tracked · ${t.active || 0} active · ${uniqueAlerts((report.alerts || []).filter((a) => a.topic === id)).length} alerts` : 'Live not run; no values inferred'; a.append(node('small', text)); const leader = (report.markets || []).filter((m) => m.topic === id).sort((x, y) => (y.eventRankNotional ?? y.volumeNotional ?? -1) - (x.eventRankNotional ?? x.volumeNotional ?? -1))[0]; if (leader) a.append(node('div', leader.eventTitle || leader.eventTicker || '', 'small muted')); e.append(a); }
  }
  function markets() {
    const body = clear('marketsBody'); if (!body || !report) return;
    const rows = topicFilter(report.markets || []).sort((a, b) => (b.eventRankNotional ?? b.volumeNotional ?? -1) - (a.eventRankNotional ?? a.volumeNotional ?? -1));
    if (!rows.length) { const r = body.insertRow(); const c = cell(r, mode === 'fixture' ? 'No fixture markets.' : 'No live observations; unverified.'); c.colSpan = 9; cell(r, source(DOCS.markets)); return; }
    for (const [id, label] of Object.entries(TOPICS)) { const grouped = rows.filter((m) => m.topic === id); if (!grouped.length) continue; if (!topic) { const g = body.insertRow(); const c = cell(g, label); c.colSpan = 9; cell(g, source(DOCS.events, 'Official event grouping')); } for (const m of grouped) { const r = body.insertRow(); const title = node('div'); title.append(node('strong', m.eventTitle || m.eventTicker || ''), node('div', m.title || m.ticker, 'small muted')); if (eventLink(m)) title.append(node('span', ' · '), eventLink(m)); cell(r, title); cell(r, TOPICS[m.topic] || ''); cell(r, m.status || ''); cell(r, price(m.last), 'num'); cell(r, price(m.yesBid), 'num'); cell(r, price(m.yesAsk), 'num'); cell(r, m.yesAskSize == null ? '' : fmt(m.yesAskSize, 2), 'num'); cell(r, dollars(m.volumeNotional), 'num'); cell(r, time(m.observedAt)); cell(r, marketLink(m)); } }
  }
  function chat() {
    const all = clear('chatAll'), roi = clear('chatRoi'); if (!all || !roi || !report) return;
    const rows = uniqueAlerts(topicFilter(report.alerts || []));
    const render = (target, list) => { if (!list.length) { target.append(node('div', mode === 'fixture' ? 'No fixture alerts.' : 'No observed swings; unverified until a live run.', 'empty')); return; } for (const a of list) { const m = node('article', '', 'msg'); const meta = node('div', '', 'meta'); meta.append(node('span', TOPICS[a.topic] || ''), node('span', a.basis || ''), node('span', a.iso || '')); m.append(meta, node('strong', `${a.title || a.ticker || ''} · ${a.delta > 0 ? '+' : ''}${dollars(a.delta)} (${price(a.from)} → ${price(a.to)})`)); const links = node('div', '', 'links'); links.append(marketLink(a)); const ev = eventLink(a); if (ev) { links.append(node('span', ' · '), ev); const n = source(`https://news.google.com/search?q=${encodeURIComponent(a.title || a.ticker || '')}`, 'Candidate news search (not causal)'); links.append(node('span', ' · '), n); } m.append(links); if (a.model?.candidate) m.append(node('div', 'Heuristic candidate only; not measured ROI.', 'small warn')); target.append(m); } };
    render(all, rows); render(roi, rows.filter((a) => a.model?.candidate));
    if ($('countAll')) $('countAll').textContent = String(rows.length); if ($('countRoi')) $('countRoi').textContent = String(rows.filter((a) => a.model?.candidate).length);
  }
  function selectMarket() {
    const select = $('marketSelect'); if (!select || !report) return; select.replaceChildren();
    const rows = topicFilter(report.markets || []).filter((m) => (report.history?.[m.ticker] || []).length);
    for (const m of rows) { const o = node('option', `${TOPICS[m.topic] || ''} · ${m.title || m.ticker}`); o.value = m.ticker; select.append(o); }
    if (!rows.length) { const o = node('option', 'No observed history'); o.value = ''; select.append(o); selectedTicker = null; }
    else { if (!rows.some((m) => m.ticker === selectedTicker)) selectedTicker = rows[0].ticker; select.value = selectedTicker; }
    chart(); orderbook();
  }
    function chart() {
    const current = $('chartCurrent'); if (current && report) { const m = (report.markets || []).find((x) => x.ticker === selectedTicker); current.replaceChildren(); if (m) { current.append(node('strong', `Last observed YES: ${price(m.last) || 'unverified'}`), node('span', ` · ${time(m.observedAt)} · `, 'muted'), marketLink(m)); } else current.append(node('span', 'Current price unverified; no selected observation.', 'muted')); }
    const canvas = $('chart'); if (!canvas || !report) return; const ctx = canvas.getContext('2d'); if (!ctx) return;
    const rect = canvas.getBoundingClientRect(), w = Math.max(300, rect.width), h = rect.height || 330, dpr = window.devicePixelRatio || 1; canvas.width = Math.round(w * dpr); canvas.height = Math.round(h * dpr); ctx.setTransform(dpr, 0, 0, dpr, 0, 0); ctx.clearRect(0, 0, w, h);
    const left = 52, right = 16, top = 18, bottom = 45, pw = w - left - right, ph = h - top - bottom;
    ctx.font = '11px system-ui'; ctx.fillStyle = '#9aacc8'; ctx.strokeStyle = '#23314b'; ctx.lineWidth = 1;
    for (let i = 0; i <= 4; i++) { const y = top + ph * i / 4; ctx.beginPath(); ctx.moveTo(left, y); ctx.lineTo(w - right, y); ctx.stroke(); ctx.fillText(`$${(1 - i / 4).toFixed(2)}`, 4, y + 4); }
    const end = report.generatedAt || 0, start = end - windowSeconds;
    for (let i = 0; i <= 4; i++) { const x = left + pw * i / 4; ctx.beginPath(); ctx.moveTo(x, top); ctx.lineTo(x, top + ph); ctx.stroke(); const t = start + windowSeconds * i / 4; ctx.fillText(end ? shortTime(t) : '', x - 20, h - 20); }
    ctx.fillText('Time (UTC)', left + pw / 2 - 25, h - 3); ctx.save(); ctx.translate(12, top + ph / 2 + 35); ctx.rotate(-Math.PI / 2); ctx.fillText('YES contract price', 0, 0); ctx.restore();
    const points = (report.history?.[selectedTicker] || []).filter((p) => p.t >= start && p.t <= end);
    if (!points.length) { ctx.fillStyle = '#9aacc8'; ctx.fillText('No observed points in this window; values are not inferred.', left + 12, top + ph / 2); return; }
    const plot = (field, color, dashed = false) => { ctx.strokeStyle = color; ctx.lineWidth = 2; ctx.setLineDash(dashed ? [5, 4] : []); ctx.beginPath(); let started = false; for (const p of points) { const v = p[field]; if (v == null || !Number.isFinite(v)) { started = false; continue; } const x = left + ((p.t - start) / windowSeconds) * pw, y = top + (1 - v) * ph; if (!started) { ctx.moveTo(x, y); started = true; } else ctx.lineTo(x, y); } ctx.stroke(); ctx.setLineDash([]); };
    plot('last', '#7ab6ff'); plot('bid', '#4ade80', true); plot('ask', '#fb7185', true);
    for (const p of points) if (p.last != null) { const x = left + ((p.t - start) / windowSeconds) * pw, y = top + (1 - p.last) * ph; ctx.fillStyle = '#7ab6ff'; ctx.beginPath(); ctx.arc(x, y, 2.5, 0, Math.PI * 2); ctx.fill(); }
  }
  function orderbook() {
    const e = clear('orderbook'); if (!e || !report) return; const m = (report.markets || []).find((x) => x.ticker === selectedTicker);
    if (!m || !m.book) { e.append(node('div', 'No orderbook observation; liquidity unverified.', 'empty'), source(DOCS.orderbook, 'Official orderbook schema')); return; }
    const grid = node('div', '', 'ob'); for (const side of ['yes', 'no']) { const col = node('div'); col.append(node('h4', `${side.toUpperCase()} bids`)); const levels = m.levels?.[side] || []; if (!levels.length) col.append(node('div', 'No displayed levels', 'muted')); for (const l of levels) { const r = node('div', '', 'level'); r.append(node('span', price(l.price)), node('span', fmt(l.count, 2))); col.append(r); } grid.append(col); } e.append(grid, node('div', 'YES ask = 1 − best NO bid; NO ask = 1 − best YES bid. Depth is displayed, not guaranteed execution.', 'small muted'), source(orderbookSource(m), mode === 'fixture' ? 'Official schema (fixture)' : 'Official API orderbook'));
  }
  function strategies() {
    const body = clear('strategyBody'); if (!body || !report) return; const ev = report.evaluation || {};
    for (const id of ['fade', 'follow', 'noTrade']) { const s = ev.strategies?.[id] || (id === 'noTrade' ? ev.noTrade : {}); const r = body.insertRow(); cell(r, id === 'fade' ? 'Fade (hypothesis)' : id === 'follow' ? 'Follow (control)' : 'No trade (control)'); const observed = mode === 'fixture' || report.status !== 'not_run'; cell(r, id === 'noTrade' ? '0' : observed ? s.trades ?? '' : ''); cell(r, id === 'noTrade' ? '0' : observed ? s.events ?? '' : ''); cell(r, id === 'noTrade' ? '$0.00' : s.trades ? dollars(s.gross) : ''); cell(r, id === 'noTrade' ? '$0.00' : s.trades ? dollars(s.net) : ''); cell(r, s.ci95?.low == null ? '' : `${dollars(s.ci95.low)} to ${dollars(s.ci95.high)}`); cell(r, source(DOCS.markets, 'Input schema')); }
    const gates = clear('gateBody'); if (gates) for (const [id, g] of Object.entries(ev.gates || {})) { const r = gates.insertRow(); cell(r, id); cell(r, g.required == null ? '' : String(g.required)); cell(r, g.observed == null ? '' : String(g.observed)); cell(r, g.pass ? 'Pass' : 'Not met', g.pass ? 'positive' : 'warn'); cell(r, source(DOCS.markets, 'Official market data')); }
    const costs = clear('costBody'); if (costs) for (const s of ev.strategies?.fade?.scenarios || []) { const r = costs.insertRow(); cell(r, `${fmt(s.extraCostPerContract * 100, 0)}¢ per contract (hypothetical)`); cell(r, s.trades ? dollars(s.net) : ''); cell(r, s.worstWithoutBestEvent == null ? '' : dollars(s.worstWithoutBestEvent)); cell(r, source(DOCS.fees, 'Official fee schedule (not applied)')); }
    const trades = clear('tradeBody'); if (trades) { const rows = topicFilter(report.closed || []); if (!rows.length) { const r = trades.insertRow(); const c = cell(r, 'No closed paper trades; unverified.'); c.colSpan = 8; cell(r, source(DOCS.markets)); } for (const t of rows) { const r = trades.insertRow(); cell(r, t.strategy); cell(r, TOPICS[t.topic] || ''); cell(r, t.ticker); cell(r, t.side); cell(r, price(t.entryPrice), 'num'); cell(r, price(t.exitPrice), 'num'); cell(r, dollars(t.pnl), 'num'); cell(r, t.exitMode); cell(r, marketLink(t)); } }
    if ($('decision')) $('decision').textContent = ev.decision === 'candidate_requires_independent_holdout' ? 'Candidate only — requires independent holdout and verified account execution.' : 'No profitability claim: the robustness gates are not met.';
  }
  function resolutions() {
    const b = clear('resolutionBody'); if (!b || !report) return; const rows = topicFilter(report.resolutions || []); if (!rows.length) { const r = b.insertRow(); const c = cell(r, 'No finalized YES/NO observations; unverified.'); c.colSpan = 5; cell(r, source(DOCS.lifecycle, 'Official lifecycle')); return; } for (const x of rows) { const r = b.insertRow(); cell(r, x.ticker); cell(r, TOPICS[x.topic] || ''); cell(r, x.result?.toUpperCase() || ''); cell(r, x.settlementTs || ''); cell(r, x.observedAt == null ? '' : time(x.observedAt)); cell(r, marketLink(x)); } }
  function account() { const e = $('account'); if (!e || !report) return; e.replaceChildren(); const a = report.account || {}; const signed = a.status === 'verified' || a.status === 'partial'; e.append(node('strong', a.status === 'verified' ? 'Verified demo account read' : a.status === 'partial' ? 'Partial signed demo account read' : 'Unverified / not requested'), node('div', signed ? `Balance: ${dollars(a.balance) || 'blank'} · Portfolio value: ${dollars(a.portfolioValue) || 'blank'}${a.observedAt ? ` · ${time(a.observedAt)}` : ''}` : 'No balance, fills or account P&L are inferred. The pasted key is exposed; signed activity is fail-closed until a replacement is provisioned securely.', 'muted')); if (a.currentGate || (a.status && a.status !== 'verified')) e.append(node('div', `Account gate: ${a.currentGate || a.status}`, 'small warn')); e.append(source(DOCS.keys, 'Official API key guidance')); }
  function positions() { const b = clear('positionBody'); if (!b || !report) return; const rows = topicFilter(Object.values(report.positions || {}).flat()); if (!rows.length) { const r = b.insertRow(); const c = cell(r, 'No open paper positions; unverified until a public run.'); c.colSpan = 7; cell(r, source(DOCS.markets)); return; } for (const p of rows) { const r = b.insertRow(); cell(r, p.strategy); cell(r, TOPICS[p.topic] || ''); cell(r, p.title || p.ticker); cell(r, p.side); cell(r, p.contracts); cell(r, price(p.entryPrice), 'num'); cell(r, time(p.entryAt)); cell(r, marketLink(p)); } }
  function accountRows() { for (const [id, field, docs] of [['accountPositions','positions','https://docs.kalshi.com/api-reference/portfolio/get-positions'],['accountFills','fills','https://docs.kalshi.com/api-reference/portfolio/get-fills'],['accountOrders','ordersSummary','https://docs.kalshi.com/api-reference/orders/get-orders']]) { const b = clear(id); if (!b || !report) continue; const v = report.account?.[field]; const rows = v?.rows || []; if (!rows.length) { const r = b.insertRow(); const c = cell(r, 'Unverified / no signed rows.'); c.colSpan = 2; cell(r, source(docs, 'Official endpoint')); continue; } for (const x of rows) { const r = b.insertRow(); cell(r, x.ticker || ''); const details = Object.entries(x).filter(([k]) => k !== 'ticker').map(([k, val]) => `${k}: ${val}`).join(' · '); cell(r, details); cell(r, source(docs, 'Official endpoint')); } } }
  function errors() { const e = clear('errors'); if (!e || !report) return; if (mode === 'live' && report.status === 'not_run') { e.append(node('div', 'Live has not run; missing values are unverified, not zero.', 'small warn'), source(DOCS.markets, 'Official market source')); return; } const coverage = Object.entries(report.discovery?.coverage || {}).filter(([, v]) => v.missingNotional > 0); if (!report.errors?.length && !report.flags?.length && !coverage.length) { e.append(node('div', 'No run warnings recorded.', 'small muted')); return; } for (const x of report.errors || []) e.append(node('div', `${x.route || x.ticker || 'run'}: ${x.error || 'unverified'}`, 'small warn')); for (const x of report.flags || []) e.append(node('div', `${x.code}: ${x.detail}`, 'small warn')); for (const [id, v] of coverage) e.append(node('div', `${TOPICS[id]}: ${v.missingNotional} selected market(s) missing notional; ranking is partial.`, 'small warn')); e.append(source(DOCS.markets, 'Official market source')); }
  function render() { status(); kpis(); topics(); markets(); chat(); selectMarket(); strategies(); positions(); resolutions(); account(); accountRows(); errors(); }
  async function load(next = mode) { mode = next; const path = mode === 'fixture' ? 'data/fixture-report.json' : 'data/report.json'; try { const r = await fetch(path, { cache: 'no-store' }); if (!r.ok) throw new Error(`HTTP ${r.status}`); report = await r.json(); } catch (e) { report = null; const s = $('status'); if (s) s.textContent = `Report unavailable (${e.message}); no values inferred.`; return; } render(); }
  if ($('modeSelect')) { $('modeSelect').value = mode; $('modeSelect').addEventListener('change', (e) => load(e.target.value)); }
  if ($('marketSelect')) $('marketSelect').addEventListener('change', (e) => { selectedTicker = e.target.value; chart(); orderbook(); });
  for (const b of document.querySelectorAll('[data-window]')) b.addEventListener('click', () => { windowSeconds = Number(b.dataset.window); for (const x of document.querySelectorAll('[data-window]')) x.classList.toggle('active', x === b); chart(); });
  window.addEventListener('resize', () => chart());
  load(); setInterval(() => { if (mode === 'live' && !document.hidden) load('live'); }, 60000);
})();

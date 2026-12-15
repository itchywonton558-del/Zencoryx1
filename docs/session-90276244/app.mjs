const API = 'https://feaxzaenefobyfiuyyur.supabase.co/functions/v1/demo-autopilot';
const FORBIDDEN = new Set(['order_id', 'client_order_id', 'fill_id', 'trade_id', 'subaccount_number', 'request_payload', 'response_payload', 'balance_payload', 'positions_payload', 'orders_payload', 'fills_payload', 'settlements_payload', 'private_key', 'private_key_pem', 'service_role_key', 'authorization', 'signature']);
const ARM_NAMES = { h1a_filtered_fade: 'H1a filtered fade', unfiltered_fade: 'Unfiltered fade', unfiltered_momentum: 'Unfiltered momentum' };
const finite = (v) => v === null || v === undefined || v === '' || typeof v === 'boolean' ? null : Number.isFinite(Number(v)) ? Number(v) : null;
export const money = (v, digits = 2) => finite(v) === null ? '—' : `${finite(v) < 0 ? '−' : ''}$${Math.abs(finite(v)).toLocaleString('en-US', { minimumFractionDigits: digits, maximumFractionDigits: digits })}`;
export const signedMoney = (v, digits = 4) => finite(v) === null ? '—' : `${finite(v) > 0 ? '+' : finite(v) < 0 ? '−' : ''}$${Math.abs(finite(v)).toFixed(digits)}`;
export const utc = (v) => { const ms = Date.parse(v || ''); return Number.isFinite(ms) ? new Date(ms).toISOString().replace('T', ' ').replace(/\.\d{3}Z$/, 'Z') : '—'; };

export function privacyViolation(payload) {
  const seen = new Set();
  function walk(value, path) {
    if (!value || typeof value !== 'object' || seen.has(value)) return null;
    seen.add(value);
    for (const [key, child] of Object.entries(value)) {
      if (FORBIDDEN.has(key.toLowerCase())) return `${path}.${key}`;
      const childPath = Array.isArray(value) ? `${path}[${key}]` : `${path}.${key}`;
      const nested = walk(child, childPath); if (nested) return nested;
    }
    return null;
  }
  return walk(payload, '$');
}

function matches(row, filter) {
  const topicOk = filter.topic === 'all' || row.topic === filter.topic;
  const haystack = `${row.ticker || ''} ${row.event_ticker || ''} ${row.arm || ''} ${row.status || ''}`.toUpperCase();
  return topicOk && (!filter.query || haystack.includes(filter.query));
}

export function buildViewModel(snapshot, health, now = Date.now(), filter = { topic: 'all', query: '' }) {
  const violation = privacyViolation({ snapshot, health });
  if (violation) throw new Error(`Privacy schema rejected ${violation}`);
  if (snapshot?.meta?.demo !== true || !Array.isArray(snapshot?.paper_summary) || !snapshot?.control) throw new Error('Invalid or unavailable experiment snapshot');
  const orders = (snapshot.pilot?.orders || []).filter((r) => matches(r, filter));
  const papers = (snapshot.paper_trades || []).filter((r) => matches(r, filter));
  const signals = (snapshot.signals || []).filter((r) => matches(r, filter));
  const elapsedDays = Math.max(0, (now - Date.parse(snapshot.control.registered_at)) / 86_400_000);
  const resolvedEvents = new Set((snapshot.paper_trades || []).filter((r) => r.arm === 'h1a_filtered_fade' && r.status === 'settled').map((r) => r.event_ticker)).size;
  const gateReady = elapsedDays >= 14 && resolvedEvents >= 200;
  const gateProgress = Math.min(1, elapsedDays / 14, resolvedEvents / 200);
  return {
    generatedAt: snapshot.meta.generated_at,
    executionEnabled: Boolean(health?.execution_enabled && snapshot.control.execute_enabled && !snapshot.control.kill_switch),
    account: snapshot.account || { connected: false },
    positions: Array.isArray(snapshot.account?.positions) ? snapshot.account.positions.slice(0, 20) : [],
    universe: finite(snapshot.scan?.value?.universe), scanUpdated: snapshot.scan?.updated_at,
    worker: snapshot.job || null, orders, papers, signals,
    paperSummary: snapshot.paper_summary,
    attempts: finite(snapshot.pilot?.attempts) ?? 0,
    reserved: finite(snapshot.pilot?.reserved_cost) ?? 0,
    gate: { elapsedDays, resolvedEvents, ready: gateReady, progress: gateProgress },
  };
}

function node(doc, tag, className, text) {
  const el = doc.createElement(tag); if (className) el.className = className;
  if (text !== undefined && text !== null) el.textContent = String(text); return el;
}
function td(doc, value, numeric = false) { return node(doc, 'td', numeric ? 'num' : '', value); }
function safeSource(url) {
  try { const u = new URL(url); return u.protocol === 'https:' && /(?:^|\.)kalshi\.(?:com|co)$/.test(u.hostname) ? u.href : null; } catch { return null; }
}
function sourceCell(doc, urls = []) {
  const cell = node(doc, 'td'); let count = 0;
  for (const raw of urls) {
    const url = safeSource(raw); if (!url || count >= 2) continue;
    const label = /\/orderbook/.test(url) ? 'Book ↗' : /docs\.kalshi\.com/.test(url) ? 'Docs ↗' : /fee-schedule/.test(url) ? 'Fees ↗' : 'Market ↗';
    const a = node(doc, 'a', '', label); a.href = url; a.target = '_blank'; a.rel = 'noopener';
    if (count) a.style.marginLeft = '8px'; cell.append(a); count++;
  }
  if (!count) cell.textContent = '—'; return cell;
}
function emptyRow(doc, colspan, text) { const tr = node(doc, 'tr'), cell = td(doc, text); cell.colSpan = colspan; cell.className = 'empty'; tr.append(cell); return tr; }
function pnlNode(doc, value, digits = 4) { const n = finite(value); return node(doc, 'span', n === null ? '' : n > 0 ? 'positive' : n < 0 ? 'negative' : '', n === null ? '—' : signedMoney(n, digits)); }
function text(doc, id, value) { const el = doc.getElementById(id); if (el) el.textContent = value; }

export function renderPage(doc, vm) {
  text(doc, 'kpiCash', vm.account.connected ? money(vm.account.balance_dollars, 4) : '—');
  text(doc, 'kpiAccountTime', vm.account.connected ? `Account snapshot ${utc(vm.account.captured_at)}` : 'Account unavailable — flagged blank');
  text(doc, 'kpiOrders', String(vm.attempts)); text(doc, 'pilotReserve', `Reserved ${money(vm.reserved)} / $20.00`);
  text(doc, 'kpiUniverse', vm.universe === null ? '—' : vm.universe.toLocaleString());
  text(doc, 'kpiScan', vm.scanUpdated ? `Cursor saved ${utc(vm.scanUpdated)}` : 'Awaiting first complete scan');
  text(doc, 'kpiWorker', vm.worker?.last_success_at ? 'Healthy' : 'Warming up');
  text(doc, 'kpiWorkerMeta', vm.worker?.last_success_at ? `${vm.worker.last_duration_ms ?? '—'} ms · ${utc(vm.worker.last_success_at)}` : 'No successful fenced run yet');
  text(doc, 'gateTitle', vm.gate.ready ? 'Minimum sample reached — run inference' : 'Exploratory — insufficient sample');
  text(doc, 'gateDetail', vm.gate.ready ? 'The pre-registered cluster analysis may now be evaluated; this is not an automatic pass.' : 'Both 14 days and 200 resolved independent H1a event clusters are required before inference.');
  text(doc, 'gateDays', `${Math.min(14, vm.gate.elapsedDays).toFixed(1)} / 14 days`);
  text(doc, 'gateEvents', `${vm.gate.resolvedEvents} / 200 events`);
  const bar = doc.getElementById('gateBar'); if (bar) { bar.setAttribute('aria-valuenow', String(Math.round(vm.gate.progress * 100))); bar.firstElementChild.style.width = `${vm.gate.progress * 100}%`; }
  text(doc, 'portfolioValue', `Portfolio ${money(vm.account.portfolio_value_dollars)}`);

  const pilot = doc.getElementById('pilotRows'); pilot.replaceChildren();
  if (!vm.orders.length) pilot.append(emptyRow(doc, 10, 'No Z902 order in this view. The worker never lowers a threshold to force a trade.'));
  for (const row of vm.orders) {
    const tr = node(doc, 'tr');
    const ref = td(doc, row.ref || '—'); ref.append(node(doc, 'small', '', utc(row.created_at || row.submitted_at))); tr.append(ref);
    const market = td(doc, row.ticker || '—'); market.append(node(doc, 'small', '', `${row.topic || '—'} · ${row.event_ticker || '—'}`)); tr.append(market);
    tr.append(td(doc, `${String(row.side || '—').toUpperCase()} @ ${money(row.side_price)}`, true));
    const status = td(doc); status.append(node(doc, 'span', `status ${row.status || ''}`, row.status || '—')); tr.append(status);
    tr.append(td(doc, finite(row.fill_count) === null ? '—' : finite(row.fill_count).toFixed(2), true), td(doc, money(row.gross_cost, 6), true), td(doc, money(row.fee_cost, 6), true));
    const cash = td(doc, `${signedMoney(row.observed_cash_delta, 4)} / ${signedMoney(row.cash_reconciliation_diff, 6)}`, true); tr.append(cash);
    const pnl = td(doc, '', true); pnl.append(pnlNode(doc, row.realized_pnl, 6)); tr.append(pnl, sourceCell(doc, row.source_urls)); pilot.append(tr);
  }

  const summary = doc.getElementById('paperSummary'); summary.replaceChildren();
  for (const arm of vm.paperSummary) {
    const card = node(doc, 'section', 'arm'), title = node(doc, 'h4', '', ARM_NAMES[arm.arm] || arm.arm); card.append(title);
    const pnl = node(doc, 'div', 'arm-pnl'); pnl.append(pnlNode(doc, arm.net_pnl, 4)); card.append(pnl);
    const dl = node(doc, 'dl'); for (const [label, value] of [['Opened', arm.opened], ['Settled', arm.settled], ['Event clusters', arm.independent_events], ['Wins', arm.wins], ['Mean / event', money(arm.mean_pnl, 4)], ['ROI on closed cost', finite(arm.roi) === null ? '—' : `${(finite(arm.roi) * 100).toFixed(1)}%`]]) { dl.append(node(doc, 'dt', '', label), node(doc, 'dd', '', value ?? '—')); }
    card.append(dl); summary.append(card);
  }

  const paperRows = doc.getElementById('paperRows'); paperRows.replaceChildren();
  if (!vm.papers.length) paperRows.append(emptyRow(doc, 9, 'No matched paper entries in this view yet.'));
  for (const row of vm.papers.slice(0, 60)) {
    const tr = node(doc, 'tr'); tr.append(td(doc, utc(row.bar_end_at)), td(doc, ARM_NAMES[row.arm] || row.arm || '—'));
    const market = td(doc, row.ticker || '—'); market.append(node(doc, 'small', '', row.topic || '—')); tr.append(market);
    tr.append(td(doc, `${String(row.side || '').toUpperCase()} @ ${money(row.entry_price)}`, true), td(doc, money(row.entry_fee), true), td(doc, finite(row.net_edge) === null ? '—' : signedMoney(row.net_edge, 4), true));
    const status = td(doc); status.append(node(doc, 'span', `status ${row.status || ''}`, row.status || '—')); tr.append(status);
    const pnl = td(doc, '', true); pnl.append(pnlNode(doc, row.net_pnl)); tr.append(pnl, sourceCell(doc, row.source_urls)); paperRows.append(tr);
  }

  const signalRows = doc.getElementById('signalRows'); signalRows.replaceChildren();
  if (!vm.signals.length) signalRows.append(emptyRow(doc, 6, 'No new confirmed hourly swing in this view. Unfinished candles and rolling last-price alerts are excluded.'));
  for (const row of vm.signals.slice(0, 30)) {
    const tr = node(doc, 'tr'); tr.append(td(doc, utc(row.bar_end_at)));
    const market = td(doc, row.ticker || '—'); market.append(node(doc, 'small', '', row.topic || '—')); tr.append(market);
    const delta = finite(row.delta); tr.append(td(doc, delta === null ? '—' : `${delta > 0 ? '+' : '−'}$${Math.abs(delta).toFixed(4)} (${money(row.from_price)} → ${money(row.to_price)})`, true));
    const status = td(doc); status.append(node(doc, 'span', `status ${row.status || ''}`, row.status || '—')); if (row.rejection?.code) status.append(node(doc, 'small', '', row.rejection.code)); tr.append(status);
    tr.append(td(doc, finite(row.model?.netEdge) === null ? '—' : signedMoney(row.model.netEdge, 4), true), sourceCell(doc, row.source_urls)); signalRows.append(tr);
  }

  const positions = doc.getElementById('positionRows'); positions.replaceChildren();
  if (!vm.positions.length) positions.append(emptyRow(doc, 5, vm.account.connected ? 'No nonzero account positions returned.' : 'Account positions unavailable — left blank.'));
  for (const row of vm.positions) {
    const tr = node(doc, 'tr'); tr.append(td(doc, row.ticker || '—'), td(doc, finite(row.position_fp) === null ? '—' : finite(row.position_fp).toFixed(2), true), td(doc, money(row.market_exposure_dollars), true), td(doc, money(row.fees_paid_dollars, 4), true));
    const pnl = td(doc, '', true); pnl.append(pnlNode(doc, row.realized_pnl_dollars)); tr.append(pnl); positions.append(tr);
  }
}

async function fetchJson(url, signal) {
  const response = await fetch(url, { headers: { Accept: 'application/json' }, signal });
  if (!response.ok) throw new Error(`HTTP ${response.status}`); return response.json();
}

export function boot(doc = document) {
  let auto = true, timer = null, loading = false, snapshot = null, health = null;
  const filter = { topic: 'all', query: '' };
  const chip = doc.getElementById('connectionChip'), notice = doc.getElementById('dataNotice');
  const setChip = (kind, label) => { chip.className = `live-chip ${kind}`; chip.lastElementChild.textContent = label; };
  const draw = () => { if (snapshot) renderPage(doc, buildViewModel(snapshot, health, Date.now(), filter)); };
  async function refresh() {
    if (loading) return; loading = true; const button = doc.getElementById('refreshButton'); button.disabled = true;
    const controller = new AbortController(), timeout = setTimeout(() => controller.abort(), 12_000);
    try {
      const [snapResult, healthResult] = await Promise.allSettled([fetchJson(`${API}/snapshot`, controller.signal), fetchJson(`${API}/health`, controller.signal)]);
      if (healthResult.status === 'fulfilled') health = healthResult.value;
      if (snapResult.status === 'fulfilled') {
        const candidate = snapResult.value; buildViewModel(candidate, health); snapshot = candidate; draw();
        notice.className = 'notice ok'; notice.textContent = `Sanitized live snapshot ${utc(snapshot.meta.generated_at)} · ${health?.execution_enabled ? 'pilot enabled behind pre-registered caps' : 'pilot locked / observe only'} · raw exchange identifiers withheld.`;
        setChip('ok', health?.execution_enabled ? 'Pilot live · DEMO' : 'Worker connected');
      } else throw snapResult.reason;
    } catch (error) {
      notice.className = 'notice bad'; notice.textContent = `Live update unavailable (${error?.name === 'AbortError' ? 'timeout' : String(error?.message || 'request failed').slice(0, 140)}). ${snapshot ? `Showing last good snapshot ${utc(snapshot.meta.generated_at)}; it is stale until reconnected.` : 'Values remain blank and flagged; no fallback performance is invented.'}`;
      setChip('bad', 'Update unavailable');
    } finally { clearTimeout(timeout); loading = false; button.disabled = false; }
  }
  const schedule = () => { clearInterval(timer); if (auto) timer = setInterval(refresh, 60_000); };
  for (const button of doc.querySelectorAll('[data-topic]')) button.addEventListener('click', () => {
    filter.topic = button.dataset.topic; for (const b of doc.querySelectorAll('[data-topic]')) b.classList.toggle('selected', b === button); draw();
  });
  doc.getElementById('tickerFilter').addEventListener('input', (event) => { filter.query = event.target.value.trim().toUpperCase(); draw(); });
  doc.getElementById('refreshButton').addEventListener('click', refresh);
  doc.getElementById('autoButton').addEventListener('click', (event) => { auto = !auto; event.currentTarget.setAttribute('aria-pressed', String(auto)); event.currentTarget.textContent = auto ? 'Auto · 60s' : 'Auto paused'; schedule(); });
  const ready = refresh(); schedule();
  return { ready, refresh, stop: () => clearInterval(timer) };
}

if (typeof document !== 'undefined') document.addEventListener('DOMContentLoaded', () => boot(document), { once: true });

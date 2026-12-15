/* Zencoryx Demo Terminal — read-only browser client; credentials never enter this file. */
const CFG = window.ZENCORYX_CONFIG;
const PAGE = document.body.dataset.page || 'dashboard';
const PRESET_TOPIC = document.body.dataset.topic || 'all';
const params = new URLSearchParams(location.search);
const TOPIC_LABELS = { gas: 'Gas Prices', elections: 'Elections', culture: 'Culture', crypto: 'Crypto', golf: 'Golf' };
const STRATEGY_LABELS = { swing_momentum: 'Swing momentum', swing_fade: 'Wide-spread fade', liquid_payoff: 'Liquid payoff candidate' };
const state = {
  snapshot: null,
  liveStatic: null,
  staticContracts: null,
  health: null,
  connections: null,
  selectedTicker: params.get('market') || null,
  windowSeconds: CFG.WINDOWS.some(([seconds]) => seconds === Number(params.get('window'))) ? Number(params.get('window')) : 300,
  bookSide: 'yes',
  analysisDimension: 'strategy',
  refreshing: false,
  lastSuccessAt: 0,
  inspectorSequence: 0,
  lastInspectorAt: 0,
  chatPaused: { all: false, model: false },
  pending: { all: 0, model: 0 },
  knownAlerts: new Set(),
  initialAlertsLoaded: false,
  sound: false,
  audio: null,
  chartPoints: [],
  chartHoverIndex: -1,
  timers: [],
};

const $ = (id) => document.getElementById(id);
const SVG_NS = 'http://www.w3.org/2000/svg';
const number = (value) => {
  if (value === null || value === undefined || value === '') return null;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : null;
};
function parseTime(value) {
  if (value === null || value === undefined || value === '') return NaN;
  if (typeof value === 'number') return value > 1e12 ? value : value * 1000;
  let text = String(value).trim();
  if (/^\d{4}-\d{2}-\d{2} /.test(text)) {
    text = text.replace(' ', 'T').replace(/(\.\d{3})\d+/, '$1').replace(/\+00$/, '+00:00');
  }
  return Date.parse(text);
}
const isHttpUrl = (value) => {
  try { return ['https:', 'http:'].includes(new URL(value).protocol); } catch { return false; }
};
function node(tag, options = {}, children = []) {
  const element = document.createElement(tag);
  if (options.class) element.className = options.class;
  if (options.text !== undefined) element.textContent = String(options.text);
  if (options.title) element.title = options.title;
  if (options.attrs) for (const [key, value] of Object.entries(options.attrs)) {
    if (value !== null && value !== undefined) element.setAttribute(key, String(value));
  }
  for (const child of Array.isArray(children) ? children : [children]) {
    if (child === null || child === undefined) continue;
    element.append(child.nodeType ? child : document.createTextNode(String(child)));
  }
  return element;
}
function svgNode(tag, attrs = {}, text) {
  const element = document.createElementNS(SVG_NS, tag);
  for (const [key, value] of Object.entries(attrs)) element.setAttribute(key, String(value));
  if (text !== undefined) element.textContent = text;
  return element;
}
function externalLink(label, url, className = '') {
  if (!isHttpUrl(url)) return node('span', { class: 'muted', text: '—' });
  return node('a', { class: className, text: label, attrs: { href: url, target: '_blank', rel: 'noopener noreferrer' } });
}
function sourceLinks(entries) {
  const wrap = node('span', { class: 'source-links' });
  for (const [label, url] of entries) if (isHttpUrl(url)) wrap.append(externalLink(label, url));
  return wrap.children.length ? wrap : node('span', { class: 'muted', text: 'Unverified' });
}
function marketSource(ticker) {
  return /^[A-Z0-9-]{1,128}$/i.test(ticker || '') ? `${CFG.DEMO_API_BASE}/markets/${encodeURIComponent(ticker)}` : null;
}
function setText(id, value) { const element = $(id); if (element) element.textContent = value; }
function clear(element) { while (element?.firstChild) element.removeChild(element.firstChild); }
function blank(value) { return value === null || value === undefined || value === '' ? '—' : String(value); }
function money(value, digits = 2) {
  const parsed = number(value);
  if (parsed === null) return '—';
  return `${parsed < 0 ? '−' : ''}$${Math.abs(parsed).toLocaleString('en-US', { minimumFractionDigits: digits, maximumFractionDigits: digits })}`;
}
function compactMoney(value) {
  const parsed = number(value);
  if (parsed === null) return '—';
  const abs = Math.abs(parsed);
  const units = [[1e9, 'B'], [1e6, 'M'], [1e3, 'K']];
  for (const [size, suffix] of units) if (abs >= size) return `${parsed < 0 ? '−' : ''}$${(abs / size).toFixed(abs / size >= 100 ? 0 : 2)}${suffix}`;
  return money(parsed, 2);
}
function quantity(value, digits = 2) {
  const parsed = number(value);
  return parsed === null ? '—' : parsed.toLocaleString('en-US', { maximumFractionDigits: digits });
}
function price(value, { allowOne = true } = {}) {
  const parsed = number(value);
  if (parsed === null || parsed <= 0 || (allowOne ? parsed > 1 : parsed >= 1)) return '—';
  return `$${parsed.toFixed(4)}`;
}
function cents(value) {
  const parsed = number(value);
  return parsed === null || parsed <= 0 || parsed > 1 ? '' : `${(parsed * 100).toFixed(2).replace(/\.00$/, '')}¢`;
}
function signedPrice(value) {
  const parsed = number(value);
  return parsed === null ? '—' : `${parsed >= 0 ? '+' : '−'}$${Math.abs(parsed).toFixed(4)}`;
}
function percent(value, digits = 1) {
  const parsed = number(value);
  return parsed === null ? '—' : `${(parsed * 100).toFixed(digits)}%`;
}
function pnlClass(value) { return number(value) > 0 ? 'up' : number(value) < 0 ? 'down' : ''; }
function pnlNode(value, digits = 2) {
  return node('span', { class: `num ${pnlClass(value)}`, text: money(value, digits) });
}
function timeText(value, withSeconds = true) {
  const timestamp = parseTime(value);
  if (!Number.isFinite(timestamp)) return '—';
  return new Intl.DateTimeFormat('en-US', { hour: '2-digit', minute: '2-digit', ...(withSeconds ? { second: '2-digit' } : {}), hour12: false }).format(new Date(timestamp));
}
function dateText(value) {
  const timestamp = parseTime(value);
  if (!Number.isFinite(timestamp)) return '—';
  return new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit', timeZoneName: 'short' }).format(new Date(timestamp));
}
function ageText(value) {
  const timestamp = parseTime(value);
  if (!Number.isFinite(timestamp)) return 'never';
  const seconds = Math.max(0, Math.round((Date.now() - timestamp) / 1000));
  if (seconds < 60) return `${seconds}s ago`;
  if (seconds < 3600) return `${Math.floor(seconds / 60)}m ago`;
  if (seconds < 86400) return `${Math.floor(seconds / 3600)}h ago`;
  return `${Math.floor(seconds / 86400)}d ago`;
}
function textCell(text, className = '', title) { return node('td', { class: className, text: blank(text), title }); }
function rowsInto(id, rows, renderer, emptyText, colspan) {
  const body = $(id);
  if (!body) return;
  clear(body);
  if (!rows.length) {
    body.append(node('tr', {}, node('td', { class: 'empty-cell', text: emptyText, attrs: { colspan } })));
    return;
  }
  for (const row of rows) body.append(renderer(row));
}
function badge(text, kind = '') { return node('span', { class: `badge ${kind}`.trim(), text }); }
function downloadCsv(filename, headers, rows) {
  const escape = (value) => `"${String(value ?? '').replace(/"/g, '""')}"`;
  const csv = '\ufeff' + [headers, ...rows].map((row) => row.map(escape).join(',')).join('\r\n');
  const url = window.URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
  const anchor = node('a', { attrs: { href: url, download: filename } });
  document.body.append(anchor); anchor.click(); anchor.remove();
  window.setTimeout(() => window.URL.revokeObjectURL(url), 1000);
}
async function fetchJson(url, timeout = CFG.REQUEST_TIMEOUT_MS) {
  const response = await fetch(url, { headers: { Accept: 'application/json' }, signal: AbortSignal.timeout(timeout), cache: 'no-store' });
  let body;
  try { body = await response.json(); } catch { throw new Error(`HTTP ${response.status}: non-JSON response`); }
  if (!response.ok || body?.error) throw new Error(body?.error?.message || `HTTP ${response.status}`);
  return body;
}
function api(path) { return `${CFG.API_BASE}${path}`; }

function topEvents(topic) {
  return (state.snapshot?.events || []).filter((event) => event.topic === topic && event.topic_rank !== null)
    .sort((a, b) => Number(a.topic_rank) - Number(b.topic_rank));
}
function marketsForEvent(eventTicker) {
  return (state.snapshot?.markets || []).filter((market) => market.event_ticker === eventTicker)
    .sort((a, b) => (number(b.dollar_volume_24h) || 0) - (number(a.dollar_volume_24h) || 0));
}
function selectedMarket() {
  return (state.snapshot?.markets || []).find((market) => market.ticker === state.selectedTicker) || null;
}
function allRankedEvents() {
  return (state.snapshot?.topics || []).flatMap((topic) => topEvents(topic.slug));
}
function ensureSelection() {
  const markets = state.snapshot?.markets || [];
  if (markets.some((market) => market.ticker === state.selectedTicker)) return;
  const events = PRESET_TOPIC === 'all' ? allRankedEvents() : topEvents(PRESET_TOPIC);
  events.sort((a, b) => (number(b.dollar_volume_24h) || 0) - (number(a.dollar_volume_24h) || 0));
  const lead = events.flatMap((event) => marketsForEvent(event.event_ticker))[0] || markets[0];
  state.selectedTicker = lead?.ticker || null;
}
function paperEquity() {
  const trades = state.snapshot?.trades || [];
  const realized = trades.reduce((sum, trade) => sum + (trade.status === 'open' ? 0 : number(trade.realized_pnl) || 0), 0);
  const unrealized = (state.snapshot?.trade_analysis || []).filter((row) => row.dimension === 'strategy')
    .reduce((sum, row) => sum + (number(row.unrealized_pnl_after_estimated_fees) || 0), 0);
  return { equity: 10000 + realized + unrealized, realized, unrealized };
}

function renderKpis() {
  const snapshot = state.snapshot;
  if (!snapshot) return;
  const events = PRESET_TOPIC === 'all' ? allRankedEvents() : topEvents(PRESET_TOPIC);
  const volume = events.reduce((sum, event) => sum + (number(event.dollar_volume_24h) || 0), 0);
  const activeTopics = new Set(events.map((event) => event.topic)).size;
  const account = snapshot.account || {};
  const paper = paperEquity();
  setText('kpiVolume', compactMoney(volume));
  setText('kpiVolumeSub', `${PRESET_TOPIC === 'all' ? 'Top 5 per topic' : TOPIC_LABELS[PRESET_TOPIC]} · 24h payout notional`);
  setText('kpiEvents', String(events.length));
  setText('kpiEventsSub', `${activeTopics}/5 topics with verified active leaders`);
  setText('kpiAlerts', String(snapshot.swings?.length || 0));
  setText('kpiAlertsSub', `${snapshot.model_swings?.length || 0} selective · retained feed rows`);
  setText('kpiBalance', account.connected ? money(account.balance_dollars, 4) : '—');
  setText('kpiBalanceSub', account.connected ? `Demo cash · ${ageText(account.captured_at)}` : account.locked ? 'Demo account locked (server token required)' : 'Demo account not connected');
  setText('kpiPaper', money(paper.equity, 2));
  setText('kpiPaperSub', `${money(paper.realized, 2)} realized · ${money(paper.unrealized, 2)} open after est. fees`);

  const latestSwing = snapshot.swings?.[0];
  const move = $('decisionMove'); if (move) {
    clear(move);
    if (latestSwing) move.append(externalLink(`${signedPrice(latestSwing.delta)} · ${latestSwing.ticker}`, latestSwing.source_url), node('span', { class: 'small', text: ` ${ageText(latestSwing.observed_at)}` }));
    else move.textContent = 'No verified ≥$0.10 trade swing yet';
  }
  const leader = [...events].sort((a, b) => (number(b.dollar_volume_24h) || 0) - (number(a.dollar_volume_24h) || 0))[0];
  const liquid = $('decisionLiquid'); if (liquid) {
    clear(liquid);
    if (leader) liquid.append(externalLink(leader.title || leader.event_ticker, leader.website_url || leader.source_url), node('span', { class: 'small', text: ` · ${compactMoney(leader.dollar_volume_24h)}` }));
    else liquid.textContent = 'Awaiting complete market scan';
  }
  const next = (snapshot.markets || []).filter((market) => parseTime(market.close_time) > Date.now())
    .sort((a, b) => parseTime(a.close_time) - parseTime(b.close_time))[0];
  const resolve = $('decisionResolve'); if (resolve) {
    clear(resolve);
    if (next) resolve.append(node('span', { text: `${next.ticker} · ${dateText(next.close_time)}` }));
    else resolve.textContent = 'No upcoming tracked close time';
  }
}

function renderEvents() {
  const container = $('eventStack');
  if (!container || !state.snapshot) return;
  clear(container);
  const topics = PRESET_TOPIC === 'all' ? state.snapshot.topics : state.snapshot.topics.filter((topic) => topic.slug === PRESET_TOPIC);
  for (const topic of topics) {
    const events = topEvents(topic.slug);
    const total = events.reduce((sum, event) => sum + (number(event.dollar_volume_24h) || 0), 0);
    const card = node('section', { class: 'card topic-card', attrs: { 'aria-labelledby': `topic-${topic.slug}` } });
    const head = node('div', { class: 'topic-head' });
    head.style.setProperty('--topic-accent', topic.accent);
    const titleWrap = node('div', { class: 'topic-title' }, [
      node('span', { class: 'topic-swatch', attrs: { 'aria-hidden': 'true' } }),
      node('div', {}, [node('h2', { text: topic.label, attrs: { id: `topic-${topic.slug}` } }), node('p', { text: `${events.length ? `Ranks 1–${events.length}` : 'No active leaders'} · grouped by Kalshi event · DEMO` })]),
    ]);
    const right = node('div', {}, [
      node('div', { class: 'topic-total', text: compactMoney(total), title: money(total, 4) }),
      externalLink('Topic page ↗', topic.slug === PRESET_TOPIC ? '#eventStack' : `${topic.slug === 'gas' ? 'gas-prices' : topic.slug}.html`),
    ]);
    head.append(titleWrap, right);
    const wrap = node('div', { class: 'table-wrap' });
    const table = node('table', {}, [
      node('caption', { text: '24h $ = Σ(volume_24h_fp × notional_value_dollars) across all child binary markets. Estimated turnover uses last trade price and is not exact cash volume.' }),
      node('thead', {}, node('tr', {}, [
        node('th', { text: '#' }), node('th', { text: 'Event / contracts' }), node('th', { class: 'num', text: '24h payout $' }),
        node('th', { class: 'num', text: 'Est. turnover*' }), node('th', { class: 'num', text: 'Lead YES' }),
        node('th', { text: 'Lead close' }), node('th', { text: 'State' }), node('th', { text: 'Official links' }),
      ])),
    ]);
    const body = node('tbody');
    if (!events.length) {
      body.append(node('tr', {}, node('td', { class: 'empty-cell', attrs: { colspan: 8 } }, [
        node('strong', { text: 'No verified active events in this topic. ' }),
        node('span', { text: 'Nothing is inferred or substituted. ' }), externalLink('Series method', state.snapshot.meta.sources.series),
      ])));
    }
    for (const event of events) {
      const markets = marketsForEvent(event.event_ticker);
      const lead = markets[0] || null;
      const selected = lead && lead.ticker === state.selectedTicker;
      const row = node('tr', { class: selected ? 'selected' : '', attrs: lead ? { 'data-select-row': lead.ticker, tabindex: '0' } : {} });
      const select = () => { if (lead) selectMarket(lead.ticker); }
      if (lead) {
        row.addEventListener('click', (eventObject) => { if (!eventObject.target.closest('a,button')) select(); });
        row.addEventListener('keydown', (eventObject) => { if (eventObject.key === 'Enter' && !eventObject.target.closest('a,button')) select(); });
      }
      const eventButton = node('button', { class: 'event-button', text: event.title || event.event_ticker, attrs: { type: 'button' } });
      eventButton.addEventListener('click', select);
      const contractsButton = node('button', { class: 'btn compact ghost', text: 'Contracts', attrs: { type: 'button', 'aria-label': `Inspect contracts for ${event.title}` } });
      contractsButton.addEventListener('click', () => openEventDialog(event.event_ticker));
      const nameCell = node('td', { class: 'event-name' }, [
        eventButton,
        node('div', { class: 'row-sub' }, [node('span', { text: event.series_ticker }), node('span', { text: '·' }), node('span', { text: event.event_ticker }), contractsButton]),
      ]);
      const leadPrice = node('td', { class: 'num price-cell' }, [
        node('strong', { text: lead ? price(lead.mark_dollars) : '—' }),
        node('small', { text: lead ? `${blank(lead.mark_basis).replaceAll('_', ' ')} ${cents(lead.mark_dollars)}` : 'No tracked quote' }),
      ]);
      const statusText = lead?.result || lead?.status || '';
      row.append(
        textCell(event.topic_rank, 'rank'), nameCell,
        textCell(number(event.dollar_volume_24h) === null ? '—' : money(event.dollar_volume_24h, 0), 'num', number(event.dollar_volume_24h) === null ? 'Unverified' : money(event.dollar_volume_24h, 4)),
        textCell(money(event.estimated_turnover_24h, 0), 'num', event.estimated_turnover_24h === null ? 'Blank: no positive last-trade basis' : 'Price-weighted estimate: volume_24h_fp × last_price_dollars'),
        leadPrice, textCell(lead ? dateText(lead.close_time) : '—', 'small'),
        node('td', {}, badge(statusText || '—', lead?.result === 'yes' ? 'yes' : lead?.result === 'no' ? 'no' : 'demo')),
        node('td', {}, sourceLinks([['API', event.source_url], ['Demo site', event.website_url]])),
      );
      body.append(row);
    }
    table.append(body); wrap.append(table); card.append(head, wrap);
    card.append(node('div', { class: 'method-note' }, [
      node('strong', { text: 'Scope: ' }),
      node('span', { text: topic.slug === 'gas' ? 'Official Economics AAA gasoline/diesel series; natural gas, crude oil and policy bans excluded. ' :
        topic.slug === 'golf' ? 'Official Sports series with explicit golf/PGA/LPGA/LIV product terms. ' :
        topic.slug === 'culture' ? 'Official Entertainment and Culture series categories. ' :
        `Official ${topic.label} series category. ` }),
      externalLink('Classification evidence', `${CFG.DEMO_API_BASE}/series`),
    ]));
    container.append(card);
  }
}

async function staticEventDetail(eventTicker) {
  if (!state.liveStatic) return null;
  if (!state.staticContracts) state.staticContracts = await fetchJson('data/live-contracts.json', 10000);
  const event = state.liveStatic.events.find((row) => row.event_ticker === eventTicker);
  if (!event) return null;
  const series = (state.liveStatic.series || []).find((row) => row.ticker === event.series_ticker) || null;
  const sources = [...(event.settlement_sources || []), ...(series?.settlement_sources || [])];
  return {
    event, series,
    markets: state.staticContracts.contracts?.[eventTicker] || [],
    context_links: sources.filter((item) => isHttpUrl(item.url)).map((item) => ({ label: item.name || 'Official settlement source', url: item.url, causality: 'unverified' })),
  };
}

function renderEventDetail(detail, eventTicker) {
  const dialog = $('eventDialog'), body = $('dialogBody');
  setText('dialogTitle', detail.event.title || eventTicker);
    clear(body);
    const links = sourceLinks([['Official event API', detail.event.source_url], ['Demo event/series page', detail.event.website_url]]);
    body.append(node('p', { class: 'small muted' }, [
      node('span', { text: `${detail.event.series_ticker} · ${TOPIC_LABELS[detail.event.topic]} · 24h payout notional ${money(detail.event.dollar_volume_24h, 4)} · ` }), links,
    ]));
    if (detail.context_links?.length) {
      const contexts = node('div', { class: 'chat-links' });
      for (const item of detail.context_links) contexts.append(externalLink(item.label, item.url));
      body.append(node('p', { class: 'small' }, [node('strong', { text: 'Official/context links (not causal proof): ' }), contexts]));
    }
    const wrap = node('div', { class: 'table-wrap' });
    const table = node('table', {}, node('thead', {}, node('tr', {}, ['Contract', 'YES mark', 'Bid / ask', '24h contracts', '24h payout $', 'Status / result', 'Source'].map((label) => node('th', { text: label })))));
    const tbody = node('tbody');
    for (const market of detail.markets) {
      const inspect = node('button', { class: 'event-button', text: market.yes_sub_title || market.title || market.ticker, attrs: { type: 'button' } });
      inspect.addEventListener('click', () => { dialog.close(); selectMarket(market.ticker); });
      tbody.append(node('tr', {}, [
        node('td', {}, [inspect, node('div', { class: 'row-sub', text: market.ticker })]),
        textCell(`${price(market.mark_dollars)} ${cents(market.mark_dollars)}`, 'num'),
        textCell(`${price(market.yes_bid_dollars, { allowOne: false })} / ${price(market.yes_ask_dollars, { allowOne: false })}`, 'num'),
        textCell(quantity(market.volume_24h_fp), 'num'),
        textCell(money(market.dollar_volume_24h, 0), 'num'),
        node('td', {}, badge(market.result || market.status || '—', market.result || 'demo')),
        node('td', {}, sourceLinks([['API', market.source_url], ['Site', market.website_url]])),
      ]));
    }
    if (!detail.markets.length) tbody.append(node('tr', {}, node('td', { class: 'empty-cell', text: 'No live-dataset child markets returned.', attrs: { colspan: 7 } })));
    table.append(tbody); wrap.append(table); body.append(wrap);
}

async function openEventDialog(eventTicker) {
  const dialog = $('eventDialog');
  if (!dialog) return;
  setText('dialogTitle', eventTicker);
  const body = $('dialogBody'); clear(body); body.append(node('p', { class: 'muted', text: 'Loading official child markets…' }));
  if (!dialog.open) dialog.showModal();
  try {
    let detail;
    try {
      detail = await fetchJson(api(`/event?ticker=${encodeURIComponent(eventTicker)}`));
    } catch (apiError) {
      detail = await staticEventDetail(eventTicker);
      if (!detail) throw apiError;
    }
    renderEventDetail(detail, eventTicker);
  } catch (error) {
    clear(body); body.append(node('div', { class: 'banner error', text: `Could not load event: ${error.message}` }));
  }
}

function selectMarket(ticker) {
  if (!ticker) return;
  state.selectedTicker = ticker;
  try { localStorage.setItem('zencoryx.selectedMarket', ticker); } catch { /* storage optional */ }
  const url = new URL(location.href);
  url.searchParams.set('market', ticker); url.searchParams.set('window', String(state.windowSeconds));
  history.replaceState(null, '', url);
  renderEvents(); renderInspectorHeader(); loadInspector();
}

function renderInspectorHeader() {
  const market = selectedMarket();
  const empty = $('inspectorEmpty'), content = $('inspectorContent');
  if (!market) {
    if (empty) empty.hidden = false;
    if (content) content.hidden = true;
    return;
  }
  if (empty) empty.hidden = true;
  if (content) content.hidden = false;
  setText('selTitle', market.title || market.ticker);
  setText('selTicker', `${market.ticker} · ${market.event_ticker} · ${TOPIC_LABELS[market.topic] || market.topic}`);
  const apiLink = $('selApi'); if (apiLink) apiLink.href = market.source_url;
  const webLink = $('selWeb'); if (webLink) webLink.href = market.website_url || CFG.DEMO_WEBSITE;
  setText('selLast', price(market.last_price_dollars));
  setText('selBid', price(market.yes_bid_dollars, { allowOne: false }));
  setText('selAsk', price(market.yes_ask_dollars, { allowOne: false }));
  const bid = number(market.yes_bid_dollars), ask = number(market.yes_ask_dollars);
  setText('selSpread', bid > 0 && ask > 0 && ask < 1 && ask >= bid ? price(ask - bid) : '—');
  const badges = $('selBadges'); if (badges) {
    clear(badges); badges.append(badge('DEMO', 'demo'), badge(market.result || market.status || '—', market.result || 'info'));
  }
  document.querySelectorAll('[data-window]').forEach((button) => {
    const active = Number(button.dataset.window) === state.windowSeconds;
    button.classList.toggle('active', active); button.setAttribute('aria-pressed', String(active));
  });
  document.querySelectorAll('[data-book-side]').forEach((button) => {
    const active = button.dataset.bookSide === state.bookSide;
    button.classList.toggle('active', active); button.setAttribute('aria-pressed', String(active));
  });
}

async function loadInspector() {
  const market = selectedMarket();
  if (!market || !$('chartContainer')) return;
  const sequence = ++state.inspectorSequence;
  state.lastInspectorAt = Date.now();
  const ticker = market.ticker, windowSeconds = state.windowSeconds, side = state.bookSide;
  setText('chartNote', 'Loading verified observations…');
  try {
    const [chartResult, bookResult] = await Promise.allSettled([
      fetchJson(api(`/chart?ticker=${encodeURIComponent(ticker)}&window=${windowSeconds}`)),
      fetchJson(api(`/orderbook?ticker=${encodeURIComponent(ticker)}&side=${side}&depth=12`)),
    ]);
    if (sequence !== state.inspectorSequence) return;
    if (chartResult.status === 'fulfilled') renderChart(chartResult.value);
    else {
      clear($('chartContainer'));
      $('chartContainer').append(node('div', { class: 'chart-empty' }, [
        node('strong', { text: 'Price history sync pending' }),
        node('span', { text: `${chartResult.reason.message}. Official live liquidity remains below; no synthetic points are drawn.` }),
      ]));
      setText('chartNote', `Chart unavailable: ${chartResult.reason.message}`);
    }
    if (bookResult.status === 'fulfilled') renderBook(bookResult.value);
    else {
      rowsInto('bookTableBody', [], () => null, `Order book unavailable: ${bookResult.reason.message}`, 5);
      setText('bookNote', 'Official order-book request failed; no liquidity values were inferred.');
    }
  } catch (error) {
    if (sequence !== state.inspectorSequence) return;
    setText('chartNote', `Inspector request failed: ${error.message}. Last market row remains available; no values were invented.`);
  }
}

function renderChart(data) {
  const container = $('chartContainer');
  clear(container);
  const now = Date.now(), start = now - data.window_seconds * 1000;
  const points = data.points.filter((point) => Number.isFinite(point.t) && point.t >= start && point.t <= now + 60000 && number(point.p) !== null);
  state.chartPoints = points;
  state.chartHoverIndex = points.length - 1;
  if (!points.length) {
    container.append(node('div', { class: 'chart-empty' }, [
      node('strong', { text: 'No verified price points in this window' }),
      node('span', { text: data.window_seconds < 3600 ? 'The 15s server collector records changes only. Try 1h+ for official candle history; no synthetic points are drawn.' : 'Kalshi returned no candle closes or server observations for this range.' }),
    ]));
  } else {
    const width = 760, height = 270, left = 58, right = 18, top = 18, bottom = 36;
    const plotW = width - left - right, plotH = height - top - bottom;
    const x = (timestamp) => left + Math.max(0, Math.min(1, (timestamp - start) / (now - start))) * plotW;
    const y = (value) => top + (1 - Math.max(0, Math.min(1, value))) * plotH;
    const svg = svgNode('svg', { class: 'price-chart', viewBox: `0 0 ${width} ${height}`, role: 'img', 'aria-label': `${data.ticker} YES contract price over ${data.window_seconds} seconds; Y axis zero to one dollar`, tabindex: '0' });
    const defs = svgNode('defs');
    const gradient = svgNode('linearGradient', { id: 'chartArea', x1: '0', y1: '0', x2: '0', y2: '1' });
    gradient.append(svgNode('stop', { offset: '0%', 'stop-color': '#087a5b', 'stop-opacity': '.18' }), svgNode('stop', { offset: '100%', 'stop-color': '#087a5b', 'stop-opacity': '0' }));
    defs.append(gradient); svg.append(defs);
    for (const tick of [0, .25, .5, .75, 1]) {
      svg.append(svgNode('line', { class: 'chart-grid', x1: left, x2: width - right, y1: y(tick), y2: y(tick) }));
      svg.append(svgNode('text', { class: 'chart-axis', x: 8, y: y(tick) + 4 }, `$${tick.toFixed(2)}`));
    }
    const xTicks = data.window_seconds <= 900 ? 4 : 3;
    for (let index = 0; index <= xTicks; index++) {
      const timestamp = start + (now - start) * (index / xTicks);
      const label = new Intl.DateTimeFormat('en-US', { hour: '2-digit', minute: '2-digit', ...(data.window_seconds <= 900 ? { second: '2-digit' } : {}), hour12: false }).format(new Date(timestamp));
      svg.append(svgNode('text', { class: 'chart-axis', x: Math.max(left, Math.min(width - right - 48, x(timestamp) - (index === 0 ? 0 : 24))), y: height - 10 }, label));
    }
    if (points.length > 1) {
      const line = points.map((point, index) => `${index ? 'L' : 'M'}${x(point.t).toFixed(2)},${y(point.p).toFixed(2)}`).join(' ');
      const area = `${line} L${x(points[points.length - 1].t).toFixed(2)},${y(0)} L${x(points[0].t).toFixed(2)},${y(0)} Z`;
      svg.append(svgNode('path', { class: 'chart-area', d: area }), svgNode('path', { class: 'chart-line', d: line }));
    }
    const swings = (state.snapshot?.swings || []).filter((swing) => swing.ticker === data.ticker && parseTime(swing.observed_at) >= start && parseTime(swing.observed_at) <= now);
    for (const swing of swings) {
      const link = svgNode('a', { href: swing.source_url, target: '_blank', rel: 'noopener noreferrer' });
      link.append(svgNode('circle', { class: swing.direction === 'up' ? 'chart-swing-up' : 'chart-swing-down', cx: x(parseTime(swing.observed_at)), cy: y(number(swing.to_price)), r: 5 }, `${signedPrice(swing.delta)} at ${dateText(swing.observed_at)}; open official source`));
      svg.append(link);
    }
    const last = points[points.length - 1];
    svg.append(svgNode('circle', { class: 'chart-last', cx: x(last.t), cy: y(last.p), r: 5 }));
    const crosshair = svgNode('line', { class: 'chart-crosshair', y1: top, y2: height - bottom, visibility: 'hidden' });
    svg.append(crosshair);
    const tooltip = node('div', { class: 'chart-tooltip', attrs: { hidden: '' } });
    const showPoint = (index, clientX) => {
      const point = points[index]; if (!point) return;
      state.chartHoverIndex = index;
      crosshair.setAttribute('x1', x(point.t)); crosshair.setAttribute('x2', x(point.t)); crosshair.setAttribute('visibility', 'visible');
      clear(tooltip);
      tooltip.append(node('strong', { text: price(point.p) }), node('div', { text: dateText(point.t) }), node('div', { class: 'muted', text: `${blank(point.basis).replaceAll('_', ' ')} · ${point.tier === 'official_candle' ? 'official candle' : 'observed tick'}` }), externalLink('Official point source ↗', point.source));
      tooltip.hidden = false;
      const rect = container.getBoundingClientRect();
      const desiredX = clientX === undefined ? (x(point.t) / width) * rect.width : clientX - rect.left + 12;
      tooltip.style.left = `${Math.max(6, Math.min(rect.width - 220, desiredX))}px`;
      tooltip.style.top = '12px';
    };
    const hidePoint = () => { tooltip.hidden = true; crosshair.setAttribute('visibility', 'hidden'); };
    svg.addEventListener('mousemove', (eventObject) => {
      const rect = svg.getBoundingClientRect();
      const mouseX = (eventObject.clientX - rect.left) * (width / rect.width);
      let nearest = 0, distance = Infinity;
      points.forEach((point, index) => { const next = Math.abs(x(point.t) - mouseX); if (next < distance) { distance = next; nearest = index; } });
      showPoint(nearest, eventObject.clientX);
    });
    svg.addEventListener('mouseleave', hidePoint);
    svg.addEventListener('keydown', (eventObject) => {
      if (!['ArrowLeft', 'ArrowRight', 'Escape'].includes(eventObject.key)) return;
      eventObject.preventDefault();
      if (eventObject.key === 'Escape') return hidePoint();
      const next = Math.max(0, Math.min(points.length - 1, state.chartHoverIndex + (eventObject.key === 'ArrowRight' ? 1 : -1)));
      showPoint(next);
    });
    svg.addEventListener('blur', hidePoint);
    container.append(svg, tooltip);
  }
  setText('chartNote', `${points.length} verified ${points.length === 1 ? 'point' : 'points'} · ${data.observation_note}`);
  const detailsBody = $('chartPoints');
  if (detailsBody) {
    clear(detailsBody);
    const table = node('table', {}, node('tbody', {}, points.slice(-6).reverse().map((point) => node('tr', {}, [
      textCell(dateText(point.t), 'small'), textCell(price(point.p), 'num'), textCell(point.basis, 'small'), node('td', {}, externalLink('Source', point.source)),
    ]))));
    detailsBody.append(table);
  }
}

function renderBook(data) {
  const asks = data.rows.filter((row) => row.side === 'ask').sort((a, b) => a.price - b.price).slice(0, 6).reverse();
  const bids = data.rows.filter((row) => row.side === 'bid').sort((a, b) => b.price - a.price).slice(0, 6);
  const rows = [...asks, ...bids];
  const maxQuantity = Math.max(1, ...rows.map((row) => number(row.quantity) || 0));
  rowsInto('bookTableBody', rows, (level) => {
    const row = node('tr', { class: level.side });
    const sideCell = node('td', {}, [node('span', { class: 'depth-bar' }), node('span', { text: level.side === 'ask' ? `${data.outcome_side.toUpperCase()} ask${level.derived_from ? '*' : ''}` : `${data.outcome_side.toUpperCase()} bid` })]);
    sideCell.querySelector('.depth-bar').style.setProperty('--depth', `${Math.max(2, (level.quantity / maxQuantity) * 100)}%`);
    row.append(sideCell, textCell(price(level.price), 'num'), textCell(quantity(level.quantity), 'num'), textCell(money(level.cash_liquidity, 2), 'num'), node('td', {}, externalLink('↗', level.source_url)));
    return row;
  }, `No resting ${data.outcome_side.toUpperCase()} liquidity returned (official empty book).`, 5);
  setText('bookNote', `${data.methodology} Fetched ${timeText(data.meta.fetched_at)}.`);
}

function chatItem(alert, modelFeed) {
  const directionUp = number(alert.delta) >= 0;
  const item = node('li', { class: `chat-item ${directionUp ? 'up' : 'down'} ${modelFeed ? 'model' : ''}` });
  const top = node('div', { class: 'chat-top' }, [
    node('time', { class: 'chat-time', text: `${timeText(alert.observed_at)} · ${ageText(alert.observed_at)}`, attrs: { datetime: alert.observed_at, title: dateText(alert.observed_at) } }),
    node('span', { class: 'chat-delta', text: `${directionUp ? '▲ ' : '▼ '}${signedPrice(alert.delta)}` }),
  ]);
  const title = node('div', { class: 'chat-title' }, [externalLink(alert.ticker, alert.event_source_url), node('span', { class: 'muted', text: ` · ${TOPIC_LABELS[alert.topic] || alert.topic}` })]);
  const details = [
    `${price(alert.from_price)} → ${price(alert.to_price)}`,
    `${alert.detection_method === 'official_previous_trade' ? 'consecutive trades' : `rolling ${quantity(alert.window_seconds, 0)}s`}`,
    `score ${alert.model_score}/100`,
  ];
  if (modelFeed) details.push(`gross win payoff ${percent(alert.gross_payoff_roi, 0)}`, `entry ${price(alert.candidate_entry)} ${String(alert.candidate_side || '').toUpperCase()}`, 'expected ROI uncalibrated');
  const links = node('div', { class: 'chat-links' }, [
    externalLink('Trade/source data', alert.source_url), externalLink('Event API', alert.event_source_url), externalLink('Demo website', alert.website_url),
    ...(alert.context_links || []).slice(0, 2).map((item) => externalLink(item.label, item.url)),
    node('span', { class: 'muted', text: 'Context ≠ verified cause' }),
  ]);
  item.append(top, title, node('div', { class: 'chat-detail', text: details.join(' · ') }), links);
  return item;
}
function renderChat(kind, force = false) {
  if (!state.snapshot || (state.chatPaused[kind] && !force)) return;
  const isModel = kind === 'model';
  const rows = isModel ? state.snapshot.model_swings || [] : state.snapshot.swings || [];
  const list = $(isModel ? 'modelChat' : 'allChat');
  if (!list) return;
  const previousScroll = list.scrollTop;
  clear(list);
  if (!rows.length) {
    list.append(node('li', { class: 'chat-empty' }, [
      node('strong', { text: isModel ? 'No selective execution-quality alerts yet' : 'Waiting for a verified ≥$0.10 last-trade swing' }),
      node('span', { text: isModel ? 'Requires score ≥65, spread ≤$0.08, ≥50 contracts 24h volume, ≤72h horizon and ≥100% gross winning payoff. Expected ROI remains blank.' : 'Quote-only changes do not create trade alerts. Nothing is pre-filled.' }),
    ]));
  } else for (const alert of rows) list.append(chatItem(alert, isModel));
  if (previousScroll > 30) list.scrollTop = previousScroll;
  setText(isModel ? 'modelCount' : 'allCount', String(rows.length));
  if (state.pending[kind]) {
    state.pending[kind] = 0; setText(isModel ? 'pendingModel' : 'pendingAll', '');
  }
}
function processNewAlerts() {
  const rows = state.snapshot?.swings || [];
  const fresh = rows.filter((alert) => !state.knownAlerts.has(alert.id));
  for (const alert of rows) state.knownAlerts.add(alert.id);
  if (state.initialAlertsLoaded && fresh.length) {
    if (state.chatPaused.all) { state.pending.all += fresh.length; setText('pendingAll', `${state.pending.all} new`); }
    const freshModel = fresh.filter((alert) => alert.model_liked);
    if (state.chatPaused.model && freshModel.length) { state.pending.model += freshModel.length; setText('pendingModel', `${state.pending.model} new`); }
    if (state.sound) playBeep(fresh[0].delta >= 0 ? 660 : 420);
    if ('Notification' in window && Notification.permission === 'granted') {
      const alert = fresh[0];
      new Notification(`${signedPrice(alert.delta)} · ${alert.ticker}`, { body: `${price(alert.from_price)} → ${price(alert.to_price)} · Kalshi Demo`, tag: `z7-${alert.id}` });
    }
  }
  state.initialAlertsLoaded = true;
}
function playBeep(frequency) {
  try {
    state.audio ||= new (window.AudioContext || window.webkitAudioContext)();
    const oscillator = state.audio.createOscillator(), gain = state.audio.createGain();
    oscillator.frequency.value = frequency; gain.gain.setValueAtTime(.035, state.audio.currentTime);
    gain.gain.exponentialRampToValueAtTime(.0001, state.audio.currentTime + .16);
    oscillator.connect(gain); gain.connect(state.audio.destination); oscillator.start(); oscillator.stop(state.audio.currentTime + .17);
  } catch { /* optional enhancement */ }
}

function renderAccount() {
  const account = state.snapshot?.account;
  if (!account) return;
  setText('accountCaptured', account.connected ? `Account-wide demo snapshot · ${dateText(account.captured_at)} (${ageText(account.captured_at)})` : account.locked ? 'Demo account locked: signed account data requires the server-side desk token (F-45-01 gate)' : 'Demo account not connected');
  const sources = $('accountSources'); if (sources) {
    clear(sources);
    for (const url of account.source_urls || []) sources.append(externalLink(new URL(url).pathname.replace('/trade-api/v2/', ''), url));
  }
  rowsInto('positionBody', account.positions || [], (position) => node('tr', {}, [
    node('td', {}, [node('strong', { text: position.ticker }), node('div', { class: 'row-sub', text: position.last_updated_ts ? dateText(position.last_updated_ts) : '' })]),
    textCell(quantity(position.position_fp, 4), 'num', 'Raw signed Kalshi position_fp'),
    textCell(money(position.market_exposure_dollars, 4), 'num'),
    textCell(money(position.realized_pnl_dollars, 4), 'num'),
    textCell(money(position.fees_paid_dollars, 4), 'num'),
    node('td', {}, externalLink('Market API', marketSource(position.ticker))),
  ]), 'No non-zero demo positions returned. Blank is not inferred as zero elsewhere.', 6);

  rowsInto('demoOrderBody', state.snapshot.demo_orders || [], (order) => {
    const request = order.request_payload || {};
    return node('tr', {}, [
      node('td', {}, [node('strong', { text: order.strategy }), node('div', { class: 'row-sub', text: order.client_order_id })]),
      node('td', {}, externalLink(order.ticker, marketSource(order.ticker))),
      textCell(`${request.side || '—'} · ${quantity(request.count)} @ ${price(request.price)}`, 'num'),
      node('td', {}, badge(order.status, order.status === 'rejected' ? 'down' : 'demo')),
      textCell(`${quantity(order.fill_count)} / ${quantity(order.remaining_count)}`, 'num', 'Filled / remaining'),
      textCell(order.average_fee_paid === null ? '—' : money(order.average_fee_paid, 6), 'num', 'Average fee paid per contract, when supplied by V2'),
      node('td', {}, sourceLinks([['V2 schema', order.schema_source_url], ['Order API', order.source_url]])),
    ]);
  }, 'No order has been submitted by desk-api. Account-wide activity from other clients appears below.', 7);

  rowsInto('accountOrderBody', account.orders || [], (order) => node('tr', {}, [
    node('td', {}, [externalLink(order.ticker || '—', marketSource(order.ticker)), node('div', { class: 'row-sub', text: order.client_order_id || order.order_id || 'ID unavailable' })]),
    textCell(order.side, 'num'), textCell(price(order.yes_price_dollars), 'num'),
    textCell(order.status, 'small'), textCell(`${quantity(order.fill_count_fp)} / ${quantity(order.remaining_count_fp)}`, 'num', 'Filled / remaining fixed-point'),
    textCell(dateText(order.created_time), 'small'),
    node('td', {}, sourceLinks([['Market', marketSource(order.ticker)], ['Orders API', (account.source_urls || []).find((url) => url.includes('/portfolio/orders'))]])),
  ]), 'No account-wide orders returned.', 7);

  rowsInto('fillBody', account.fills || [], (fill) => node('tr', {}, [
    textCell(dateText(fill.created_time), 'small'), node('td', {}, externalLink(fill.ticker || '—', marketSource(fill.ticker))),
    textCell(fill.side, 'small'), textCell(quantity(fill.count_fp), 'num'), textCell(price(fill.yes_price_dollars), 'num'),
    textCell(blank(fill.fee_cost), 'num', 'Raw API fee_cost field; units are not relabeled without schema confirmation'),
    textCell(fill.is_taker === undefined ? '—' : String(fill.is_taker), 'small'),
    node('td', {}, sourceLinks([['Market', marketSource(fill.ticker)], ['Fills API', (account.source_urls || []).find((url) => url.includes('/portfolio/fills'))]])),
  ]), 'No account-wide fills returned.', 8);

  rowsInto('settlementBody', account.settlements || [], (settlement) => node('tr', {}, [
    textCell(dateText(settlement.settled_time), 'small'), node('td', {}, externalLink(settlement.ticker || '—', marketSource(settlement.ticker))),
    node('td', {}, badge(settlement.market_result || '—', settlement.market_result)),
    textCell(`${quantity(settlement.yes_count_fp)} / ${quantity(settlement.no_count_fp)}`, 'num', 'YES / NO settled contracts'),
    textCell(money(settlement.revenue_dollars, 4), 'num'), textCell(money(settlement.value_dollars, 4), 'num'),
    textCell(blank(settlement.fee_cost), 'num', 'Raw API fee_cost'),
    node('td', {}, sourceLinks([['Market', marketSource(settlement.ticker)], ['Settlements API', (account.source_urls || []).find((url) => url.includes('/portfolio/settlements'))]])),
  ]), 'No account-wide settlement records returned.', 8);
}

function groupLabel(dimension, key) {
  if (dimension === 'topic') return TOPIC_LABELS[key] || key;
  if (dimension === 'strategy') return STRATEGY_LABELS[key] || key;
  return String(key || '').replaceAll('_', ' ');
}
function renderAnalysis() {
  const all = state.snapshot?.trade_analysis || [];
  const rows = all.filter((row) => row.dimension === state.analysisDimension);
  const renderer = (row) => {
    const details = node('details', { class: 'source-details' }, [node('summary', { text: `${row.source_urls.length} market sources` })]);
    const list = node('div'); for (const url of row.source_urls) list.append(externalLink(new URL(url).pathname.split('/').pop(), url));
    details.append(list);
    return node('tr', {}, [
      node('td', {}, [node('strong', { text: groupLabel(row.dimension, row.key) }), node('div', { class: 'row-sub', text: row.dimension.replace('_', ' ') })]),
      textCell(row.trades, 'num'), textCell(row.open, 'num'), textCell(row.closed, 'num'),
      textCell(row.win_rate === null ? '—' : `${row.wins}/${row.closed} · ${percent(row.win_rate)}`, 'num'),
      node('td', { class: 'num' }, pnlNode(row.realized_pnl, 4)),
      node('td', { class: 'num' }, pnlNode(row.unrealized_pnl_after_estimated_fees, 4)),
      textCell(percent(row.realized_roi, 2), 'num'), node('td', {}, details),
    ]);
  };
  rowsInto('analysisBody', rows, renderer, 'No paper trades in this grouping yet. Performance remains blank.', 9);
  document.querySelectorAll('[data-analysis-dimension]').forEach((button) => {
    const active = button.dataset.analysisDimension === state.analysisDimension;
    button.classList.toggle('active', active); button.setAttribute('aria-pressed', String(active));
  });

  rowsInto('tradeBody', state.snapshot?.trades || [], (trade) => node('tr', {}, [
    textCell(dateText(trade.opened_at), 'small'),
    node('td', {}, [externalLink(trade.ticker, trade.source_url), node('div', { class: 'row-sub', text: `${TOPIC_LABELS[trade.topic]} · ${trade.side.toUpperCase()}` })]),
    textCell(groupLabel('strategy', trade.strategy), 'small'), textCell(groupLabel('trade_type', trade.trade_type), 'small'),
    textCell(`${quantity(trade.quantity)} @ ${price(trade.entry_price)}`, 'num'),
    textCell(trade.exit_price === null ? '—' : price(trade.exit_price), 'num'),
    textCell(money((number(trade.entry_fee_estimate) || 0) + (number(trade.exit_fee_estimate) || 0), 4), 'num', 'Estimated general taker fees; series terms govern'),
    node('td', {}, [badge(trade.status, trade.status === 'open' ? 'info' : 'demo'), node('div', { class: 'row-sub', text: trade.exit_reason || '' })]),
    node('td', { class: 'num' }, trade.status === 'open' ? node('span', { text: '—' }) : pnlNode(trade.realized_pnl, 4)),
    node('td', {}, sourceLinks([['Market', trade.source_url], ['Fee schedule', trade.fee_source_url]])),
  ]), 'No automated paper trades yet. Entries require a verified ≥$0.10 last-trade swing and an executable ask.', 10);
}

function renderStrategies() {
  const grid = $('strategyGrid');
  if (grid && state.snapshot) {
    clear(grid);
    for (const [key, strategy] of Object.entries(state.snapshot.meta.strategies || {})) {
      const metrics = (state.snapshot.trade_analysis || []).find((row) => row.dimension === 'strategy' && row.key === key);
      grid.append(node('article', { class: 'recommendation' }, [
        node('span', { class: 'priority', text: `PAPER STRATEGY · ${strategy.tradeType.toUpperCase()}` }),
        node('h3', { text: strategy.label }), node('p', { text: strategy.description }),
        node('div', { class: 'metric-row' }, [
          node('span', { class: 'metric-chip', text: `${metrics?.trades || 0} trades` }),
          node('span', { class: 'metric-chip', text: `Stake $${strategy.stake}` }),
          node('span', { class: 'metric-chip', text: `Win rate ${percent(metrics?.win_rate)}` }),
          node('span', { class: 'metric-chip', text: `Realized ${money(metrics?.realized_pnl, 4)}` }),
        ]),
        externalLink('Official market-data method', state.snapshot.meta.sources.markets),
      ]));
    }
  }
  const backtests = state.snapshot?.backtests || [];
  const discover = state.snapshot?.jobs?.find((job) => job.name === 'discover');
  const warmup = discover?.metadata?.backtests;
  setText('backtestStatus', backtests.length ? `Latest causal replay per strategy · recorded REST observations · ${ageText(backtests[0].created_at)}` :
    warmup?.status === 'warming_up' ? `Warming up: ${warmup.tick_count || 0}/${warmup.required_ticks || 50} observations and at least ${warmup.required_span_seconds || 300}s span. Unit/fixture tests already pass; live replay performance is not fabricated.` : 'Waiting for sufficient recorded live observations.');
  rowsInto('backtestBody', backtests, (test) => {
    const assumptions = node('details', { class: 'source-details' }, [node('summary', { text: 'Assumptions & source' }), node('pre', { class: 'json', text: JSON.stringify(test.assumptions, null, 2) }), externalLink('Official market data', test.source_url)]);
    return node('tr', {}, [
      node('td', {}, node('strong', { text: groupLabel('strategy', test.strategy) })),
      textCell(`${dateText(test.data_start)} → ${dateText(test.data_end)}`, 'small'),
      textCell(test.tick_count, 'num'), textCell(`${test.closed_trade_count}/${test.trade_count}`, 'num', 'Closed / total entries'),
      textCell(test.win_rate === null ? '—' : percent(test.win_rate), 'num'),
      textCell(money(test.starting_equity, 2), 'num'), textCell(money(test.ending_equity, 2), 'num'),
      node('td', { class: 'num' }, pnlNode(test.realized_pnl, 4)), textCell(money(test.max_drawdown, 4), 'num'), node('td', {}, assumptions),
    ]);
  }, 'No completed live-observation replay yet.', 10);
}

function renderResolutions() {
  const snapshot = state.snapshot; if (!snapshot) return;
  const unresolved = (snapshot.events || []).filter((event) => !event.all_finalized_at)
    .sort((a, b) => (a.topic_rank === null) - (b.topic_rank === null) || Number(a.topic_rank || 99) - Number(b.topic_rank || 99));
  const watchRenderer = (event) => node('tr', {}, [
    node('td', {}, [externalLink(event.title || event.event_ticker, event.source_url), node('div', { class: 'row-sub', text: event.event_ticker })]),
    textCell(TOPIC_LABELS[event.topic], 'small'), textCell(event.topic_rank ? `#${event.topic_rank}` : 'Prior leader', 'num'),
    node('td', {}, badge(event.last_open_scan_at ? 'Active child market(s)' : 'Closed · awaiting finalization', event.last_open_scan_at ? 'demo' : 'warn')),
    textCell('—', 'num', 'Outcome is intentionally blank until official determination'),
    textCell(dateText(event.updated_at), 'small'),
    node('td', {}, sourceLinks([['Event API', event.source_url], ['Demo site', event.website_url], ['Lifecycle', snapshot.meta.sources.lifecycle]])),
  ]);
  rowsInto('resolutionWatchBody', unresolved, watchRenderer, 'No unresolved tracked events.', 7);
  rowsInto('resolutionPreviewBody', unresolved.slice(0, 6), watchRenderer, 'No tracked events awaiting resolution.', 7);
  const resolvedRenderer = (market) => node('tr', {}, [
    node('td', {}, [externalLink(market.title || market.ticker, market.source_url), node('div', { class: 'row-sub', text: market.ticker })]),
    textCell(TOPIC_LABELS[market.topic], 'small'), node('td', {}, badge(market.result.toUpperCase(), market.result)),
    textCell(market.status, 'small'), textCell(dateText(market.settlement_ts || market.observed_at), 'small'),
    node('td', {}, sourceLinks([['Market API', market.source_url], ['Event API', `${CFG.DEMO_API_BASE}/events/${encodeURIComponent(market.event_ticker)}`], ['Demo site', market.website_url]])),
  ]);
  rowsInto('resolutionBody', snapshot.resolutions || [], resolvedRenderer, 'No tracked market has reported Yes/No determination yet. Price is never used as a substitute.', 6);
}

function renderFlags() {
  rowsInto('flagBody', state.snapshot?.flags || [], (flag) => node('tr', {}, [
    node('td', {}, [node('strong', { class: 'num', text: flag.code }), node('div', { class: 'row-sub', text: flag.area })]),
    node('td', {}, badge(flag.severity, flag.severity)),
    node('td', { class: 'flag-finding' }, [node('div', { class: 'flag-title', text: flag.title }), node('p', { class: 'small', text: flag.finding }), node('p', { class: 'small muted', text: `Impact: ${flag.impact}` }), node('p', { class: 'small', text: `Action: ${flag.recommended_action}` })]),
    node('td', {}, badge(flag.status, flag.status === 'open' ? 'warn' : flag.status === 'mitigated' ? 'info' : 'demo')),
    textCell(dateText(flag.last_checked_at), 'small'),
    node('td', {}, sourceLinks([['Official source', flag.source_url], ...(flag.evidence_url ? [['Evidence', flag.evidence_url]] : [])])),
  ]), 'No review findings loaded.', 6);
}

function renderJobs() {
  rowsInto('jobBody', state.snapshot?.jobs || [], (job) => {
    const metadata = job.metadata || {};
    const brief = job.name === 'discover'
      ? `${metadata.complete_scan ? 'Complete scan' : 'Incomplete/failed'} · ${quantity(metadata.open_events_scanned, 0)} events · ${quantity(metadata.nested_markets_evaluated ?? metadata.open_markets_scanned, 0)} scoped markets · ${metadata.quote_ticker_count || 0} quote tickers`
      : job.name === 'quotes'
        ? `${metadata.tracked || 0} tracked · ${metadata.ticks_inserted || 0} ticks · ${metadata.alerts_inserted || 0} alerts · ${metadata.sim_opened || 0} paper opens`
        : `${metadata.positions || 0} positions · ${metadata.orders || 0} orders · ${metadata.fills || 0} fills · ${metadata.execution?.skipped || metadata.execution?.kind || 'reconciled'}`;
    return node('tr', {}, [
      node('td', {}, node('strong', { class: 'num', text: job.name })),
      node('td', {}, badge(job.last_error ? 'Error' : job.last_success_at ? 'Healthy' : 'Pending', job.last_error ? 'down' : 'demo')),
      textCell(ageText(job.last_started_at), 'num', dateText(job.last_started_at)),
      textCell(job.last_duration_ms === null ? '—' : `${job.last_duration_ms} ms`, 'num'),
      node('td', {}, [node('div', { class: 'small', text: brief }), ...(job.last_error ? [node('div', { class: 'small down', text: job.last_error })] : []), node('details', { class: 'source-details' }, [node('summary', { text: 'Run metadata' }), node('pre', { class: 'json', text: JSON.stringify(metadata, null, 2) })])]),
      node('td', {}, sourceLinks([['Supabase Cron', 'https://supabase.com/docs/guides/cron'], ['Kalshi demo API', CFG.DEMO_API_BASE]])),
    ]);
  }, 'No collector job records loaded.', 6);
}

async function loadConnections() {
  if (!$('connectionBody')) return;
  try {
    if (!state.connections) state.connections = await fetchJson('data/connections.json', 8000);
    setText('connectionsVerified', `Connector evidence recorded ${dateText(state.connections.verified_at)}. “Verified” means resource/API inspection succeeded; it does not imply every optional deployment path is enabled.`);
    rowsInto('connectionBody', state.connections.connections, (connection) => {
      const isSupabase = connection.system === 'Supabase' && state.health?.ok;
      return node('tr', {}, [
        node('td', {}, node('div', { class: 'connection-name' }, [node('span', { class: 'connection-icon', text: connection.icon }), node('span', { text: connection.system })])),
        node('td', {}, badge(isSupabase ? `Live API v${state.health.version} OK` : connection.status, connection.status === 'verified' ? 'demo' : 'warn')),
        node('td', {}, [externalLink(connection.resource, connection.url), node('p', { class: 'small muted', text: isSupabase ? `${connection.detail} Live health probe succeeded ${timeText(state.health.time)}.` : connection.detail })]),
        node('td', {}, externalLink('Manual review ↗', connection.review_url)),
      ]);
    }, 'No connection registry entries loaded.', 4);
  } catch (error) {
    rowsInto('connectionBody', [], () => null, `Connection registry failed to load: ${error.message}`, 4);
  }
}

function renderCoverage() {
  const snapshot = state.snapshot; if (!snapshot || !$('coverageBody')) return;
  const datasets = [
    ['Ranked events', snapshot.events, (row) => [row.source_url, row.website_url]],
    ['Tracked markets', snapshot.markets, (row) => [row.source_url, row.website_url]],
    ['All-event alert rows', snapshot.swings, (row) => [row.source_url, row.event_source_url, row.website_url]],
    ['Selective alert rows', snapshot.model_swings, (row) => [row.source_url, row.event_source_url]],
    ['Paper trade rows', snapshot.trades, (row) => [row.source_url, row.fee_source_url]],
    ['Resolution rows', snapshot.resolutions, (row) => [row.source_url]],
    ['Desk V2 order rows', snapshot.demo_orders, (row) => [row.source_url, row.schema_source_url]],
    ['Review findings', snapshot.flags, (row) => [row.source_url]],
  ];
  rowsInto('coverageBody', datasets.map(([label, rows, predicate]) => ({ label, rows, valid: rows.filter((row) => predicate(row).every(isHttpUrl)).length })), (row) => node('tr', {}, [
    textCell(row.label), textCell(row.rows.length, 'num'), textCell(row.valid, 'num'),
    node('td', {}, badge(row.valid === row.rows.length ? '100% linked' : 'Review', row.valid === row.rows.length ? 'demo' : 'down')),
    node('td', {}, externalLink('Source register', 'sources.html')),
  ]), 'No datasets loaded.', 5);
}

function renderLeaders() {
  const leaders = (state.snapshot?.topics || []).map((topic) => ({ topic, event: topEvents(topic.slug)[0] })).filter((row) => row.event);
  rowsInto('leaderBody', leaders, ({ topic, event }) => node('tr', {}, [
    node('td', {}, node('strong', { text: topic.label })),
    node('td', {}, [externalLink(event.title || event.event_ticker, event.website_url || event.source_url), node('div', { class: 'row-sub', text: event.event_ticker })]),
    textCell(money(event.dollar_volume_24h, 0), 'num'), textCell(money(event.estimated_turnover_24h, 0), 'num'),
    textCell('Highest 24h payout-notional live event in the complete in-scope scan; not a trade recommendation.', 'small'),
    node('td', {}, sourceLinks([['Official event API', event.source_url], ['Demo site', event.website_url]])),
  ]), 'Leaders will appear after the first complete discovery run.', 6);
}

function renderStatus() {
  const pill = $('connectionPill');
  if (!pill) return;
  const snapshot = state.snapshot;
  const discover = snapshot?.jobs?.find((job) => job.name === 'discover');
  const quotes = snapshot?.jobs?.find((job) => job.name === 'quotes');
  const recentSuccess = Date.now() - state.lastSuccessAt < 45000;
  const discoveryFresh = parseTime(discover?.last_success_at) > Date.now() - 20 * 60000;
  const quotesFresh = !quotes?.metadata?.tracked || parseTime(quotes?.last_success_at) > Date.now() - 75000;
  const actionsSnapshotFresh = Boolean(state.liveStatic) && parseTime(snapshot?.meta?.generated_at) > Date.now() - 2 * 3600000;
  const mode = !snapshot ? (state.refreshing ? 'connecting' : 'offline') : !state.liveStatic && recentSuccess && discoveryFresh && quotesFresh && !discover?.last_error ? 'live' : 'degraded';
  pill.className = `connection-pill ${mode}`;
  setText('connectionText', mode === 'live' ? 'LIVE DEMO' : actionsSnapshotFresh ? 'DEMO · ACTIONS SNAPSHOT' : mode === 'degraded' ? 'DEMO · DEGRADED' : mode === 'connecting' ? 'CONNECTING' : 'DEMO · OFFLINE');
  pill.title = snapshot ? `Snapshot ${dateText(snapshot.meta.generated_at)} · discovery ${ageText(discover?.last_success_at)} · quotes ${ageText(quotes?.last_success_at)}` : 'No verified snapshot';
  setText('releaseTime', snapshot ? `Data ${timeText(snapshot.meta.generated_at)} · ${CFG.RELEASE}` : CFG.RELEASE);
}

function showBanner(message, kind = 'info') {
  const banner = $('systemBanner'); if (!banner) return;
  banner.className = `banner ${kind}`; banner.hidden = !message;
  if (!message) { clear(banner); return; }
  clear(banner); banner.append(node('p', { text: message }));
}
function evaluateJobBanner() {
  const discover = state.snapshot?.jobs?.find((job) => job.name === 'discover');
  if (state.liveStatic) {
    showBanner(`Official GitHub Actions snapshot from ${ageText(state.liveStatic.meta.generated_at)}: ${quantity(state.liveStatic.meta.open_events_scanned, 0)} open events scanned to cursor exhaustion. ${discover?.last_success_at && !discover?.last_error ? 'Server jobs report recent activity; this view stays labeled Actions snapshot until database leader rows are served.' : '15-second server quote sync is still initializing; order book remains live and sparse chart history is not invented.'}`, 'info');
  } else if (discover?.last_error && !discover?.last_success_at) {
    showBanner(`Initial complete market discovery has not succeeded yet (${discover.last_error}). Event tables stay empty rather than showing partial rankings. Authenticated account reconciliation runs independently.`, 'error');
  } else if (discover?.last_error) {
    showBanner(`Latest discovery refresh failed (${discover.last_error}). Displaying the last verified snapshot from ${ageText(discover.last_success_at)}; stale data is labeled.`, 'info');
  } else showBanner('');
}

async function refreshSnapshot({ initial = false } = {}) {
  if (state.refreshing || document.hidden) return;
  state.refreshing = true; renderStatus();
  const button = $('refreshButton'); if (button) { button.disabled = true; button.textContent = 'Refreshing…'; }
  try {
    const query = PRESET_TOPIC === 'all' ? '' : `?topic=${encodeURIComponent(PRESET_TOPIC)}`;
    const [apiSnapshot, health] = await Promise.all([
      fetchJson(api(`/snapshot${query}`)),
      fetchJson(api('/health'), 10000).catch(() => null),
    ]);
    let snapshot = apiSnapshot;
    state.liveStatic = null;
    if (!apiSnapshot.events?.length) {
      try {
        const staticData = await fetchJson('data/live-markets.json', 8000);
        const generatedMs = parseTime(staticData.meta?.generated_at);
        if (staticData.meta?.complete_scan === true && staticData.events?.length && Number.isFinite(generatedMs) && generatedMs <= Date.now() + 300000 && Date.now() - generatedMs <= 2 * 3600000) {
          const scopedStatic = PRESET_TOPIC === 'all' ? staticData : {
            ...staticData,
            events: staticData.events.filter((row) => row.topic === PRESET_TOPIC),
            markets: staticData.markets.filter((row) => row.topic === PRESET_TOPIC),
            series: (staticData.series || []).filter((row) => row.topic === PRESET_TOPIC),
          };
          state.liveStatic = scopedStatic;
          state.staticContracts = null;
          snapshot = {
            ...apiSnapshot,
            ...scopedStatic,
            swings: apiSnapshot.swings,
            model_swings: apiSnapshot.model_swings,
            trades: apiSnapshot.trades,
            trade_analysis: apiSnapshot.trade_analysis,
            backtests: apiSnapshot.backtests,
            backtest_status: apiSnapshot.backtest_status,
            resolutions: apiSnapshot.resolutions,
            flags: apiSnapshot.flags,
            jobs: apiSnapshot.jobs,
            account: apiSnapshot.account,
            demo_orders: apiSnapshot.demo_orders,
            meta: { ...apiSnapshot.meta, ...scopedStatic.meta, sources: { ...apiSnapshot.meta.sources, ...scopedStatic.meta.sources } },
          };
        }
      } catch { /* API empty state and job error remain authoritative */ }
    }
    state.snapshot = snapshot; state.health = health; state.lastSuccessAt = Date.now();
    if (initial && !state.selectedTicker) {
      try { state.selectedTicker = localStorage.getItem('zencoryx.selectedMarket'); } catch { /* optional */ }
    }
    ensureSelection(); processNewAlerts();
    renderKpis(); renderEvents(); renderInspectorHeader(); renderChat('all'); renderChat('model');
    renderAccount(); renderAnalysis(); renderStrategies(); renderResolutions(); renderFlags(); renderJobs(); renderCoverage(); renderLeaders();
    evaluateJobBanner();
    if (initial) await loadInspector();
    if (state.connections) await loadConnections();
  } catch (error) {
    showBanner(`Live desk API unavailable: ${error.message}. ${state.snapshot ? `Showing last verified data from ${ageText(state.lastSuccessAt)}.` : 'No synthetic fallback is used.'}`, 'error');
  } finally {
    state.refreshing = false;
    if (button) { button.disabled = false; button.textContent = 'Refresh'; }
    renderStatus();
  }
}

function exportCurrent(kind) {
  const snapshot = state.snapshot; if (!snapshot) return;
  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  if (kind === 'events') {
    const events = PRESET_TOPIC === 'all' ? allRankedEvents() : topEvents(PRESET_TOPIC);
    downloadCsv(`zencoryx-demo-events-${stamp}.csv`, ['topic', 'rank', 'event_ticker', 'series_ticker', 'title', 'volume_24h_fp', 'dollar_volume_24h_payout_notional', 'estimated_turnover_24h', 'official_event_api', 'demo_website'],
      events.map((event) => [event.topic, event.topic_rank, event.event_ticker, event.series_ticker, event.title, event.volume_24h_fp, event.dollar_volume_24h, event.estimated_turnover_24h, event.source_url, event.website_url]));
  } else if (kind === 'alerts') {
    downloadCsv(`zencoryx-demo-alerts-${stamp}.csv`, ['observed_at', 'topic', 'event_ticker', 'ticker', 'direction', 'from_yes_price', 'to_yes_price', 'delta', 'detection_method', 'model_score', 'model_liked', 'gross_payoff_roi_not_expected_roi', 'expected_roi_unverified', 'causality_verified', 'official_trade_source', 'official_event_api', 'demo_website', 'context_links_noncausal'],
      snapshot.swings.map((alert) => [alert.observed_at, alert.topic, alert.event_ticker, alert.ticker, alert.direction, alert.from_price, alert.to_price, alert.delta, alert.detection_method, alert.model_score, alert.model_liked, alert.gross_payoff_roi, '', false, alert.source_url, alert.event_source_url, alert.website_url, (alert.context_links || []).map((item) => item.url).join(' ')]));
  } else if (kind === 'trades') {
    downloadCsv(`zencoryx-demo-paper-trades-${stamp}.csv`, ['opened_at', 'closed_at', 'environment', 'topic', 'strategy', 'trade_type', 'event_ticker', 'ticker', 'side', 'quantity', 'entry_price', 'entry_fee_estimate', 'exit_price', 'exit_fee_estimate', 'status', 'exit_reason', 'realized_pnl', 'official_market_api', 'fee_schedule'],
      snapshot.trades.map((trade) => [trade.opened_at, trade.closed_at, 'PAPER_ON_DEMO_DATA', trade.topic, trade.strategy, trade.trade_type, trade.event_ticker, trade.ticker, trade.side, trade.quantity, trade.entry_price, trade.entry_fee_estimate, trade.exit_price, trade.exit_fee_estimate, trade.status, trade.exit_reason, trade.realized_pnl, trade.source_url, trade.fee_source_url]));
  } else if (kind === 'resolutions') {
    downloadCsv(`zencoryx-demo-resolutions-${stamp}.csv`, ['topic', 'event_ticker', 'ticker', 'title', 'status', 'official_result', 'settlement_ts', 'official_market_api', 'demo_website'],
      snapshot.resolutions.map((market) => [market.topic, market.event_ticker, market.ticker, market.title, market.status, market.result, market.settlement_ts, market.source_url, market.website_url]));
  }
}

function bindControls() {
  $('refreshButton')?.addEventListener('click', () => refreshSnapshot());
  $('dialogClose')?.addEventListener('click', () => $('eventDialog').close());
  $('eventDialog')?.addEventListener('click', (eventObject) => { if (eventObject.target === $('eventDialog')) $('eventDialog').close(); });
  document.querySelectorAll('[data-window]').forEach((button) => button.addEventListener('click', () => {
    state.windowSeconds = Number(button.dataset.window);
    const url = new URL(location.href); url.searchParams.set('window', String(state.windowSeconds)); history.replaceState(null, '', url);
    renderInspectorHeader(); loadInspector();
  }));
  document.querySelectorAll('[data-book-side]').forEach((button) => button.addEventListener('click', () => {
    state.bookSide = button.dataset.bookSide; renderInspectorHeader(); loadInspector();
  }));
  document.querySelectorAll('[data-analysis-dimension]').forEach((button) => button.addEventListener('click', () => {
    state.analysisDimension = button.dataset.analysisDimension; renderAnalysis();
  }));
  for (const kind of ['all', 'model']) {
    const id = kind === 'all' ? 'pauseAll' : 'pauseModel';
    $(id)?.addEventListener('click', () => {
      state.chatPaused[kind] = !state.chatPaused[kind];
      $(id).textContent = state.chatPaused[kind] ? 'Resume' : 'Pause';
      $(id).setAttribute('aria-pressed', String(state.chatPaused[kind]));
      if (!state.chatPaused[kind]) renderChat(kind, true);
    });
  }
  $('soundToggle')?.addEventListener('change', (eventObject) => { state.sound = eventObject.target.checked; if (state.sound) playBeep(520); });
  $('notifyButton')?.addEventListener('click', async () => {
    if (!('Notification' in window)) return setText('notifyState', 'Notifications unsupported');
    const permission = await Notification.requestPermission();
    setText('notifyState', permission === 'granted' ? 'Desktop alerts on' : 'Desktop alerts off');
  });
  for (const kind of ['events', 'alerts', 'trades', 'resolutions']) {
    $(`export${kind[0].toUpperCase()}${kind.slice(1)}`)?.addEventListener('click', () => exportCurrent(kind));
  }
  document.addEventListener('visibilitychange', () => { if (!document.hidden) { refreshSnapshot(); loadInspector(); } });
}

function startTimers() {
  state.timers.push(setInterval(() => {
    setText('utcClock', `${new Date().toISOString().slice(11, 19)} UTC`);
    renderStatus();
  }, 1000));
  state.timers.push(setInterval(() => refreshSnapshot(), CFG.SNAPSHOT_REFRESH_MS));
  state.timers.push(setInterval(() => {
    const interval = state.windowSeconds >= 3600 ? 30000 : CFG.INSPECTOR_REFRESH_MS;
    if (!document.hidden && state.selectedTicker && Date.now() - state.lastInspectorAt >= interval) loadInspector();
  }, CFG.INSPECTOR_REFRESH_MS));
}

async function init() {
  bindControls(); startTimers(); renderStatus();
  await Promise.all([refreshSnapshot({ initial: true }), loadConnections()]);
}
export const terminalReady = init();

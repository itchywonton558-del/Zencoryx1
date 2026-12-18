const DATA = './data/';
const DEMO_BASE = 'https://external-api.demo.kalshi.co/trade-api/v2';
const view = document.body?.dataset.view || 'dashboard';
const els = (selector, root = document) => [...root.querySelectorAll(selector)];
const el = (selector, root = document) => root.querySelector(selector);
const money = (value) => {
  const n = value === null || value === undefined || value === '' ? null : Number(value);
  return Number.isFinite(n) ? new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: 4 }).format(n) : '—';
};
const number = (value, digits = 2) => {
  const n = value === null || value === undefined || value === '' ? null : Number(value);
  return Number.isFinite(n) ? n.toLocaleString('en-US', { maximumFractionDigits: digits }) : '—';
};
const dateTime = (value) => {
  if (value === null || value === undefined || value === '') return '—';
  const date = typeof value === 'number' ? new Date(value * 1000) : new Date(value);
  return Number.isNaN(date.getTime()) ? '—' : date.toLocaleString('en-US', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'UTC' }) + ' UTC';
};
const safeUrl = (value) => {
  try {
    const url = new URL(String(value || ''));
    if (url.protocol !== 'https:') return '';
    if (!['docs.kalshi.com', 'external-api.demo.kalshi.co', 'github.com', 'docs.github.com', 'vercel.com', 'supabase.com', 'developers.linear.app', 'developers.notion.com', 'developers.google.com', 'papers.ssrn.com'].includes(url.hostname)) return '';
    return url.toString();
  } catch { return ''; }
};
function setText(selector, value) { const node = el(selector); if (node) node.textContent = value ?? ''; }
function linkNode(label, href, className = 'source-link') {
  const url = safeUrl(href);
  if (!url) {
    const span = document.createElement('span');
    span.className = 'blank';
    span.textContent = 'Unverified';
    return span;
  }
  const a = document.createElement('a');
  a.className = className;
  a.href = url;
  a.target = '_blank';
  a.rel = 'noopener noreferrer';
  a.textContent = label || 'Official source';
  return a;
}
function appendCell(row, value, { className = '', link = null } = {}) {
  const td = document.createElement('td');
  if (className) td.className = className;
  if (link) td.append(linkNode(value || 'Source', link));
  else td.textContent = value === null || value === undefined || value === '' ? '—' : String(value);
  row.append(td);
  return td;
}
function addTableRows(tbody, rows, cells) {
  if (!tbody) return;
  tbody.replaceChildren();
  for (const item of rows) {
    const tr = document.createElement('tr');
    for (const cell of cells) {
      const value = cell.value(item);
      const className = typeof cell.className === 'function' ? cell.className(item) : cell.className || '';
      appendCell(tr, value, { className, link: cell.link ? cell.link(item) : null });
    }
    tbody.append(tr);
  }
}
async function readData(name) {
  try {
    const response = await fetch(`${DATA}${name}.json`, { cache: 'no-store' });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    return await response.json();
  } catch (error) {
    return { status: 'unavailable', error: String(error?.message || error) };
  }
}
function setPill(selector, label, state = 'neutral') {
  const node = el(selector);
  if (!node) return;
  node.textContent = label;
  node.className = `status-pill ${state}`;
}
function quotePrice(value) { return value === null || value === undefined || value === '' ? '—' : `$${number(value, 6)}`; }
function marketTableRows(markets) {
  return (Array.isArray(markets) ? markets : []).map((market) => ({
    ticker: market.ticker || '',
    title: market.title || '',
    assetClass: market.assetClass ?? market.asset_class ?? '',
    status: market.status || '',
    bid: market.bid ?? '',
    ask: market.ask ?? '',
    volume24h: market.volume24hNotionalDollars ?? market.volume_24h_notional_value_dollars ?? '',
    schedule: market.scheduleOpen === true || market.schedule?.is_open === true ? 'Open' : market.scheduleOpen === false || market.schedule?.is_open === false ? 'Closed' : '',
    source: market.sourceUrl || `${DEMO_BASE}/margin/markets?tickers=${encodeURIComponent(market.ticker || '')}`,
  }));
}
function renderMarketsTable(markets) {
  const rows = marketTableRows(markets);
  addTableRows(el('#markets-body'), rows, [
    { value: (r) => r.ticker },
    { value: (r) => r.title },
    { value: (r) => r.assetClass },
    { value: (r) => r.status },
    { value: (r) => quotePrice(r.bid), className: 'number' },
    { value: (r) => quotePrice(r.ask), className: 'number' },
    { value: (r) => money(r.volume24h), className: 'number' },
    { value: (r) => r.schedule },
    { value: () => 'API', link: (r) => r.source, className: 'source-cell' },
  ]);
  setText('#market-count', `${rows.length.toLocaleString()} row${rows.length === 1 ? '' : 's'}`);
  const note = el('#market-empty');
  if (note) note.classList.toggle('hidden', rows.length > 0);
}
function renderMappingTable(mapping, category = '') {
  const all = Array.isArray(mapping?.markets) ? mapping.markets : [];
  const activeCategory = el('#mapping-category')?.value || category || 'all';
  const selected = all.filter((row) => {
    if (!activeCategory || activeCategory === 'all') return true;
    if (activeCategory === 'equities') return /equities|ssps/i.test(row.officialRolloutCategory || '');
    if (activeCategory === 'energy') return row.officialRolloutCategory === 'Energy';
    if (activeCategory === 'metals') return row.officialRolloutCategory === 'Metals';
    if (activeCategory === 'indices') return row.officialRolloutCategory === 'Indices';
    if (activeCategory === 'crypto') return row.officialRolloutCategory === 'Crypto';
    if (activeCategory === 'commodities') return ['Energy', 'Metals'].includes(row.officialRolloutCategory);
    return row.officialRolloutCategory === activeCategory;
  });
  const filter = el('#ticker-filter');
  const q = filter ? filter.value.trim().toLowerCase() : '';
  const rows = selected.filter((row) => !q || `${row.ticker} ${row.officialRolloutCategory}`.toLowerCase().includes(q));
  addTableRows(el('#mapping-body'), rows, [
    { value: (r) => r.ticker },
    { value: (r) => r.officialRolloutCategory },
    { value: (r) => r.officialRolloutDate },
    { value: (r) => r.currentDemoStatus || '', className: (r) => r.currentDemoStatus ? '' : 'blank' },
    { value: () => 'Rollout docs', link: (r) => r.docsSourceUrl, className: 'source-cell' },
    { value: () => 'Demo API', link: (r) => r.liveSourceUrl || r.liveCheckUrl, className: 'source-cell' },
  ]);
  setText('#mapping-count', `${rows.length.toLocaleString()} documented ticker${rows.length === 1 ? '' : 's'}`);
  setText('#mapping-total', number(all.length, 0));
  setText('#mapping-asof', mapping?.generatedAt ? `Map generated ${dateTime(mapping.generatedAt)}` : 'Map is a static documentation transcription');
  setText('#mapping-availability', mapping?.coverage?.demoAvailability || 'Live availability is unverified.');
  setText('#mapping-demo-note', mapping?.coverage?.demoAvailability || 'Live availability is unverified.');
  if (el('#mapping-empty')) el('#mapping-empty').classList.toggle('hidden', rows.length > 0);
}
function renderPortfolio(portfolio, ledger) {
  setText('#account-status', portfolio?.accountConnectionStatus || 'No authenticated account read.');
  setText('#account-balance', portfolio?.accountBalanceUsd === null ? '—' : money(portfolio.accountBalanceUsd));
  setText('#realized-pnl', money(portfolio?.realizedPnlBeforeFeesFundingUsd));
  setText('#open-pnl', portfolio?.openPnlMissingQuoteCount ? `${money(portfolio?.openPnlPricedPositionsOnlyUsd)} partial` : money(portfolio?.openPnlPricedPositionsOnlyUsd));
  setText('#total-pnl', money(portfolio?.totalPnlBeforeFeesFundingUsd));
  setText('#closed-count', number(portfolio?.closedTradeCount, 0));
  setText('#win-rate', portfolio?.winRatePct === null || portfolio?.winRatePct === undefined ? '—' : `${number(portfolio.winRatePct, 2)}%`);
  setText('#portfolio-updated', portfolio?.generatedAt ? `Paper ledger updated ${dateTime(portfolio.generatedAt)}` : 'Waiting for the first successful paper run.');
  const open = Array.isArray(portfolio?.openPositions) ? portfolio.openPositions : [];
  const closed = (Array.isArray(ledger?.trades) ? ledger.trades : []).filter((trade) => trade.status === 'closed').slice(-50).reverse();
  addTableRows(el('#open-positions-body'), open, [
    { value: (r) => r.ticker }, { value: (r) => r.assetClass }, { value: (r) => r.side },
    { value: (r) => number(r.quantity, 4), className: 'number' },
    { value: (r) => quotePrice(r.entryPrice), className: 'number' },
    { value: (r) => quotePrice(r.markPrice), className: 'number' },
    { value: (r) => money(r.unrealizedPnl), className: 'number' },
    { value: (r) => r.markStatus || '' },
    { value: () => 'API', link: (r) => r.sourceUrl, className: 'source-cell' },
  ]);
  addTableRows(el('#closed-trades-body'), closed, [
    { value: (r) => r.ticker }, { value: (r) => r.assetClass }, { value: (r) => r.side },
    { value: (r) => dateTime(r.entryTime) }, { value: (r) => dateTime(r.exitTime) },
    { value: (r) => quotePrice(r.entryPrice), className: 'number' }, { value: (r) => quotePrice(r.exitPrice), className: 'number' },
    { value: (r) => money(r.realizedPnlBeforeFeesFunding), className: 'number' },
    { value: () => 'API', link: (r) => r.exitSourceUrl || r.sourceUrl, className: 'source-cell' },
  ]);
  if (el('#open-empty')) el('#open-empty').classList.toggle('hidden', open.length > 0);
  if (el('#closed-empty')) el('#closed-empty').classList.toggle('hidden', closed.length > 0);
}
function renderLedger(ledger) {
  const trades = Array.isArray(ledger?.trades) ? [...ledger.trades].reverse() : [];
  const decisions = Array.isArray(ledger?.decisions) ? [...ledger.decisions].reverse() : [];
  addTableRows(el('#trades-body'), trades, [
    { value: (r) => r.ticker }, { value: (r) => r.assetClass }, { value: (r) => r.side }, { value: (r) => r.status },
    { value: (r) => dateTime(r.entryTime) }, { value: (r) => quotePrice(r.entryPrice), className: 'number' },
    { value: (r) => r.status === 'closed' ? dateTime(r.exitTime) : dateTime(r.expiresAt) },
    { value: (r) => r.status === 'closed' ? money(r.realizedPnlBeforeFeesFunding) : money(r.unrealizedPnl), className: 'number' },
    { value: (r) => r.entryReason || r.exitReason || '' },
    { value: () => 'API', link: (r) => r.sourceUrl, className: 'source-cell' },
  ]);
  addTableRows(el('#decisions-body'), decisions, [
    { value: (r) => dateTime(r.timestamp) }, { value: (r) => r.ticker }, { value: (r) => r.assetClass },
    { value: (r) => r.category }, { value: (r) => r.result },
    { value: (r) => r.side || '' }, { value: (r) => r.signalReturnPct === undefined ? '' : `${number(r.signalReturnPct, 5)}%`, className: 'number' },
    { value: (r) => r.reason || '' }, { value: () => 'API', link: (r) => r.sourceUrl, className: 'source-cell' },
  ]);
  setText('#ledger-count', `${trades.length.toLocaleString()} trade rows · ${decisions.length.toLocaleString()} reasoning/decision rows`);
  if (el('#trades-empty')) el('#trades-empty').classList.toggle('hidden', trades.length > 0);
  if (el('#decisions-empty')) el('#decisions-empty').classList.toggle('hidden', decisions.length > 0);
}
function renderLab(lab) {
  const primary = lab?.primary || {};
  const summary = primary.summary || {};
  setText('#lab-verdict', lab?.verdict || 'NOT TESTABLE — awaiting public candle history');
  setText('#lab-n', number(summary.n, 0));
  setText('#lab-pnl', money(summary.totalPnl));
  setText('#lab-stress-pnl', money(primary.oneTickStress?.totalPnl));
  setText('#lab-win-rate', summary.winRate === null || summary.winRate === undefined ? '—' : `${number(summary.winRate, 2)}%`);
  setText('#lab-updated', lab?.generatedAt ? `Replay generated ${dateTime(lab.generatedAt)}` : 'No replay has been generated.');
  setText('#lab-bootstrap', lab?.primary?.dailyBlockBootstrap?.ci95Low === null || lab?.primary?.dailyBlockBootstrap?.ci95Low === undefined ? '—' : money(lab.primary.dailyBlockBootstrap.ci95Low));
  setText('#lab-pvalue', lab?.primary?.pairedPermutation?.pValueOneSided === null || lab?.primary?.pairedPermutation?.pValueOneSided === undefined ? '—' : number(lab.primary.pairedPermutation.pValueOneSided, 6));
  setText('#lab-walk-forward', `${number(lab?.primary?.walkForward?.positiveFolds, 0)}/${number(lab?.primary?.walkForward?.folds?.length, 0)}`);
  const gates = Array.isArray(lab?.falsificationGates) ? lab.falsificationGates : [];
  addTableRows(el('#gates-body'), gates, [
    { value: (r) => r.id }, { value: (r) => r.criterion },
    { value: (r) => r.status || 'unverified' },
    { value: (r) => typeof r.result === 'object' ? JSON.stringify(r.result) : r.result },
    { value: (r) => r.reason || '' }, { value: () => 'Source', link: (r) => r.sourceUrl, className: 'source-cell' },
  ]);
  const grid = Array.isArray(lab?.sensitivityGrid) ? lab.sensitivityGrid : [];
  addTableRows(el('#grid-body'), grid, [
    { value: (r) => `${number(r.thresholdPct, 3)}%` }, { value: (r) => r.lookbackBars }, { value: (r) => r.holdingBars },
    { value: (r) => number(r.summary?.n, 0), className: 'number' },
    { value: (r) => money(r.summary?.totalPnl), className: 'number' },
    { value: (r) => money(r.oneTickStress?.totalPnl), className: 'number' },
    { value: (r) => r.selectedForPromotion ? 'Yes' : 'No' },
    { value: () => 'Candle API', link: (r) => r.sourceUrl, className: 'source-cell' },
  ]);
  const sample = (Array.isArray(primary.trades) ? primary.trades : []).slice(-60).reverse();
  addTableRows(el('#lab-trades-body'), sample, [
    { value: (r) => r.ticker }, { value: (r) => r.assetClass }, { value: (r) => r.side },
    { value: (r) => `${number(r.signalReturnPct, 4)}%`, className: 'number' },
    { value: (r) => dateTime(r.entryTs) }, { value: (r) => dateTime(r.exitTs) },
    { value: (r) => money(r.pnlAfterSpreadBeforeFeesFunding), className: 'number' },
    { value: (r) => money(r.pnlOneTickPerSideBeforeFeesFunding), className: 'number' },
    { value: () => 'Candle API', link: (r) => r.sourceUrl, className: 'source-cell' },
  ]);
  setText('#grid-count', `${grid.length} frozen sensitivity cells; none are selected for promotion.`);
  setText('#lab-cost-coverage', `Fees: ${lab?.costCoverage?.userSpecificFees === null ? 'unknown / blank' : 'reported'} · Funding: ${lab?.costCoverage?.realizedFunding === null ? 'unknown / blank' : 'reported'} · Fully costed: ${lab?.costCoverage?.complete ? 'yes' : 'no'}`);
  if (el('#lab-trades-empty')) el('#lab-trades-empty').classList.toggle('hidden', sample.length > 0);
}
function svgNode(tag, attrs = {}) {
  const node = document.createElementNS('http://www.w3.org/2000/svg', tag);
  for (const [key, value] of Object.entries(attrs)) node.setAttribute(key, String(value));
  return node;
}
function renderChart(current, selectedTicker = '') {
  const svg = el('#price-chart');
  const select = el('#chart-ticker');
  if (!svg || !select) return;
  const watchlist = Array.isArray(current?.watchlist) ? current.watchlist : [];
  const candles = current?.candles || {};
  const validTickers = watchlist.filter((market) => Array.isArray(candles[market.ticker]?.candlesticks) && candles[market.ticker].candlesticks.length);
  const priorValue = selectedTicker || select.value;
  select.replaceChildren();
  for (const market of validTickers) {
    const option = document.createElement('option');
    option.value = market.ticker;
    option.textContent = `${market.ticker} · ${market.assetClass || 'unclassified'}`;
    select.append(option);
  }
  if (!validTickers.length) {
    const option = document.createElement('option');
    option.value = '';
    option.textContent = 'No hourly chart data yet';
    select.append(option);
    svg.replaceChildren();
    const text = svgNode('text', { x: 24, y: 45, class: 'chart-axis' });
    text.textContent = 'Waiting for official Demo candlestick data';
    svg.append(text);
    setText('#chart-meta', 'No chart data is available; values have not been inferred.');
    renderActionList([], current?.corporateActionsSourceUrl);
    return;
  }
  if (validTickers.some((market) => market.ticker === priorValue)) select.value = priorValue;
  else select.value = validTickers[0].ticker;
  const ticker = select.value;
  const market = validTickers.find((row) => row.ticker === ticker);
  const rows = (candles[ticker]?.candlesticks || []).map((c) => ({
    ts: Number(c.end_period_ts),
    price: Number(c.price?.close),
  })).filter((c) => Number.isFinite(c.ts) && Number.isFinite(c.price)).sort((a, b) => a.ts - b.ts);
  svg.replaceChildren();
  const W = 900, H = 260, L = 62, R = 18, T = 18, B = 35;
  svg.setAttribute('viewBox', `0 0 ${W} ${H}`);
  if (rows.length < 2) {
    const text = svgNode('text', { x: L, y: 45, class: 'chart-axis' });
    text.textContent = 'Not enough verified hourly observations to draw a line';
    svg.append(text);
  } else {
    const vals = rows.map((r) => r.price);
    const min = Math.min(...vals), max = Math.max(...vals);
    const span = max - min || Math.max(Math.abs(max) * .01, .000001);
    const x = (i) => L + (W - L - R) * i / (rows.length - 1);
    const y = (v) => T + (H - T - B) * (1 - (v - min) / span);
    for (let i = 0; i < 4; i++) {
      const yy = T + (H - T - B) * i / 3;
      svg.append(svgNode('line', { x1: L, y1: yy, x2: W - R, y2: yy, class: 'chart-grid' }));
      const tick = svgNode('text', { x: 3, y: yy + 4, class: 'chart-axis' });
      tick.textContent = `$${number(max - span * i / 3, 4)}`;
      svg.append(tick);
    }
    const d = rows.map((r, i) => `${i ? 'L' : 'M'}${x(i).toFixed(2)},${y(r.price).toFixed(2)}`).join(' ');
    svg.append(svgNode('path', { d, class: 'chart-line' }));
    svg.append(svgNode('circle', { cx: x(rows.length - 1), cy: y(rows.at(-1).price), r: 5, class: 'chart-point' }));
    const first = svgNode('text', { x: L, y: H - 7, class: 'chart-axis' });
    first.textContent = new Date(rows[0].ts * 1000).toISOString().slice(0, 10);
    svg.append(first);
    const last = svgNode('text', { x: W - R - 95, y: H - 7, class: 'chart-axis' });
    last.textContent = new Date(rows.at(-1).ts * 1000).toISOString().slice(0, 10);
    svg.append(last);
    const matchingActions = current?.corporateActionsStatus === 'fresh'
      ? (current?.corporateActions || []).filter((action) => action.ticker === ticker)
      : [];
    for (const action of matchingActions) {
      const rawTs = action.executionTime || action.updatedTs;
      const ts = rawTs ? Date.parse(rawTs) / 1000 : NaN;
      if (!Number.isFinite(ts) || ts < rows[0].ts || ts > rows.at(-1).ts) continue;
      const idx = rows.findIndex((row) => row.ts >= ts);
      if (idx < 0) continue;
      svg.append(svgNode('line', { x1: x(idx), y1: T, x2: x(idx), y2: H - B, class: 'chart-marker' }));
      const marker = svgNode('circle', { cx: x(idx), cy: T + 6, r: 4, fill: '#c17b1b' });
      const title = svgNode('title');
      title.textContent = `${action.type || 'Official notice'} — time proximity only, not causal proof`;
      marker.append(title);
      svg.append(marker);
    }
  }
  setText('#chart-meta', `${ticker} · ${market?.assetClass || 'unclassified'} · hourly contract-price candles · ${rows.length} points · ${dateTime(current?.generatedAt)} · source: official Demo API`);
  renderActionList(
    (current?.corporateActions || []).filter((action) => action.ticker === ticker),
    current?.corporateActionsSourceUrl,
    current?.corporateActionsStatus,
  );
}
function renderActionList(actions, fallbackSource, status = '') {
  const ul = el('#chart-events');
  if (!ul) return;
  ul.replaceChildren();
  if (!actions.length || status !== 'fresh') {
    const li = document.createElement('li');
    li.textContent = status === 'stale-from-last-good'
      ? 'Current corporate-action request failed. No new notice is confirmed; any retained prior list is stale context, not a current feed. Absence is not proof that no catalyst exists.'
      : status === 'fresh'
        ? 'The current official feed returned no matching notice. Absence is not proof that no catalyst exists; no price move is attributed.'
        : 'No successful current corporate-action read is confirmed in this snapshot. Absence is not proof that no catalyst exists; no price move is attributed.';
    ul.append(li);
    return;
  }
  for (const action of actions) {
    const li = document.createElement('li');
    const date = document.createElement('span');
    date.className = 'event-date';
    date.textContent = `${action.executionTime || action.updatedTs || 'Time blank'} · ${action.type || 'Notice'} · ${action.status || 'status blank'} — `;
    li.append(date);
    li.append(document.createTextNode('Official notice; time context only, not causal proof. '));
    li.append(linkNode('Kalshi API notice', action.sourceUrl || fallbackSource));
    ul.append(li);
  }
}
function renderDashboard(current, portfolio, mapping, lab, run) {
  setText('#kpi-active', number(current?.activeMarketCount, 0));
  setText('#kpi-watch', number(current?.selectedWatchCount, 0));
  setText('#kpi-paper-pnl', money(portfolio?.totalPnlBeforeFeesFundingUsd));
  setText('#kpi-trades', number(portfolio?.totalTradeCount, 0));
  setText('#dashboard-updated', current?.generatedAt ? `Last successful public Demo read ${dateTime(current.generatedAt)}` : 'No successful live read has been recorded yet.');
  setText('#coverage-count', number(mapping?.coverage?.officialRolloutTickerCount, 0));
  setText('#home-lab-verdict', lab?.verdict || 'NOT TESTABLE — awaiting candle history');
  const status = run?.status === 'success' ? 'Paper bot read OK' : run?.status === 'error' ? 'Last bot read failed' : 'Bot has not run';
  setPill('#bot-status', status, run?.status === 'success' ? 'good' : run?.status === 'error' ? 'bad' : 'warn');
  if (run?.status === 'error') setText('#run-message', `Latest run error: ${run.error || 'public read failed'} · last good snapshot ${dateTime(run.retainedLastGoodSnapshotAt)}`);
  else setText('#run-message', run?.message || 'The bot uses public Demo reads only; no order endpoint is called.');
  renderMarketsTable(current?.markets || []);
  renderChart(current);
}
async function refreshPublicFeed() {
  const button = el('#refresh-live');
  const status = el('#live-refresh-status');
  if (button) button.disabled = true;
  if (status) status.textContent = 'Fetching one unauthenticated Demo market list…';
  try {
    const response = await fetch(`${DEMO_BASE}/margin/markets?status=active`, { method: 'GET', mode: 'cors', credentials: 'omit', headers: { Accept: 'application/json' }, cache: 'no-store' });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    const body = await response.json();
    if (!Array.isArray(body.markets)) throw new Error('Response contained no markets array');
    const rows = body.markets.map((market) => ({
      ticker: market.ticker || '', title: market.title || '', assetClass: market.asset_class || '', status: market.status || '',
      bid: market.bid || '', ask: market.ask || '', volume24hNotionalDollars: market.volume_24h_notional_value_dollars || '',
      scheduleOpen: typeof market.schedule?.is_open === 'boolean' ? market.schedule.is_open : null,
      sourceUrl: `${DEMO_BASE}/margin/markets?tickers=${encodeURIComponent(market.ticker || '')}`,
    }));
    renderMarketsTable(rows);
    if (status) status.textContent = `Direct browser read succeeded at ${dateTime(new Date().toISOString())}; public Demo API only. This doesn't update the paper ledger.`;
  } catch (error) {
    if (status) status.textContent = `Live browser read unavailable (${String(error?.message || error)}). Showing the last GitHub snapshot instead; no values were filled in.`;
  } finally {
    if (button) button.disabled = false;
  }
}
function renderSources(mapping) {
  const body = el('#event-topics-body');
  const topics = mapping?.existingEventContractSnapshot?.topics || [];
  addTableRows(body, topics, [
    { value: (r) => r.topic }, { value: (r) => number(r.events, 0), className: 'number' },
    { value: (r) => number(r.markets, 0), className: 'number' }, { value: (r) => r.evidenceAsOf || '' },
    { value: () => 'Official API docs', link: (r) => r.sourceUrl, className: 'source-cell' },
  ]);
  if (el('#event-topics-empty')) el('#event-topics-empty').classList.toggle('hidden', topics.length > 0);
}
function renderBot(run, current, portfolio, ledger) {
  const status = run?.status || 'not-run';
  setPill('#bot-page-status', status === 'success' ? 'Last run succeeded' : status === 'error' ? 'Last run failed' : 'No run yet', status === 'success' ? 'good' : status === 'error' ? 'bad' : 'warn');
  setText('#bot-run-time', run?.generatedAt ? dateTime(run.generatedAt) : '—');
  setText('#bot-run-message', run?.error || run?.message || 'No run result is available.');
  setText('#bot-last-good', run?.retainedLastGoodSnapshotAt ? dateTime(run.retainedLastGoodSnapshotAt) : current?.generatedAt ? dateTime(current.generatedAt) : '—');
  setText('#bot-active-markets', number(current?.activeMarketCount, 0));
  setText('#bot-watchlist', number(current?.selectedWatchCount, 0));
  setText('#bot-open-positions', number(portfolio?.openPositions?.length, 0));
  setText('#bot-paper-trades', number(ledger?.tradeCount, 0));
  setText('#bot-read-mode', run?.publicReadsOnly === true ? 'Public reads only' : 'Unverified');
  setText('#bot-orders', number(current?.realOrdersPlaced ?? 0, 0));
  setText('#bot-corporate-status', current?.corporateActionsStatus === 'fresh'
    ? `Fresh notice response at ${dateTime(current.generatedAt)}`
    : current?.corporateActionsStatus === 'stale-from-last-good'
      ? `Current notice read failed; retained notice list is stale (${current.corporateActionsError || 'error detail blank'}).`
      : 'No successful notice response is confirmed.');
  setText('#bot-commit-reasons', Array.isArray(run?.commitReasons) && run.commitReasons.length ? run.commitReasons.join(' · ') : 'No state-changing commit was requested by the last run.');
}

function renderExecutiveSummary(current, portfolio, mapping, lab, run) {
  const fresh = current?.status === 'success';
  const labVerdict = lab?.verdict || 'NOT TESTABLE — no verified replay report';
  setPill('#summary-bot-status', run?.status === 'success' ? 'Public read succeeded' : run?.status === 'error' ? 'Latest public read failed' : 'No successful public read', run?.status === 'success' ? 'good' : run?.status === 'error' ? 'bad' : 'warn');
  setText('#summary-live-status', fresh ? `Last successful public Demo snapshot ${dateTime(current.generatedAt)}` : 'No successful public Perps snapshot has been recorded. Values are blank rather than inferred.');
  setText('#summary-lab-verdict', labVerdict);
  setText('#summary-trades', number(portfolio?.totalTradeCount, 0));
  setText('#summary-paper-pnl', money(portfolio?.totalPnlBeforeFeesFundingUsd));
  setText('#summary-account', portfolio?.accountConnectionStatus || 'Not verified');
  setText('#summary-candles', number(lab?.primary?.marketsWithCandles, 0));
  setText('#summary-rollouts', number(mapping?.coverage?.officialRolloutTickerCount, 0));
  setText('#summary-costs', lab?.costCoverage?.complete ? 'reported' : 'Fees and funding unknown / not included');
  setText('#summary-report-time', lab?.generatedAt ? dateTime(lab.generatedAt) : '—');
  setText('#summary-run-message', run?.error ? `Last run error: ${run.error}. ${run.retainedLastGoodSnapshotAt ? `Last good snapshot: ${dateTime(run.retainedLastGoodSnapshotAt)}.` : 'No last-good snapshot exists.'}` : run?.message || 'No run result is available.');
}
function renderStaticLinks() {
  els('[data-source-url]').forEach((node) => {
    const url = safeUrl(node.dataset.sourceUrl);
    if (url) { node.href = url; node.target = '_blank'; node.rel = 'noopener noreferrer'; }
  });
}
async function boot() {
  renderStaticLinks();
  const [current, portfolio, mapping, ledger, lab, run] = await Promise.all([
    readData('current'), readData('portfolio'), readData('mapping'), readData('ledger'), readData('lab'), readData('run'),
  ]);
  if (view === 'dashboard') {
    renderDashboard(current, portfolio, mapping, lab, run);
    el('#refresh-live')?.addEventListener('click', refreshPublicFeed);
    el('#chart-ticker')?.addEventListener('change', () => renderChart(current));
    el('#chart-refresh')?.addEventListener('click', () => renderChart(current));
  }
  if (view === 'summary') renderExecutiveSummary(current, portfolio, mapping, lab, run);
  if (view === 'bot') renderBot(run, current, portfolio, ledger);
  if (view === 'mapping') {
    const category = document.body.dataset.category || 'all';
    if (el('#mapping-category')) el('#mapping-category').value = category;
    renderMappingTable(mapping, category);
    el('#ticker-filter')?.addEventListener('input', () => renderMappingTable(mapping, category));
    el('#mapping-category')?.addEventListener('change', () => renderMappingTable(mapping, category));
  }
  if (view === 'portfolio') renderPortfolio(portfolio, ledger);
  if (view === 'ledger') renderLedger(ledger);
  if (view === 'lab') renderLab(lab);
  if (view === 'sources') renderSources(mapping);
}
boot();

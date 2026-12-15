#!/usr/bin/env node
/**
 * Session fc965e31 — build the standalone GitHub Pages report
 *   docs/session-fc965e31/index.html
 * from the committed, sanitized evidence files
 *   data/session-fc965e31/account-observations.json
 *   data/session-fc965e31/actual-performance.json
 *   data/session-fc965e31/probes.json
 *
 * Deterministic and offline. Run:
 *   node scripts/session-fc965e31/build-site.mjs          # write the page
 *   node scripts/session-fc965e31/build-site.mjs --check  # fail if committed page is stale
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const readJson = (p) => JSON.parse(fs.readFileSync(path.join(root, p), 'utf8'));
const checkOnly = process.argv.includes('--check');

const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const usd = (v, dp = 4) => (v == null || !Number.isFinite(Number(v)) ? '—' : (Number(v) < 0 ? '-$' : '$') + Math.abs(Number(v)).toFixed(dp));
const cents = (v) => (v == null || !Number.isFinite(Number(v)) ? '—' : (Number(v) * 100).toFixed(1) + '¢');
const pill = (cls, text) => `<span class="pill ${cls}">${esc(text)}</span>`;

export function render({ obs, perf, probes }) {
  const S = {
    balance: 'https://docs.kalshi.com/api-reference/portfolio/get-balance',
    positions: 'https://docs.kalshi.com/api-reference/portfolio/get-positions',
    orders: 'https://docs.kalshi.com/api-reference/orders/get-orders',
    markets: 'https://docs.kalshi.com/api-reference/market/get-markets',
    feeRounding: 'https://docs.kalshi.com/getting_started/fee_rounding',
    feeSchedule: 'https://kalshi.com/fee-schedule',
    auth: 'https://docs.kalshi.com/getting_started/quick_start_authenticated_requests',
    envs: 'https://docs.kalshi.com/getting_started/api_environments',
    createOrder: 'https://docs.kalshi.com/api-reference/orders/create-order-v2',
    supabaseFunctions: 'https://supabase.com/docs/guides/functions',
    relaySummary: 'https://zencoryx1-kalshi-relay.vercel.app/api/account/summary',
  };
  const src = (url, label) => `<a href="${esc(url)}" target="_blank" rel="noopener">${esc(label || 'official source')}</a>`;

  const acct = perf.account;
  const lastValuation = perf.valuationSeries[perf.valuationSeries.length - 1];
  const pv = lastValuation.portfolioValueDollars;

  const positionRows = perf.positions.map((p) => `<tr>
    <td><code>${esc(p.ticker)}</code></td>
    <td class="num">${esc(p.contracts)}</td>
    <td class="num">${cents(p.impliedEntryPrice)}</td>
    <td class="num">${usd(p.costBasisDollars, 2)}</td>
    <td class="num">${usd(p.feesPaidDollars, 4)}</td>
    <td class="num">${usd(p.realizedPnlDollars, 2)}</td>
    <td>${esc(p.lastUpdatedTs)}</td>
    <td>${src(S.positions, 'Get Positions')} · ${src(`https://external-api.demo.kalshi.co/trade-api/v2/markets/${encodeURIComponent(p.ticker)}`, 'demo market')}</td>
  </tr>`).join('\n');

  const orderRows = perf.orders.map((o) => `<tr>
    <td><code>${esc(o.ticker)}</code></td>
    <td>${esc(o.action)} / ${esc(o.side)}</td>
    <td>${o.status === 'executed' ? pill('ok', o.status) : pill('warn', o.status)}</td>
    <td class="num">${cents(o.priceDollars)}</td>
    <td class="num">${esc(o.fillCount)} / ${esc(o.initialCount)}</td>
    <td>${esc(o.createdTime)}</td>
    <td>${src(S.orders, 'Get Orders')} · ${src(S.createOrder, 'Create Order V2')}</td>
  </tr>`).join('\n');

  const valuationRows = perf.valuationSeries.map((v) => `<tr>
    <td>${esc(v.id)}</td>
    <td>${esc(v.generatedAt)}</td>
    <td>${esc(v.updatedIso)}</td>
    <td class="num">${usd(v.cashDollars)}</td>
    <td class="num">${usd(v.portfolioValueDollars, 2)}</td>
    <td class="num">${usd(v.grossUnrealizedVsCost, 2)}</td>
    <td class="num">${usd(v.netUnrealizedAfterFees, 4)}</td>
    <td>${v.cached ? 'cached (60 s server cache)' : 'fresh'}</td>
    <td>${src(S.balance, 'Get Balance')} · ${src(S.relaySummary, 'relay summary')}</td>
  </tr>`).join('\n');

  const markRows = perf.markPairings.map((m) => `<tr>
    <td>${esc(m.id)} → ${esc(m.summaryId)}</td>
    <td class="num">${usd(m.portfolioValueDollars, 2)}</td>
    <td class="num">${usd(m.marks.last, 2)}</td>
    <td class="num">${usd(m.marks.bid, 2)}</td>
    <td class="num">${usd(m.marks.mid, 2)}</td>
    <td class="num">${usd(m.marks.ask, 2)}</td>
    <td>${m.exactMatches.length ? pill('ok', 'exact match: ' + m.exactMatches.join(', ')) : pill('warn', 'no exact simple-mark match')}</td>
    <td>${src(S.markets, 'Get Markets')} · ${src(S.balance, 'Get Balance')}</td>
  </tr>`).join('\n');

  const basisNote = perf.markBasis;
  const fee = perf.feeCheck;
  const bridge = perf.cashBridge;
  const sampleRow = probes.probes.map((p) => `<tr>
    <td><code>${esc(p.id)}</code></td>
    <td>${esc(p.window)}</td>
    <td><code>${esc(p.target.replace(/\?.*$/, ''))}</code></td>
    <td>${esc(p.result)}</td>
    <td>${esc(p.classification)}</td>
    <td class="small">${esc(p.meaning)}</td>
    <td>${src(p.source, 'official doc')}</td>
  </tr>`).join('\n');

  const timelineRows = probes.timeline.map((t) => `<tr>
    <td>${esc(t.at)}</td>
    <td>${esc(t.event)}</td>
    <td>${src(S.auth, 'Authenticated requests')} · ${src(S.supabaseFunctions, 'Supabase Edge Functions')}</td>
  </tr>`).join('\n');

  const connectorRows = probes.connectorReads.map((c) => `<tr>
    <td><code>${esc(c.id)}</code></td>
    <td><code>${esc(c.tool)}</code></td>
    <td>${esc(c.observedAt)}</td>
    <td class="small"><code>${esc(JSON.stringify(c.fields))}</code></td>
    <td class="small">${esc(c.note)}</td>
    <td>${src(S.envs, 'Environments')} · ${src(S.supabaseFunctions, 'Edge Functions')}</td>
  </tr>`).join('\n');

  const openClosed = probes.openExposureClosed;

  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<title>Session fc965e31 — Live account-gate verification &amp; actual demo-account tracker</title>
<style>
  :root { --bg:#f6f8fb; --panel:#fff; --ink:#101828; --muted:#475467; --line:#d0d5dd; --line-soft:#eaecf0; --brand:#0b6b4f; --brand-soft:#e6f4ef; --warn:#b54708; --warn-soft:#fffaeb; --bad:#b42318; --bad-soft:#fef3f2; --info:#175cd3; --info-soft:#eff8ff; }
  * { box-sizing:border-box; }
  body { margin:0; background:var(--bg); color:var(--ink); font:15px/1.55 -apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,Inter,sans-serif; }
  header { background:#0f1f33; color:#eaf2fb; padding:22px 24px; }
  header .inner { max-width:1100px; margin:0 auto; }
  header h1 { margin:0 0 6px; font-size:22px; line-height:1.3; }
  header p { margin:0; color:#a9c0da; font-size:13px; }
  nav.top { max-width:1100px; margin:0 auto; padding:10px 24px 0; font-size:13px; }
  nav.top a { color:#0b6b4f; margin-right:14px; }
  main { max-width:1100px; margin:0 auto; padding:20px 20px 48px; }
  section { background:var(--panel); border:1px solid var(--line-soft); border-radius:12px; padding:18px 20px; margin-bottom:18px; }
  h2 { margin:0 0 10px; font-size:18px; }
  h3 { margin:16px 0 6px; font-size:15px; }
  p { margin:8px 0; }
  table { width:100%; border-collapse:collapse; font-size:12.8px; }
  th, td { padding:7px 9px; border-bottom:1px solid var(--line-soft); text-align:left; vertical-align:top; }
  th { background:#f2f4f7; font-weight:600; }
  td.num, th.num { text-align:right; font-variant-numeric:tabular-nums; }
  code { font-family:ui-monospace,SFMono-Regular,Menlo,Consolas,monospace; font-size:0.88em; background:#f2f4f7; padding:1px 5px; border-radius:4px; word-break:break-all; }
  a { color:var(--brand); text-decoration:none; }
  a:hover { text-decoration:underline; }
  .pill { display:inline-block; font-size:11px; font-weight:700; padding:2px 9px; border-radius:999px; margin:0 4px 2px 0; white-space:nowrap; }
  .pill.ok { background:var(--brand-soft); color:var(--brand); }
  .pill.bad { background:var(--bad-soft); color:var(--bad); }
  .pill.warn { background:var(--warn-soft); color:var(--warn); }
  .pill.info { background:var(--info-soft); color:var(--info); }
  .notice { border-radius:10px; padding:12px 14px; margin:10px 0; font-size:13.5px; }
  .notice.ok { background:#e9f8f0; border:1px solid #b6e3cc; }
  .notice.warn { background:var(--warn-soft); border:1px solid #f1d39b; }
  .notice.bad { background:var(--bad-soft); border:1px solid #f5c2bd; }
  .small { font-size:12.5px; color:var(--muted); }
  .scroll { overflow-x:auto; }
  .kpis { display:grid; grid-template-columns:repeat(4,minmax(0,1fr)); gap:12px; margin:14px 0 4px; }
  .kpi { border:1px solid var(--line-soft); border-radius:10px; padding:12px 14px; background:#fbfcfe; }
  .kpi .v { font-size:20px; font-weight:700; letter-spacing:-0.01em; }
  .kpi .l { font-size:11.5px; color:var(--muted); text-transform:uppercase; letter-spacing:.04em; margin-top:2px; }
  @media (max-width:760px) { .kpis { grid-template-columns:repeat(2,minmax(0,1fr)); } }
</style>
</head>
<body>
<header>
  <div class="inner">
    <h1>Live account-gate verification &amp; actual demo-account performance tracker</h1>
    <p>Session <code>fc965e31</code> · 2026-12-15 · Kalshi <strong>demo</strong> exchange only (mock funds) · read-only: no signed request, no order, no credential used</p>
  </div>
</header>
<nav class="top">
  <a href="../../index.html">Home</a>
  <a href="../kalshi-live/index.html">Live desk</a>
  <a href="../kalshi-live/demo-account.html">Demo account</a>
  <a href="../kalshi-live/flagged.html">Flagged for review</a>
  <a href="../kalshi-live/executive-summary.html">Executive summary</a>
  <a href="../../data/session-fc965e31/actual-performance.json">Tracker JSON</a>
</nav>
<main>

<section>
  <h2>Executive readout</h2>
  <div class="kpis">
    <div class="kpi"><div class="v">${usd(acct.cashDollars)}</div><div class="l">demo cash (observed 5×)</div></div>
    <div class="kpi"><div class="v">${usd(pv, 2)}</div><div class="l">portfolio value (latest read)</div></div>
    <div class="kpi"><div class="v">${usd(acct.grossUnrealizedVsCost ?? lastValuation.grossUnrealizedVsCost, 2)}</div><div class="l">unrealized vs cost (before fees)</div></div>
    <div class="kpi"><div class="v">${usd(lastValuation.netUnrealizedAfterFees)}</div><div class="l">unrealized after fees</div></div>
  </div>
  <p class="small">Cost basis ${usd(acct.costBasisDollars, 2)} across ${acct.contracts} contracts in ${acct.openPositions} open positions; fees paid ${usd(acct.feesPaidDollars, 4)}; realized P&amp;L ${usd(acct.realizedPnlDollars, 2)}; ${acct.ordersReturned} orders returned (${esc(JSON.stringify(acct.orderStatusCounts))}). Observed ${esc(acct.firstObservedAt)} → ${esc(acct.lastObservedAt)} from the public sanitized relay projection ${src(S.relaySummary, 'GET /api/account/summary')} (field docs: ${src(S.balance, 'Get Balance')}, ${src(S.positions, 'Get Positions')}, ${src(S.orders, 'Get Orders')}).</p>
  <div class="notice ok"><strong>Account-data gates deployed during this session.</strong> At 18:24Z the Supabase Edge Functions still returned signed demo-account data to unauthenticated callers. Between 18:30Z and 18:37Z both <code>kalshi</code> and <code>desk-api</code> were redeployed from <code>main</code> (gate code); from 18:37Z the private routes stop answering unauthenticated readers and both health endpoints report the gate as locked. This session's read-only probes are the timestamped record (below).</div>
  <div class="notice warn"><strong>No profitability claim.</strong> The demo account holds 3 open YES positions placed by prior sessions (${esc(perf.positions.map((p) => p.ticker).join(', '))}); zero realized P&amp;L is observed and the marked portfolio value is below total cost in every observation. Verdict: <code>${esc(perf.verdict.strategyProfitability)}</code>.</div>
</section>

<section>
  <h2>Actual demo-account positions (observed, sanitized)</h2>
  <div class="scroll">
  <table>
    <thead><tr><th>Market</th><th class="num">Contracts</th><th class="num">Implied entry</th><th class="num">Cost / exposure</th><th class="num">Fees paid</th><th class="num">Realized P&amp;L</th><th>Last update (UTC)</th><th>Source</th></tr></thead>
    <tbody>
${positionRows}
    </tbody>
  </table>
  </div>
  <p class="small">Fields are the sanitized projection fields only (no identifiers). “Implied entry” = cost ÷ contracts from the observed <code>market_exposure_dollars</code> and <code>position_fp</code> fields of ${src(S.positions, 'Get Positions')}; it matches the traded price on the three executed orders below.</p>
</section>

<section>
  <h2>Orders returned by the demo account (sanitized projection)</h2>
  <div class="scroll">
  <table>
    <thead><tr><th>Market</th><th>Action / side</th><th>Status</th><th class="num">Price</th><th class="num">Filled / initial</th><th>Created (UTC)</th><th>Source</th></tr></thead>
    <tbody>
${orderRows}
    </tbody>
  </table>
  </div>
  <p class="small">Order identifiers are excluded by the relay projection (F-32); the cancellation on <code>KXBTC15M-26DEC141845-45</code> never filled (0 / 3).</p>
</section>

<section>
  <h2>Valuation time series (5 fresh public reads, 18:24Z → 18:52Z)</h2>
  <div class="scroll">
  <table>
    <thead><tr><th>ID</th><th>Summary generated</th><th>Balance updated</th><th class="num">Cash</th><th class="num">Portfolio value</th><th class="num">Unrealized vs cost</th><th class="num">Net after fees</th><th>Cache</th><th>Source</th></tr></thead>
    <tbody>
${valuationRows}
    </tbody>
  </table>
  </div>
  <p class="small">Cash is unchanged at ${usd(acct.cashDollars)} across all five reads; the portfolio value moves between $1.95 and $2.15 as the three BTC range markets move. “Unrealized vs cost” = portfolio value − ${usd(acct.costBasisDollars, 2)} cost basis; “net after fees” additionally subtracts the ${usd(acct.feesPaidDollars, 4)} fee already paid. This series is <em>observed</em> data, not a full mark-to-market history.</p>
</section>

<section>
  <h2>What mark reproduces <code>portfolio_value_dollars</code>?</h2>
  <p>The official Get Balance schema defines <code>portfolio_value_dollars</code> as the “portfolio value for a member” but does not state a mark basis (${src(S.balance, 'Get Balance')}). Each paired read below compares the observed portfolio value with four simple marks of the three held positions using a public demo market snapshot taken within a few tens of seconds (${src(S.markets, 'Get Markets')}).</p>
  <div class="scroll">
  <table>
    <thead><tr><th>Pairing</th><th class="num">Portfolio value</th><th class="num">Σ last × pos</th><th class="num">Σ bid × pos</th><th class="num">Σ mid × pos</th><th class="num">Σ ask × pos</th><th>Exact match</th><th>Source</th></tr></thead>
    <tbody>
${markRows}
    </tbody>
  </table>
  </div>
  <div class="notice warn">${basisNote.exactMatches.filter((m) => m.exact.length).length} of ${basisNote.exactMatches.length} pairings matched a simple mark exactly, and the matching basis was not consistent across pairings (${esc(JSON.stringify(basisNote.basisTally))}). Because the quote reads are 5–40 seconds apart from the balance timestamp and these markets move by a cent every few seconds, <strong>the mark basis is treated as unverified</strong> and is flagged rather than asserted. Source schema: ${src(S.balance, 'Get Balance')}.</div>
</section>

<section>
  <h2>Fee reconciliation (observed taker fill)</h2>
  <p>The single observed taker fill (5 YES @ $0.26 on <code>KXBTCY-27JAN0100-B42500</code>) was charged ${usd(fee.observedFeeDollars, 4)}. Applying the official fee-rounding mechanics (${src(S.feeRounding, 'Fee rounding')}): trade fee = ceil_6dp(${fee.computed.modelFeeRate} × ${fee.inputs.contracts} × ${fee.inputs.price} × ${1 - fee.inputs.price}) = ${usd(fee.computed.modelFee, 5)} → ${usd(fee.computed.tradeFee, 6)}; buyer revenue ${usd(fee.computed.revenue, 4)}; aligned change on the $0.0001 grid ${usd(fee.computed.alignedChange, 4)}; rounding fee ${usd(fee.computed.roundingFee, 6)}; net fee <strong>${usd(fee.computed.netFee, 6)}</strong> ${fee.matches ? pill('ok', 'matches observed fee') : pill('bad', 'does not match')}.</p>
  <p class="small">Open flag carried from prior sessions: kalshi.com/fee-schedule has been recorded as listing KXBTCY as fee-free (F-7A-05), yet the demo charged this fee. This session only checks that the observed fee is exactly reproduced by the documented rounding mechanics (${src(S.feeSchedule, 'fee schedule')}).</p>
</section>

<section>
  <h2>Cash bridge from the prior committed snapshot (07:14:47Z → 18:24:30Z)</h2>
  ${bridge ? `
  <p>Prior committed read: cash ${usd(bridge.priorCashDollars)} at ${esc(bridge.priorObservedAt)} (<code>data/demo-account/snapshot.json</code>). Between then and the first observation, the account executed two buys (${bridge.purchasesBetween.map((p) => `${esc(p.ticker)} ${esc(p.fillCount)} @ ${cents(p.priceDollars)}`).join('; ')}) totalling ${usd(bridge.purchasesCostDollars, 2)}. Expected cash ${usd(bridge.priorCashDollars)} − ${usd(bridge.purchasesCostDollars, 2)} = <strong>${usd(bridge.expectedCashDollars)}</strong>; observed ${usd(bridge.observedCashDollars)} ${bridge.matches ? pill('ok', 'reconciles exactly') : pill('bad', 'does not reconcile')}. Source: ${src(S.orders, 'Get Orders')} · ${src(S.balance, 'Get Balance')}.</p>
  ` : '<p class="small">No prior snapshot found; bridge not computed.</p>'}
</section>

<section>
  <h2>Account-data gate: timestamped read-only probes (18:24Z → 18:53Z)</h2>
  <p>All reads are unauthenticated public GETs from this sandbox via the page-fetch reader (curl to these hosts is blocked here). Raw evidence: <a href="../../data/session-fc965e31/probes.json"><code>data/session-fc965e31/probes.json</code></a>.</p>
  <div class="scroll">
  <table>
    <thead><tr><th>ID</th><th>Window (UTC)</th><th>Target</th><th>Result</th><th>Classification</th><th>Meaning</th><th>Source</th></tr></thead>
    <tbody>
${sampleRow}
    </tbody>
  </table>
  </div>
  <h3>Transition timeline</h3>
  <div class="scroll">
  <table>
    <thead><tr><th>At (UTC)</th><th>Event</th><th>Source</th></tr></thead>
    <tbody>
${timelineRows}
    </tbody>
  </table>
  </div>
  <div class="notice ok"><strong>Open → closed summary.</strong> Last open raw account read: ${esc(openClosed.lastOpenRawAccountRead.at)} on <code>${esc(openClosed.lastOpenRawAccountRead.endpoint)}</code>. Last open signed-balance read: ${esc(openClosed.lastOpenSignedBalanceRead.at)} on <code>${esc(openClosed.lastOpenSignedBalanceRead.endpoint)}</code>. First observed closed state: ${esc(openClosed.firstObservedClosed.at)} on <code>${esc(openClosed.firstObservedClosed.endpoint)}</code> (<code>account.locked=true</code>, <code>private_routes_locked=true</code>). Closed by: ${esc(openClosed.closedBy)}</div>
  <div class="notice warn"><strong>Still public by design:</strong> ${esc(openClosed.stillPublicByDesign)}</div>
</section>

<section>
  <h2>Read-only connector evidence (Supabase, Vercel)</h2>
  <div class="scroll">
  <table>
    <thead><tr><th>ID</th><th>Tool</th><th>Observed</th><th>Fields (sanitized)</th><th>Note</th><th>Source</th></tr></thead>
    <tbody>
${connectorRows}
    </tbody>
  </table>
  </div>
  <p class="small">Connector calls were read-only metadata reads. Secret values were returned hashed by the connector and are not copied; only secret <em>names</em> are recorded. No Supabase, Vercel or Kalshi resource was modified by this session.</p>
</section>

<section>
  <h2>Limitations &amp; flagged items</h2>
  <div class="scroll">
  <table>
    <thead><tr><th>ID</th><th>Item</th><th>Status / handling</th><th>Source</th></tr></thead>
    <tbody>
      <tr><td><code>F-FC-01</code></td><td>Supabase <code>kalshi</code>/<code>desk-api</code> private routes were publicly readable earlier today (F-45-01)</td><td>${pill('ok', 'closed to unauthenticated callers')} as of 18:37Z by a redeploy from main; recorded with probe timestamps. ${src(S.auth, 'Authenticated requests')}</td><td>${src(S.auth, 'official doc')}</td></tr>
      <tr><td><code>F-FC-02</code></td><td><code>DESK_ACCESS_TOKEN</code> is not among the Supabase function secrets</td><td>Gate fails closed (403 <code>private_routes_locked</code>) for everyone. Owner adding the secret would enable token-gated access. ${src(S.supabaseFunctions, 'Edge Functions')}</td><td>${src(S.supabaseFunctions, 'official doc')}</td></tr>
      <tr><td><code>F-FC-03</code></td><td>Mark basis of <code>portfolio_value_dollars</code> is undocumented in the public schema</td><td>Left <strong>unverified</strong>; four candidate marks shown per pairing, no assertion (see pairing table). ${src(S.balance, 'Get Balance')}</td><td>${src(S.balance, 'official doc')}</td></tr>
      <tr><td><code>F-FC-04</code></td><td>Reader cache returned identical bodies for repeated URLs</td><td>Every fresh read used a unique cache-busting query string; repeated identical reads were discarded. ${src(S.relaySummary, 'relay summary')}</td><td>${src(S.envs, 'official doc')}</td></tr>
      <tr><td><code>F-FC-05</code></td><td>Non-2xx responses are not rendered by the page-fetch reader</td><td>“Failed to fetch page” is recorded as <em>closed to the unauthenticated reader</em>, not as a numeric HTTP status (none was observable here). ${src(S.supabaseFunctions, 'Edge Functions')}</td><td>${src(S.supabaseFunctions, 'official doc')}</td></tr>
      <tr><td><code>F-FC-06</code></td><td>Relay order routes are armed for desk-token holders (<code>tradesAllowed:true</code>, <code>ALLOW_DEMO_TRADES=true</code>)</td><td>Not exercised: this session sent no order and holds no token. Owner review recommended. ${src(S.createOrder, 'Create Order V2')}</td><td>${src(S.createOrder, 'official doc')}</td></tr>
      <tr><td><code>F-FC-07</code></td><td>Demo key rotation (F-01) still open</td><td>No key was used; rotation remains an owner action. ${src(S.auth, 'Authenticated requests')}</td><td>${src(S.auth, 'official doc')}</td></tr>
      <tr><td><code>F-FC-08</code></td><td>Fee charged on KXBTCY despite a recorded fee-free listing (F-7A-05)</td><td>Observed fee ${usd(fee.observedFeeDollars, 4)} reproduced exactly by the documented rounding mechanics; contradiction with fee schedule left open. ${src(S.feeRounding, 'Fee rounding')}</td><td>${src(S.feeRounding, 'official doc')}</td></tr>
      <tr><td><code>F-FC-09</code></td><td>No closed demo trades observed; realized P&amp;L $0.00</td><td>Strategy profitability verdict stays <code>not_demonstrated</code>; 3 open positions only. ${src(S.positions, 'Get Positions')}</td><td>${src(S.positions, 'official doc')}</td></tr>
      <tr><td><code>F-FC-10</code></td><td>Cash valuation series has 5 points over ~28 minutes only</td><td>This is an observed sample, not a continuous time series; the collector/relay are the ongoing systems. ${src(S.balance, 'Get Balance')}</td><td>${src(S.balance, 'official doc')}</td></tr>
    </tbody>
  </table>
  </div>
</section>

<section>
  <h2>Official sources &amp; method</h2>
  <ul class="small">
    <li>${src(S.envs, 'Kalshi API environments')} — demo base <code>https://external-api.demo.kalshi.co/trade-api/v2</code>; prod base <code>https://external-api.kalshi.com/trade-api/v2</code>.</li>
    <li>${src(S.auth, 'Quick start: authenticated requests')} — Ed25519 signing (KALSHI-ACCESS-KEY / -TIMESTAMP / -SIGNATURE over timestamp + method + path). Used server-side by the relay; never by this session.</li>
    <li>${src(S.balance, 'Get Balance')} · ${src(S.positions, 'Get Positions')} · ${src(S.orders, 'Get Orders')} · ${src(S.markets, 'Get Markets')} — schemas of every field shown.</li>
    <li>${src(S.feeRounding, 'Fee rounding')} · ${src(S.feeSchedule, 'Fee schedule')} — fee mechanics reconciled above.</li>
    <li>${src(S.createOrder, 'Create Order (V2)')} — the order endpoint the armed relay routes would call; not called here.</li>
    <li>${src(S.supabaseFunctions, 'Supabase Edge Functions')} — deployment metadata for the gate transitions recorded above.</li>
  </ul>
  <p class="small">Reproduce: <code>node scripts/session-fc965e31/track.mjs</code> regenerates <code>data/session-fc965e31/actual-performance.json</code>; <code>node scripts/session-fc965e31/build-site.mjs</code> regenerates this page; <code>node --test tests/session-fc965e31-tracker.test.mjs</code> checks the arithmetic, sanitization and page.</p>
  <div class="notice warn"><strong>Limitations.</strong> (1) All values are Kalshi <strong>demo</strong> (mock funds), not real markets. (2) Reads are public projections; raw upstream payloads were not stored and identifier fields were never copied into this repo. (3) The page-fetch reader caches repeated URLs and does not render non-2xx bodies; cache-busted reads and “closed to reader” classification are used instead. (4) The valuation series is sparse (5 reads / 28 min). (5) Mark basis of portfolio value is unverified. (6) No signed request, no order, no external write was performed; desk-token routes remain armed for holders and are flagged for owner review. (7) This is not financial advice.</div>
</section>

</main>
</body>
</html>
`;
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  const obs = readJson('data/session-fc965e31/account-observations.json');
  const perf = readJson('data/session-fc965e31/actual-performance.json');
  const probes = readJson('data/session-fc965e31/probes.json');
  const html = render({ obs, perf, probes });
  const outPath = path.join(root, 'docs/session-fc965e31/index.html');
  if (checkOnly) {
    const current = fs.existsSync(outPath) ? fs.readFileSync(outPath, 'utf8') : '';
    if (current !== html) { console.error('docs/session-fc965e31/index.html is stale; run node scripts/session-fc965e31/build-site.mjs'); process.exit(1); }
    console.log('docs/session-fc965e31/index.html is current.');
  } else {
    fs.mkdirSync(path.dirname(outPath), { recursive: true });
    fs.writeFileSync(outPath, html);
    console.log(`Wrote docs/session-fc965e31/index.html (${Buffer.byteLength(html)} bytes).`);
  }
}

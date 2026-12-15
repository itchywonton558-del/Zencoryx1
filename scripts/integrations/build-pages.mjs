#!/usr/bin/env node
// Builds docs/kalshi-live/integrations.html and docs/kalshi-live/review-log.html
// from data/integrations/*.json. Every table row carries an https source link.
// Deterministic: re-running on the same data reproduces the same bytes.
//   node scripts/integrations/build-pages.mjs           write pages
//   node scripts/integrations/build-pages.mjs --check   exit 1 if pages are stale
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const dataDir = path.join(root, 'data/integrations');
const outDir = path.join(root, 'docs/kalshi-live');
const check = process.argv.includes('--check');

const esc = (v) => String(v == null ? '' : v).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const link = (url, label) => (/^https:\/\//.test(String(url || '')) ? `<a href="${esc(url)}" target="_blank" rel="noopener noreferrer">${esc(label || url)} ↗</a>` : '');
const links = (urls) => (Array.isArray(urls) ? urls : []).map((u) => link(u, shortHost(u))).join(' · ');
const shortHost = (u) => { try { return new URL(u).hostname.replace(/^www\./, ''); } catch { return u; } };

const load = (name) => JSON.parse(fs.readFileSync(path.join(dataDir, name), 'utf8'));
const account = load('kalshi-demo-account.json');
const vercel = load('vercel-status.json');
const supa = load('supabase-project.json');
const linear = load('linear-workspace.json');
const notion = load('notion-workspace.json');
const sheets = load('google-sheets.json');
const drive = load('google-drive.json');

const page = (title, pageId, badge, body) => `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>${esc(title)} — Kalshi Demo live desk</title>
<link rel="stylesheet" href="style.css">
</head>
<body data-page="${esc(pageId)}">
<header class="top"><div class="bar">
  <div class="brand"><span class="mark">Z</span><div>ZENCORYX1 <small>Kalshi DEMO live desk</small></div></div>
  <div class="badges"><span class="badge demo">DEMO</span><span class="badge sim">${esc(badge)}</span></div>
  <nav class="main" id="nav"></nav>
</div></header>
<main class="wrap">
${body}
  <footer id="foot"></footer>
</main>
<script src="app.js"></script>
</body>
</html>
`;

// ---------------------------------------------------------------- integrations.html
const posRows = account.positions.marketPositions.map((p) => `      <tr><td class="mono small">${esc(p.ticker)}</td><td class="num">${esc(p.position)}</td><td class="num">$${esc(p.exposureDollars)}</td><td class="num">$${esc(p.feesPaidDollars)}</td><td class="num">$${esc(p.realizedPnlDollars)}</td><td class="small">${esc(p.lastUpdatedTs)}</td><td>${link(account.sources[3], 'Get Positions')}</td></tr>`).join('\n');
const orderRows = account.orders.items.map((o) => `      <tr><td class="small">${esc(o.createdTime)}</td><td class="mono small">${esc(o.ticker)}</td><td>${esc(o.action)} ${esc(o.side)} · ${esc(o.bookSide)}</td><td class="num">${esc(o.yesPriceDollars)}</td><td class="num">${esc(o.count)} / ${esc(o.filled)}</td><td>${esc(o.status)}</td><td class="small mono">${esc(o.clientOrderIdPrefix)}…</td><td>${link(account.sources[4], 'Get Orders')}</td></tr>`).join('\n');
const fillRows = account.fills.items.map((f) => `      <tr><td class="small">${esc(f.createdTime)}</td><td class="mono small">${esc(f.ticker)}</td><td class="num">${esc(f.count)}</td><td class="num">${esc(f.yesPriceDollars)}</td><td class="num">${esc(f.feeCostDollars)}</td><td>${f.isTaker ? 'taker' : 'maker'}</td><td>${link(account.sources[5], 'Get Fills')}</td></tr>`).join('\n');
const relayRow = account.readPaths.map((r) => `      <tr><td>${esc(r.name)}</td><td class="mono small">${link(r.url, r.url.replace(/^https:\/\//, ''))}</td><td class="small">${esc(r.observedAt)}</td><td>${esc(r.result)}</td><td class="small">${esc(r.auth)}</td></tr>`).join('\n');

const vercelRows = vercel.projects.map((p) => {
  const prod = p.production ? `${p.production.state} (${p.production.substate}) · ${link(`https://vercel.com/vercx/${p.name}`, p.name)}` : 'no production deployment';
  const envs = (p.envNames || []).map((e) => `<code>${esc(e)}</code>`).join(', ') || 'none listed';
  return `      <tr><td><b>${link(`https://vercel.com/vercx/${p.name}`, p.name)}</b><div class="mono small dim">${esc(p.id)}</div></td><td>${prod}${p.paused ? ' · <b>paused</b>' : ''}</td><td class="small">${envs}</td><td class="small">${esc(p.liveProbe)}</td><td>${link('https://vercel.com/docs/deployments', 'Vercel deployments')}</td></tr>`;
}).join('\n');

const efRows = supa.edgeFunctions.observed.map((f) => `      <tr><td><b>${esc(f.slug)}</b><div class="small muted">${esc(f.name)} · v${esc(f.version)} · verify_jwt:${esc(String(f.verify_jwt))}</div></td><td class="small">${esc(f.deployedShape)}</td><td class="small">${esc(f.gateStatePostRedeploy)}</td><td class="small">${esc(f.preRedeployObservation || '—')}</td><td class="small">${esc(f.repoSource)}<div>${link(f.sourceUrl, 'source')}</div></td></tr>`).join('\n');

const policyRows = supa.database.policies.map((p) => `      <tr><td class="mono small">${esc(p.table)}</td><td class="small">${esc(p.name)}</td><td class="small">${esc(p.roles)}</td><td>${esc(p.cmd)}</td><td class="mono small">${esc(p.qual)}</td><td>${link(supa.database.sources[0], 'RLS docs')}</td></tr>`).join('\n');

const countRows = supa.database.rowCountsExact.map((r) => `      <tr><td class="mono small">${esc(r.table)}</td><td class="num">${r.rows.toLocaleString('en-US')}</td><td>${link(supa.database.sources[0], 'Supabase')}</td></tr>`).join('\n');

const jobRows = supa.database.jobHealth.map((j) => `      <tr><td>${esc(j.name)}</td><td class="num">${esc(j.runCount)}</td><td class="small">${esc(j.lastSuccessAt)}</td><td class="small">${j.lastError ? esc(j.lastError) : '—'}</td><td>${link(supa.database.sources[0], 'z7_jobs')}</td></tr>`).join('\n');

const linearRows = linear.observedIssues.map((i) => `      <tr><td class="mono">${esc(i.id)}</td><td>${esc(i.title)}</td><td class="num">${esc(i.priority)}</td><td>${esc(i.state)}</td><td>${link('https://linear.app/developers/graphql', 'Linear API')}</td></tr>`).join('\n');

const notionRows = notion.pages.map((p) => `      <tr><td>${link(p.url, p.title)}</td><td class="small">${p.parent === 'workspace' ? 'workspace' : 'page ' + p.parent.slice(0, 8) + '…'}</td><td class="small">${esc(p.createdAt)}</td><td class="small">${esc(p.editedAt)}</td><td>${link('https://developers.notion.com/reference/intro', 'Notion API')}</td></tr>`).join('\n');

const sheetRows = sheets.spreadsheets.map((s) => {
  const content = s.observedContent ? Object.entries(s.observedContent).map(([k, v]) => `<b>${esc(k)}</b>: ${v.dataRows != null ? esc(v.dataRows) + ' data row(s)' : ''} ${v.header ? 'header ' + esc(v.header.slice(0, 4).join(', ')) + '…' : ''} ${v.notes ? esc(v.notes) : ''}`).join('<br>') : '<span class="muted">tabs listed only; cells not read</span>';
  return `      <tr><td><b>${esc(s.title)}</b><div class="mono small dim">${esc(s.id)}</div><div class="small muted">modified ${esc(s.modifiedAt)}</div></td><td class="small">${(s.tabs || []).map((t) => `<code>${esc(t)}</code>`).join(', ') || '—'}</td><td class="small">${content}</td><td>${link('https://developers.google.com/sheets/api/reference/rest/v4/spreadsheets.values/get', 'Sheets values.get')}</td></tr>`;
}).join('\n');

const driveRows = Object.entries(drive.byType).map(([kind, items]) => `      <tr><td>${esc(kind)}</td><td class="num">${items.length}</td><td class="small">${items.map((x) => esc(x)).join('<br>')}</td><td>${link('https://developers.google.com/drive/api/reference/rest/v3/files/list', 'Drive files.list')}</td></tr>`).join('\n');

const integrationsBody = `  <h1>Integrations — connected tools, what was actually read, and what stayed untouched</h1>
  <p class="lead">Machine-readable records of this session's connector reads live in <code>data/integrations/*.json</code>; this page is generated from them by <code>scripts/integrations/build-pages.mjs</code>. Every table row links to an official source API. Observation window: <b>${esc(account.observedWindow)}</b>, session <code>${esc(account.session)}</code>.</p>
  <div class="notice info"><b>Write policy this session:</b> read-only. No Vercel deployment/env/setting, no Supabase DDL/DML/secret/edge-function, no Linear/Notion/Sheets/Drive write was made by session <code>${esc(account.session)}</code>. Edge-function changes visible in this window (kalshi v14, desk-api v19, engine v21, ws-probe v4) were made by other sessions at 18:38–18:42Z and are recorded as observed, not as this session's writes.</div>

  <h2>1 · Kalshi demo account (read paths at observation time)</h2>
  <div class="tblwrap" style="max-height:none"><table>
    <thead><tr><th>Read path</th><th>Endpoint</th><th>Observed at (UTC)</th><th>Result</th><th>Auth</th></tr></thead>
    <tbody>
${relayRow}
    </tbody>
  </table></div>
  <p class="small muted">${esc(account.note)}</p>

  <h2>Balance &amp; positions (Kalshi DEMO)</h2>
  <div class="kpi">
    <div class="k"><label>Cash</label><b>$${esc(account.balance.dollars)}</b><div class="small muted">${link(account.sources[2], 'Get Balance')}</div></div>
    <div class="k"><label>Portfolio value</label><b>$${esc(account.balance.portfolioValueDollars)}</b><div class="small muted">as returned by /portfolio/balance · updated_ts ${esc(account.balance.updatedTsIso)} (${esc(String(account.balance.updatedTs))})</div></div>
    <div class="k"><label>Open positions</label><b>${account.positions.count}</b><div class="small muted">${esc(account.positions.eventPositions[0].eventTicker)} · ${esc(account.positions.eventPositions[0].shares)} shares</div></div>
    <div class="k"><label>Orders</label><b>${account.orders.count}</b><div class="small muted">${account.orders.statusCounts.executed} executed · ${account.orders.statusCounts.canceled} canceled</div></div>
  </div>
  <div class="tblwrap" style="max-height:none"><table>
    <thead><tr><th>Ticker</th><th class="num">Position</th><th class="num">Exposure</th><th class="num">Fees paid</th><th class="num">Realized P&amp;L</th><th>Last updated</th><th>Source</th></tr></thead>
    <tbody>
${posRows}
    </tbody>
  </table></div>

  <h2>Orders and fills</h2>
  <div class="tblwrap" style="max-height:none"><table>
    <thead><tr><th>Created</th><th>Ticker</th><th>Action · book side</th><th class="num">YES price $</th><th class="num">Count / filled</th><th>Status</th><th>Client ID prefix</th><th>Source</th></tr></thead>
    <tbody>
${orderRows}
    </tbody>
  </table></div>
  <div class="tblwrap" style="max-height:none"><table>
    <thead><tr><th>Filled at</th><th>Ticker</th><th class="num">Count</th><th class="num">YES price $</th><th class="num">Fee $</th><th>Role</th><th>Source</th></tr></thead>
    <tbody>
${fillRows}
    </tbody>
  </table></div>
  <p class="small muted">Settlements returned: ${account.settlements.count}. Upstream identifiers (user_id, order_id, client_order_id, fill_id) are deliberately not republished; only the client-ID prefix that identifies the placing tool (<code>v0-7e3a-maker-</code>, <code>zc-man-</code>) is kept. Sources: ${links(account.sources)}.</p>

  <h2>2 · Vercel (team ${esc(vercel.team.name)}, ${esc(vercel.team.plan)})</h2>
  <p class="small muted">${esc(vercel.writesThisSession)}</p>
  <div class="tblwrap" style="max-height:none"><table>
    <thead><tr><th>Project</th><th>Production</th><th>Env names (values not read)</th><th>Live probe in window</th><th>Source</th></tr></thead>
    <tbody>
${vercelRows}
    </tbody>
  </table></div>

  <h2>3 · Supabase project <code>${esc(supa.project.ref)}</code> (${esc(supa.project.status)}, Postgres ${esc(supa.project.postgres)})</h2>
  <p class="small muted">${esc(supa.writesThisSession)}</p>
  <h3>Edge functions observed</h3>
  <div class="tblwrap" style="max-height:none"><table>
    <thead><tr><th>Function</th><th>Deployed shape</th><th>State after 18:38Z redeploy</th><th>State before (observed this session)</th><th>Repo source</th></tr></thead>
    <tbody>
${efRows}
    </tbody>
  </table></div>
  <p class="small muted">${supa.edgeFunctions.notes.map(esc).join(' ')}</p>
  <h3>Row counts (exact, ${esc(String(supa.database.publicTables))} public tables, all RLS-on)</h3>
  <div class="tblwrap short"><table>
    <thead><tr><th>Table</th><th class="num">Rows</th><th>Source</th></tr></thead>
    <tbody>
${countRows}
    </tbody>
  </table></div>
  <p class="small muted">Zero-row tables (${supa.database.zeroRowTables.length}): ${supa.database.zeroRowTables.map((t) => `<code>${esc(t)}</code>`).join(', ')}.</p>
  <h3>Collector jobs</h3>
  <div class="tblwrap" style="max-height:none"><table>
    <thead><tr><th>Job</th><th class="num">Runs</th><th>Last success (UTC)</th><th>Last error</th><th>Source</th></tr></thead>
    <tbody>
${jobRows}
    </tbody>
  </table></div>
  <h3>Row level security policies (${supa.database.policies.length})</h3>
  <div class="tblwrap" style="max-height:none"><table>
    <thead><tr><th>Table</th><th>Policy</th><th>Roles</th><th>Cmd</th><th>Qual</th><th>Source</th></tr></thead>
    <tbody>
${policyRows}
    </tbody>
  </table></div>
  <p class="small muted">${esc(supa.database.policySummary)} Migrations: ${supa.database.migrations.count}, latest <code>${esc(supa.database.migrations.latest)}</code>.</p>
  <h3>Secrets (names only)</h3>
  <p class="small">${supa.secrets.namesOnly.map((n) => `<code>${esc(n)}</code>`).join(', ')}. Absent: ${supa.secrets.absent.map((n) => `<code>${esc(n)}</code>`).join(', ')}.</p>
  <p class="small muted">${esc(supa.secrets.limitation)} Plaintext inferred only by hash match: ${supa.secrets.plaintextInferredOnlyByHashMatch.map((s) => `<code>${esc(s.name)}</code> = <code>${esc(s.matched)}</code>`).join('; ')}.</p>

  <h2>4 · Linear (team ${esc(linear.team.key)})</h2>
  <p class="small muted">${esc(linear.writesThisSession)}</p>
  <div class="tblwrap short"><table>
    <thead><tr><th>Project</th><th>State</th><th class="num">Progress</th><th>Created</th><th>Source</th></tr></thead>
    <tbody>
${linear.projects.map((p) => `      <tr><td>${esc(p.name)}</td><td>${esc(p.state)}</td><td class="num">${Math.round((p.progress || 0) * 100)}%</td><td class="small">${esc(p.createdAt)}</td><td>${link('https://linear.app/docs/projects', 'Linear projects')}</td></tr>`).join('\n')}
    </tbody>
  </table></div>
  <div class="tblwrap short"><table>
    <thead><tr><th>Issue</th><th>Title</th><th class="num">Priority</th><th>State</th><th>Source</th></tr></thead>
    <tbody>
${linearRows}
    </tbody>
  </table></div>
  <p class="small muted">${linear.irregularities.map(esc).join(' ')}</p>

  <h2>5 · Notion</h2>
  <p class="small muted">${esc(notion.writesThisSession)}</p>
  <div class="tblwrap" style="max-height:none"><table>
    <thead><tr><th>Page</th><th>Parent</th><th>Created</th><th>Last edited</th><th>Source</th></tr></thead>
    <tbody>
${notionRows}
    </tbody>
  </table></div>
  <p class="small muted">${notion.irregularities.map(esc).join(' ')}</p>

  <h2>6 · Google Sheets</h2>
  <p class="small muted">${esc(sheets.writesThisSession)}</p>
  <div class="tblwrap" style="max-height:none"><table>
    <thead><tr><th>Spreadsheet</th><th>Tabs</th><th>Content read</th><th>Source</th></tr></thead>
    <tbody>
${sheetRows}
    </tbody>
  </table></div>
  <p class="small muted">${sheets.irregularities.map(esc).join(' ')}</p>

  <h2>7 · Google Drive (${drive.totalMatchingFiles} matching files)</h2>
  <p class="small muted">${esc(drive.writesThisSession)} · search: ${esc(drive.search)}</p>
  <div class="tblwrap" style="max-height:none"><table>
    <thead><tr><th>Kind</th><th class="num">Count</th><th>Files (id prefixes only)</th><th>Source</th></tr></thead>
    <tbody>
${driveRows}
    </tbody>
  </table></div>
  <div class="notice small">Raw records: <code>data/integrations/{kalshi-demo-account,vercel-status,supabase-project,linear-workspace,notion-workspace,google-sheets,google-drive}.json</code>. Regenerate with <code>node scripts/integrations/build-pages.mjs</code>. Related: <a href="review-log.html">Review log</a> · <a href="connections.html">Connections</a> · <a href="flagged.html">Flagged for review</a>.</div>
`;

// ---------------------------------------------------------------- review-log.html
const R = [
  ['R-35-01', 'Unauthenticated signed demo-account reads on three Supabase edge surfaces at observation time (F-45-01 fourth surface onward).', 'At 18:24:45Z <code>kalshi/portfolio</code>, 18:30:12Z <code>desk-api/selftest</code> and 18:33:09Z <code>engine/account</code> returned full signed demo balance/positions/orders/fills to an unauthenticated caller.', 'Observed again at 18:38:32–34Z: kalshi → v14 (launcher, pinned bundle a1a29194) reports <code>privateRoutesLocked:true</code> and /portfolio non-200; desk-api → v19 (pinned bundle at main 8479560, sha256 6ad05af6…) reports <code>private_routes_locked:true</code>; engine → v21 retired stub returning 410. Re-probed 18:40–18:43Z: all gated. DESK_ACCESS_TOKEN is still absent from this project\'s secrets, which is why the repo gate returns 403 <code>private_routes_locked</code> rather than 401.', 'https://docs.kalshi.com/getting_started/api_keys'],
  ['R-35-02', 'Remote-code deployment pattern: kalshi and desk-api launchers fetch their entire body from raw.githubusercontent.com at a pinned commit.', 'kalshi v14 → <code>…/a1a2919434b7…/supabase/functions/kalshi/bundle.js</code>; desk-api v19 → <code>…/8479560973a1…/supabase/functions/desk-api/bundle.js</code>. A force-push or history rewrite that removes the pinned path breaks the function with a 503 <code>*_bootstrap_error</code>.', 'Recorded for the owner; no change made. The pinned desk-api bundle sha256 equals the repo <code>supabase/functions/desk-api/bundle.js</code> at main. The kalshi bundle is 13,857 bytes at commit a1a29194, which is not in main\'s first-parent history yet (branch commit, diverged 35/3 at 18:45Z).', 'https://supabase.com/docs/guides/functions'],
  ['R-35-03', 'New Supabase edge function <code>ws-probe</code> (session 1bd3b3e6) created 18:41:05Z, v4 18:42:50Z, not present on main at 18:45Z.', 'Read-only WebSocket probe to the public ticker channel with a signed handshake; limits 20 s / 20 tickers / 400 messages; no order or account routes. GET /ws-probe returned ok:true, keyConfigured:true, signingKeyImported:true.', 'Recorded; closure when its PR merges. verify_jwt:false matches the other four functions.', 'https://docs.kalshi.com/getting_started/quick_start_websockets'],
  ['R-35-04', 'Collector job <code>quotes</code> reports <code>Supabase POST z7_swing_state failed: All object keys must match</code>.', '<code>z7_jobs.last_error</code> observed at 18:44Z; run_count 4512, last success 18:39:49Z while last start 18:42:49Z.', 'Flagged as an open pipeline defect for the collector owner (<code>scripts/kalshi/**</code> is outside this session\'s scope). The PostgREST error indicates rows with differing key sets in a bulk insert.', 'https://supabase.com/docs/guides/api'],
  ['R-35-05', 'Demo account holds 3 open positions not recorded in the committed snapshot.', 'KXBTCY-27JAN0100-B32500 (5), -B37500 (5), -B42500 (5) with 4 orders (3 executed, 1 canceled) and 5 fills, cash $2,567.3326; the committed <code>data/demo-account/summary.json</code> (07:31Z) lists 1 position and 1 order.', 'The snapshot is stale relative to the live demo account; no file in this session\'s scope was overwritten. The two maker orders at 07:16Z carry client-ID prefix <code>v0-7e3a-maker-</code> (session v0-7e3a, open PR #84).', 'https://docs.kalshi.com/api-reference/portfolio/get-positions'],
  ['R-35-06', 'Duplicate / conflicting collaboration artifacts.', 'Linear: 2 projects, with X24-2, X24-25 and X24-27 all tracking F-01 rotation; Notion: 3 workspace-level pages; Drive: 21 matching files (9 sheets, 8 docs); Sheets: two overlapping trade logs.', 'Recorded only. No edits made.', 'https://linear.app/docs/projects'],
  ['R-35-07', 'Google Sheets <code>SimTrades</code> header row overwritten by a verification block, and <code>Trades Log</code> row 1 is a template placeholder.', 'Observed in <code>1kIqoPhUSoAeVDbPJT9j5pikEVqIZ3N8l0v_T6i1FZ1E</code> SimTrades!A1:H3 and <code>1H3TVotpu3ciXXw7vUGMbwI3FNK_SPKVknZRLbv0TDCI</code> Trades Log!A1:J15.', 'Recorded; sheets not modified.', 'https://developers.google.com/sheets/api/guides/concepts'],
  ['R-35-08', 'Vercel <code>zencoryx-kalshi-demo</code> still paused; prod on 49ec60f; <code>zencoryx-demo-exec</code> has env vars but zero deployments.', 'list_projects: relay prod READY/PROMOTED on 1c23443 (main snapshot commit); demo project paused=true; demo-exec latestDeployments=[] with KALSHI_DEMO_KEY_ID/KALSHI_DEMO_PRIVATE_KEY/DESK_ACCESS_TOKEN/ALLOW_DEMO_TRADES/KALSHI_BASE_URL configured.', 'Owner action only; no Vercel write was made this session.', 'https://vercel.com/docs/deployments'],
  ['R-35-09', 'Credential-hygiene check in <code>scripts/verify_site.py</code> would flag the full key ID if it were written in this report.', 'Linear issue X24-27 quotes key ID 6a77cab2-… in full; this session quotes only the 8-character prefix <code>6a77cab2…</code> in COORDINATION.md/REVIEW_LOG.md.', 'Deliberately truncated everywhere in repo text; verify_site.py scanner re-run clean (see audit report).', 'https://docs.kalshi.com/getting_started/api_keys'],
  ['R-35-10', 'Not every connector tool was exercised.', 'Google Docs, Google Slides: no document/slide content read (Drive listing only). Sheets: 4 of 8 spreadsheets cells not read. Linear: one get_issues page (25 of ~30+ issues). Supabase: secrets values unreadable by design.', 'Scope boundary stated so no value is asserted beyond what was observed.', 'https://developers.google.com/drive/api/guides/about-sdk']
];
const reviewRows = R.map(([id, title, observed, status, src]) => `      <tr><td class="mono">${esc(id)}</td><td><b>${esc(title)}</b></td><td class="small">${observed}</td><td class="small">${status}</td><td>${link(src, shortHost(src))}</td></tr>`).join('\n');

const reviewBody = `  <h1>Review log — findings from the ${esc(account.session)} integration audit (2026-12-15)</h1>
  <p class="lead">Every entry below was observed directly through the connected tools or a public HTTP response during <b>${esc(account.observedWindow)}</b>. Rows marked "Recorded" were not acted on. This page is generated from <code>scripts/integrations/build-pages.mjs</code>.</p>
  <div class="tblwrap" style="max-height:none"><table>
    <thead><tr><th>ID</th><th>Finding</th><th>Observed</th><th>Status / follow-up</th><th>Source</th></tr></thead>
    <tbody>
${reviewRows}
    </tbody>
  </table></div>
  <h2>Verification performed this session</h2>
  <ul class="small" style="line-height:1.9">
    <li><code>npm run check</code> on the rebased branch: JavaScript syntax 71 files / 0 failures; HTML links 273 docs / 3,532 relative links / 0 broken; terminal tests 39/39; research tests 24/24; desk release artifacts current (bundle SHA-256 <code>6ad05af6…</code>). ${link('https://github.com/itchywonton558-del/Zencoryx1/blob/main/package.json', 'package.json')}</li>
    <li><code>node scripts/build-desk-edge.mjs --check</code>: readable bundle current. ${link('https://github.com/itchywonton558-del/Zencoryx1/blob/main/scripts/build-desk-edge.mjs', 'build-desk-edge.mjs')}</li>
    <li><code>node scripts/live-desk-harness.mjs</code>: 25 pages (after rebase onto main with these two pages), 0 failures. ${link('https://github.com/itchywonton558-del/Zencoryx1/blob/main/scripts/live-desk-harness.mjs', 'live-desk-harness.mjs')}</li>
    <li>Post-redeploy re-probes: <code>kalshi/health</code> → privateRoutesLocked:true; <code>desk-api/health</code> → private_routes_locked:true; <code>engine/account</code> → 410 Gone (fetch failed, non-JSON); <code>relay /api/account/summary</code> → ok:true. ${link('https://docs.kalshi.com/getting_started/api_environments', 'Kalshi API environments')}</li>
  </ul>
  <div class="notice small">Data: <code>data/integrations/*.json</code>. Related: <a href="integrations.html">Integrations</a> · <a href="connections.html">Connections</a> · <a href="flagged.html">Flagged for review</a> · <a href="sources.html">Sources &amp; verification</a>.</div>
`;

const outputs = [
  ['integrations.html', page('Integrations', 'integrations', 'READ-ONLY CONNECTOR AUDIT', integrationsBody)],
  ['review-log.html', page('Review log', 'review-log', 'SESSION REVIEW LOG', reviewBody)],
];

let stale = 0;
for (const [name, body] of outputs) {
  const target = path.join(outDir, name);
  if (check) {
    const current = fs.existsSync(target) ? fs.readFileSync(target, 'utf8') : '';
    if (current !== body) { stale++; console.error(`${name} is stale; run node scripts/integrations/build-pages.mjs`); }
  } else {
    fs.writeFileSync(target, body);
    console.log(`wrote docs/kalshi-live/${name} (${Buffer.byteLength(body)} bytes)`);
  }
}
if (check) {
  if (stale) process.exit(1);
  console.log('Integration pages are current.');
}

// No network, credentials or orders. Rebuild from the immutable audit base.
import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import assert from 'node:assert/strict';
const base = 'c87be830c96aff8ef01b7c08b21674072bffad56';
const repo = 'https://github.com/itchywonton558-del/Zencoryx1';
const dir = 'reports/03ce53fc';
const read = path => JSON.parse(execFileSync('git', ['show', `${base}:${path}`], { encoding: 'utf8' }));
const portfolio = read('data/live/portfolio.json');
const demo = read('data/live/demo-trades.json');
const account = read('data/live/demo-account.json');
const robust = read('data/live/robustness.json');
const schedule = JSON.parse(readFileSync(`${dir}/schedule.json`, 'utf8'));
const cases = portfolio.closedTrades;
const sum = rows => rows.reduce((a, r) => a + r.pnl, 0);
assert.equal(cases.length, portfolio.summary.closedTrades);
assert.equal(sum(cases).toFixed(2), portfolio.summary.realizedPnl.toFixed(2));
assert.equal(cases.length, robust.overall.n);
assert(cases.every(r => r.mode === 'sim' && Number.isFinite(r.pnl) && r.event_ticker && r.strategy && r.topic));
assert.equal(schedule.total_count, schedule.workflow_runs.length);
const groups = [...new Set(cases.map(r => r.event_ticker))];
const omitted = groups.map(g => sum(cases.filter(r => r.event_ticker !== g)));
const starts = schedule.workflow_runs.map(r => Date.parse(r.created_at)).sort((a,b) => a-b);
assert(starts.length > 1 && starts.every(Number.isFinite));
const gap = Math.max(...starts.slice(1).map((t,i) => (t - starts[i]) / 3600000));
const esc = v => String(v).replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const src = p => `${repo}/blob/${base}/${p}`;
const table = (cols, rows) => `<table><thead><tr>${[...cols,'Source'].map(c => `<th scope="col">${esc(c)}</th>`).join('')}</tr></thead><tbody>${rows.map(([link,...cells]) => `<tr>${cells.map(c => `<td>${esc(c)}</td>`).join('')}<td><a href="${esc(link)}">Evidence</a></td></tr>`).join('\n')}</tbody></table>`;
const strategies = Object.entries(portfolio.byStrategy).map(([name, r]) => [src('data/live/portfolio.json'), name, r.closedTrades, r.openPositions, r.realizedPnl.toFixed(2)]);
const counts = Object.groupBy ? Object.groupBy(cases, r => `${r.strategy} / ${r.topic}`) : cases.reduce((a,r) => ((a[`${r.strategy} / ${r.topic}`] ??= []).push(r),a), Object.create(null));
const html = `<!doctype html>
<html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Kalshi Demo | Execution evidence</title>
<style>body{font:16px/1.55 system-ui;background:#f4f7fa;color:#17283d;margin:0}main{max-width:1050px;margin:auto;padding:2rem 1rem}h1{font-size:clamp(2rem,5vw,3rem);line-height:1.1}a{color:#124f91}section{background:white;padding:1.25rem;margin:1rem 0;border-radius:12px;overflow:auto;border:1px solid #dce5ed}table{border-collapse:collapse;width:100%;text-align:left}td,th{padding:.65rem;border-bottom:1px solid #dce5ed}th{background:#eaf1f8}</style>
<main><nav><a href="../../index.html">Dashboard</a> · <a href="#paper">Paper strategies</a> · <a href="#schedule">Run history</a> · <a href="#flags">Flagged for Review</a></nav>
<h1>Kalshi Demo execution evidence</h1><p>December 18, 2026 · GitHub-only audit · pinned snapshot, not a live account feed</p>
<section><h2>Executive summary</h2>${table(['Evidence track','Observed','Decision'],[
[src('data/live/portfolio.json'),'Paper',`${cases.length} closed; ${portfolio.summary.realizedPnl.toFixed(2)} simulated USD before fees`,'No positive aggregate edge'],
[src('data/live/demo-trades.json'),'Demo execution',`${demo.ledger.filter(r => r.status === 'dry-run').length} dry-run records`,'Dry runs are not fills'],
[src('data/live/demo-account.json'),'Authenticated account return',account.reads.balance ? 'Balance read present; not a return' : '', 'Unverified in this audit; no new order sent'],
[`${repo}/actions/workflows/kalshi-live.yml`,'Collector',`${starts.length} scheduled runs returned by GitHub; max observed gap ${gap.toFixed(2)} hours`,'Schedule is running intermittently; not 24/7 coverage']])}</section>
<section id="paper"><h2>Paper strategies</h2>${table(['Strategy','Closed','Open','Realized simulated USD'],strategies)}
<h3>Closed trades by strategy and source topic</h3>${table(['Strategy / recorded topic','Closed','Realized simulated USD'],Object.entries(counts).sort().map(([key,rows]) => [src('data/live/portfolio.json'),key,rows.length,sum(rows).toFixed(2)]))}
<h3>Robustness critique</h3>${table(['Check','Result','Interpretation'],[
[src('data/live/portfolio.json'),'Leave one event out',`${groups.length} event groups; remaining P&L ${Math.min(...omitted).toFixed(2)} to ${Math.max(...omitted).toFixed(2)} simulated USD`,'Descriptive sensitivity; not independent evidence'],
[src('data/live/robustness.json'),'Hypothetical $0.02/contract stress',robust.feeSensitivity.at02.totalPnl.toFixed(2),'Not a verified Kalshi fee schedule'],
[src('data/live/robustness.json'),'Existing sample gate',`${robust.verdict}; minimum ${robust.minNForClaim}`,'Do not promote a strategy']])}
<p>Next hypothesis: a quote gap without new public information is more likely to reverse than a gap after a documented release. Freeze the separation rule before observing outcomes; record publication timestamps, compare against momentum and no-trade baselines, and test on later event groups with executable bid/ask, quote age, depth and fees. Treat unknown catalysts as unknown, not as evidence that no release occurred.</p></section>
<section id="schedule"><h2>Scheduled collector runs</h2><p>Counts describe the GitHub Actions API response, not all executions ever. Job success does not prove complete market coverage or order delivery.</p>${table(['Created (UTC)','Status','Conclusion'],schedule.workflow_runs.map(r => [r.html_url,r.created_at,r.status,r.conclusion]))}</section>
<section id="flags"><h2>Flagged for Review</h2>${table(['Item','Verified value','Action / limitation'],[
[`${repo}/settings/secrets/actions`,'Demo credential rotation','','Treat the private key pasted in chat as exposed. Revoke and replace it outside chat; do not reuse it.'],
[src('.github/workflows/kalshi-live.yml'),'Continuous operation','','15-minute configuration is not a guarantee. Add freshness alarms before unattended use.'],
[src('data/live/markets.json'),'Direct stock, perp and futures venue tracking','','Kalshi event contracts are not underlying instruments. Independently source venue prices before claiming coverage.'],
[src('data/live/demo-account.json'),'Account P&L and fills','','Require authenticated fills, balance and cash-flow reconciliation; never substitute paper P&L.'],
[src('LIMITATIONS.md'),'Vercel, Supabase, Linear, Notion and Google Docs/Sheets current status','','Not modified or verified in this GitHub-only audit.'],
[src('data/live/alerts.json'),'Price catalyst attribution','','Add source-linked timestamp markers and a stale-data indicator; label coincident events rather than claiming causation.']])}</section></main></html>\n`;
if (process.argv.includes('--check')) assert.equal(readFileSync(`${dir}/index.html`, 'utf8'), html);
else writeFileSync(`${dir}/index.html`, html);

// Run from repository root: node scripts/efbd.mjs
import {execFileSync} from 'node:child_process';
import {mkdtempSync,readFileSync,writeFileSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import assert from 'node:assert/strict';
const dir=mkdtempSync(tmpdir()+'/fade-');
const lab='scripts/session-eed557b7/lab.mjs';
let results;
try {
  execFileSync(process.execPath,[lab],{env:{...process.env,EED_LAB_OUT:dir},stdio:'inherit'});
  results=JSON.parse(readFileSync(dir+'/results.json'));
} finally {rmSync(dir,{recursive:true});}
const sha=execFileSync('git',['rev-parse','HEAD']).toString().trim();
const repo='https://github.com/itchywonton558-del/Zencoryx1';
const esc=v=>String(v).replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('"','&quot;');
const money=n=>n.toFixed(4);
const profit=t=>t.payout-t.entry-t.fee;
const net=rows=>rows.reduce((n,t)=>n+profit(t),0);
const cards=results.hypotheses.map(h=>{
  const rows=h.trades.sort((a,b)=>a.ts-b.ts||a.ticker.localeCompare(b.ticker));
  assert(rows.length && rows.length===h.base.n && Math.abs(net(rows)-h.base.net)<0.0001);
  const events=Map.groupBy(rows,t=>t.kalshi_url);
  const first=[...events.values()].map(group=>group[0]);
  const dropped=net(rows)-Math.max(...Array.from(events.values(),net));
  const reason=h.id==='H-EED-1'?'Fade agrees with model':'Top-third volume swing; next bar';
  console.log(h.id,first.length,money(net(first)),money(dropped));
  return `<section><small>${esc(h.id)} · ${esc(h.verdict)}</small><h2>${esc(h.name)}</h2>
  <p>${reason}. Buy against the move and hold to settlement. Failed gates: ${Object.keys(h.gates).filter(k=>!h.gates[k]).map(esc).join(', ')}.</p>
  ${[[`All ${rows.length} trades`,net(rows)],[`First per event (${first.length})`,net(first)],['Remove best event',dropped]].map(([label,n])=>`<div class="bar">${label}<meter min="0" max="${Math.max(10,Math.abs(n))}" value="${Math.abs(n)}"></meter><b>${money(n)}</b></div>`).join('')}
  <details><summary>Inspect ${rows.length} decisions · UTC</summary><div style="overflow:auto"><table><thead><tr><th>Signal / entry time<th>Market evidence<th>Topic<th>Move<th>Buy<th>Price<th>Fee<th>Payout<th>Net</tr></thead><tbody>${rows.map(t=>{
    const url=t.source_url??t.api_url;
    assert(url==='https://external-api.demo.kalshi.co/trade-api/v2/markets/'+t.ticker && /^https:\/\/kalshi\.com\/events\/[\w.-]+$/.test(t.kalshi_url));
    return `<tr><td>${new Date(t.ts*1000).toISOString().slice(0,16)}<td><a href="${esc(url)}">${esc(t.ticker)}</a> · <a href="${esc(t.kalshi_url)}">event</a><td>${esc(t.topic)}<td>${money(t.delta)}<td>${esc(t.side)}<td>${money(t.entry)}<td>${money(t.fee)}<td>${money(t.payout)}<td>${money(profit(t))}</tr>`;
  }).join('')}</tbody></table></div></details></section>`;
}).join('');
writeFileSync('reports/efbd.html',`<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Fade lab · Executive summary</title>
<style>body{background:#101b2a;color:#e8eef6;font:16px/1.55 system-ui;margin:5% auto;padding:0 4%;max-width:950px}a,summary,small{color:#6ee7ce;cursor:pointer}section{background:#1a293d;padding:4%;border-radius:18px;margin:24px 0}h1{font-size:clamp(32px,6vw,56px);line-height:1.1}td,th{white-space:nowrap;text-align:left;padding:9px;border-bottom:1px solid #415167}table{font-size:14px;border-collapse:collapse}.bar{display:grid;grid-template-columns:2fr 2fr 5em;align-items:center;gap:8px}meter{width:100%}b{text-align:right;font-variant-numeric:tabular-nums}details{margin-top:20px}</style>
<nav><a href="../index.html">← Dashboard</a> / Executive summary · <a href="#flags">Flagged for Review</a></nav>
<h1>Does a sharp move reverse?</h1><p>Temporary order imbalance could push prices too far. New information could instead make the move permanent. Test both fade rules against settlement, not just the next tick. Require all frozen gates before promotion.</p>
<p>Historical simulation only · USD after modeled fees · one contract per row. Bars show absolute size; signed totals show direction. Stress tests keep the earliest entry per linked event (ticker breaks ties), or remove the most profitable event group. Neither guarantees independent samples.</p>
<a href="${repo}/blob/${sha}/${lab}">Frozen methodology</a> · <a href="${repo}/tree/${sha}">Input snapshot ${sha.slice(0,8)}</a>${cards}
<section id="flags"><h2>Flagged for Review</h2><p>Neither strategy qualifies in this replay. Consensus lacks topic breadth; midpoint signals need not be executable. Liquidity filtering failed out of sample. Next test: lock thresholds before new events, record available depth and score by event day.</p>
<p>All market inputs and external links are unverified outside GitHub. No authenticated balance, fills, causal news or direct stock, perpetual, futures or commodity positions verified. Event contracts are not those instruments. Rotate the exposed key before authentication.</p>
<p><a href="${repo}/blob/${sha}/.github/workflows/strategy-lab.yml">Scheduled lab</a> runs on a six-hour schedule, not continuous coverage. GitHub only: hosting integrations, database sync, issue tracking and external document exports were not tested. For live charts, show quote age and link timestamped issuer releases as possible context, not proven causes.</p></section></html>`);

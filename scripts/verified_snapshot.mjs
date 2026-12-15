#!/usr/bin/env node
// Builds verified/index.html + verified/data.json from the official public Kalshi demo REST API.
// Only values returned by the API are written. Nothing is inferred; missing values stay blank.
// Usage: node scripts/verified_snapshot.mjs
import { mkdirSync, writeFileSync } from 'node:fs';

const API = 'https://demo-api.kalshi.co/trade-api/v2';
const DOCS = {
  events: 'https://docs.kalshi.com/api-reference/events/get-events',
  market: 'https://docs.kalshi.com/api-reference/market/get-market',
  demo: 'https://docs.kalshi.com/getting_started/demo_env',
};
const MAX_PAGES = 60;
const TOP_PER_TOPIC = 25;

// Word-boundary patterns so "Las Vegas", "Villegas", "Boiler" never match gas.
const GAS_RE = /\b(gas prices?|gasoline|diesel|aaa gas)\b/i;
const GOLF_RE = /\b(golf|pga|lpga|liv golf|ryder cup|masters tournament|the masters|open championship|u\.s\. open golf)\b/i;

const TOPICS = [
  { slug: 'gas', label: 'Gas prices', basis: 'Heuristic: word-boundary match on title/series for gas prices/gasoline/diesel, or series ticker prefix KXAAAGAS', verified: false,
    test: (e) => GAS_RE.test(`${e.title} ${e.sub_title}`) || /^KXAAAGAS/.test(e.series_ticker || '') },
  { slug: 'elections', label: 'Elections', basis: 'Official: event.category == "Elections"', verified: true, test: (e) => e.category === 'Elections' },
  { slug: 'culture', label: 'Culture', basis: 'Mapping: event.category in {"Entertainment","Social"} (Kalshi has no "Culture" category in this response)', verified: false,
    test: (e) => e.category === 'Entertainment' || e.category === 'Social' },
  { slug: 'crypto', label: 'Crypto', basis: 'Official: event.category == "Crypto"', verified: true, test: (e) => e.category === 'Crypto' },
  { slug: 'golf', label: 'Golf', basis: 'Heuristic: event.category == "Sports" AND word-boundary golf keyword in title/series', verified: false,
    test: (e) => e.category === 'Sports' && GOLF_RE.test(`${e.title} ${e.sub_title} ${e.series_ticker}`) },
];

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function getJson(url) {
  for (let attempt = 0; attempt < 6; attempt++) {
    const res = await fetch(url, { headers: { accept: 'application/json' } });
    if (res.status === 429) { await sleep(2000 * (attempt + 1)); continue; }
    if (!res.ok) throw new Error(`HTTP ${res.status} ${url}`);
    return res.json();
  }
  throw new Error(`Rate limited after retries: ${url}`);
}

async function fetchOpenEvents() {
  const events = [];
  let cursor = '';
  let pages = 0;
  let complete = false;
  while (pages < MAX_PAGES) {
    const url = `${API}/events?status=open&with_nested_markets=true&limit=200${cursor ? `&cursor=${encodeURIComponent(cursor)}` : ''}`;
    const j = await getJson(url);
    events.push(...(j.events || []));
    pages++;
    cursor = j.cursor;
    if (!cursor) { complete = true; break; }
    await sleep(400);
  }
  return { events, pages, complete };
}

const num = (v) => (v === undefined || v === null || v === '' ? null : Number(v));
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const cell = (v) => (v === null || v === undefined || v === '' ? '<td class="blank" title="Not returned by API">—</td>' : `<td>${esc(v)}</td>`);

function rowsFor(topic, events) {
  const rows = [];
  for (const e of events) {
    if (!topic.test(e)) continue;
    for (const m of e.markets || []) {
      rows.push({
        topic: topic.slug,
        category: e.category ?? null,
        event_ticker: e.event_ticker,
        event_title: e.title ?? null,
        ticker: m.ticker,
        market_title: m.yes_sub_title || m.title || null,
        status: m.status ?? null,
        yes_bid_dollars: m.yes_bid_dollars ?? null,
        yes_ask_dollars: m.yes_ask_dollars ?? null,
        last_price_dollars: m.last_price_dollars ?? null,
        previous_price_dollars: m.previous_price_dollars ?? null,
        yes_bid_size_fp: m.yes_bid_size_fp ?? null,
        yes_ask_size_fp: m.yes_ask_size_fp ?? null,
        volume_fp: m.volume_fp ?? null,
        volume_24h_fp: m.volume_24h_fp ?? null,
        open_interest_fp: m.open_interest_fp ?? null,
        close_time: m.close_time ?? null,
        result: m.result || null,
        source: `${API}/markets/${encodeURIComponent(m.ticker)}`,
      });
    }
  }
  rows.sort((a, b) => (num(b.volume_fp) ?? -1) - (num(a.volume_fp) ?? -1));
  return { total: rows.length, rows: rows.slice(0, TOP_PER_TOPIC) };
}

function render(snapshot) {
  const tabs = snapshot.topics.map((t) => `<a href="#${t.slug}">${esc(t.label)} <span>${t.total}</span></a>`).join('');
  const sections = snapshot.topics.map((t) => {
    const body = t.rows.length
      ? t.rows.map((r) => `<tr>
<th scope="row"><span class="tk">${esc(r.ticker)}</span><span class="nm">${esc(r.event_title)}${r.market_title ? ` — ${esc(r.market_title)}` : ''}</span></th>
${cell(r.yes_bid_dollars)}${cell(r.yes_ask_dollars)}${cell(r.last_price_dollars)}${cell(r.yes_bid_size_fp)}${cell(r.yes_ask_size_fp)}${cell(r.volume_fp)}${cell(r.open_interest_fp)}${cell(r.close_time ? r.close_time.slice(0, 16).replace('T', ' ') : null)}
<td><a href="${esc(r.source)}" target="_blank" rel="noreferrer">API</a></td></tr>`).join('\n')
      : `<tr><td colspan="10" class="empty">No open demo markets matched this topic in the fetched pages. Left blank, not filled in.</td></tr>`;
    return `<section id="${t.slug}" class="topic">
<header><h2>${esc(t.label)}</h2><span class="badge ${t.verified ? 'ok' : 'flag'}">${t.verified ? 'Official category' : 'Flagged: mapping'}</span></header>
<p class="basis">${esc(t.basis)}. Showing top ${t.rows.length} of ${t.total} markets by <code>volume_fp</code>.</p>
<div class="scroll"><table>
<thead><tr><th scope="col">Market</th><th scope="col">Yes bid</th><th scope="col">Yes ask</th><th scope="col">Last</th><th scope="col">Bid size</th><th scope="col">Ask size</th><th scope="col">Volume</th><th scope="col">Open int.</th><th scope="col">Closes (UTC)</th><th scope="col">Source</th></tr></thead>
<tbody>${body}</tbody></table></div></section>`;
  }).join('\n');

  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="theme-color" content="#0f1720">
<title>Verified snapshot · Kalshi demo · Zencoryx1</title>
<meta name="description" content="Point-in-time snapshot of open Kalshi demo markets for gas prices, elections, culture, crypto and golf. Every row links to the official API record.">
<link rel="stylesheet" href="./verified.css">
</head><body>
<header class="top"><a class="home" href="../index.html">Zencoryx1</a><span>Verified snapshot</span></header>
<main>
<section class="intro">
<h1>Open demo markets, straight from the API</h1>
<p>Fetched <time datetime="${snapshot.fetched_at}">${snapshot.fetched_at.replace('T', ' ').slice(0, 19)} UTC</time> from <a href="${API}/events?status=open&amp;with_nested_markets=true" target="_blank" rel="noreferrer">GET /events</a> (<a href="${DOCS.events}" target="_blank" rel="noreferrer">docs</a>). ${snapshot.events_fetched} open events across ${snapshot.pages} pages${snapshot.complete ? '' : ' — <strong>partial: pagination stopped before the last page</strong>'}.</p>
<p class="note">Prices are dollars per contract; sizes, volume and open interest are contract counts exactly as returned (<code>_fp</code> fields). A dash means the API returned no value. This is a static snapshot, not a live feed — the <a href="../docs/kalshi-live/index.html">live desk</a> polls in real time.</p>
</section>
<nav class="tabs" aria-label="Topics">${tabs}</nav>
${sections}
<section class="topic"><header><h2>Sources</h2></header><ul class="src">
<li><a href="${DOCS.demo}" target="_blank" rel="noreferrer">Kalshi demo environment</a></li>
<li><a href="${DOCS.events}" target="_blank" rel="noreferrer">Get Events (API reference)</a></li>
<li><a href="${DOCS.market}" target="_blank" rel="noreferrer">Get Market (API reference)</a></li>
<li><a href="./data.json">Raw snapshot data (JSON)</a></li></ul></section>
</main></body></html>
`;
}

const { events, pages, complete } = await fetchOpenEvents();
const categories = {};
for (const e of events) categories[e.category] = (categories[e.category] || 0) + 1;
const snapshot = {
  fetched_at: new Date().toISOString(),
  api: API,
  pages,
  complete,
  events_fetched: events.length,
  categories,
  topics: TOPICS.map((t) => ({ slug: t.slug, label: t.label, basis: t.basis, verified: t.verified, ...rowsFor(t, events) })),
};
mkdirSync('verified', { recursive: true });
writeFileSync('verified/data.json', JSON.stringify(snapshot, null, 2));
writeFileSync('verified/index.html', render(snapshot));
console.log(JSON.stringify({ pages, complete, events: events.length, categories, topics: snapshot.topics.map((t) => [t.slug, t.total]) }));

#!/usr/bin/env node
// Builds docs/session-v0-7e3a/index.html from data/v0/*.json (static; no runtime fetch).
import { readFile, writeFile, mkdir } from "node:fs/promises";

const ledger = JSON.parse(await readFile("data/v0/account-ledger.json", "utf8"));
const maker = JSON.parse(await readFile("data/v0/maker-test.json", "utf8").catch(() => "null"));

const esc = (v) => String(v ?? "—").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
const usd = (v) => (v === null || v === undefined || v === "" ? "—" : `$${Number(v).toFixed(2)}`);
const signed = (v) => (v == null ? "—" : `${v < 0 ? "−" : "+"}$${Math.abs(v).toFixed(2)}`);
const link = (href, text) => `<a href="${esc(href)}" rel="noopener">${esc(text)}</a>`;
const table = (head, rows) =>
  `<div class="scroll"><table><thead><tr>${head.map((h) => `<th scope="col">${h}</th>`).join("")}</tr></thead><tbody>${
    rows.length ? rows.map((r) => `<tr>${r.map((c) => `<td>${c}</td>`).join("")}</tr>`).join("") : `<tr><td colspan="${head.length}" class="muted">None returned by the API.</td></tr>`
  }</tbody></table></div>`;

const last = maker?.checks?.at(-1);
const verdictClass = !last ? "pending" : last.verdict.startsWith("supported") ? "ok" : last.verdict.startsWith("falsified") ? "bad" : "pending";

const flags = [
  ["Legacy order endpoint removed", "Official docs state <code>POST /portfolio/orders</code> now returns <code>410 Gone</code> (<code>deprecated_v1_order_endpoint</code>). Repo routes named <code>/api/portfolio/orders</code> are local proxy paths; verify each forwards to <code>POST /portfolio/events/orders</code>.", "https://docs.kalshi.com/api-reference/orders/create-order-v2"],
  ["<code>liquidity_dollars</code> absent", "Not present in the demo Get Market response for the held ticker; this page does not display liquidity rather than infer it.", "https://docs.kalshi.com/api-reference/market/get-market"],
  ["Repo portfolio sync still null", "<code>data/portfolio.json</code> stays empty until the Actions secrets <code>KALSHI_DEMO_KEY_ID</code> / <code>KALSHI_DEMO_PRIVATE_KEY</code> are added by the account owner. This ledger was produced locally with the key held outside the repo.", "https://docs.github.com/en/actions/security-for-github-actions/security-guides/using-secrets-in-github-actions"],
  ["Shared private key", "The demo private key was shared in chat. It was never committed, but the owner should rotate it in Kalshi account settings.", "https://docs.kalshi.com/getting_started/api_keys"],
];

const html = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<meta name="theme-color" content="#0f1418" />
<meta name="description" content="Authenticated Kalshi demo-account ledger and bounded maker fill-rate test, session v0-7e3a." />
<title>Session v0-7e3a — Demo Account Ledger</title>
<style>
:root{--bg:#0f1418;--surface:#161d22;--ink:#e6e3dc;--muted:#8a949b;--accent:#5fb8a6;--warn:#d9a441;--line:#243038}
*{box-sizing:border-box}
html{background:var(--bg)}
body{margin:0;color:var(--ink);font:16px/1.55 system-ui,-apple-system,"Segoe UI",sans-serif}
.num,td,code,.mono{font-family:ui-monospace,"SF Mono",Menlo,Consolas,monospace;font-variant-numeric:tabular-nums}
a{color:var(--accent)}
header{border-bottom:1px solid var(--line);padding:16px}
header nav{display:flex;flex-wrap:wrap;gap:4px 16px;margin-top:8px}
header nav a{display:inline-flex;align-items:center;min-height:44px;font-size:15px}
.brand{font-weight:650;letter-spacing:.01em}
.brand small{display:block;color:var(--muted);font-weight:400;font-size:14px}
main{max-width:960px;margin:0 auto;padding:20px 16px 64px;display:flex;flex-direction:column;gap:32px}
h1{font-size:26px;line-height:1.2;margin:0;text-wrap:balance}
h2{font-size:18px;margin:0 0 12px;display:flex;align-items:baseline;justify-content:space-between;gap:8px}
h2 small{color:var(--muted);font-weight:400;font-size:13px}
p{margin:0;text-wrap:pretty}
.muted{color:var(--muted)}
.tag{display:inline-block;font-size:12px;letter-spacing:.08em;text-transform:uppercase;color:var(--accent);border:1px solid var(--accent);border-radius:4px;padding:2px 8px;margin-bottom:12px}
.hero{display:flex;flex-direction:column;gap:12px}
.figures{display:grid;grid-template-columns:1fr 1fr;gap:1px;background:var(--line);border:1px solid var(--line);border-radius:8px;overflow:hidden}
.fig{background:var(--surface);padding:14px;display:flex;flex-direction:column;gap:2px}
.fig .k{font-size:13px;color:var(--muted)}
.fig .v{font-size:22px}
.fig .s{font-size:12px;color:var(--muted)}
.neg{color:var(--warn)}
.verdict{border:1px solid var(--line);border-radius:8px;background:var(--surface);padding:16px;display:flex;flex-direction:column;gap:10px}
.verdict .state{font-family:ui-monospace,Menlo,monospace;font-size:14px;text-transform:uppercase;letter-spacing:.06em}
.verdict .state.ok{color:var(--accent)}.verdict .state.bad,.verdict .state.pending{color:var(--warn)}
.scroll{overflow-x:auto;-webkit-overflow-scrolling:touch;border:1px solid var(--line);border-radius:8px}
table{border-collapse:collapse;width:100%;min-width:560px;font-size:14px}
th{text-align:left;font-weight:500;color:var(--muted);font-size:12px;text-transform:uppercase;letter-spacing:.05em;background:var(--surface)}
th,td{padding:10px 12px;border-bottom:1px solid var(--line);white-space:nowrap}
tbody tr:last-child td{border-bottom:0}
.flags{list-style:none;margin:0;padding:0;display:flex;flex-direction:column;gap:12px}
.flags li{border-top:1px solid var(--line);padding-top:12px;display:flex;flex-direction:column;gap:4px}
.flags strong{color:var(--warn);font-weight:600}
footer{color:var(--muted);font-size:14px;border-top:1px solid var(--line);padding-top:16px;display:flex;flex-direction:column;gap:6px}
@media (min-width:720px){.figures{grid-template-columns:repeat(4,1fr)}h1{font-size:32px}}
</style>
</head>
<body>
<header>
  <div class="brand">Zencoryx1 · Session v0-7e3a<small>Authenticated demo ledger &amp; maker test</small></div>
  <nav aria-label="Site"><a href="../index.html">Docs home</a><a href="../flagged.html">Flagged</a><a href="../kalshi-live/dashboard.html">Live dashboard</a></nav>
</header>
<main>
  <section class="hero" aria-labelledby="t">
    <div><span class="tag">Demo account · ${esc(ledger.generated_at.slice(0, 16).replace("T", " "))} UTC</span>
    <h1 id="t">What the demo account actually holds</h1></div>
    <p class="muted">Every figure below is copied from a signed Kalshi demo API response, except values marked <em>derived</em>, which are arithmetic on those fields. No credentials are in this repository.</p>
    <div class="figures">
      <div class="fig"><span class="k">Cash balance</span><span class="v num">${usd(ledger.balance.balance_dollars)}</span><span class="s">${link(ledger.balance.source, "Get Balance")}</span></div>
      <div class="fig"><span class="k">Open mark value</span><span class="v num">${usd(ledger.totals.derived_open_mark_value_dollars)}</span><span class="s">derived · exit-side quote</span></div>
      <div class="fig"><span class="k">Unrealized P&amp;L</span><span class="v num ${ledger.totals.derived_open_unrealized_pnl_dollars < 0 ? "neg" : ""}">${signed(ledger.totals.derived_open_unrealized_pnl_dollars)}</span><span class="s">derived · after fees</span></div>
      <div class="fig"><span class="k">Fills / orders</span><span class="v num">${ledger.totals.fills_count} / ${ledger.totals.orders_count}</span><span class="s">${ledger.totals.settlements_count} settlements</span></div>
    </div>
  </section>

  ${maker ? `<section aria-labelledby="mk"><h2 id="mk">Maker fill-rate test <small>bounded · demo</small></h2>
    <div class="verdict">
      <span class="state ${verdictClass}">${esc(last?.verdict ?? "pending")}</span>
      <p>${esc(maker.hypothesis)}</p>
      <p class="muted">Falsified if: ${esc(maker.falsified_if)} Planned risk ${usd(maker.bounds.planned_risk_dollars)} (cap ${usd(maker.bounds.max_total_risk_dollars)}); orders expire ${esc(new Date(maker.bounds.expiration_time * 1000).toISOString().slice(11, 16))} UTC. Placed via ${link(maker.sources.create_order_v2, "Create Order (V2)")}.</p>
    </div>
    ${table(["Ticker", "Bid", "Quote at placement", "Status", "Filled", "Remaining"], maker.orders.map((o) => {
      const st = last?.orders.find((x) => x.order_id === o.response?.order_id);
      return [link(o.quote_at_placement.source, o.request.ticker), usd(o.request.price), `${usd(o.quote_at_placement.yes_bid_dollars)} / ${usd(o.quote_at_placement.yes_ask_dollars)}`, esc(st?.status ?? (o.error ? `error ${o.error.status}` : "placed")), esc(st?.fill_count_fp ?? o.response?.fill_count), esc(st?.remaining_count_fp ?? o.response?.remaining_count)];
    }))}
    <p class="muted" style="margin-top:8px">Last checked ${esc(last?.checked_at?.slice(0, 19).replace("T", " "))} UTC · ${last?.fills.length ?? 0} maker fill record(s).</p>
  </section>` : ""}

  <section aria-labelledby="pos"><h2 id="pos">Open positions <small>${link(ledger.sources.positions, "Get Positions")}</small></h2>
    ${table(["Market", "Side", "Contracts", "Exposure", "Fees", "Exit quote", "Mark", "Unrealized"], ledger.positions.map((p) => [link(p.source, p.ticker), p.side, p.contracts, usd(p.exposure_dollars), usd(p.fees_paid_dollars), usd(p.derived_exit_price), usd(p.derived_mark_value_dollars), `<span class="${p.derived_unrealized_pnl_dollars < 0 ? "neg" : ""}">${signed(p.derived_unrealized_pnl_dollars)}</span>`]))}
  </section>

  <section aria-labelledby="fl"><h2 id="fl">Fills <small>${link(ledger.sources.fills, "Get Fills")}</small></h2>
    ${table(["Time (UTC)", "Market", "Action", "Side", "Count", "YES price", "Fee", "Taker"], ledger.fills.map((f) => [esc(f.created_time?.slice(0, 19).replace("T", " ")), esc(f.ticker), esc(f.action), esc(f.side), esc(f.count_fp), usd(f.yes_price_dollars), usd(f.fee_cost), f.is_taker ? "yes" : "no"]))}
  </section>

  <section aria-labelledby="or"><h2 id="or">Orders <small>${link(ledger.sources.orders, "Get Orders")}</small></h2>
    ${table(["Created (UTC)", "Market", "Side", "Type", "Status", "YES price", "Filled / initial"], ledger.orders.map((o) => [esc(o.created_time?.slice(0, 19).replace("T", " ")), esc(o.ticker), `${esc(o.action)} ${esc(o.side)}`, esc(o.type), esc(o.status), usd(o.yes_price_dollars), `${esc(o.fill_count_fp)} / ${esc(o.initial_count_fp)}`]))}
  </section>

  <section aria-labelledby="fg"><h2 id="fg">Flagged for review</h2>
    <ul class="flags">${flags.map(([t, d, s]) => `<li><strong>${t}</strong><p>${d}</p>${link(s, "Source")}</li>`).join("")}</ul>
  </section>

  <footer>
    <p>${esc(ledger.method)}</p>
    <p>Regenerate: <code>node scripts/v0/account-ledger.mjs &amp;&amp; node scripts/v0/maker-test.mjs check &amp;&amp; node scripts/v0/build-report.mjs</code></p>
    <p>Signing spec: ${link(ledger.sources.signing, "Kalshi API keys")} · Environment: ${esc(ledger.environment)}</p>
  </footer>
</main>
</body>
</html>
`;

await mkdir("docs/session-v0-7e3a", { recursive: true });
await writeFile("docs/session-v0-7e3a/index.html", html);
console.log("wrote docs/session-v0-7e3a/index.html", html.length, "bytes");

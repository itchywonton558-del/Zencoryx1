# Live/interactivity suggestions — session `97894ab0` (2026-12-15)

Suggestions for making the desk **more live and interactive** while keeping it **simple and
decision-focused**. Each row states the **verified current state** (read from shipped code this
session) and a **concrete suggestion**. Nothing here is merged yet — this is the input for future
iterations; none of it blocks the current site.

## A. Liveness (data freshness & push-style updates)

| # | Current state (verified) | Suggestion | Notes / constraints |
|---|---|---|---|
| A1 | Browser polls the public demo REST API every 15 s while a page is open (`app.js` `POLL_MS`; status badge "● LIVE BROWSER POLL · demo API polled Ns ago") | Add **conditional requests** (`If-None-Match`/`If-Modified-Since`) so idle polls return 304 and cost ~0 bytes; keep the 15 s cadence | Static Pages site cannot hold sockets; Kalshi WS needs a signed handshake (F-07/F-08) — no change to that until keys are rotated server-side |
| A2 | Committed snapshot refresh relies on the GitHub Actions collector — **currently 0 scheduled runs** (F-16, `schedule-audit.md`) | Once the scheduler is fixed: keep 15-min cadence; until then, surface **snapshot age** as a prominent banner ("data from 23:46 UTC — browser poll live") | The live-status line already shows poll freshness; add snapshot age next to it |
| A3 | No cross-tab coordination (no `BroadcastChannel`/`EventSource` in `docs/kalshi-live/`) | Single **leader election** per origin: only one tab polls, others subscribe via `BroadcastChannel` — fewer API calls, identical liveness | Pure client-side, safe on Pages |
| A4 | Chat history is in-memory only (no `localStorage`) | Persist last N alerts + scroll position per chat so a reload doesn't lose the tape | Keep N small (e.g., 200) to stay within Pages browser storage norms |

## B. Simplified graphs & charts

| # | Current state (verified) | Suggestion |
|---|---|---|
| B1 | One canvas price chart with 60s/5m/15m/1h/4h/24h/7d windows; last/bid/ask lines + ≥$0.10 alert marks with dollar move | Add a **crosshair readout** (time, price, bid/ask at cursor) and **click-an-alert → jump to that chat message** (two-way linking) |
| B2 | "Live tape — biggest moves since this page opened" table | Add **inline sparklines** (tiny canvas per row, last 30 min) — one-glance direction without opening the main chart |
| B3 | Market table is sortable text (est. traded $, volume, OI…) | Add a **topic chip color + 24 h Δ price column** with ▲/▼ so movers are scannable without reading numbers |
| B4 | Portfolio equity chart exists (`equityChart` in `app.js`) | Add a **strategy overlay toggle** (four lines, one per strategy) to compare strategies visually — complements the existing per-strategy table |

## C. Sharp-jump context (events & links behind ≥ $0.10 moves)

| # | Current state (verified) | Suggestion |
|---|---|---|
| C1 | Chat rows already carry Kalshi event ↗, API source ↗ and up to 3 **candidate** Google News RSS headlines ("causality NOT established", F-05) | Add an **"open jump" detail card** on the chart: alert time ±5 min window, price path, headline list, and the official event page — one click from the alert mark |
| C2 | Headlines come from collector runs (max 6/run) | For **live-browser** alerts, fetch Google News RSS for the market title **at alert time in the browser** (CORS permitting; fall back silently to collector candidates) — needs a probe before promising it |
| C3 | No external "event calendar" links on the desk | For elections/golf/culture, add **official schedule links** (e.g., league/official calendars) to topic pages as context rows — each with its own official source link, unverified items blank |

## D. Organization & trader focus

| # | Current state (verified) | Suggestion |
|---|---|---|
| D1 | Five topic pages + dashboard; search box filters the market table | Add **deep links** (`dashboard.html#ticker=KX…`) so a trader can share/pin an exact market; restore selection from the hash on load |
| D2 | Two chats side by side with counts | Add a **combined "just now" ribbon** at the top of the dashboard (latest 5 swings across all topics) — the one-glance strip for a decision |
| D3 | Strategies page lists 4 fixed strategies with equity/win-rate | Add a **"what fired today" filter** (trades opened in last 24 h, grouped by strategy + trade type) — direct answer to "categorize trades and create strategies" |
| D4 | Flagged page lists F-01…F-11 (desk) and F-01…F-15 (audit) | After this session merges: add **F-16 (scheduler)** to the desk flagged page so all flags stay in one place for manual review |
| D5 | Three landings exist (root, `docs/kalshi-live/`, `audit/`) with cross-links | Keep consolidation owned by session `ce231922` (C-4); this session only recommends: one **"Start here"** card on the root landing naming the canonical desk |

## E. What NOT to do (keeps it simple, honest)

- No fake "real-time" claims: the demo snapshot cadence and the browser poll are different things and are already labelled separately — keep every freshness claim tied to a visible timestamp.
- No causal news claims: headlines stay "candidate" until an official source links them (F-05).
- No authenticated calls from the browser: signed headers are not CORS-allowed (measured in `cors-probe.json`); trading stays server-side after key rotation (F-01/F-02).

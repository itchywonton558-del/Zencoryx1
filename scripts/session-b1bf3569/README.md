# Session b1bf3569 — cross-asset perps bot (Kalshi demo)

Paper-trading bot for every active perp on Kalshi's **demo** exchange (stocks and indices,
metals and energy, futures-linked energy contracts, crypto, FX and rates), with six rules
frozen before testing, a categorised reason for every decision, and a fail-closed executor
for small authenticated demo orders.

Site: `docs/session-b1bf3569/index.html` · Data: `data/session-b1bf3569/` · Tests:
`tests/session-b1bf3569-*.test.mjs`.

## Files

| Path | What it is |
|---|---|
| `hypotheses.json`, `HYPOTHESES.md` | The pre-registration. The frozen core is pinned by hash in a test; changes go in `amendments`. |
| `lib/core.mjs` | Demo host allowlist, universe filter, categories, order-book walk, deterministic RNG. |
| `lib/http.mjs` | Unauthenticated GET client for the public demo API (pacing, back-off). |
| `lib/engine.mjs` | The five bar rules, the causal simulator, cost recomputation, amendment A1. |
| `lib/stats.mjs` | Block bootstrap, Holm, Sharpe, drawdown. |
| `lib/paper.mjs` | Live paper engine: fills against the public book, funding, risk stops. |
| `lib/reasons.mjs` | Reason categories, codes and sentences. |
| `lib/executor.mjs` | Signed demo client. Off unless secrets, rotation flag and switches are all set. |
| `collect-history.mjs` | Downloads the research dataset (public data). |
| `research.mjs` | Evaluates the frozen rules on the dataset; writes `research/results.json`. |
| `bot.mjs` | One bot cycle; writes `data/session-b1bf3569/live/**`. |
| `build-site.mjs` | Writes the HTML shells and `sources.json`. |
| `probe.mjs`, `probe-targets.json` | Pins official documents and public API samples with hashes. |

## Run

```sh
node --test tests/session-b1bf3569-*.test.mjs      # offline; site rendering tests need `npm ci`
node scripts/session-b1bf3569/research.mjs         # offline, deterministic, ~3 s
node scripts/session-b1bf3569/build-site.mjs       # offline
node scripts/session-b1bf3569/bot.mjs              # needs outbound HTTPS to the Kalshi demo host
# a whole cycle offline, against the committed dataset, with a fixed clock, into a scratch dir:
B1BF_FAKE_NOW=1797512700 B1BF_LIVE_DIR=/tmp/b1bf-live B1BF_MIN_GAP_MS=0 \
  node --import ./tests/fixtures/session-b1bf3569-mock-net.mjs scripts/session-b1bf3569/bot.mjs
```

The build sandbox used for this work cannot reach Kalshi, so collection and the bot run on
GitHub Actions:

- `.github/workflows/session-b1bf3569-bot.yml` — the bot. Triggers: its own cron, completion
  of the repository's other scheduled collectors, pushes that change the bot, manual run.
- `.github/workflows/session-b1bf3569-research.yml` — dataset + evaluation (manual).
- `.github/workflows/session-b1bf3569-probe.yml` — document and API pins (manual).

## Control

`data/session-b1bf3569/control.json`:

- `"enabled": false` stops the bot.
- `"continuous": true` holds one GitHub runner around the clock for an exact 15-minute
  cadence. Default is `false` (short runs on triggers, irregular cadence). Read
  `docs/session-b1bf3569/flagged.html` (F-b1bf-08) before changing it.
- `"demo_execution": true` is one of the switches for real demo orders (see below).

## Authenticated demo orders (off by default)

Nothing is signed unless all of these exist in the repository settings
(Settings → Secrets and variables → Actions):

1. secrets `KALSHI_DEMO_KEY_ID` and `KALSHI_DEMO_PRIVATE_KEY` (a **new** demo key);
2. variable `KALSHI_DEMO_KEY_ROTATED` = `1` → signed **read-only** reconciliation;
3. variable `KALSHI_DEMO_EXECUTION` = `1` **and** `"demo_execution": true` in `control.json`
   → small immediate-or-cancel orders, tagged `b1bf-`, at most $25 each, $500 gross,
   10 per cycle, 100 per day.

Key material is read from the environment only. It is never written to a file, a log, a URL,
a workflow input or a commit, and the tests check that.

## What the evidence says

On 108 days of hourly demo history no rule passed the frozen gates: 24-hour momentum is
rejected, the other four are inconclusive because each paper gain leans on a single erratic
demo market. Demo prices need not reflect real markets. See `docs/session-b1bf3569/`.

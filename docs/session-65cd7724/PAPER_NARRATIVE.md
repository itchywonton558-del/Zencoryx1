# Session `65cd7724` — late cheap-YES longshot: narrative, result and verdict

**Environment:** Kalshi **DEMO** (mock funds). Research only, not financial advice.
**Sub-site:** `docs/session-65cd7724/index.html` (built by `scripts/session-65cd7724/site.mjs`).
**Frozen rules:** `scripts/session-65cd7724/HYPOTHESIS.md`.

## 1. The idea, in one paragraph

Kalshi's demo book showed a persistent pattern in the committed hourly candlestick
history: near the close, markets offered a **YES contract at $0.05 or less**
with a live two-sided quote and real volume won **more often than the ask
implied**, even after the taker fee. Example winners: `KXAAAGASW-26MAY25-4.530`
(ask $0.04, won), `KXRT-ODY-95` (ask $0.04, won), `KXAAAGASW-26JUN15-4.070`
(ask $0.04, won). The opposite trade (favorites, mid-priced NO, expensive YES)
was negative in the same data. So the hypothesis is: **buy the cheap YES tail
in the last 24 h before close, one contract per event, hold to settlement.**

## 2. What was frozen before scoring

See `HYPOTHESIS.md` for the full text. The essentials:

| | |
|---|---|
| Universe | settled demo markets (`result ∈ {yes,no}`), `close_ts` present |
| Entry bar | last bar with `t ≤ close_ts − 1h` and `close_ts − t ≤ 24h`, `v>0`, `0<bid<ask<1`, `ask ≤ 0.05` |
| Clustering | 1 contract per `event_ticker` (highest-volume bar) |
| Fill | at the bar's YES `ask` |
| Fee | `takerFee(ask, 1, {seriesTicker, rounding:'cent'})` from `scripts/strategy-lab/fees.mjs` |
| Exit | settlement only, $1 if `result=yes` else $0 |
| Gates | G1 n≥30 · G2 bootstrap CI>0 · G3 calibrated-null p<0.05 · G4 ≥3/4 walk-forward folds positive · G5 +1¢ slip >0 · G6 1.5× fee >0 · G7 concentration flag |
| Control | H-65CD-2: NO at `1−bid ≤ 0.05` (YES `bid ≥ 0.95`), same window, same gates |

Input pin: `docs/strategy-lab/data/history-dataset.json`, SHA-256
`2f13c803ad6df742ea0f691605b223c3e4c1755af22eed0a2848701c44b325b0`; the runner
refuses a changed file.

## 3. Result (deterministic replay, two runs identical)

**H-65CD-1 (primary): NOT ROBUST (positive but fragile).**
37 events, 6 wins (16.2%), average ask $0.030, average fee $0.010 (break-even
win rate 4.0%), net **+$4.52** over 37 one-contract trades (+$0.12/trade,
3.05× on cost).

| Gate | Result | Detail |
|---|---|---|
| G1 n≥30 | PASS | 37 events |
| G2 bootstrap CI>0 | PASS | 95% CI of mean P&L per event [0.0143, 0.2557] |
| G3 calibrated-null p<0.05 | PASS | p = 0.0010 |
| **G4 walk-forward** | **FAIL** | **2/4 folds positive**: [+2.59, +2.67, −0.35, −0.39] |
| G5 +1¢ slippage | PASS | net +$4.15 |
| G6 1.5× fees | PASS | net +$4.34 |
| G7 concentration | not triggered | largest winning event = 16.9% of gross positive P&L |

The two earlier folds are positive and the two most recent folds are negative
because the settled demo history is dominated by Nov–Dec 2026 markets, where
no cheap-tail entry won. The six winners sit in May–Oct 2026.

**H-65CD-2 (control): UNDERPOWERED.** 8 events, 2 wins, net +$1.65, p=0.0296,
folds 2/4, concentration flag triggered (one winning event = 50.5% of gross
positive P&L).

Topic split of H-65CD-1: gas 24 events / 4 wins / +$3.02; culture 12 / 2 / +$1.53;
elections 1 / 0 / −$0.03. No crypto or golf entries qualified.

## 4. Honest critique

- **This is a data-informed pre-registration, not a blind one.** A scripted
  exploratory pass ran before `HYPOTHESIS.md` was written. The spec was frozen
  to the exact cell it surfaced, with no further search and a control arm
  added. Nominal p-values are optimistic; this is disclosed on the site's
  limitations page and in `COORDINATION.md`.
- **The walk-forward failure is the story.** The result is exactly what a
  small-sample tail effect looks like when most of the history is recent:
  earlier wins, recent losses. It is **not promoted** and must not be read as
  a live edge.
- **Small n.** 37 events / 6 wins is not enough to distinguish a 4-break-even
  longshot from noise, and the control cannot tell whether the effect is
  specific to the YES tail.
- **Quote staleness.** Fills are at the last displayed hourly ask; depth and
  spread are not modeled from hourly bars (slippage/fee stress are reported).

## 5. Forward paper loop (24/7, public demo data, no credentials)

`scripts/session-65cd7724/forward.mjs`, run by
`.github/workflows/session-65cd7724.yml` (GitHub Actions `schedule` cron
`23,53 * * * *` + `workflow_dispatch`). Each run:

1. Sweeps public demo `GET /markets?min_close_ts&max_close_ts&mve_filter=exclude`
   in four contiguous 6-hour sub-windows so pagination order cannot hide the
   soonest-closing markets.
2. Qualifies markets under the frozen rule (binary, active, no result, two-sided
   quote, `ask ≤ 0.05`, `volume_24h_fp > 0`).
3. Opens **at most one new 1-contract paper position per run**, one per event
   ever, max 10 open, with a reasoning log and categories (topic, series,
   price bucket, hours-to-close bucket).
4. Settles only from a recorded `result` on the public API.
5. Retires the loop (kill rule) after 14 days with no entry, or ≥ 20 settled
   trades with realized paper P&L ≤ 0.
6. Mirrors a sanitized **actual** demo account summary from the public relay
   (`zencoryx1-kalshi-relay.vercel.app/api/account/summary`) for comparison —
   read-only, not this session's trading.

**First live snapshot** (offline fallback in the sandbox, `2026-12-18`): 34 demo
markets close within 1–24 h; **0 cheap-YES candidates** (1–3 markets in a
wider 72–168 h window). Sparse entries are expected and the kill rule makes
silence a pre-declared outcome.

## 6. Security

The demo API key id and Ed25519 private key pasted into the session brief are
treated as **exposed** (existing F-01/F-KEY-01). No key material is written to
any tracked file, workflow, log or URL; this session builds no signing headers
and places no orders. Owner rotation is still required (`F-65CD-01` on the
flagged page).

## 7. Files

- `scripts/session-65cd7724/{HYPOTHESIS.md,lab.mjs,forward.mjs,site.mjs}`
- `tests/session-65cd7724-{lab,forward,site}.test.mjs`
- `.github/workflows/session-65cd7724.yml`
- `data/session-65cd7724/{lab-results,paper-ledger,loop-state,scan,candles,actual-summary}.json`
- `docs/session-65cd7724/{index,strategy,lab,portfolio,charts,actual,verification,limitations,flagged}.html`, `style.css`, `charts.js`, `data/*.json`, this file
- `index.html` — one archive-grid link; `COORDINATION.md` — session section

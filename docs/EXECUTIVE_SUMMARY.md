# Executive Summary — Zencoryx Kalshi Demo Dashboard

**Date:** 2026-12-14  
**Repo/branch:** `itchywonton558-del/Zencoryx1` / `arena/9615b85d-zencoryx1` (base `7428d43`)  
**Environment:** Kalshi **Demo** API (mock funds, no real-money trading)  
**Official API base:** https://external-api.demo.kalshi.co/trade-api/v2 (verified; see Kalshi docs)

## What this is
A static GitHub Pages dashboard that tracks Kalshi demo markets for five topics only — **gas prices, elections, culture, crypto, golf** — with:
- Live public-API polling (browser-side) + verified snapshot fallback (`data/markets_snapshot.json`)
- Highest-dollar-amount focus (24h volume proxy; open interest shown)
- Swing alerts for moves >= $0.10 in either direction
- Two scrolling alert chats: **All tracked events** and **Model-liked high ROI** (transparent rule-based filter)
- Paper-trade simulation, strategy categorization, P&L tracking
- Resolution tracking (yes/no when API reports result)
- Price chart (selectable 5m/15m/1h/6h/24h window)
- Orderbook/liquidity snapshot (contracts at price levels)
- Every table row includes an official source link; unconfirmed values left blank and flagged

## Verified snapshot highlights (observed from official demo API)
> Values are point-in-time observations from the Kalshi demo API. Live dashboard refreshes in browser.

| Topic | Market (ticker) | Observed signal | Official source |
|---|---|---:|---|
| Gas prices | `KXAAAGASM-26DEC31-3.30` | Highest observed 24h volume in snapshot (121,028.76). Last $0.27 vs prev $0.40 (Δ -$0.13, >= $0.10 swing). | https://external-api.demo.kalshi.co/trade-api/v2/markets/KXAAAGASM-26DEC31-3.30 |
| Gas prices | `KXAAAGASM-26DEC31-3.10` | High total volume/open interest (767,676.11 vol, 5,309.38 OI observed). | https://external-api.demo.kalshi.co/trade-api/v2/markets/KXAAAGASM-26DEC31-3.10 |
| Crypto | `KXBTC15M-26DEC141830-30` | Active two-sided book (bid $0.69 / ask $0.70), 24h vol 7.00, OI 686.54 observed. | https://external-api.demo.kalshi.co/trade-api/v2/markets/KXBTC15M-26DEC141830-30 |
| Golf | `KXPGATOUR-MAST27-SSCH` | Large OI (47,658.59 observed), active market. | https://external-api.demo.kalshi.co/trade-api/v2/markets/KXPGATOUR-MAST27-SSCH |
| Elections | `KXNEWPOPE-70-LANT` / `KXNEXTNATOSECGEN-99-ULEY` | Open Elections-category markets observed in demo (US election series sampled were empty at capture). | https://external-api.demo.kalshi.co/trade-api/v2/events/KXNEWPOPE-70 |
| Culture | `KXCRITICSSCORE-27-*` | Open but illiquid (zero bid/ask/volume/OI observed) — flagged. | https://external-api.demo.kalshi.co/trade-api/v2/events/KXCRITICSSCORE-27 |

## How alerts work (transparent)
- Poll market prices (or load snapshot). Compare current YES mid/last to previous observed value.
- If `abs(delta) >= $0.10` => log alert (all-events feed).
- High-ROI feed = same alert **plus** liquidity/spread heuristic (24h vol >= 1000 or OI >= 500, spread <= $0.20). Rule-based, not predictive.

## Paper trading / strategies
- Simulated only (browser localStorage). No real orders.
- Strategies: Swing Momentum, Mean Reversion, Liquidity-Spread Filter (high ROI), Manual.
- Tracks cash, positions, realized/unrealized P&L, win rate, trade log.

## Limitations (see `docs/CONNECTOR_LIMITATIONS.md` and `pages/flagged.html`)
- Demo API private key provided in prompt was **not** stored/used. No authenticated orders placed.
- Sandbox could not directly call Kalshi (outbound allowlist); snapshot collected via official API fetch. Browser live mode may be subject to CORS; fallback included.
- "Culture" mapped to Kalshi Entertainment category (transparent).
- Some elections/culture series had no open/liquid demo markets at capture time.
- News/catalyst attribution is not auto-verified (no fabricated causes).

## Official sources
- Kalshi API environments: https://docs.kalshi.com/getting_started/api_environments
- Kalshi demo environment: https://docs.kalshi.com/getting_started/demo_env
- Kalshi market data quick start: https://docs.kalshi.com/getting_started/quick_start_market_data
- Kalshi API keys: https://docs.kalshi.com/getting_started/api_keys
- Kalshi API reference: https://docs.kalshi.com/api-reference
- AAA gas prices (gas settlement reference): https://gasprices.aaa.com/
- CF Benchmarks (crypto settlement reference): https://www.cfbenchmarks.com/
- PGA Tour: https://www.pgatour.com/
- NATO: https://www.nato.int/
- Critics Choice Association: https://www.criticschoice.com/

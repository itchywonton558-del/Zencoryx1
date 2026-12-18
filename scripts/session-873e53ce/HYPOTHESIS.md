# HYPOTHESIS.md — session 873e53ce

**Frozen test definitions — 2026-12-18, before executing this session's replay.**
This file is the pre-registration for the new perps simulator. It does not alter
any earlier session's frozen hypotheses or its published outcomes.

## Environment and unit of account

- Public, unauthenticated **Kalshi Demo** margin (perps) REST reads only.
- Demo uses mock funds and its prices/behavior need not represent production.
  See <https://docs.kalshi.com/getting_started/demo_env>.
- Margin prices are dollars **per contract**. `contract_size` and
  `underlying_multiplier` are retained as market metadata; they are not treated
  as a binary contract's $1 payout. See <https://docs.kalshi.com/margin> and
  <https://docs.kalshi.com/margin-rest/market/get-markets>.
- A row classified as `Equities` is stock-perp exposure, **not** a claim that the
  system owns or trades cash shares. `Metals` and `Energy` are commodity-perp
  exposure. A ticker/title containing `FUTURE` without an expiration field is
  flagged `future-name-expiration-unverified`; it is not silently called a dated
  future.

## Existing binary-event work (reuse, not rewrite)

The existing EED lab and paper runner remain read-only inputs. Their binary
YES/NO hypotheses, fees, resolutions and results are reported separately from
this perps work. No existing file in `scripts/session-eed557b7/**`,
`scripts/kalshi/**`, `scripts/strategy/**`, or `data/live/**` is edited.

## H-873-MOMENTUM — follow a large hourly mid-price move

**Claim:** On a liquid, currently active margin market, a absolute hourly move
of at least 2% in the official candle `price.mean` (or the explicitly derived
bid/ask-close midpoint when that field is absent) can be followed at the next
bar's executable open and held for four hourly bars. The test is whether the
result is positive **before costs** and survives the frozen robustness checks.

- Signal bars: `N-2` and `N-1`; entry bar: `N` open. The entry bar's later close
  is never used to choose its entry.
- Long after an up move; short after a down move.
- Entry: long at bar N `ask.open`; short at bar N `bid.open`.
- Exit: at bar N+4 close; long at `bid.close`, short at `ask.close`.
- One position per rule and market at a time; no pyramiding.
- Quantity: the official `minimum_quantity`, raised to 0.01 when fractional
  trading is enabled and to 1 when it is not. Missing/invalid quantity means no
  entry, not an invented size.
- Require contiguous one-hour bars, positive two-sided entry quotes, and an
  ask/bid spread no greater than 1% of the current quote midpoint.
- Gaps, missing executable prices, missing quantity, crossed/empty books, or a
  missing exit quote produce no trade and are counted as censored/skipped.

## H-873-FADE — fade the same large hourly move

Same universe, timing, sizing, spread, holding period and accounting as
H-873-MOMENTUM, except the entry direction is opposite the move. This is a
separate hypothesis, not a parameter tweak selected after seeing a result.

## Frozen accounting

For a long, `grossPnl = quantity × (exit − entry)`; for a short, the sign is
reversed. Margin prices are already dollars **per contract**, so `quantity` is
contracts and no additional `contract_size` or `underlying_multiplier`
multiplier is applied. The official pricing rule is that a contract's price
tracks `asset price × underlying_multiplier × contract_size`; those fields are
retained as metadata, not applied a second time. `grossReturnPct =
direction × (exit − entry) / entry × 100`. `entryNotional = quantity ×
entryPrice` is a per-contract price-times-quantity measure, not an assertion
about margin used or liquidation risk. Official pricing reference:
<https://docs.kalshi.com/margin>.

**Fees, funding payments, additional slippage, liquidation and net P&L are
null.** The binary-event taker fee formula is not reused for margin markets.
Consequently a positive gross result is not a net or executable profitability
claim. Open positions are censored and excluded from closed-trade statistics.

## Frozen robustness battery

For each hypothesis, using closed trades only:

1. Deterministic bootstrap of mean gross return percent, 1,000 resamples, seed
   873001 (momentum) or 873002 (fade).
2. Two-sided sign-flip permutation test with the same seed and 1,000 draws.
3. Chronological halves: report train/test means and require a positive test
   half for a non-inconclusive result.
4. Adverse one-tick and two-tick entry/exit slippage using the market's official
   `tick_size`; missing tick size is not replaced with a guessed value.
5. Minimum closed-trade count: 30. Fewer than 30 is `INSUFFICIENT_SAMPLE`.
6. Verdict mapping: negative gross mean → `REJECTED_GROSS`; sample too small →
   `INSUFFICIENT_SAMPLE`; failed permutation/CI/walk-forward/slippage gate →
   `INCONCLUSIVE`; all statistical gates passing but costs missing →
   `GROSS_ONLY_NOT_EXECUTABLE`. There is no automatic `ROBUST` label while
   execution costs are unobserved.

## Robustness critique required in the published report

- Demo data, short samples, correlated hourly bars and multiple hypothesis
  families limit generalization; raw p-values are not discovery proof.
- Hourly candles can hide intrabar path, bad ticks, stale quotes and schedule
  gaps. Outliers are retained and flagged rather than silently cleaned.
- Perps have funding, fees, margin, liquidation and potential losses beyond the
  initial margin. Gross simulation does not model those risks.
- Market schedules differ. A null schedule is not proof of continuous 24/7
  operation; the site reports observed schedule fields and flags 24/7 claims.
- Stock perps are not cash stocks; unresolved `FUTURE` names are not dated
  futures without official expiration evidence.
- No authenticated account performance is asserted without a successful signed
  read. Paper positions and simulated entries are never represented as fills.

## Source register

- Demo environment: <https://docs.kalshi.com/getting_started/demo_env>
- Perps overview and contract pricing: <https://docs.kalshi.com/margin>
- Margin markets: <https://docs.kalshi.com/margin-rest/market/get-markets>
- Margin order books: <https://docs.kalshi.com/margin-rest/market/get-market-orderbook>
- Margin candles: <https://docs.kalshi.com/margin-rest/market/get-market-candlesticks>
- Binary markets (kept separate): <https://docs.kalshi.com/api-reference/market/get-markets>
- GitHub Pages publishing: <https://docs.github.com/en/pages/getting-started-with-github-pages/configuring-a-publishing-source-for-your-github-pages-site>

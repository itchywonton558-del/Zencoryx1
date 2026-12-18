# Session 873e53ce — isolated perps evidence

This directory contains the new, session-scoped Kalshi **Demo** perps collector,
causal paper simulator, sanitized read-only account adapter, and static-site
builder. It does not modify the existing binary-event engines or collector-owned
`data/live/**` files.

## Safety boundary

- Public market and candle requests are unauthenticated `GET`s to the official
  Demo host only. The workflow has no secrets and no order route.
- The account adapter can sign only explicitly allowlisted Demo `GET` paths when
  an owner separately supplies rotated Demo credentials. This session did not
  use them. Failed or unconfigured surfaces stay blank; identifiers and raw
  account responses are not published.
- The previously supplied Demo private key is treated as exposed and unused.
  Do not put it in files, commands, URLs, logs, or external resources. Rotation
  and revocation are manual owner actions.
- Paper entries/exits are simulated, not account orders or fills. No order was
  submitted in this session.

## Commands

```sh
# Offline tests and deterministic replay (no network)
node --test tests/session-873e53ce-*.test.mjs
node scripts/session-873e53ce/paper-run.mjs --offline \
  --tickers KXBTCPERP1,KXGOLDPERP1 --now 1797577200

# Build the isolated static review site from saved JSON
node scripts/session-873e53ce/build-site.mjs
node scripts/check-links.js

# Public Demo collection; uses only unauthenticated GET requests
node scripts/session-873e53ce/collect.mjs --curated

# Account dry-run with credentials explicitly absent
env -u KALSHI_DEMO_ROTATED -u KALSHI_DEMO_KEY_ID \
  -u KALSHI_DEMO_PRIVATE_KEY node scripts/session-873e53ce/account-sync.mjs
```

`SESSION_873_OUT` or `--output` redirects collector/paper/account output for
isolated tests. The site builder reads `data/session-873e53ce/**` and writes only
`docs/session-873e53ce/**`.

## Evidence and verdicts

The committed snapshot is a curated set of 12 official Demo market rows and two
24-bar hourly candle histories. It is not a complete market inventory or a
production quote feed. The frozen 2% hourly momentum/fade rules produced zero
qualifying signals in those samples, so both perps verdicts are
`INSUFFICIENT_SAMPLE`. Existing EED records are summarized read-only as H-EED-1
`LOW_N` and H-EED-2 `REJECTED`; they are not mixed into the perps ledger.

Margin prices are dollars per contract. The simulator uses linear per-contract
P&L (`contracts × price difference`), not the binary-event $0–$1 payout or fee
formula. Fees, funding, liquidation, slippage, and net P&L remain unobserved.
Stock perps are not cash shares, and energy rows named `FUTURE` remain flagged
until official expiration metadata is available.

See `HYPOTHESIS.md` for the frozen rules and robustness battery, and
`docs/session-873e53ce/flagged.html` for the published review flags.

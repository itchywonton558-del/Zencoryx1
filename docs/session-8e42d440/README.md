# Zencoryx session 8e42d440

Static GitHub Pages acceptance desk for the isolated Kalshi Demo research pass.

- Open `index.html` for the executive summary and `dashboard.html` for category tables/charts.
- `verification.html` contains input hashes, 1,175 offline field/accounting checks, and six public Demo resolution spot checks.
- `account.html` intentionally leaves unverified balance, positions, fills, orders, and P&L blank.
- `coverage.html` records the missing stocks/perps/futures/commodities and 24/7 integration boundaries.
- `flagged.html` is the manual-review log.

## Reproduce offline

```sh
EED_LAB_NOW=<pinned-ms> EED_LAB_OUT="$PWD/data/session-8e42d440/frozen" node scripts/session-eed557b7/lab.mjs
node scripts/session-8e42d440/verify.mjs
node scripts/session-8e42d440/build-site.mjs
node --test tests/session-8e42d440-*.test.mjs
```

The replay uses frozen copies of committed records and fixed seeds. It does not make authenticated requests or submit orders. The six public Demo resolution responses were fetched read-only during the session; they are not a full historical market-data refresh.

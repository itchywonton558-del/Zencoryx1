# Frozen replay verification

Generated: 2026-12-18T07:34:09.807Z

Scope: Offline line-by-line audit of the frozen input copies (byte-identical to the inputs the replay consumed) and six public Demo resolution spot checks. No authenticated account call or order.

Input checks: 4/4 passed.
Trade-row checks: 1175/1175 passed across 65 rows; failures: 0.
Public Demo resolution spot checks: 6/6 matched the replay resolution and settlement.

## Input hashes

| Input | SHA-256 | Bytes | Status |
|---|---|---:|---|
| `data/live/alerts.json` | `572ed26f8f618b446076f7503cd25c8a5a4b5d2c6ed977b382cdfdb7d4f73703` | 653433 | pass |
| `data/live/resolutions.json` | `bd88dd67c28ba3d04be8b3c48d25a3d5f34defa80fec72fe918902ae8e7ee2d6` | 72149 | pass |
| `docs/strategy-lab/data/history-dataset.json` | `2f13c803ad6df742ea0f691605b223c3e4c1755af22eed0a2848701c44b325b0` | 1073336 | pass |
| `scripts/session-eed557b7/HYPOTHESIS.md` | `f246f16b5c85be0b80061ba6dcd46ba0d1a993bdba903357ffc22937917926d3` | 8805 | pass |

## Official spot checks

| Market | Official status | Result | Settlement value | Replay resolution match | Entry/fill scope |
|---|---|---|---|---|---|
| [KXBTCD-26DEC1503-T44299.99](https://external-api.demo.kalshi.co/trade-api/v2/markets/KXBTCD-26DEC1503-T44299.99) | finalized | no | $0.0000 | yes | entry quote and account fill not verified |
| [KXBTCD-26DEC1503-T44099.99](https://external-api.demo.kalshi.co/trade-api/v2/markets/KXBTCD-26DEC1503-T44099.99) | finalized | no | $0.0000 | yes | entry quote and account fill not verified |
| [KXBRENTD-26DEC1517-T82.50](https://external-api.demo.kalshi.co/trade-api/v2/markets/KXBRENTD-26DEC1517-T82.50) | finalized | no | $0.0000 | yes | entry quote and account fill not verified |
| [KXWTIMAX-26DEC31-T100](https://external-api.demo.kalshi.co/trade-api/v2/markets/KXWTIMAX-26DEC31-T100) | finalized | yes | $1.0000 | yes | entry quote and account fill not verified |
| [KXOSCARPIC-26-SIN](https://external-api.demo.kalshi.co/trade-api/v2/markets/KXOSCARPIC-26-SIN) | finalized | no | $0.0000 | yes | entry quote and account fill not verified |
| [KXBTC15M-26DEC171900-00](https://external-api.demo.kalshi.co/trade-api/v2/markets/KXBTC15M-26DEC171900-00) | finalized | yes | $1.0000 | yes | entry quote and account fill not verified |

## Limitations

- This is a replay of committed records, not a fresh full-market download. Six resolution spot checks do not verify every historical entry quote.
- Assumed entries and payouts are paper calculations, not Demo account fills. Actual balance, positions, orders, fills, fees, and P&L remain blank until a safe signed read succeeds.
- The H-EED-1 agreement filter is structurally vacuous; H-EED-1 topic breadth fails and its LOW_N label is not a profitability finding.
- H-EED-2 is rejected by the frozen robustness gates; no strategy is promoted or deployed.
- Event-contract coverage does not establish stocks/perps/futures/commodities coverage. Perps use a separate margin API; WebSocket market channels require authentication.

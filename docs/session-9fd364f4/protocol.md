# H7 protocol: volume-conditioned swings

A price jump accompanied by unusually high volume may represent new information; a similar jump at ordinary volume may reflect temporary order imbalance. Volume is not evidence of a catalyst: liquidation, correlated orders or stale quotes could produce either pattern.

Fixed rule before first run: adjacent traded candles, at least 8¢ move, two-sided spread at most 5¢, six preceding candles with positive volume, at least three minutes until close. Follow the move when volume is at least twice the previous six traded bars’ median; otherwise fade it. One contract, at most one fill per event, hold to settlement. Compare against always-follow and always-fade with identical eligibility. Enter on a later candle and stress with two candles of delay and 2¢ slippage. No parameter tuning. Report chronological slices split at October 1, 2026 UTC, dropping events that span the cutoff. The historical later slice is not a prospective holdout.

Do not promote on positive aggregate P&L alone. Require at least 30 later-slice events, positive net P&L under stress, and superiority to both controls before advancing to a separately registered prospective paper experiment. Candle execution is hypothetical, not proof of depth or fills.

Sources: [Kalshi candles](https://docs.kalshi.com/api-reference/market/get-market-candlesticks), [demo environments](https://docs.kalshi.com/getting_started/api_environments), [fees](https://kalshi.com/fee-schedule). The committed input is a previously collected demo snapshot, not a fresh independent API verification.

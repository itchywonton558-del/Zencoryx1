export function stress(rows, cents) {
  if (!Array.isArray(rows)) throw new TypeError('Unverified ledger: expected an array')
  if (!Number.isFinite(cents) || cents < 0) throw new TypeError('Unverified ledger: invalid transaction-cost assumption')

  const events = new Map()
  const ids = new Set()
  let gross = 0
  let net = 0

  for (const trade of rows) {
    if (!trade || typeof trade.event_ticker !== 'string' || !trade.event_ticker.trim() ||
        typeof trade.id !== 'string' || !trade.id.trim() || ids.has(trade.id) ||
        trade.mode !== 'sim' || !Number.isInteger(trade.contracts) || trade.contracts <= 0 ||
        !Number.isFinite(trade.pnl) || !Number.isFinite(trade.cost) || trade.cost < 0 ||
        !['yes', 'no'].includes(trade.resolution) || !['yes', 'no'].includes(trade.side) ||
        Math.abs((trade.side === trade.resolution ? trade.contracts : 0) - trade.cost - trade.pnl) > 0.00001) {
      throw new Error('Unverified ledger')
    }

    ids.add(trade.id)
    const afterCost = trade.pnl - cents * trade.contracts / 100
    gross += trade.pnl
    net += afterCost
    events.set(trade.event_ticker, (events.get(trade.event_ticker) || 0) + afterCost)
  }

  if (!Number.isFinite(gross) || !Number.isFinite(net) || [...events.values()].some((value) => !Number.isFinite(value))) {
    throw new Error('Unverified ledger')
  }

  const bestEvent = events.size > 0 ? [...events.values()].reduce((best, value) => Math.max(best, value), -Infinity) : null
  return {
    gross,
    net,
    count: events.size,
    // Drop the most profitable event cluster, not the most profitable individual contract.
    worst: events.size > 1 ? net - bestEvent : null,
  }
}

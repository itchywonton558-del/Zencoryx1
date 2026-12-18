import { readFileSync } from 'node:fs';
import { runStrategyBacktest } from '../strategy-lab/backtest.mjs';
import { barQuote } from '../strategy-lab/strategies.mjs';

export function signal({ bar, bars, barIndex, hoursToClose }, rule = 'conditioned') {
  if (!(hoursToClose >= 3 / 60) || !Number.isFinite(bar.c) || !(bar.v > 0)) return null;
  const previous = bars[barIndex - 1];
  if (!previous || !(previous.v > 0) || !Number.isFinite(previous.c)) return null;
  const delta = bar.c - previous.c;
  const quote = barQuote(bar);
  if (Math.abs(delta) + 1e-9 < 0.08 || !quote.twoSided || quote.spread > 0.05 + 1e-9) return null;
  const history = bars.slice(0, barIndex).filter(b => b.t < bar.t && b.v > 0).slice(-6).map(b => b.v).sort((a,b) => a-b);
  if (history.length !== 6) return null;
  const ratio = bar.v / ((history[2] + history[3]) / 2);
  const follow = rule === 'follow' || (rule === 'conditioned' && ratio >= 2);
  return { side: (delta > 0) === follow ? 'yes' : 'no', role: 'taker',
    reason: `${follow ? 'momentum' : 'reversion'} | move=${delta.toFixed(4)} | volume/median=${ratio.toFixed(2)}` };
}

export function replay(input) {
  if (input.environment !== 'demo' || input.apiBase !== 'https://external-api.demo.kalshi.co/trade-api/v2') throw new Error('Expected demo snapshot');
  const cutoff = Date.parse('2026-10-01T00:00:00Z') / 1000;
  const groups = Map.groupBy(input.markets, m => m.event_ticker);
  const slices = { earlier: [], later: [] };
  for (const [event, markets] of groups) {
    if (!event || markets.some(m => !Number.isFinite(m.settlement_ts) || !m.bars?.length)) continue;
    if (markets.every(m => m.settlement_ts < cutoff)) slices.earlier.push(...markets);
    else if (markets.every(m => m.bars.every(b => b.t >= cutoff))) slices.later.push(...markets);
  }
  const runs = [];
  for (const [slice, markets] of Object.entries(slices)) {
    for (const stress of [false, true]) for (const rule of ['conditioned', 'follow', 'fade']) {
      runs.push({ slice, stress, rule, ...runStrategyBacktest({ id: `H7-${rule}`, execution: 'taker',
        params: { maxSpread: 0.05 }, evaluate: ctx => signal(ctx, rule) }, markets,
      { strictTopicsOnly: true, topics: ['gas','crypto','culture','elections','golf'], contracts: 1,
        delayBars: stress ? 2 : 1, slippage: stress ? 0.02 : 0 }) });
    }
  }
  const [h7, follow, fade] = runs.filter(r => r.slice === 'later' && r.stress);
  return { mode: 'historical-paper-replay', collectedAt: input.collectedAt, runs,
    passesScreen: h7.eventCount >= 30 && h7.netPnl > Math.max(0, follow.netPnl, fade.netPnl) };
}

if (process.argv[1] && import.meta.url === new URL(process.argv[1], 'file:').href) {
  console.log(JSON.stringify(replay(JSON.parse(readFileSync('docs/strategy-lab/data/history-dataset.json'))), null, 2));
}

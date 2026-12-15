import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import {
  ceilCent,
  ceilCenticent,
  standardFee,
  classifyFill,
  reconcile,
  loadInputs,
} from '../scripts/session-08196a3a/reconcile.mjs';
import { NON_STANDARD_SERIES_FEES } from '../research/hypothesis-lab/fees.mjs';
import { SERIES_FEE_OVERRIDES } from '../scripts/kalshi/lib.mjs';

test('centicent / cent rounding helpers round up with a float-overshoot epsilon', () => {
  assert.equal(ceilCenticent(0.06734), 0.0674);
  assert.equal(ceilCenticent(0.0674), 0.0674);
  assert.equal(ceilCenticent(0.000126), 0.0002);
  assert.equal(ceilCenticent(0), 0);
  assert.equal(ceilCenticent(-1), 0);
  assert.equal(ceilCent(0.06734), 0.07);
  assert.equal(ceilCent(1.3125), 1.32); // PDF printed table: 100 @ $0.25 -> $1.32
});

test('standardFee reproduces the observed demo taker fee and the hypothetical maker fees', () => {
  // Observed taker fill: 5 contracts @ $0.26 on KXBTCY-27JAN0100-B42500.
  // 0.07 * 5 * 0.26 * 0.74 = 0.06734 -> ceil centicent = 0.0674 (exactly what the demo charged).
  assert.equal(standardFee({ price: 0.26, contracts: 5, role: 'taker' }), 0.0674);
  assert.equal(standardFee({ price: 0.26, contracts: 5, role: 'taker', rounding: 'cent' }), 0.07);
  // Maker fills at the demo were charged $0; at M=1 the maker formula would have charged:
  // 0.0175 * 4.99 * 0.16 * 0.84 = 0.01173648 -> 0.0118; 0.0175 * 4.98 * 0.1 * 0.9 = 0.0078435 -> 0.0079.
  assert.equal(standardFee({ price: 0.16, contracts: 4.99, role: 'maker' }), 0.0118);
  assert.equal(standardFee({ price: 0.1, contracts: 4.98, role: 'maker' }), 0.0079);
  // Edge cases: price pinned to 0 or 1, or zero contracts, cost nothing.
  assert.equal(standardFee({ price: 1, contracts: 10 }), 0);
  assert.equal(standardFee({ price: 0.5, contracts: 0 }), 0);
});

test('classifyFill labels the taker fill as default M=1 centicent and the four maker fills as zero-fee', async () => {
  const snapshot = JSON.parse(await readFile(new URL('../data/session-08196a3a/snapshot.json', import.meta.url), 'utf8'));
  const rows = snapshot.payload.fills.fills.map(classifyFill);
  assert.equal(rows.length, 5);

  const taker = rows.filter((r) => r.isTaker);
  assert.equal(taker.length, 1);
  assert.equal(taker[0].ticker, 'KXBTCY-27JAN0100-B42500');
  assert.equal(taker[0].observedFee, 0.0674);
  assert.equal(taker[0].standardTakerM1Raw, 0.06734);
  assert.equal(taker[0].classification, 'default_taker_M1_centicent');
  // Both repo fee functions use the listed M=0 schedule and therefore predict $0.
  assert.equal(taker[0].repoLibScheduledFee, 0);
  assert.equal(taker[0].repoLabScheduledFee, 0);

  const makers = rows.filter((r) => !r.isTaker);
  assert.equal(makers.length, 4);
  for (const m of makers) {
    assert.equal(m.observedFee, 0);
    assert.equal(m.classification, 'zero_fee_maker');
    assert.equal(m.repoLibScheduledFee, 0);
  }
  // Partial-fill bookkeeping: 0.02 + 4.98 = 5.00 on B32500 and 0.01 + 4.99 = 5.00 on B37500.
  const byTicker = {};
  for (const m of makers) byTicker[m.ticker] = (byTicker[m.ticker] || 0) + m.contracts;
  assert.equal(Number(byTicker['KXBTCY-27JAN0100-B32500'].toFixed(4)), 5);
  assert.equal(Number(byTicker['KXBTCY-27JAN0100-B37500'].toFixed(4)), 5);
});

test('reconcile() reproduces the cash ledger, mark cross-check, paper contrast, alert concentration and zero backtest delta', () => {
  const inputs = loadInputs();
  const out = reconcile(inputs);

  // Ledger shape.
  assert.equal(out.fills.length, 5);
  assert.equal(out.positions.length, 3);
  assert.equal(out.reconciliation.demoOrderCount, 4);
  assert.equal(out.feeTotals.observedFeesCharged, 0.0674);
  assert.equal(out.feeTotals.repoLibScheduledTotal, 0);
  assert.equal(out.feeTotals.repoLabScheduledTotal, 0);

  // Cash replay: opening 2570 -> 2567.3326, exactly the captured balance.
  assert.equal(out.balance.balanceDollars, '2567.3326');
  assert.equal(out.balance.derivedOpeningBalance, 2570);
  assert.equal(out.balance.openingShard0, 2560);
  assert.equal(out.balance.shard2BalanceUntouched, 10);
  assert.equal(out.balance.cashLedgerEndsAtBalance, true);
  assert.equal(out.balance.cashLedger.length, 6);
  assert.equal(out.balance.cashLedger.at(-1).balanceAfter, 2567.3326);

  // Maker-fill delta arithmetic: 2568.6326 - 2567.3326 = 1.30 = 0.50 + 0.80.
  assert.equal(out.balance.balanceBeforeMakerFills, 2568.6326);
  assert.equal(out.balance.deltaSinceBefore, 1.3);
  assert.equal(out.balance.makerOutflow, 1.3);
  assert.equal(out.balance.cashExplainedByMakerFillsNoFees, true);
  assert.equal(out.balance.makerOrderFees, 0);
  assert.equal(out.balance.positionQtyMatchesFills, true);

  // Mark cross-check vs public demo last prices at 07:38Z: 5*(0.22+0.16+0.12) = 2.50.
  assert.equal(out.markCrossCheck.reportedPortfolioValue, 2.5);
  assert.equal(out.markCrossCheck.sumLastTimesQty, 2.5);
  assert.equal(out.markCrossCheck.matches, true);

  // Demo vs paper: no shared ticker, shared event only; paper's single KXBTCY position is the 95k strike.
  assert.deepEqual(out.reconciliation.tickerMatches, []);
  assert.deepEqual(
    out.reconciliation.eventOverlap.map((e) => e.event),
    ['KXBTCY-27JAN0100'],
  );
  assert.equal(out.reconciliation.eventOverlap[0].demoTickers.length, 3);
  assert.deepEqual(
    out.reconciliation.eventOverlap[0].paperOpenTickers,
    ['KXBTCY-27JAN0100-B97500'],
  );
  assert.equal(out.reconciliation.paperOnKXBTCY.length, 1);
  assert.equal(out.reconciliation.paperOnKXBTCY[0].strategy, 'model-high-roi');
  assert.equal(out.reconciliation.paperOnKXBTCY[0].entryPrice, 0.02);
  assert.equal(out.reconciliation.paperOnKXBTCY[0].contracts, 10);

  // Alert concentration: 19/79 alerts on KXBTCY, all on B97500; 18 candle closes + 1 last_price.
  assert.equal(out.alerts.total, 79);
  assert.equal(out.alerts.kbticyTotal, 19);
  assert.equal(out.alerts.kbticyHighRoi, 19);
  assert.deepEqual(out.alerts.kbticyTickers, ['KXBTCY-27JAN0100-B97500']);
  assert.deepEqual(out.alerts.kbticyBasisBreakdown, { 'hourly candlestick close': 18, last_price: 1 });
  assert.equal(out.alerts.shareOfHighRoi, 0.4524);
  assert.equal(out.alerts.kbticyLastAlert.iso, '2026-12-15T07:27:06.000Z');

  // Backtest fee sensitivity: zero delta across all 7 strategies x 5 fill models, verdicts unchanged.
  assert.equal(out.backtestScenario.rows.length, 35);
  assert.equal(out.backtestScenario.maxAbsDeltaNetPnl, 0);
  assert.equal(out.backtestScenario.verdictsUnchanged, true);
  assert.ok(out.backtestScenario.baselineVerdicts.every((v) => v.verdict === 'FAIL'));
  assert.ok(out.backtestScenario.scenarioVerdicts.every((v) => v.verdict === 'FAIL'));
  // KXBTCY trades exist only in the fee-free naive model; every fee-charging model has 0.
  assert.equal(out.backtestScenario.kbtcyTradeCountFeeChargingModels, 0);
  assert.equal(out.backtestScenario.kbtcyTradeCountNaiveModel, 56);
  // B97500 is the only KXBTCY ticker with >=$0.10 swings, and none has a two-sided next bar.
  const swings = out.backtestScenario.kbtcyTickSwings;
  assert.equal(swings['KXBTCY-27JAN0100-B97500'].swingsGe10c, 14);
  assert.equal(swings['KXBTCY-27JAN0100-B97500'].nextBarTwoSidedAfterSwing, 0);
  for (const [ticker, s] of Object.entries(swings)) {
    if (ticker !== 'KXBTCY-27JAN0100-B97500') assert.equal(s.swingsGe10c, 0);
    assert.equal(s.nextBarTwoSidedAfterSwing, 0);
  }

  // Hypothetical taker fee on the paper position at the demo-observed M=1 rule.
  assert.equal(out.paperPositionFeeGap.hypotheticalTakerM1Centicent, 0.0138);
  assert.equal(out.paperPositionFeeGap.hypotheticalTakerM1Cent, 0.02);

  // The scenario swap must not leak: both fee tables still say KXBTCY is fee-free.
  assert.deepEqual(NON_STANDARD_SERIES_FEES.KXBTCY, { makerM: 0, takerM: 0, note: 'BTC price range EOY — no fees (PDF p.4)' });
  assert.equal(SERIES_FEE_OVERRIDES.KXBTCY.takerMult, 0);
  assert.equal(SERIES_FEE_OVERRIDES.KXBTCY.makerMult, 0);
});

test('snapshot is sanitized: no user_id / subaccount_number keys, no key material', async () => {
  const raw = await readFile(new URL('../data/session-08196a3a/snapshot.json', import.meta.url), 'utf8');
  const doc = JSON.parse(raw);
  const walk = (node, pathParts = []) => {
    if (Array.isArray(node)) return node.forEach((v, i) => walk(v, [...pathParts, i]));
    if (node && typeof node === 'object') {
      for (const [k, v] of Object.entries(node)) {
        assert.notEqual(k, 'user_id', `unexpected user_id at ${[...pathParts, k].join('.')}`);
        assert.notEqual(k, 'subaccount_number', `unexpected subaccount_number at ${[...pathParts, k].join('.')}`);
        walk(v, [...pathParts, k]);
      }
    }
  };
  walk(doc);
  assert.doesNotMatch(raw, /PRIVATE KEY/);
  assert.doesNotMatch(raw, /KALSHI[_-]?(?:API[_-])?KEY/i);
  assert.doesNotMatch(raw, /KALSHI-ACCESS-(?:KEY|SIGNATURE)/i);
  assert.equal(doc.schema, 'zencoryx-session-08196a3a-snapshot-v1');
  assert.equal(doc.payload.fills.fills.length, 5);
  assert.equal(doc.payload.orders.orders.length, 4);
  assert.equal(doc.payload.positions.market_positions.length, 3);
  assert.equal(doc.payload.balance.balance_dollars, '2567.3326');
});

test('frozen collector inputs match manifest sha256 and the 07:34:27Z snapshot counts', async () => {
  const manifest = JSON.parse(
    await readFile(new URL('../data/session-08196a3a/inputs/manifest.json', import.meta.url), 'utf8'),
  );
  assert.equal(manifest.schema, 'zencoryx-session-08196a3a-inputs-v1');
  for (const [name, meta] of Object.entries(manifest.files)) {
    const raw = await readFile(new URL(`../data/session-08196a3a/inputs/${name}`, import.meta.url));
    assert.equal(raw.length, meta.bytes, `${name} byte length drifted`);
    assert.equal(createHash('sha256').update(raw).digest('hex'), meta.sha256, `${name} sha256 drifted`);
  }
  const meta = JSON.parse(await readFile(new URL('../data/session-08196a3a/inputs/meta.json', import.meta.url), 'utf8'));
  assert.equal(meta.generatedIso, '2026-12-15T07:34:27.000Z');
  assert.equal(meta.counts.alerts, 79);
  assert.equal(meta.counts.highRoiAlerts, 42);
  assert.equal(meta.counts.openPositions, 45);
  const ticks = JSON.parse(await readFile(new URL('../data/session-08196a3a/inputs/ticks.json', import.meta.url), 'utf8'));
  assert.equal(Object.keys(ticks.ticks).length, 112);
});

test('reconcile script stays offline: no fetch/http import in its source', async () => {
  const src = await readFile(new URL('../scripts/session-08196a3a/reconcile.mjs', import.meta.url), 'utf8');
  assert.doesNotMatch(src, /\bawait\s+fetch\s*\(/);
  assert.doesNotMatch(src, /from\s+['"](?:node:)?https?['"]/);
  assert.doesNotMatch(src, /from\s+['"](?:node:)?http['"]/);
});

test('committed reconciliation.json matches a fresh run (ignoring generatedAt)', async () => {
  const committed = JSON.parse(
    await readFile(new URL('../data/session-08196a3a/reconciliation.json', import.meta.url), 'utf8'),
  );
  const fresh = reconcile(loadInputs());
  delete committed.generatedAt;
  delete fresh.generatedAt;
  assert.deepEqual(committed, fresh);
});

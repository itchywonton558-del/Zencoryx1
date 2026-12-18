import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import crypto from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { generateCandidates } from '../scripts/session-1c3faa12/causal-replay.mjs';
import { getStrategy, ROUND4 } from '../scripts/strategy-lab/strategies.mjs';
import { takerFee } from '../scripts/strategy-lab/fees.mjs';

const read = (path) => JSON.parse(fs.readFileSync(path, 'utf8'));
const results = read('data/session-1c3faa12/results.json');
const ledger = read('data/session-1c3faa12/reason-ledger.json');
const trades = read('data/session-1c3faa12/trades.json');
const history = read('docs/strategy-lab/data/history-dataset.json');
const protocol = read('scripts/session-1c3faa12/protocol.json');
const markets = new Map(history.markets.map((market) => [market.ticker, market]));
const scenarios = new Map(protocol.scenarios.map((scenario) => [scenario.id, scenario]));
const round6 = (value) => Math.round((value + Number.EPSILON) * 1e6) / 1e6;
const sum = (rows, key) => rows.reduce((total, row) => total + Number(row[key] || 0), 0);
const sha256 = (path) => crypto.createHash('sha256').update(fs.readFileSync(path)).digest('hex');

test('run-001 artifacts are byte-stable and match the preserved original hashes', () => {
  const run = spawnSync(process.execPath, ['scripts/session-1c3faa12/causal-replay.mjs', '--check'], { encoding: 'utf8' });
  assert.equal(run.status, 0, run.stderr || run.stdout);
  assert.equal(sha256('data/session-1c3faa12/results.json'), '491910d908cf74f4ac3801920cd5c1279d2e8c5750cabc030e72c5b9dabe7517');
  assert.equal(sha256('data/session-1c3faa12/reason-ledger.json'), '1ce9b0c3ed4789d2c12a912e6642d8cddd3e27fc2c2effa2c94ce0a3907281a8');
  assert.equal(sha256('data/session-1c3faa12/trades.json'), '34c329a0c4f35b3a24a550da3084a23e0bd6e54e1b575a3a53b58a96ac95451b');
});

test('ledger has exactly one first-signal candidate per market and scenario with reconciled counts', () => {
  const candidates = generateCandidates(history.markets, getStrategy(protocol.strategyId));
  const candidateByTicker = new Map(candidates.map((candidate) => [candidate.market.ticker, candidate]));
  assert.equal(candidates.length, 99);
  assert.equal(ledger.rowCount, ledger.rows.length);
  assert.equal(trades.rowCount, trades.rows.length);
  for (const cohort of results.cohorts) {
    for (const summary of cohort.scenarios) {
      const rows = ledger.rows.filter((row) => row.interval === cohort.interval && row.scenario === summary.id);
      assert.equal(rows.length, cohort.firstSignals, `${cohort.interval}/${summary.id} ledger coverage`);
      assert.equal(new Set(rows.map((row) => row.ticker)).size, rows.length, 'one first signal per market');
      assert.equal(rows.filter((row) => row.status === 'simulated_filled').length, summary.fills);
      assert.equal(rows.filter((row) => row.status === 'unfilled').length, summary.unfilled);
      assert.equal(rows.filter((row) => row.status === 'cap_skipped').length, summary.capSkipped);
      const filledEvents = rows.filter((row) => row.status === 'simulated_filled').map((row) => row.event_ticker);
      assert.equal(new Set(filledEvents).size, filledEvents.length, 'at most one fill per event');
      for (const row of rows) {
        const candidate = candidateByTicker.get(row.ticker);
        assert.ok(candidate, `unexpected candidate ${row.ticker}`);
        assert.equal(row.signalInputSha256, candidate.signalInputSha256);
        assert.equal(row.signalTs, candidate.signalTs);
        assert.equal(row.side, candidate.signal.side);
      }
      const scenarioTrades = trades.rows.filter((row) => row.interval === cohort.interval && row.scenario === summary.id);
      assert.equal(scenarioTrades.length, summary.fills);
      assert.equal(round6(sum(scenarioTrades, 'netPnl')), summary.netPnl);
      assert.equal(round6(sum(scenarioTrades, 'totalFee')), summary.totalFees);
      assert.equal(new Set(scenarioTrades.map((row) => row.event_ticker)).size, summary.eventCount);
    }
  }
});

test('every simulated fill independently reconciles to causal candles, V2 complement, fees and settlement', () => {
  for (const trade of trades.rows) {
    const market = markets.get(trade.ticker);
    assert.ok(market, trade.ticker);
    const scenario = scenarios.get(trade.scenario);
    assert.ok(scenario, trade.scenario);
    const signalIndex = market.bars.findIndex((bar) => bar.t === trade.signalTs);
    const executionIndex = market.bars.findIndex((bar) => bar.t === trade.entryBarEndTs);
    assert.ok(signalIndex >= 0 && executionIndex >= 0, trade.id);
    assert.equal(executionIndex - signalIndex, scenario.offset, trade.id);
    const intervalSeconds = market.period_interval * 60;
    const expectedEntryTs = market.bars[executionIndex].t - intervalSeconds;
    assert.equal(trade.entryTs, expectedEntryTs, trade.id);
    assert.ok(trade.entryTs > trade.signalTs, trade.id);
    assert.ok(trade.entryTs - trade.signalTs >= (scenario.offset - 1) * intervalSeconds, trade.id);
    for (let j = 1; j < scenario.offset; j++) {
      const skipped = market.bars[signalIndex + j];
      assert.ok(skipped.t > trade.signalTs && skipped.t <= trade.entryTs, `${trade.id} skipped candle ${j}`);
    }
    assert.ok(trade.entryTs < market.close_ts, trade.id);
    assert.ok(trade.exitTs > trade.entryTs, trade.id);
    assert.equal(trade.exitTs, market.settlement_ts, trade.id);

    const bar = market.bars[executionIndex];
    assert.ok(Object.hasOwn(bar, 'bid_o') && Object.hasOwn(bar, 'ask_o'), `${trade.id} explicit opens`);
    const yesBid = Number(bar.bid_o);
    const yesAsk = Number(bar.ask_o);
    assert.ok(yesBid > 0 && yesAsk > 0 && yesBid < 1 && yesAsk < 1 && yesAsk >= yesBid, trade.id);
    assert.ok(ROUND4(yesAsk - yesBid) <= 0.06 + 1e-9, trade.id);
    const rawAsk = trade.side === 'yes' ? ROUND4(yesAsk) : ROUND4(1 - yesBid);
    assert.equal(trade.rawOpenAsk, rawAsk, trade.id);
    const expectedPrice = ROUND4(rawAsk + scenario.slippage);
    assert.equal(trade.entryPrice, expectedPrice, trade.id);
    assert.ok(trade.entryPrice >= 0.80 && trade.entryPrice <= 0.96, trade.id);
    const expectedPayloadSide = trade.side === 'yes' ? 'bid' : 'ask';
    const expectedYesPrice = trade.side === 'yes' ? trade.entryPrice : ROUND4(1 - trade.entryPrice);
    assert.equal(trade.mockV2Payload.side, expectedPayloadSide, trade.id);
    assert.equal(trade.mockV2Payload.price, expectedYesPrice.toFixed(4), trade.id);
    assert.equal(trade.mockV2Payload.count, '1.00', trade.id);
    assert.equal(trade.mockV2Payload.time_in_force, 'fill_or_kill', trade.id);
    assert.equal(trade.depthVerified, false, trade.id);
    assert.match(trade.fillType, /simulation_not_an_exchange_fill/, trade.id);

    const expectedBaseFee = takerFee(trade.entryPrice, 1, { seriesTicker: market.series_ticker, rounding: 'cent' });
    assert.equal(trade.baseModeledFee, round6(expectedBaseFee), trade.id);
    assert.equal(trade.entryFee, round6(expectedBaseFee * scenario.feeMultiplier), trade.id);
    assert.equal(trade.cost, round6(trade.entryPrice), trade.id);
    const expectedPayout = trade.side === market.result ? 1 : 0;
    assert.equal(trade.resolution, market.result, trade.id);
    assert.equal(trade.payout, expectedPayout, trade.id);
    assert.equal(trade.grossPnl, round6(expectedPayout - trade.cost), trade.id);
    assert.equal(trade.netPnl, round6(trade.grossPnl - trade.entryFee), trade.id);
    const source = new URL(trade.source_url);
    assert.equal(source.protocol, 'https:');
    assert.equal(source.hostname, 'external-api.demo.kalshi.co');
    assert.ok(source.pathname.startsWith('/trade-api/v2/'));
    const ledgerRow = ledger.rows.find((row) => row.scenario === trade.scenario && row.ticker === trade.ticker);
    assert.ok(ledgerRow, trade.id);
    assert.deepEqual(ledgerRow.mockV2Payload, trade.mockV2Payload, trade.id);
  }
});

test('formal verdicts preserve small-sample limits and never claim paper or live acceptance', () => {
  const minute = results.cohorts.find((cohort) => cohort.interval === 1);
  const hourly = results.cohorts.find((cohort) => cohort.interval === 60);
  const daily = results.cohorts.find((cohort) => cohort.interval === 1440);
  assert.equal(minute.firstSignals, 0);
  assert.equal(minute.verdict, 'INSUFFICIENT_DATA');
  assert.equal(hourly.scenarios.find((scenario) => scenario.id === 'base').netPnl, -2.41);
  assert.equal(hourly.scenarios.find((scenario) => scenario.id === 'base').eventCount, 16);
  assert.equal(hourly.verdict, 'INSUFFICIENT_DATA');
  assert.equal(daily.scenarios.find((scenario) => scenario.id === 'base').netPnl, 0.03);
  assert.equal(daily.scenarios.find((scenario) => scenario.id === 'base').eventCount, 1);
  assert.equal(daily.verdict, 'INSUFFICIENT_DATA');
  assert.equal(results.overall.verdict, 'INSUFFICIENT_DATA');
  assert.equal(results.overall.siteHeadline, 'NO_STRATEGY_PROVEN_PROFITABLE');
  assert.equal(results.overall.acceptedPaper, false);
  assert.equal(results.overall.acceptedLive, false);
  assert.equal(results.overall.forwardStatus, 'NO_POST_FREEZE_EVIDENCE');
  assert.equal(results.dataset.crossIntervalEvents, 0);
  assert.ok(results.cohorts.every((cohort) => cohort.acceptedPaper === false));
});

test('session evidence contains no private key material and all ledger rows have primary source links', () => {
  for (const file of [
    'scripts/session-1c3faa12/causal-replay.mjs',
    'data/session-1c3faa12/results.json',
    'data/session-1c3faa12/reason-ledger.json',
    'data/session-1c3faa12/trades.json',
  ]) {
    const content = fs.readFileSync(file, 'utf8');
    assert.doesNotMatch(content, /BEGIN [A-Z ]*PRIVATE KEY/, file);
    assert.doesNotMatch(content, /KALSHI-ACCESS-SIGNATURE\s*[:=]\s*['"][A-Za-z0-9+/=]{20}/, file);
  }
  for (const row of ledger.rows) {
    const url = new URL(row.source_url);
    assert.equal(url.hostname, 'external-api.demo.kalshi.co');
    assert.ok(row.signalInputSha256.match(/^[a-f0-9]{64}$/));
    assert.ok(row.reasonCode);
  }
});

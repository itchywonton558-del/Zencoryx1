// Session d20b602f — unified trade ledger ingester.
// Reads every committed trade/paper evidence file in the repo and normalizes
// rows into one schema with per-row provenance (file + JSON pointer + blob URL).
// Nothing is inferred: a field that the source does not record stays null and
// is listed under warnings when it affects analysis.
//
// Evidence classes (kept strictly separate in analysis):
//   forward_execution — decisions recorded before their outcome was known
//     (live dry-run ledger rows, forward paper-loop rows).
//   offline_replay    — pre-registered rules replayed over recorded history
//     (strategy lab, EED labs, session 79dbc82d paper ledger).

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  REPO_BLOB_BASE,
  normalizeCategory,
  takerFee,
  feeMultiplierFor,
  round4,
  nowIso,
  sha256Hex,
} from './lib.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');

const warnings = [];
const sourceRecords = [];

function loadJSON(rel) {
  const abs = path.join(ROOT, rel);
  if (!fs.existsSync(abs)) {
    warnings.push(`missing source: ${rel}`);
    return null;
  }
  const text = fs.readFileSync(abs, 'utf8');
  sourceRecords.push({ file: rel, sha256: sha256Hex(text) });
  try {
    return JSON.parse(text);
  } catch (e) {
    warnings.push(`unparseable JSON: ${rel} (${e.message})`);
    return null;
  }
}

function blob(rel) {
  return REPO_BLOB_BASE + rel;
}

let idCounter = 0;
function makeRow(partial) {
  idCounter += 1;
  return {
    row_id: partial.row_id || `d20-${String(idCounter).padStart(4, '0')}`,
    evidence_class: partial.evidence_class,
    source_file: partial.source_file,
    source_blob: blob(partial.source_file),
    source_pointer: partial.source_pointer,
    extra_sources: partial.extra_sources || [],
    strategy_id: partial.strategy_id ?? null,
    category: partial.category ?? 'unknown',
    topic: partial.topic ?? null,
    ticker: partial.ticker ?? null,
    event_ticker: partial.event_ticker ?? null,
    title: partial.title ?? null,
    side: partial.side ?? null,
    count: partial.count ?? 1,
    entry_price: partial.entry_price ?? null,
    entry_basis: partial.entry_basis ?? null,
    fee_multiplier: partial.fee_multiplier ?? null,
    fee_multiplier_source: partial.fee_multiplier_source ?? null,
    fee_per_contract: partial.fee_per_contract ?? null,
    settlement_result: partial.settlement_result ?? null,
    outcome: partial.outcome ?? null,
    net_per_contract: partial.net_per_contract ?? null,
    net_total: partial.net_total ?? null,
    status: partial.status ?? null,
    ts_iso: partial.ts_iso ?? null,
    pnl_basis: partial.pnl_basis ?? null,
    reasoning: partial.reasoning ?? null,
    exit_reasoning: partial.exit_reasoning ?? null,
  };
}

function settleNet(entryPrice, side, result, multiplier, count) {
  // net per contract after official taker fee, held to recorded resolution
  const fee = takerFee(entryPrice, 1, multiplier);
  const payout = result === side ? 1 : 0;
  return {
    fee_per_contract: fee,
    net_per_contract: round4(payout - entryPrice - fee),
    net_total: round4((payout - entryPrice - fee) * count),
    outcome: result === side ? 'win' : 'loss',
    settlement_result: result,
  };
}

// ---------------------------------------------------------------- sources ---

const rows = [];

// 1) Live dry-run execution ledger (forward decisions; status dry-run).
{
  const rel = 'data/live/demo-trades.json';
  const d = loadJSON(rel);
  const resolutions = loadJSON('data/live/resolutions.json');
  const resByTicker = new Map();
  if (resolutions && Array.isArray(resolutions.resolutions)) {
    for (const r of resolutions.resolutions) resByTicker.set(r.ticker, r);
  }
  if (d && Array.isArray(d.ledger)) {
    d.ledger.forEach((t, i) => {
      const result = resByTicker.get(t.ticker)?.result ?? null;
      const settled = result === 'yes' || result === 'no';
      const entryYes = typeof t.yes_price === 'number' ? t.yes_price : null;
      const side = t.economic_side === 'no' ? 'no' : 'yes';
      const entryPrice = entryYes === null ? null : (side === 'yes' ? entryYes : round4(1 - entryYes));
      const { multiplier, source: msrc } = feeMultiplierFor(null);
      const computed = settled && entryPrice !== null
        ? settleNet(entryPrice, side, result, multiplier, t.count || 1)
        : {};
      rows.push(makeRow({
        evidence_class: 'forward_execution',
        source_file: rel,
        source_pointer: `/ledger/${i}`,
        extra_sources: settled ? [blob('data/live/resolutions.json')] : [],
        strategy_id: t.strategy,
        category: normalizeCategory(t.strategy, t.trade_type),
        topic: t.topic ?? null,
        ticker: t.ticker,
        event_ticker: t.event_ticker ?? null,
        title: null,
        side,
        count: t.count || 1,
        entry_price: entryPrice,
        entry_basis: `dry-run ledger yes_price=${entryYes} (${t.book_side || 'quote'})`,
        fee_multiplier: multiplier,
        fee_multiplier_source: msrc,
        fee_per_contract: computed.fee_per_contract ?? null,
        settlement_result: computed.settlement_result ?? null,
        outcome: computed.outcome ?? null,
        net_per_contract: computed.net_per_contract ?? null,
        net_total: computed.net_total ?? null,
        status: t.status ?? null,
        ts_iso: t.iso ?? null,
        pnl_basis: settled ? 'simulated_hold_to_recorded_resolution' : 'open_no_recorded_resolution',
        reasoning: t.alert_id ? `alert ${t.alert_id}, delta ${t.alert_delta ?? 'n/a'}` : null,
        exit_reasoning: settled ? `held to recorded resolution (result=${result})` : null,
      }));
    });
  }
}

// 2) Research paper loop (forward paper fills; realized settlement exits).
for (const strat of ['fade', 'momentum']) {
  const rel = 'docs/research/data/paper.json';
  const d = loadJSON(rel);
  if (!d || !d.strategies || !d.strategies[strat]) continue;
  const bucket = d.strategies[strat];
  for (const kind of ['closed', 'open']) {
    const list = Array.isArray(bucket[kind]) ? bucket[kind] : [];
    list.forEach((t, i) => {
      const settled = typeof t.pnl === 'number';
      const { multiplier, source: msrc } = feeMultiplierFor(null);
      rows.push(makeRow({
        evidence_class: 'forward_execution',
        source_file: rel,
        source_pointer: `/strategies/${strat}/${kind}/${i}`,
        extra_sources: t.exitSource ? [t.exitSource] : (t.source ? [t.source] : []),
        strategy_id: t.strategy || strat,
        category: normalizeCategory(t.strategy || strat, t.trade_type),
        topic: t.topic ?? null,
        ticker: t.ticker,
        event_ticker: t.event ?? null,
        title: t.title ?? null,
        side: t.side === 'no' ? 'no' : 'yes',
        count: t.contracts || 1,
        entry_price: typeof t.entryPrice === 'number' ? t.entryPrice : null,
        entry_basis: t.candleSource ? 'candle-close' : 'paper fill',
        fee_multiplier: typeof t.feeMultiplier === 'number' ? t.feeMultiplier : multiplier,
        fee_multiplier_source: typeof t.feeMultiplier === 'number' ? 'source-file' : msrc,
        fee_per_contract: typeof t.entryFee === 'number' && (t.contracts || 1) > 0 ? round4((t.entryFee + (t.exitFee || 0)) / (t.contracts || 1)) : null,
        settlement_result: settled ? (t.payout === 1 ? t.side : (t.side === 'yes' ? 'no' : 'yes')) : null,
        outcome: settled ? (t.pnl > 0 ? 'win' : (t.pnl < 0 ? 'loss' : 'flat')) : null,
        net_per_contract: settled && (t.contracts || 1) > 0 ? round4(t.pnl / (t.contracts || 1)) : null,
        net_total: settled ? round4(t.pnl) : null,
        status: kind === 'closed' ? 'closed' : 'open',
        ts_iso: t.entryIso ?? null,
        pnl_basis: settled ? `realized (${t.reason || 'exit'})` : 'open_mark_to_market',
        reasoning: t.alertId ? `alert ${t.alertId}` : null,
        exit_reasoning: settled ? (t.reason || null) : null,
      }));
    });
    void kind;
  }
}

// 3) Session 79dbc82d paper ledger (offline replay of pre-registered rules).
{
  const rel = 'data/session-79dbc82d/paper-ledger.json';
  const d = loadJSON(rel);
  if (d && Array.isArray(d.rows)) {
    d.rows.forEach((t, i) => {
      rows.push(makeRow({
        evidence_class: 'offline_replay',
        source_file: rel,
        source_pointer: `/rows/${i}`,
        extra_sources: t.source_url ? [t.source_url] : [],
        strategy_id: t.hypothesis,
        category: normalizeCategory(t.hypothesis, t.category),
        topic: t.topic ?? null,
        ticker: t.ticker,
        event_ticker: t.event_ticker ?? null,
        title: t.title ?? null,
        side: t.side === 'no' ? 'no' : 'yes',
        count: 1,
        entry_price: typeof t.entry === 'number' ? t.entry : null,
        entry_basis: t.entrySource ?? null,
        fee_multiplier: null,
        fee_multiplier_source: 'source-file',
        fee_per_contract: typeof t.fee === 'number' ? t.fee : null,
        settlement_result: t.result ?? null,
        outcome: t.outcome === 'win' ? 'win' : (t.outcome === 'loss' ? 'loss' : null),
        net_per_contract: typeof t.net === 'number' ? round4(t.net) : null,
        net_total: typeof t.net === 'number' ? round4(t.net) : null,
        status: 'replayed',
        ts_iso: t.entryIso ?? null,
        pnl_basis: 'offline_replay_hold_to_resolution',
        reasoning: t.reasoning ?? null,
        exit_reasoning: t.exitReasoning ?? null,
      }));
    });
  }
}

// 4) EED labs (original + FFE rerun) — offline replays over recorded alerts.
for (const rel of ['data/session-eed557b7/results.json', 'data/session-ffe0fb23/results.json']) {
  const d = loadJSON(rel);
  if (!d || !Array.isArray(d.hypotheses)) continue;
  for (const h of d.hypotheses) {
    const trades = Array.isArray(h.trades) ? h.trades : [];
    trades.forEach((t, i) => {
      const result = t.result ?? t.resolution ?? null;
      rows.push(makeRow({
        evidence_class: 'offline_replay',
        source_file: rel,
        source_pointer: `/hypotheses/${h.id}/trades/${i}`,
        extra_sources: t.source ? [t.source] : [],
        strategy_id: h.id,
        category: normalizeCategory(h.id, null),
        topic: t.topic ?? null,
        ticker: t.ticker ?? null,
        event_ticker: t.event_ticker ?? null,
        title: t.title ?? null,
        side: t.side === 'no' ? 'no' : 'yes',
        count: 1,
        entry_price: typeof t.entry === 'number' ? t.entry : (typeof t.price === 'number' ? t.price : (typeof t.entryPrice === 'number' ? t.entryPrice : null)),
        entry_basis: t.entryBasis ?? (typeof t.modelPrice === 'number' ? 'model price' : null),
        fee_multiplier: null,
        fee_multiplier_source: 'source-file',
        fee_per_contract: typeof t.fee === 'number' ? t.fee : null,
        settlement_result: result === 'yes' || result === 'no' ? result : null,
        outcome: typeof t.net === 'number' ? (t.net > 0 ? 'win' : (t.net < 0 ? 'loss' : 'flat')) : null,
        net_per_contract: typeof t.net === 'number' ? round4(t.net) : null,
        net_total: typeof t.net === 'number' ? round4(t.net) : null,
        status: 'replayed',
        ts_iso: t.entryIso ?? t.ts ?? null,
        pnl_basis: 'offline_replay_hold_to_resolution',
        reasoning: t.reasoning ?? null,
        exit_reasoning: t.exitReasoning ?? null,
      }));
    });
  }
}

// 5) Strategy lab H1/H2/H3 closed trades (offline replay over recorded ticks).
{
  const rel = 'data/strategy-lab/report.json';
  const d = loadJSON(rel);
  if (d && Array.isArray(d.hypotheses)) {
    for (const h of d.hypotheses) {
      const id = h.hypothesis?.id ?? h.hypothesis?.strategy ?? 'H?';
      const trades = [
        ...(Array.isArray(h.closed_trades) ? h.closed_trades.map((t) => [t, 'closed']) : []),
        ...(Array.isArray(h.open_trades) ? h.open_trades.map((t) => [t, 'open']) : []),
      ];
      trades.forEach(([t, kind], i) => {
        const qty = typeof t.quantity === 'number' && t.quantity > 0 ? t.quantity : 1;
        const realized = typeof t.realized_pnl === 'number' ? t.realized_pnl : null;
        rows.push(makeRow({
          evidence_class: 'offline_replay',
          source_file: rel,
          source_pointer: `/hypotheses/${id}/${kind}_trades/${i}`,
          extra_sources: [t.kalshi_url, t.context_search_url].filter(Boolean),
          strategy_id: id,
          category: normalizeCategory(h.hypothesis?.strategy || id, null),
          topic: t.topic ?? null,
          ticker: t.ticker ?? null,
          event_ticker: t.event_ticker ?? null,
          title: null,
          side: t.side === 'no' ? 'no' : 'yes',
          count: qty,
          entry_price: typeof t.entry_price === 'number' ? t.entry_price : null,
          entry_basis: 'lab tick fill',
          fee_multiplier: null,
          fee_multiplier_source: 'source-file',
          fee_per_contract: null,
          settlement_result: null,
          outcome: realized === null ? null : (realized > 0 ? 'win' : (realized < 0 ? 'loss' : 'flat')),
          net_per_contract: realized === null ? null : round4(realized / qty),
          net_total: realized === null ? null : round4(realized),
          status: kind === 'closed' ? 'replayed' : 'replayed-open',
          ts_iso: t.opened_at ?? t.closed_at ?? null,
          pnl_basis: kind === 'closed' ? `realized (${t.exit_reason || 'exit'})` : 'open_mark_to_market',
          reasoning: null,
          exit_reasoning: t.exit_reason ?? null,
        }));
      });
    }
  }
}

// ------------------------------------------------------------ write output ---

rows.sort((a, b) => String(a.ts_iso).localeCompare(String(b.ts_iso)) || a.row_id.localeCompare(b.row_id));

const counts = { total: rows.length, forward_execution: 0, offline_replay: 0 };
for (const r of rows) counts[r.evidence_class] = (counts[r.evidence_class] || 0) + 1;

const out = {
  schema: 'zencoryx-unified-trade-ledger-v1',
  generatedAt: Date.now(),
  generatedIso: nowIso(),
  session: 'd20b602f',
  evidence_classes: {
    forward_execution: 'decisions recorded before their outcome was known (dry-run + forward paper)',
    offline_replay: 'pre-registered rules replayed over recorded history (not live fills)',
  },
  counts,
  sources: sourceRecords,
  rows,
  warnings,
};

const outDir = path.join(ROOT, 'data', 'session-d20b602f');
fs.mkdirSync(outDir, { recursive: true });
fs.writeFileSync(path.join(outDir, 'unified-ledger.json'), JSON.stringify(out, null, 1) + '\n');
console.log(`unified-ledger.json: ${rows.length} rows (${counts.forward_execution} forward, ${counts.offline_replay} replay), ${warnings.length} warning(s)`);
for (const w of warnings) console.log('  warn:', w);

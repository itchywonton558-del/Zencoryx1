/**
 * Strategy candidate generation for the demo-account execution loop (session 6c13b7ea).
 *
 * Reads ONLY committed public snapshots (data/live/*.json) and the demo-trade
 * journal (data/demo-trades/journal.json). Deterministic and offline: the same
 * inputs always produce the same plan. Execution happens later through the
 * gated Vercel function (api/demo-exec.js) against the Kalshi demo account.
 *
 * Hypothesis under test (execution layer; complements the H0–H6 lab):
 *   H1 (swing-reversion): ≥$0.10 last-price swings in these thin, event-driven
 *     demo markets overreact; buying the side that just got cheaper captures a
 *     partial retrace. -> strategy S1.
 *   H2 (model-high-roi): the alert model's probability estimate carries edge
 *     when |model − price| ≥ 0.05 and the ask is still cheap. -> strategy S2.
 *   H3 (momentum-confirm): deliberate CONTRAST arm — same triggers as S1 but
 *     trading WITH the move. S1 vs S3 on identical signals is the cleanest
 *     test of reversion-vs-momentum; if both lose, the trigger itself is toxic.
 *
 * Robustness pre-registration (see docs/session-6c13b7ea/trades.html):
 *   - Every candidate is capped (2 contracts S1/S2, 1 contract S3; ≤$5 notional).
 *   - No candidate is ever re-entered for the same ticker (journal dedupe).
 *   - Untradeable books (yes_ask/no_ask of 0 or 1) are skipped, never filled
 *     at fantasy prices.
 *   - Skips are recorded with reasons; nothing is silently dropped.
 */

const PARAMS = {
  swingThreshold: 0.10,
  alertMaxAgeSec: 8 * 3600,
  s1: { count: 2, minAsk: 0.05, maxAsk: 0.60 },
  s2: { count: 2, minEdge: 0.05, minAsk: 0.03, maxAsk: 0.50 },
  s3: { count: 1, minAsk: 0.20, maxAsk: 0.90 },
  maxPerStrategy: 5,
};

function quoteFor(market, side) {
  if (!market) return null;
  if (side === 'yes') return { ask: market.yes_ask, bid: market.yes_bid };
  return { ask: market.no_ask, bid: market.no_bid };
}

function tradeable(q, min, max) {
  return q && Number.isFinite(q.ask) && q.ask >= min && q.ask <= max;
}

/**
 * @param {{markets: Array, alerts: Array, journal: {trades: Array}, nowSec?: number}} input
 * @returns {{candidates: Array, skips: Array, parameters: object}}
 */
function generateCandidates(input) {
  const { markets, alerts, journal } = input;
  const nowSec = input.nowSec ?? Math.floor(Date.now() / 1000);
  const byTicker = new Map((markets || []).map((m) => [m.ticker, m]));
  const traded = new Set(((journal && journal.trades) || []).map((t) => t.ticker));
  const candidates = [];
  const skips = [];
  const seen = new Set();
  const counts = { 'swing-reversion': 0, 'model-high-roi': 0, 'momentum-confirm': 0 };

  const recent = (alerts || []).filter((a) => {
    if (!a || typeof a.ts !== 'number') return false;
    return nowSec - a.ts <= PARAMS.alertMaxAgeSec && Math.abs(Number(a.delta || 0)) >= PARAMS.swingThreshold;
  });

  for (const a of recent) {
    const m = byTicker.get(a.ticker);
    const base = {
      topic: a.topic || (m && m.topic) || '',
      ticker: a.ticker,
      eventTicker: a.event_ticker || (m && m.event_ticker) || '',
      title: a.title || (m && m.title) || '',
      kalshiUrl: a.kalshi_url || (m && m.kalshi_url) || '',
      apiUrl: a.source_url || (m && m.api_url) || '',
      evidence: {
        alertId: a.id || null, basis: a.basis || null,
        from: a.from ?? null, to: a.to ?? null, delta: a.delta ?? null,
        direction: a.direction || null, iso: a.iso || null,
      },
    };

    if (!m) {
      skips.push({ strategy: 'all', ticker: a.ticker, reason: 'market_not_in_snapshot' });
      continue;
    }
    if (m.status && m.status !== 'active') {
      skips.push({ strategy: 'all', ticker: a.ticker, reason: `market_status_${m.status}` });
      continue;
    }
    if (traded.has(a.ticker)) {
      skips.push({ strategy: 'all', ticker: a.ticker, reason: 'already_traded_journal_dedupe' });
      continue;
    }

    // S1 — fade the move: buy the side that just got cheaper.
    const s1Side = a.direction === 'up' ? 'no' : 'yes';
    const s1q = quoteFor(m, s1Side);
    const s1key = `swing-reversion|${a.ticker}`;
    if (!seen.has(s1key) && counts['swing-reversion'] < PARAMS.maxPerStrategy) {
      if (tradeable(s1q, PARAMS.s1.minAsk, PARAMS.s1.maxAsk)) {
        candidates.push({
          ...base, strategy: 'swing-reversion', hypothesis: 'H1',
          side: s1Side, price: Number(s1q.ask.toFixed(4)), count: PARAMS.s1.count,
          reason: `Fade ${a.direction}swing of $${Number(a.delta).toFixed(2)} (${a.from}→${a.to}): buy ${s1Side.toUpperCase()} at ask ${s1q.ask}.`,
        });
        seen.add(s1key);
        counts['swing-reversion'] += 1;
      } else {
        skips.push({ strategy: 'swing-reversion', ticker: a.ticker, reason: `no_tradeable_${s1Side}_ask` });
      }
    }

    // S2 — model edge: buy the model's side when edge ≥ minEdge and ask still cheap.
    const model = a.model;
    if (model && model.side && Number(model.edge ?? 0) >= PARAMS.s2.minEdge) {
      const s2Side = String(model.side).toLowerCase() === 'no' ? 'no' : 'yes';
      const s2q = quoteFor(m, s2Side);
      const s2key = `model-high-roi|${a.ticker}`;
      if (!seen.has(s2key) && counts['model-high-roi'] < PARAMS.maxPerStrategy) {
        if (tradeable(s2q, PARAMS.s2.minAsk, PARAMS.s2.maxAsk)) {
          candidates.push({
            ...base, strategy: 'model-high-roi', hypothesis: 'H2',
            side: s2Side, price: Number(s2q.ask.toFixed(4)), count: PARAMS.s2.count,
            reason: `Model edge ${Number(model.edge).toFixed(3)} (prob ${model.modelProb} vs price ${model.price}): buy ${s2Side.toUpperCase()} at ask ${s2q.ask}.`,
          });
          seen.add(s2key);
          counts['model-high-roi'] += 1;
        } else {
          skips.push({ strategy: 'model-high-roi', ticker: a.ticker, reason: `no_tradeable_${s2Side}_ask` });
        }
      }
    }

    // S3 — momentum-confirm contrast arm: same trigger, WITH the move.
    const s3Side = a.direction === 'up' ? 'yes' : 'no';
    const s3q = quoteFor(m, s3Side);
    const s3key = `momentum-confirm|${a.ticker}`;
    if (!seen.has(s3key) && counts['momentum-confirm'] < PARAMS.maxPerStrategy) {
      if (tradeable(s3q, PARAMS.s3.minAsk, PARAMS.s3.maxAsk)) {
        candidates.push({
          ...base, strategy: 'momentum-confirm', hypothesis: 'H3',
          side: s3Side, price: Number(s3q.ask.toFixed(4)), count: PARAMS.s3.count,
          reason: `Contrast arm: follow ${a.direction}swing of $${Number(a.delta).toFixed(2)} — buy ${s3Side.toUpperCase()} at ask ${s3q.ask}.`,
        });
        seen.add(s3key);
        counts['momentum-confirm'] += 1;
      } else {
        skips.push({ strategy: 'momentum-confirm', ticker: a.ticker, reason: `no_tradeable_${s3Side}_ask` });
      }
    }
  }

  return { candidates, skips, parameters: PARAMS };
}

export { generateCandidates, PARAMS, quoteFor, tradeable };

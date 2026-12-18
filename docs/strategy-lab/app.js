/* Zencoryx1 — Strategy Lab interactive client (static GitHub Pages, zero secrets) */
(function () {
  'use strict';

  const FEE_PDF = 'https://kalshi.com/docs/kalshi-fee-schedule.pdf';
  const FEE_PAGE = 'https://kalshi.com/fee-schedule';
  const V2_DOCS = 'https://docs.kalshi.com/api-reference/orders/create-order-v2';
  const ENV_DOCS = 'https://docs.kalshi.com/getting_started/api_environments';
  const MKTS_DOCS = 'https://docs.kalshi.com/api-reference/market/get-markets';
  const REPO = 'https://github.com/itchywonton558-del/Zencoryx1';
  const DEMO_API = 'https://external-api.demo.kalshi.co/trade-api/v2';

  const SERIES_OVERRIDES = {
    DEFAULT: { taker: 1, maker: 0, note: 'Standard Kalshi multiplier' },
    KXAAAGASM: { taker: 1, maker: 1, note: 'Maker M=1 listed override' },
    KXBTCMAX150: { taker: 1, maker: 1, note: 'Maker M=1 listed override' },
    KXBTCY: { taker: 0, maker: 0, note: 'Zero-fee listed override' },
    KXETHY: { taker: 0, maker: 0, note: 'Zero-fee listed override' },
    KXELECTIRAN: { taker: 0, maker: 0, note: 'Zero-fee listed override' },
    KXPGATOUR: { taker: 1, maker: 0, note: 'Standard multiplier (unlisted)' },
    KXBTCD: { taker: 1, maker: 0, note: 'Standard multiplier (unlisted)' },
    KXPRESNOMD: { taker: 1, maker: 0, note: 'Standard multiplier (unlisted)' },
  };

  const NAV_ITEMS = [
    ['index.html', 'Overview', 'index'],
    ['hypotheses.html', 'Hypotheses', 'hypotheses'],
    ['robustness.html', 'Robustness & Audit', 'robustness'],
    ['trades.html', 'Trades', 'trades'],
    ['automation.html', 'Automation & Tools', 'automation'],
    ['../session-9f1c13dc/coverage.html', 'Asset Coverage', 'coverage'],
    ['flagged.html', 'Flagged', 'flagged'],
    ['../kalshi-live/index.html', 'Live Desk ↗', 'external'],
  ];

  const esc = (s) => String(s == null ? '' : s)
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

  const safeHref = (u, fallback = MKTS_DOCS) => {
    const s = String(u || '').trim();
    return /^https:\/\//i.test(s) ? s : fallback;
  };

  const srcLink = (url, label = 'source') =>
    `<a href="${esc(safeHref(url))}" target="_blank" rel="noopener">${esc(label)}</a>`;

  const fmtUsd = (v, signed = false) => {
    if (v === null || v === undefined || !Number.isFinite(Number(v))) return '—';
    const n = Number(v);
    const sign = signed && n > 0 ? '+' : (n < 0 ? '-' : '');
    return `${sign}$${Math.abs(n).toFixed(2)}`;
  };
  const fmtPct = (v, d = 1) => (v === null || v === undefined || !Number.isFinite(Number(v))) ? '—' : `${(Number(v) * 100).toFixed(d)}%`;
  const fmtNum = (v, d = 2) => (v === null || v === undefined || !Number.isFinite(Number(v))) ? '—' : Number(v).toFixed(d);
  const fmtTs = (sec) => {
    if (!sec) return '—';
    const d = new Date(Number(sec) * 1000);
    return Number.isFinite(d.getTime()) ? d.toISOString().replace('T', ' ').slice(0, 16) + 'Z' : '—';
  };
  const clsPnl = (v) => (v == null || !Number.isFinite(Number(v)) || Number(v) === 0) ? 'neu' : (Number(v) > 0 ? 'pos' : 'neg');

  const verdictBadge = (v) => {
    const s = String(v || 'UNKNOWN');
    if (s === 'PASS' || s === 'PROVISIONAL_PASS_DEMO_ONLY') return `<span class="verdict pass">${esc(s)}</span>`;
    if (s === 'EXPLORATORY_PASS' || s === 'EXPLORATORY_SIGNAL_NEEDS_200_EVENTS') return `<span class="verdict exp">${esc(s)}</span>`;
    if (s === 'INSUFFICIENT_DATA') return `<span class="verdict insuf">INSUFFICIENT DATA</span>`;
    return `<span class="verdict fail">${esc(s)}</span>`;
  };

  const kpi = (label, value, sub = '', cls = '') =>
    `<div class="card"><div class="small muted">${esc(label)}</div><div class="${cls}" style="font-size:20px;font-weight:700;margin:4px 0">${esc(value)}</div><div class="small dim">${sub}</div></div>`;

  function mountChrome() {
    const page = document.body.getAttribute('data-page') || 'index';
    const nav = document.getElementById('nav');
    if (nav) {
      nav.innerHTML = NAV_ITEMS.map(([href, label, id]) =>
        `<a href="${href}" class="${id === page ? 'active' : ''}">${esc(label)}</a>`
      ).join('');
    }
    const foot = document.getElementById('foot');
    if (foot) {
      foot.innerHTML = `
        <div class="hr"></div>
        <p class="small muted">
          <b>Zencoryx1 Strategy Lab</b> — Kalshi <b>DEMO</b> environment only (no real money, no production API).
          Official sources: ${srcLink(ENV_DOCS, 'API Environments')} · ${srcLink(FEE_PDF, 'Fee Schedule PDF (2026-07-07)')} · ${srcLink(V2_DOCS, 'Create Order V2')} · ${srcLink(REPO, 'GitHub Repo')}.
          Every table row links directly to an official source URL. Values that cannot be confirmed from an official source are left blank (<span class="mono">—</span>) and flagged unverified.
          <a href="../../index.html" style="margin-left:8px">Root landing</a> · <a href="../kalshi-live/index.html">Live desk</a>
        </p>`;
    }
  }

  async function loadJson(rel) {
    try {
      const res = await fetch(rel, { cache: 'no-store' });
      if (!res.ok) return null;
      return await res.json();
    } catch { return null; }
  }

  function renderEquitySvg(container, strategy) {
    if (!container) return;
    const pts = (strategy && strategy.equityCurve) || [];
    if (pts.length < 2) {
      container.innerHTML = `<div class="small muted" style="padding:18px 8px">Need at least 2 resolved trades to draw an equity curve for <b>${esc(strategy ? strategy.id : '')}</b> (currently ${pts.length} point${pts.length === 1 ? '' : 's'}).</div>`;
      return;
    }
    const W = 900, H = 260, pad = { l: 58, r: 20, t: 18, b: 30 };
    const iw = W - pad.l - pad.r, ih = H - pad.t - pad.b;
    const allY = [0, ...pts.map((p) => Number(p.netPnl || 0))];
    let minY = Math.min(...allY), maxY = Math.max(...allY);
    if (maxY - minY < 1) { minY -= 0.5; maxY += 0.5; }
    const x = (i) => pad.l + (i / (pts.length - 1)) * iw;
    const y = (v) => pad.t + ih - ((v - minY) / (maxY - minY)) * ih;
    const pathOf = pts.map((p, i) => `${i === 0 ? 'M' : 'L'}${x(i).toFixed(1)},${y(Number(p.netPnl || 0)).toFixed(1)}`).join(' ');
    const y0 = y(0);
    const oosIdx = Math.floor(pts.length * 0.6);
    const xOos = x(oosIdx);
    const yTicks = [minY, (minY + maxY) / 2, maxY];
    container.innerHTML = `
      <svg viewBox="0 0 ${W} ${H}" role="img" aria-label="Equity curve for ${esc(strategy.id)}">
        <line x1="${pad.l}" y1="${y0.toFixed(1)}" x2="${W - pad.r}" y2="${y0.toFixed(1)}" stroke="#334155" stroke-dasharray="4 4"/>
        <line x1="${xOos.toFixed(1)}" y1="${pad.t}" x2="${xOos.toFixed(1)}" y2="${H - pad.b}" stroke="#fbbf24" stroke-opacity="0.5" stroke-dasharray="3 3"/>
        <text x="${xOos.toFixed(1)}" y="${pad.t + 11}" fill="#fbbf24" font-size="10" text-anchor="middle">~60/40 OOS</text>
        ${yTicks.map((tv) => `<text x="${pad.l - 6}" y="${(y(tv) + 4).toFixed(1)}" fill="#94a3b8" font-size="10" text-anchor="end">${fmtUsd(tv, true)}</text>`).join('')}
        <text x="${pad.l}" y="${H - 8}" fill="#94a3b8" font-size="10">Start</text>
        <text x="${W - pad.r}" y="${H - 8}" fill="#94a3b8" font-size="10" text-anchor="end">${pts.length - 1} exits</text>
        <path d="${pathOf}" fill="none" stroke="#34d399" stroke-width="2.2"/>
      </svg>
      <div class="chart-legend">
        <span style="--swatch:#34d399">Net cumulative P&amp;L (after official Kalshi fees): <b>${fmtUsd(strategy.metrics.netPnl, true)}</b> (gross ${fmtUsd(strategy.metrics.grossPnl, true)}, fees ${fmtUsd(-strategy.metrics.totalFees, true)})</span>
        <span style="--swatch:#fbbf24">Approximate 60% IS / 40% OOS mark (true split is by event exit timestamp)</span>
      </div>`;
  }

  function renderCalibrationSvg(container, cal) {
    if (!container || !cal || !cal.bins || !cal.totalMarkets) {
      if (container) container.innerHTML = `<div class="small muted" style="padding:18px 8px">No settled markets with two-sided quotes available for calibration chart.</div>`;
      return;
    }
    const W = 420, H = 300, pad = { l: 48, r: 20, t: 18, b: 34 };
    const iw = W - pad.l - pad.r, ih = H - pad.t - pad.b;
    const x = (p) => pad.l + p * iw;
    const y = (p) => pad.t + ih - p * ih;
    const active = cal.bins.filter((b) => b.count > 0 && b.avgPred !== null && b.avgOutcome !== null);
    const poly = active.map((b, i) => `${i === 0 ? 'M' : 'L'}${x(b.avgPred).toFixed(1)},${y(b.avgOutcome).toFixed(1)}`).join(' ');
    const dots = active.map((b) => {
      const r = Math.min(11, Math.max(3.5, 2.5 + Math.sqrt(b.count) * 0.9));
      return `<circle cx="${x(b.avgPred).toFixed(1)}" cy="${y(b.avgOutcome).toFixed(1)}" r="${r.toFixed(1)}" fill="#34d399" fill-opacity="0.75" stroke="#065f46"><title>${esc(b.label)}: n=${b.count} pred=${fmtPct(b.avgPred)} realized=${fmtPct(b.avgOutcome)}</title></circle>`;
    }).join('');
    container.innerHTML = `
      <svg viewBox="0 0 ${W} ${H}" role="img" aria-label="Calibration reliability diagram">
        <line x1="${x(0)}" y1="${y(0)}" x2="${x(1)}" y2="${y(1)}" stroke="#64748b" stroke-dasharray="4 4"/>
        ${[0, 0.25, 0.5, 0.75, 1].map((t) => `
          <text x="${x(t).toFixed(1)}" y="${H - 12}" fill="#94a3b8" font-size="10" text-anchor="middle">${(t * 100).toFixed(0)}%</text>
          <text x="${pad.l - 6}" y="${(y(t) + 3).toFixed(1)}" fill="#94a3b8" font-size="10" text-anchor="end">${(t * 100).toFixed(0)}%</text>
        `).join('')}
        <text x="${W / 2}" y="${H - 1}" fill="#94a3b8" font-size="10" text-anchor="middle">Implied YES probability (mid-life quote)</text>
        ${active.length > 1 ? `<path d="${poly}" fill="none" stroke="#34d399" stroke-width="1.8"/>` : ''}
        ${dots}
      </svg>
      <div class="chart-legend">
        <span style="--swatch:#34d399">Observed YES win rate (dot size ∝ √n)</span>
        <span style="--swatch:#64748b">Perfect calibration diagonal (45°)</span>
      </div>`;
  }

  function renderIndex(report) {
    const banner = document.getElementById('verdictBanner');
    const isFallback = report.dataset.mode !== 'kalshi_demo_historical_api';
    if (banner) {
      const cls = isFallback ? 'banner-warn' : (report.headlineVerdict === 'PROVISIONAL_PASS_DEMO_ONLY' ? 'banner-ok' : 'banner-danger');
      banner.className = cls;
      banner.innerHTML = `
        <div style="display:flex;flex-wrap:wrap;gap:10px;align-items:center;margin-bottom:6px">
          <b>Headline Verdict:</b> ${verdictBadge(report.headlineVerdict)}
          <span class="pill">Dataset: ${esc(report.dataset.mode)}</span>
          <span class="pill">Generated: ${esc(report.generatedIso)}</span>
        </div>
        <div>
          ${isFallback
            ? `<b>Pending full GitHub Actions historical fetch:</b> This report ran on the local snapshot fallback (${report.dataset.marketsCount} resolved markets with tick bars). The workflow <code>.github/workflows/strategy-lab.yml</code> downloads hundreds of settled single-market contracts and candlesticks from <code>external-api.demo.kalshi.co</code> on GitHub Actions.`
            : `Evaluated <b>${report.dataset.marketsCount}</b> settled Kalshi demo single markets (${report.dataset.uniqueEventsCount} unique events, ${report.dataset.totalBars.toLocaleString()} candle bars) across the 5 allowed topics, after exact July 7, 2026 Kalshi fees, event-clustered bootstrap (2,000 draws), sign-flip permutation, BH-FDR multiple-testing adjustment, chronological 60/40 OOS holdout, and 10 cost/delay stress scenarios.`}
          Remember: demo-exchange liquidity is thin and never proves profitability on production Kalshi.
        </div>`;
    }

    const kpis = document.getElementById('overviewKpis');
    if (kpis) {
      const hyps = report.strategies.filter((s) => s.group === 'hypothesis');
      const best = [...hyps].sort((a, b) => b.metrics.netPnl - a.metrics.netPnl)[0];
      const audit = report.liveAudit && report.liveAudit.summary;
      kpis.innerHTML = [
        kpi('Settled markets tested', String(report.dataset.marketsCount), `${report.dataset.uniqueEventsCount} unique events (${report.dataset.strictMarketsCount} strict topic)`),
        kpi('Total candlestick bars', report.dataset.totalBars.toLocaleString(), `10 contracts / trade base`),
        kpi('Strategies passing 10/10 gates', `${report.strategies.filter((s) => s.verdict === 'PASS').length} / ${report.strategies.length}`, `${report.strategies.filter((s) => s.verdict === 'EXPLORATORY_PASS').length} exploratory pass`),
        kpi('Top hypothesis net P&L', best ? fmtUsd(best.metrics.netPnl, true) : '—', best ? `${esc(best.id)} (${best.metrics.eventCount} ev)` : '', best ? clsPnl(best.metrics.netPnl) : ''),
        kpi('Live desk mark-to-last inflation', audit ? fmtUsd(audit.markToLastInflation, true) : '—', audit ? `Last ${fmtUsd(audit.sumUnrealizedLastMatched, true)} vs bid ${fmtUsd(audit.sumUnrealizedBid, true)} (${audit.matchedBidCount} pos)` : '', audit && audit.markToLastInflation > 0 ? 'neg' : 'neu'),
      ].join('');
    }

    const topicBody = document.getElementById('datasetTopicsBody');
    if (topicBody) {
      const order = ['gas', 'elections', 'culture', 'crypto', 'golf'];
      const map = new Map((report.dataset.topics || []).map((t) => [t.topic, t]));
      topicBody.innerHTML = order.map((t) => {
        const row = map.get(t) || { markets: 0, strictMarkets: 0, uniqueEvents: 0, yes: 0, no: 0, bars: 0 };
        return `<tr>
          <td><span class="topic-tag">${esc(t)}</span></td>
          <td class="num">${row.markets}</td>
          <td class="num">${row.strictMarkets}</td>
          <td class="num">${row.uniqueEvents}</td>
          <td class="num">${row.yes}</td>
          <td class="num">${row.no}</td>
          <td class="num">${row.bars.toLocaleString()}</td>
          <td class="src">${srcLink(MKTS_DOCS, 'get-markets API')}</td>
        </tr>`;
      }).join('');
    }

    const matBody = document.getElementById('verdictMatrixBody');
    if (matBody) {
      matBody.innerHTML = report.strategies.map((s) => {
        const m = s.metrics;
        return `<tr>
          <td><a href="robustness.html?strategy=${encodeURIComponent(s.id)}"><b>${esc(s.id)}</b></a><div class="small dim">${esc(s.group === 'hypothesis' ? 'Hypothesis' : 'Existing-desk baseline')} · ${esc(s.tradeType)}</div></td>
          <td class="num">${m.tradesCount}</td>
          <td class="num">${m.eventCount}</td>
          <td class="num">${fmtPct(m.winRate)}</td>
          <td class="num ${clsPnl(m.grossPnl)}">${fmtUsd(m.grossPnl, true)}</td>
          <td class="num neg">${fmtUsd(-m.totalFees, true)}</td>
          <td class="num ${clsPnl(m.netPnl)}"><b>${fmtUsd(m.netPnl, true)}</b></td>
          <td class="num ${clsPnl(s.split.oos.netPnl)}">${s.split.oos.netPnl === null ? '—' : fmtUsd(s.split.oos.netPnl, true)}</td>
          <td class="num">${s.multipleTesting.fdrQ === null ? '—' : s.multipleTesting.fdrQ.toFixed(4)}</td>
          <td class="num ${clsPnl(s.concentration.loeoNet)}">${s.concentration.loeoNet === null ? '—' : fmtUsd(s.concentration.loeoNet, true)}</td>
          <td class="num">${s.gatesPassed}/${s.gatesTotal}</td>
          <td>${verdictBadge(s.verdict)}</td>
          <td class="src">${srcLink(FEE_PDF, 'fee schedule')}</td>
        </tr>`;
      }).join('');
    }

    const eqSel = document.getElementById('eqSelect');
    const eqChart = document.getElementById('eqChart');
    if (eqSel && eqChart) {
      eqSel.innerHTML = report.strategies.map((s) => `<option value="${esc(s.id)}">${esc(s.id)} (${s.metrics.tradesCount} trades, ${fmtUsd(s.metrics.netPnl, true)})</option>`).join('');
      const bestWithTrades = report.strategies.find((s) => s.metrics.tradesCount >= 2) || report.strategies[0];
      if (bestWithTrades) eqSel.value = bestWithTrades.id;
      const draw = () => renderEquitySvg(eqChart, report.strategies.find((s) => s.id === eqSel.value));
      eqSel.addEventListener('change', draw);
      draw();
    }
  }

  function renderHypotheses(report) {
    const cards = document.getElementById('hypCards');
    if (cards) {
      cards.innerHTML = report.strategies.map((s) => `
        <article class="card hyp-card">
          <div class="hyp-meta">
            <h3 style="margin:0">${esc(s.id)}</h3>
            ${verdictBadge(s.verdict)}
            <span class="pill">${esc(s.group)}</span>
            <span class="pill">${esc(s.execution)}</span>
            <span class="pill">cap ${s.maxPerEvent}/event</span>
          </div>
          <div class="small muted"><b>${esc(s.name)}</b> — trade type: <code>${esc(s.tradeType)}</code></div>
          <dl class="kv">
            <dt>Hypothesis</dt><dd>${esc(s.hypothesis)}</dd>
            <dt>Null (H₀)</dt><dd>${esc(s.nullHypothesis)}</dd>
            <dt>Mechanism</dt><dd>${esc(s.mechanism)}</dd>
            <dt>Rule</dt><dd class="mono">${esc(s.ruleSummary)}</dd>
            <dt>Result</dt><dd>${s.metrics.tradesCount} trades across ${s.metrics.eventCount} events · Net <b class="${clsPnl(s.metrics.netPnl)}">${fmtUsd(s.metrics.netPnl, true)}</b> · Gates ${s.gatesPassed}/${s.gatesTotal} · <a href="robustness.html?strategy=${encodeURIComponent(s.id)}">Inspect critique →</a></dd>
          </dl>
        </article>`).join('');
    }

    // Trade-type rollup table
    const ttBody = document.getElementById('tradeTypeBody');
    if (ttBody) {
      const groups = new Map();
      for (const s of report.strategies) {
        const g = groups.get(s.tradeType) || { type: s.tradeType, ids: [], trades: 0, net: 0, fees: 0, pass: 0 };
        g.ids.push(s.id); g.trades += s.metrics.tradesCount; g.net += s.metrics.netPnl; g.fees += s.metrics.totalFees;
        if (s.verdict === 'PASS' || s.verdict === 'EXPLORATORY_PASS') g.pass++;
        groups.set(s.tradeType, g);
      }
      ttBody.innerHTML = [...groups.values()].map((g) => `<tr>
        <td><b>${esc(g.type)}</b></td>
        <td class="small mono">${esc(g.ids.join(', '))}</td>
        <td class="num">${g.trades}</td>
        <td class="num neg">${fmtUsd(-g.fees, true)}</td>
        <td class="num ${clsPnl(g.net)}">${fmtUsd(g.net, true)}</td>
        <td class="num">${g.pass}/${g.ids.length}</td>
        <td class="src">${srcLink(FEE_PAGE, 'Kalshi fees')}</td>
      </tr>`).join('');
    }

    // Interactive fee & breakeven calculator
    const pIn = document.getElementById('feePrice');
    const cIn = document.getElementById('feeContracts');
    const sIn = document.getElementById('feeSeries');
    const out = document.getElementById('feeOut');
    if (pIn && cIn && sIn && out) {
      const ceilStep = (x, step) => Math.ceil((x - 1e-12) * step) / step;
      const update = () => {
        const p = Math.min(0.99, Math.max(0.01, parseFloat(pIn.value) || 0.5));
        const c = Math.max(1, parseInt(cIn.value, 10) || 10);
        const ov = SERIES_OVERRIDES[sIn.value] || SERIES_OVERRIDES.DEFAULT;
        document.getElementById('feePriceVal').textContent = `$${p.toFixed(2)}`;
        const tCent = ceilStep(ov.taker * 0.07 * c * p * (1 - p), 100);
        const tCcent = ceilStep(ov.taker * 0.07 * c * p * (1 - p), 10000);
        const mCent = ceilStep(ov.maker * 0.0175 * c * p * (1 - p), 100);
        const beTaker = (c * p + tCent) / c;
        const beMaker = (c * p + mCent) / c;
        out.innerHTML = [
          kpi('Position cost', fmtUsd(c * p), `${c} × $${p.toFixed(2)}`),
          kpi('Taker fee (cent table)', fmtUsd(tCent), `Centicent: $${tCcent.toFixed(4)} (M=${ov.taker})`),
          kpi('Maker fee (resting)', fmtUsd(mCent), `${esc(ov.note)} (M=${ov.maker})`),
          kpi('Breakeven win rate (taker)', fmtPct(beTaker, 2), `Edge needed: +${fmtPct(beTaker - p, 2)}`),
          kpi('Breakeven win rate (maker)', fmtPct(beMaker, 2), `Edge needed: +${fmtPct(beMaker - p, 2)}`),
        ].join('');
      };
      pIn.addEventListener('input', update);
      cIn.addEventListener('input', update);
      sIn.addEventListener('change', update);
      update();
    }
  }

  function renderRobustness(report) {
    const sel = document.getElementById('robSelect');
    const params = new URLSearchParams(location.search);
    if (sel) {
      sel.innerHTML = report.strategies.map((s) => `<option value="${esc(s.id)}">${esc(s.id)} [${esc(s.verdict)}]</option>`).join('');
      const want = params.get('strategy');
      if (want && report.strategies.some((s) => s.id === want)) sel.value = want;
      const renderSelected = () => {
        const s = report.strategies.find((x) => x.id === sel.value) || report.strategies[0];
        if (!s) return;
        document.getElementById('robHeader').innerHTML = `
          <div style="display:flex;flex-wrap:wrap;gap:8px;align-items:center">
            <h2 style="margin:0">${esc(s.id)} — ${esc(s.name)}</h2>
            ${verdictBadge(s.verdict)}
            <span class="pill">${s.gatesPassed}/${s.gatesTotal} gates passed</span>
            ${s.strictTopicCheck ? `<span class="pill">Strict-topic check: ${fmtUsd(s.strictTopicCheck.netPnl, true)} (${s.strictTopicCheck.events} ev, ${esc(s.strictTopicCheck.verdict)})</span>` : ''}
          </div>
          <p class="small muted">${esc(s.hypothesis)}</p>`;

        // Gates table
        document.getElementById('gatesBody').innerHTML = s.gates.map((g) => `<tr>
          <td class="mono">${esc(g.id)}</td>
          <td>${esc(g.label)}</td>
          <td class="mono">${esc(g.threshold)}</td>
          <td class="mono"><b>${esc(g.value)}</b></td>
          <td>${g.pass ? '<span class="verdict pass">PASS</span>' : '<span class="verdict fail">FAIL</span>'}</td>
          <td class="src">${srcLink(FEE_PDF, 'methodology / fees')}</td>
        </tr>`).join('');

        // Stats summary table
        const bestEvTicker = s.concentration.bestEvent ? s.concentration.bestEvent.event_ticker : '—';
        const worstTopic = (s.concentration.byTopicDrop || []).slice().sort((a, b) => a.remainingNetPnl - b.remainingNetPnl)[0];
        const lotoStr = worstTopic && (s.concentration.byTopicDrop || []).length > 1
          ? `${fmtUsd(worstTopic.remainingNetPnl, true)} (drop ${esc(worstTopic.droppedTopic)})`
          : '— (≤ 1 topic)';
        const statRows = [
          ['In-sample (first 60% events)', s.split.is.events, s.split.is.netPnl === null ? '—' : fmtUsd(s.split.is.netPnl, true)],
          ['Out-of-sample (last 40% events)', s.split.oos.events, s.split.oos.netPnl === null ? '—' : fmtUsd(s.split.oos.netPnl, true)],
          ['Event bootstrap 95% CI (2,000 draws)', s.metrics.eventCount, s.boot.totalCi95Low === null ? '—' : `[${fmtUsd(s.boot.totalCi95Low, true)}, ${fmtUsd(s.boot.totalCi95High, true)}]`],
          ['Bootstrap P(net > 0)', s.metrics.eventCount, s.boot.probPositive === null ? '—' : fmtPct(s.boot.probPositive, 1)],
          ['Sign-flip permutation p (one-sided)', s.metrics.eventCount, s.perm.pOneSided === null ? '—' : s.perm.pOneSided.toFixed(4)],
          ['BH-FDR adjusted q-value (m=' + report.strategies.length + ')', s.metrics.eventCount, s.multipleTesting.fdrQ === null ? '—' : s.multipleTesting.fdrQ.toFixed(4)],
          ['Leave-one-event-out (LOEO) net', Math.max(0, s.metrics.eventCount - 1), s.concentration.loeoNet === null ? '—' : `${fmtUsd(s.concentration.loeoNet, true)} (drop ${esc(bestEvTicker)})`],
          ['Leave-one-topic-out (LOTO) worst net', s.metrics.eventCount, lotoStr],
          ['Top-1 event profit share', s.metrics.eventCount, s.concentration.topEventShare === null ? '—' : fmtPct(s.concentration.topEventShare, 1)],
          ['Events needed for 80% power (α=0.05)', s.metrics.eventCount, s.power && s.power.nRequired80Pct !== null ? String(s.power.nRequired80Pct) : '— (not positive)'],
        ];
        document.getElementById('statsBody').innerHTML = statRows.map(([k, n, v]) => `<tr>
          <td>${esc(k)}</td><td class="num">${esc(n)}</td><td class="mono">${v}</td>
          <td class="src">${srcLink(MKTS_DOCS, 'settled demo data')}</td>
        </tr>`).join('');

        // Stress matrix
        document.getElementById('stressBody').innerHTML = (s.stress || []).map((st) => `<tr>
          <td>${esc(st.label)}</td>
          <td class="num">${st.trades}</td>
          <td class="num">${st.events}</td>
          <td class="num">${fmtPct(st.fillRate, 0)}</td>
          <td class="num">${fmtPct(st.roiOnCost, 1)}</td>
          <td class="num neg">${fmtUsd(-Math.abs(st.maxDrawdown || 0), true)}</td>
          <td class="num ${clsPnl(st.netPnl)}"><b>${fmtUsd(st.netPnl, true)}</b></td>
          <td class="src">${srcLink(FEE_PDF, 'fee schedule')}</td>
        </tr>`).join('');

        // Per-topic breakdown (5 topics kept separate)
        const order = ['gas', 'elections', 'culture', 'crypto', 'golf'];
        const tMap = new Map((s.byTopic || []).map((x) => [x.topic, x]));
        document.getElementById('stratTopicBody').innerHTML = order.map((t) => {
          const r = tMap.get(t) || { trades: 0, events: 0, wins: 0, winRate: null, cost: 0, netPnl: 0, roi: null };
          return `<tr>
            <td><span class="topic-tag">${esc(t)}</span></td>
            <td class="num">${r.trades}</td>
            <td class="num">${r.events}</td>
            <td class="num">${fmtPct(r.winRate, 0)}</td>
            <td class="num ${clsPnl(r.netPnl)}">${fmtUsd(r.netPnl, true)}</td>
            <td class="num ${clsPnl(r.roi)}">${fmtPct(r.roi, 1)}</td>
            <td class="src">${srcLink(MKTS_DOCS, 'get-markets API')}</td>
          </tr>`;
        }).join('');

        // Parameter grid heatmap
        const gridEl = document.getElementById('paramGrid');
        if (s.grid && Array.isArray(s.grid.xVals) && Array.isArray(s.grid.yVals) && s.grid.cells && s.grid.cells.length) {
          const xs = s.grid.xVals, ys = s.grid.yVals;
          const byKey = new Map(s.grid.cells.map((c) => [`${c.x}|${c.y}`, c]));
          let html = `<p class="small muted">Plateau: <b>${s.grid.positiveCells}/${s.grid.testedCells}</b> tested cells profitable (${fmtPct(s.grid.plateauPct, 0)}; gate requires ≥ 60%).</p><table class="heat-table"><thead><tr><th>${esc(s.grid.yName)} \\ ${esc(s.grid.xName)}</th>${xs.map((x) => `<th>${esc(x)}</th>`).join('')}<th>Source ${srcLink(FEE_PDF, 'fees')}</th></tr></thead><tbody>`;
          for (const yv of ys) {
            html += `<tr><th>${esc(yv)}</th>`;
            for (const xv of xs) {
              const c = byKey.get(`${xv}|${yv}`);
              if (!c || c.events < 1) {
                html += `<td class="heat-empty">—</td>`;
              } else {
                const cls = c.netPnl > 0 ? 'heat-pos' : (c.netPnl < 0 ? 'heat-neg' : 'heat-zero');
                html += `<td class="${cls}" title="${c.events} events, ${c.trades} trades">${fmtUsd(c.netPnl, true)}<div style="font-size:9px;opacity:.8">${c.events}ev</div></td>`;
              }
            }
            html += `<td class="src">${srcLink(FEE_PDF, 'ref')}</td></tr>`;
          }
          html += `</tbody></table>`;
          gridEl.innerHTML = html;
        } else {
          gridEl.innerHTML = `<div class="small muted">No 2D parameter grid defined for ${esc(s.id)}.</div>`;
        }
      };
      sel.addEventListener('change', renderSelected);
      renderSelected();
    }

    // Calibration section
    const cal = report.calibration;
    renderCalibrationSvg(document.getElementById('calChart'), cal);
    const calMeta = document.getElementById('calMeta');
    if (calMeta && cal) {
      calMeta.innerHTML = `Markets scored: <b>${cal.totalMarkets}</b> · Base YES rate: <b>${fmtPct(cal.baseRate, 1)}</b> · Brier score: <b>${cal.brier ?? '—'}</b> · Climatology: <b>${cal.brierClimatology ?? '—'}</b> · Brier skill score: <b>${cal.brierSkill ?? '—'}</b>`;
    }
    const calBody = document.getElementById('calBody');
    if (calBody && cal) {
      calBody.innerHTML = (cal.bins || []).map((b) => `<tr>
        <td class="mono">${esc(b.label)}</td>
        <td class="num">${b.count}</td>
        <td class="num">${b.events}</td>
        <td class="num">${fmtPct(b.avgPred, 1)}</td>
        <td class="num">${fmtPct(b.avgOutcome, 1)}</td>
        <td class="num ${clsPnl(b.gap)}">${b.gap === null ? '—' : (b.gap > 0 ? '+' : '') + (b.gap * 100).toFixed(1) + ' pp'}</td>
        <td class="src">${srcLink(MKTS_DOCS, 'settled API')}</td>
      </tr>`).join('');
    }

    // Live-ledger forensic audit
    const audit = report.liveAudit;
    if (audit && audit.available) {
      const aSum = audit.summary;
      document.getElementById('auditKpis').innerHTML = [
        kpi('Closed trades (live desk)', String(aSum.closedTrades), `${aSum.uniqueClosedTickers} unique tickers / ${aSum.uniqueClosedEvents} events`),
        kpi('Closed P&L (gross → net)', `${fmtUsd(aSum.grossClosedPnl, true)} → ${fmtUsd(aSum.netClosedPnlAfterFees, true)}`, `Omitted taker fees: ${fmtUsd(aSum.estTakerFeesClosed)}`, 'neg'),
        kpi('Open unrealized (mark-to-last)', fmtUsd(aSum.sumUnrealizedLast, true), `${aSum.openPositions} open positions`, clsPnl(aSum.sumUnrealizedLast)),
        kpi('Open unrealized (liq. bid)', fmtUsd(aSum.sumUnrealizedBid, true), `Matched ${aSum.matchedBidCount}/${aSum.openPositions} (${aSum.zeroBidOpenCount} at $0 bid)`, clsPnl(aSum.sumUnrealizedBid)),
        kpi('Mark-to-last inflation', fmtUsd(aSum.markToLastInflation, true), `Last minus bid (apples-to-apples)`, aSum.markToLastInflation > 0 ? 'neg' : 'neu'),
      ].join('');

      document.getElementById('auditClosedBody').innerHTML = (audit.closedRepriced || []).map((t) => `<tr>
        <td>${esc(t.strategy)}</td>
        <td class="mono">${esc(t.ticker)}</td>
        <td>${esc(t.side.toUpperCase())} → ${esc(t.resolution.toUpperCase())}</td>
        <td class="num">$${t.entryPrice.toFixed(2)}</td>
        <td class="num">${t.modelSidePrice === null ? '—' : '$' + t.modelSidePrice.toFixed(2)}</td>
        <td class="num ${t.askGap >= 0.02 ? 'neg' : ''}">${t.askGap === null ? '—' : fmtUsd(t.askGap, true)}</td>
        <td class="num ${clsPnl(t.grossPnl)}">${fmtUsd(t.grossPnl, true)}</td>
        <td class="num neg">${fmtUsd(-t.estTakerFee, true)}</td>
        <td class="num ${clsPnl(t.netPnlAfterFee)}"><b>${fmtUsd(t.netPnlAfterFee, true)}</b></td>
        <td class="src">${srcLink(t.source_url, 'market')} · ${srcLink(FEE_PDF, 'fee')}</td>
      </tr>`).join('');

      document.getElementById('auditPhantomBody').innerHTML = (audit.phantomMarks || []).map((p) => `<tr>
        <td>${esc(p.strategy)}</td>
        <td class="mono">${esc(p.ticker)}</td>
        <td>${esc(p.side.toUpperCase())}</td>
        <td class="num">$${p.entryPrice.toFixed(2)}</td>
        <td class="num">$${p.markLast.toFixed(2)}</td>
        <td class="num">$${p.currentBid.toFixed(2)}</td>
        <td class="num">${p.spread === null ? '—' : '$' + p.spread.toFixed(2)}</td>
        <td class="num ${clsPnl(p.unrealizedLast)}">${fmtUsd(p.unrealizedLast, true)}</td>
        <td class="num ${clsPnl(p.unrealizedBid)}">${fmtUsd(p.unrealizedBid, true)}</td>
        <td class="num ${p.distortion > 0 ? 'neg' : 'pos'}"><b>${fmtUsd(p.distortion, true)}</b></td>
        <td class="src">${srcLink(p.source_url, 'market')}</td>
      </tr>`).join('') || `<tr><td colspan="10" class="muted">No open-position distortion ≥ $1.00.</td><td class="src">${srcLink(REPO, 'repo')}</td></tr>`;

      document.getElementById('auditConcBody').innerHTML = (audit.concentrationRows || []).map((c) => `<tr>
        <td><b>${esc(c.strategy)}</b></td>
        <td class="num">${c.openPositions}</td>
        <td class="num">${c.uniqueEvents}</td>
        <td class="mono">${esc(c.topEvent || '—')}</td>
        <td class="num">${c.topEventCount}</td>
        <td class="num ${c.topEventShare >= 0.4 ? 'neg' : ''}">${fmtPct(c.topEventShare, 1)}</td>
        <td class="src">${srcLink(c.topEvent ? `${DEMO_API}/events/${encodeURIComponent(c.topEvent)}` : REPO, 'event')}</td>
      </tr>`).join('');
    }
  }

  function renderTrades(tradesDoc, report) {
    const all = (tradesDoc && tradesDoc.trades) || [];
    const sSel = document.getElementById('trStrat');
    const tSel = document.getElementById('trTopic');
    const sideSel = document.getElementById('trSide');
    const strictCb = document.getElementById('trStrict');
    const qIn = document.getElementById('trSearch');
    const body = document.getElementById('tradesBody');
    const info = document.getElementById('tradesInfo');
    if (sSel && report) {
      sSel.innerHTML = `<option value="">All strategies</option>` + report.strategies.map((s) => `<option value="${esc(s.id)}">${esc(s.id)}</option>`).join('');
    }
    const draw = () => {
      const sv = sSel ? sSel.value : '';
      const tv = tSel ? tSel.value : '';
      const sidev = sideSel ? sideSel.value : '';
      const strictOnly = strictCb ? strictCb.checked : false;
      const q = (qIn ? qIn.value : '').trim().toUpperCase();
      const rows = all.filter((r) => {
        if (sv && r.strategy !== sv) return false;
        if (tv && r.topic !== tv) return false;
        if (sidev && r.side !== sidev) return false;
        if (strictOnly && r.topic_strict === false) return false;
        if (q && !String(r.ticker).toUpperCase().includes(q) && !String(r.event_ticker).toUpperCase().includes(q)) return false;
        return true;
      });
      if (info) info.textContent = `Showing ${Math.min(rows.length, 300)} of ${rows.length} matching trades (${all.length} stored; dataset mode: ${(tradesDoc && tradesDoc.datasetMode) || 'unknown'}).`;
      body.innerHTML = rows.slice(0, 300).map((r) => `<tr>
        <td class="small">${esc(r.strategy)}</td>
        <td class="mono">${esc(r.ticker)}</td>
        <td><span class="topic-tag">${esc(r.topic)}</span></td>
        <td>${esc(String(r.side).toUpperCase())} <span class="small dim">(${esc(r.role)})</span></td>
        <td class="num">$${Number(r.entryPrice).toFixed(3)}</td>
        <td class="num">${r.spreadAtFill == null ? '—' : '$' + Number(r.spreadAtFill).toFixed(2)}</td>
        <td class="num">$${Number(r.exitPrice).toFixed(2)}</td>
        <td class="num neg">${fmtUsd(-r.totalFee, true)}</td>
        <td class="num ${clsPnl(r.netPnl)}"><b>${fmtUsd(r.netPnl, true)}</b></td>
        <td class="small">${esc(r.exitReason)} (${esc(r.resolution)})</td>
        <td class="small mono">${fmtTs(r.entryTs)}</td>
        <td class="src">${srcLink(r.source_url, 'API')} · ${srcLink(r.kalshi_url, 'Kalshi')}</td>
      </tr>`).join('') || `<tr><td colspan="11" class="muted">No trades match the current filters.</td><td class="src">${srcLink(MKTS_DOCS, 'get-markets API')}</td></tr>`;
    };
    [sSel, tSel, sideSel, strictCb, qIn].forEach((el) => el && el.addEventListener(el.type === 'text' ? 'input' : 'change', draw));
    draw();
  }

  function renderAutomation(trader) {
    const kpis = document.getElementById('autoKpis');
    if (kpis && trader) {
      const bal = trader.reconciliation && trader.reconciliation.balance;
      kpis.innerHTML = [
        kpi('Requested mode', trader.requestedMode || 'paper', `Gate: ${esc(trader.liveGateReason)}`),
        kpi('Credentials in Actions', trader.authConfigured ? 'CONFIGURED' : 'NOT SET', trader.authConfigured ? 'Read-only reconcile enabled' : 'Secrets required for account sync', trader.authConfigured ? 'pos' : 'neu'),
        kpi('Demo V2 orders armed', trader.liveEnabled ? 'YES (DEMO ONLY)' : 'NO (BLOCKED)', `Submitted: ${trader.submittedCount}`),
        kpi('Demo balance (API)', bal && bal.balance_dollars != null ? fmtUsd(parseFloat(bal.balance_dollars)) : '— (unverified)', bal ? `Portfolio: ${fmtUsd(parseFloat(bal.portfolio_value_dollars || 0))}` : 'Blank until secrets configured'),
        kpi('Proposals / Rejected', `${trader.proposalsCount} / ${trader.rejectedCount}`, `Notional proposed: ${fmtUsd(trader.notionalProposed)}`),
      ].join('');
    }
    const pBody = document.getElementById('proposalsBody');
    if (pBody && trader) {
      pBody.innerHTML = (trader.proposals || []).map((p) => `<tr>
        <td class="mono">${esc(p.ticker)}</td>
        <td><span class="topic-tag">${esc(p.topic)}</span></td>
        <td>${esc(p.outcomeSide.toUpperCase())} (${esc(p.role)})</td>
        <td class="num">$${Number(p.limitPrice).toFixed(2)}</td>
        <td class="num">$${Number(p.spread).toFixed(2)}</td>
        <td class="num">${fmtUsd(p.estFee)}</td>
        <td class="mono">${esc(p.v2Payload.side)} @ ${esc(p.v2Payload.price)} × ${esc(p.v2Payload.count)}</td>
        <td class="src">${srcLink(p.source_url, 'market')} · ${srcLink(V2_DOCS, 'V2 docs')}</td>
      </tr>`).join('') || `<tr><td colspan="7" class="muted">No proposals generated on last run (${esc(trader.generatedIso)}).</td><td class="src">${srcLink(V2_DOCS, 'V2 docs')}</td></tr>`;
    }
    const payloadBox = document.getElementById('samplePayload');
    if (payloadBox && trader && trader.proposals && trader.proposals.length) {
      payloadBox.textContent = JSON.stringify(trader.proposals[0].v2Payload, null, 2);
    }
  }

  function renderFlagged(report) {
    const spBody = document.getElementById('spilloverBody');
    if (!spBody || !report || !report.liveAudit) return;
    const rows = report.liveAudit.spillover || [];
    spBody.innerHTML = rows.map((r) => `<tr>
      <td><span class="topic-tag">${esc(r.topic)}</span></td>
      <td class="mono">${esc(r.event_ticker)}</td>
      <td>${esc(r.title)}</td>
      <td>${esc(r.category || '—')}</td>
      <td class="small">${esc(r.reason)}</td>
      <td class="src">${srcLink(r.source_url, 'event API')}</td>
    </tr>`).join('') || `<tr><td colspan="5" class="muted">No topic-spillover events detected in latest snapshot.</td><td class="src">${srcLink(REPO, 'repo')}</td></tr>`;

    const warnBody = document.getElementById('collectorWarnBody');
    if (warnBody) {
      const ws = (report.dataset && report.dataset.collectorWarnings) || [];
      warnBody.innerHTML = ws.map((w, i) => `<tr>
        <td class="num">${i + 1}</td>
        <td class="mono small">${esc(w)}</td>
        <td class="src">${srcLink(MKTS_DOCS, 'Kalshi API')}</td>
      </tr>`).join('') || `<tr><td class="num">—</td><td class="muted">No collector warnings recorded.</td><td class="src">${srcLink(MKTS_DOCS, 'Kalshi API')}</td></tr>`;
    }
  }

  async function boot() {
    mountChrome();
    const page = document.body.getAttribute('data-page');
    const report = await loadJson('data/report.json');
    if (!report && page !== 'automation') {
      const main = document.querySelector('main');
      if (main) main.insertAdjacentHTML('afterbegin', `<div class="banner-danger">Could not load <code>data/report.json</code>. Run <code>node scripts/strategy-lab/run.mjs</code> or wait for GitHub Pages deploy.</div>`);
      return;
    }
    if (page === 'index') renderIndex(report);
    else if (page === 'hypotheses') renderHypotheses(report);
    else if (page === 'robustness') renderRobustness(report);
    else if (page === 'trades') renderTrades(await loadJson('data/trades.json'), report);
    else if (page === 'automation') renderAutomation(await loadJson('data/trader-last.json'));
    else if (page === 'flagged') renderFlagged(report);
  }

  document.addEventListener('DOMContentLoaded', boot);
})();

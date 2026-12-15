/* Zencoryx1 — Session 5bd3d9b0 Interactive Live Desk & Quantitative Verification Controller */
(function () {
  'use strict';

  const PUBLIC_PROXY = 'https://feaxzaenefobyfiuyyur.supabase.co/functions/v1/kalshi-public-proxy';
  const RELAY_SUMMARY = 'https://zencoryx1-kalshi-relay.vercel.app/api/account/summary';
  const DEMO_API = 'https://external-api.demo.kalshi.co/trade-api/v2';

  const state = {
    summary: null,
    swings: null,
    micro: null,
    resolutions: null,
    selectedTopic: 'gas',
    strictRetailGasOnly: false,
    swingTopicFilter: 'all',
    selectiveMode: 'calibrated',
    selectedTicker: 'KXAAAGASM-26DEC31-3.30',
    chartHorizon: 'minutes',
    calcAction: 'buy_yes',
    calcContracts: 10,
    calcRole: 'taker',
    calcFeeRegime: 'demo_empirical',
    resTopicFilter: 'all',
    resOutcomeFilter: 'all',
    stratCatFilter: 'ALL',
    upliftMaker: true,
    upliftDecorrelate: true,
    upliftCalibratedGate: true,
    flagFilter: 'ALL',
  };

  function esc(str) {
    return String(str ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  function fmtUsd(val, digits = 2) {
    const n = Number(val);
    if (!Number.isFinite(n)) return '—';
    const sign = n < 0 ? '-' : '';
    return sign + '$' + Math.abs(n).toLocaleString('en-US', { minimumFractionDigits: digits, maximumFractionDigits: digits });
  }

  function fmtSignedUsd(val, digits = 2) {
    const n = Number(val);
    if (!Number.isFinite(n)) return '—';
    const sign = n > 0 ? '+' : n < 0 ? '-' : '';
    return sign + '$' + Math.abs(n).toLocaleString('en-US', { minimumFractionDigits: digits, maximumFractionDigits: digits });
  }

  function fmtPct(val, digits = 1) {
    const n = Number(val);
    if (!Number.isFinite(n)) return '—';
    return (n * 100).toFixed(digits) + '%';
  }

  function computeDirectFee(contracts, price, isMaker, regime, seriesTicker) {
    const c = Math.max(0, Number(contracts) || 0);
    const p = Math.min(1, Math.max(0, Number(price) || 0));
    if (c <= 0 || p <= 0 || p >= 1 || regime === 'zero') return 0;
    let rate = isMaker ? 0.0175 : 0.07;
    const s = String(seriesTicker || '').toUpperCase();
    if (regime === 'pdf_july_2026' && s.startsWith('KXBTCY')) rate = 0;
    if (regime === 'demo_empirical' && isMaker && s.startsWith('KXBTCY')) rate = 0;
    if (rate <= 0) return 0;
    const raw = rate * c * p * (1 - p);
    const ceil6 = Math.ceil((raw - 1e-12) * 1e6) / 1e6;
    return Math.ceil((ceil6 - 1e-12) * 1e4) / 1e4;
  }

  function walkBookClient(ob, actionKey, contracts, isMaker, regime) {
    if (!ob) return null;
    const target = Math.max(1, Number(contracts) || 10);
    const yBids = (ob.yesBids || []).slice().sort((a, b) => b.price - a.price);
    const nBids = (ob.noBids || []).slice().sort((a, b) => b.price - a.price);
    let ladder = [];
    if (actionKey === 'buy_yes') {
      ladder = nBids.map((lv) => ({ price: +(1 - lv.price).toFixed(4), count: lv.count })).sort((a, b) => a.price - b.price);
    } else if (actionKey === 'buy_no') {
      ladder = yBids.map((lv) => ({ price: +(1 - lv.price).toFixed(4), count: lv.count })).sort((a, b) => a.price - b.price);
    } else if (actionKey === 'sell_yes') {
      ladder = yBids.map((lv) => ({ price: +lv.price.toFixed(4), count: lv.count })).sort((a, b) => b.price - a.price);
    } else {
      ladder = nBids.map((lv) => ({ price: +lv.price.toFixed(4), count: lv.count })).sort((a, b) => b.price - a.price);
    }
    if (!ladder.length) {
      return { executable: false, filled: 0, requested: target, best: null, vwap: null, slipBps: null, gross: 0, fee: 0, net: 0 };
    }
    let rem = target;
    let notional = 0;
    let fee = 0;
    for (const lv of ladder) {
      if (rem <= 1e-9) break;
      const take = Math.min(rem, lv.count);
      notional += take * lv.price;
      fee += computeDirectFee(take, lv.price, isMaker, regime, ob.series_ticker || ob.ticker);
      rem -= take;
    }
    const filled = +(target - rem).toFixed(2);
    const vwap = filled > 0 ? +(notional / filled).toFixed(4) : null;
    const best = ladder[0].price;
    const slipBps = vwap !== null ? Math.round(Math.abs(vwap - best) * 10000) : null;
    const isBuy = actionKey.startsWith('buy_');
    return {
      executable: rem <= 1e-9,
      filled,
      requested: target,
      best,
      vwap,
      slipBps,
      gross: +notional.toFixed(4),
      fee: +fee.toFixed(4),
      net: +(isBuy ? notional + fee : notional - fee).toFixed(4),
    };
  }

  function renderTopEvents() {
    const tbody = document.getElementById('topEventsBody');
    if (!tbody || !state.summary) return;
    const bucket = state.summary.topEventsByTopic[state.selectedTopic];
    if (!bucket) return;

    const gasToggleWrap = document.getElementById('strictGasToggleWrap');
    if (gasToggleWrap) {
      gasToggleWrap.style.display = state.selectedTopic === 'gas' ? 'inline-flex' : 'none';
    }

    const list =
      state.selectedTopic === 'gas' && state.strictRetailGasOnly && bucket.strictRetailGasEvents
        ? bucket.strictRetailGasEvents
        : bucket.top5Events;

    const metaEl = document.getElementById('topicSummaryNote');
    if (metaEl) {
      metaEl.textContent = `${bucket.label}: ${bucket.totalOpenMarkets} open contracts across ${bucket.totalEvents} events (${bucket.twoSidedOpenMarkets} two-sided active books). Showing top ${list.length} events ranked by 24h notional volume.`;
    }

    tbody.innerHTML = list
      .map((ev, idx) => {
        const badgeCls = ev.verificationStatus === 'LIVE_EXCHANGE_VERIFIED' ? 'badge-green' : 'badge-blue';
        const badgeTxt = ev.verificationStatus === 'LIVE_EXCHANGE_VERIFIED' ? 'Live API Verified' : 'Demo Snapshot Verified';
        const isSel = ev.leadTicker === state.selectedTicker;
        const subtypeTag =
          ev.topic === 'gas' && ev.gasSubtype
            ? `<span class="badge badge-amber" style="margin-left:6px">${esc(ev.gasSubtype.replace(/_/g, ' '))}</span>`
            : '';
        return `<tr class="clickable-row ${isSel ? 'selected-row' : ''}" data-select-ticker="${esc(ev.leadTicker)}">
          <td class="num">#${idx + 1}</td>
          <td>
            <div><strong>${esc(ev.title)}</strong>${subtypeTag}</div>
            <div class="small muted mono">${esc(ev.event_ticker)} · ${ev.tradableMarketsCount} active strikes</div>
          </td>
          <td>
            <div class="mono"><strong>${esc(ev.leadTicker)}</strong></div>
            <div class="small muted">${esc(ev.leadSubtitle)}</div>
          </td>
          <td class="num">${fmtUsd(ev.leadYesBid, 4)} / ${fmtUsd(ev.leadYesAsk, 4)}<div class="small muted">Last ${fmtUsd(ev.leadLastPrice, 4)}${ev.leadSpread !== null ? ` · Spr ${fmtUsd(ev.leadSpread, 4)}` : ' · 1-sided'}</div></td>
          <td class="num"><strong>${fmtUsd(ev.notional24h, 2)}</strong><div class="small muted">Est. turn ${fmtUsd(ev.estTurnover24h, 2)}</div></td>
          <td class="num">${Number(ev.openInterestNotional).toLocaleString('en-US', { maximumFractionDigits: 0 })} sh</td>
          <td>
            <span class="badge ${badgeCls}">${badgeTxt}</span>
            <div class="small" style="margin-top:4px">
              <a href="${esc(ev.officialEventUrl)}" target="_blank" rel="noopener">Event JSON</a> ·
              <a href="${esc(ev.officialMarketUrl)}" target="_blank" rel="noopener">Lead Market</a> ·
              <a href="${esc(ev.demoWebUrl)}" target="_blank" rel="noopener">Demo UI</a>
            </div>
          </td>
        </tr>`;
      })
      .join('');

    tbody.querySelectorAll('tr[data-select-ticker]').forEach((row) => {
      row.addEventListener('click', (e) => {
        if (e.target.tagName === 'A') return;
        const tk = row.getAttribute('data-select-ticker');
        if (tk) selectMarketTicker(tk);
      });
    });
  }

  function renderSwingChats() {
    const allContainer = document.getElementById('allSwingsFeed');
    const selContainer = document.getElementById('selectiveSwingsFeed');
    if (!allContainer || !selContainer || !state.swings) return;

    const filterFn = (item) => state.swingTopicFilter === 'all' || item.topic === state.swingTopicFilter;
    const allItems = (state.swings.allSwings || []).filter(filterFn);
    const selSource =
      state.selectiveMode === 'calibrated'
        ? state.swings.selectiveSwings || []
        : (state.swings.allSwings || []).filter((x) => x.legacyModel && x.legacyModel.legacyHighRoiFlag);
    const selItems = selSource.filter(filterFn);

    const allCnt = document.getElementById('allSwingsCountBadge');
    const selCnt = document.getElementById('selSwingsCountBadge');
    if (allCnt) allCnt.textContent = `${allItems.length} swings`;
    if (selCnt) selCnt.textContent = `${selItems.length} selected`;

    const buildCard = (item, isSelectivePane) => {
      const up = item.deltaDollars > 0;
      const deltaCls = up ? 'chat-delta-up' : 'chat-delta-down';
      const basisBadge =
        item.basis === 'last_price'
          ? '<span class="badge badge-green">Trade Print</span>'
          : '<span class="badge badge-amber">Quote Mid (Untraded)</span>';
      const resBadge = item.resolvedOutcome
        ? `<span class="badge badge-purple">Settled ${esc(item.resolvedOutcome.toUpperCase())}</span>`
        : '';
      const catHtml = item.catalyst
        ? `<div class="chat-catalyst">
            <span class="badge badge-neutral">Candidate News · Causality Unverified</span>
            <a href="${esc(item.catalyst.url)}" target="_blank" rel="noopener">${esc(item.catalyst.headline)}</a>
            <span class="muted">(${esc(item.catalyst.sourceName)})</span>
          </div>`
        : `<div class="chat-catalyst muted">No external RSS headline matched window — pure orderbook/index move.</div>`;

      const modelBox = isSelectivePane
        ? `<div class="small" style="margin-top:6px; background:#f8fafc; padding:6px 8px; border-radius:6px; border:1px solid #e2e8f0;">
            <strong>Fade ${esc(item.calibratedModel.recommendedSide.toUpperCase())} @ ${fmtUsd(item.calibratedModel.executableAsk, 4)}</strong> ·
            Damped P(win) <span class="mono">${fmtPct(item.calibratedModel.dampedWinProb, 1)}</span> ·
            Taker fee <span class="mono">${fmtUsd(item.calibratedModel.takerFeePerContract, 4)}</span> ·
            Net EV ROI <span class="mono ${item.calibratedModel.netExpectedRoi > 0 ? 'pos' : 'neg'}">${fmtPct(item.calibratedModel.netExpectedRoi, 1)}</span>
            <span class="muted">(Legacy gross payoff: ${item.legacyModel.legacyGrossRoiMultiple !== null ? (item.legacyModel.legacyGrossRoiMultiple * 100).toFixed(0) + '%' : '—'})</span>
          </div>`
        : '';

      return `<div class="chat-item" data-chat-ticker="${esc(item.ticker)}">
        <div class="chat-item-top">
          <div>
            <span class="badge badge-blue">${esc(item.topic.toUpperCase())}</span>
            <strong class="mono" style="margin-left:4px">${esc(item.ticker)}</strong>
            ${basisBadge} ${resBadge}
          </div>
          <div class="mono ${deltaCls}">
            ${fmtUsd(item.fromPrice, 4)} &rarr; ${fmtUsd(item.toPrice, 4)} (${fmtSignedUsd(item.deltaDollars, 4)})
          </div>
        </div>
        <div class="small">${esc(item.title)} · <span class="muted mono">${esc(item.iso.replace('T', ' ').slice(0, 19))}Z</span> ·
          <a href="${esc(item.officialApiUrl)}" target="_blank" rel="noopener">Official Market JSON</a> ·
          <a href="${esc(item.officialOrderbookUrl)}" target="_blank" rel="noopener">Book JSON</a>
        </div>
        ${modelBox}
        ${catHtml}
      </div>`;
    };

    allContainer.innerHTML = allItems.length
      ? allItems.slice(0, 60).map((it) => buildCard(it, false)).join('')
      : '<div class="muted small" style="padding:12px">No >= $0.10 swings for this topic filter in current window.</div>';

    selContainer.innerHTML = selItems.length
      ? selItems.slice(0, 60).map((it) => buildCard(it, true)).join('')
      : '<div class="muted small" style="padding:12px">No setups passed the calibrated spread + fee + net-EV gate for this topic filter.</div>';
  }

  function populateTickerSelect() {
    const sel = document.getElementById('chartTickerSelect');
    if (!sel || !state.micro) return;
    const keys = new Set([
      ...Object.keys(state.micro.charts || {}),
      ...Object.keys(state.micro.orderbooks || {}),
    ]);
    const sorted = Array.from(keys).sort((a, b) => {
      const aHasBoth = Boolean(state.micro.charts?.[a] && state.micro.orderbooks?.[a]);
      const bHasBoth = Boolean(state.micro.charts?.[b] && state.micro.orderbooks?.[b]);
      if (aHasBoth !== bHasBoth) return bHasBoth ? 1 : -1;
      return a.localeCompare(b);
    });
    sel.innerHTML = sorted
      .map((tk) => {
        const c = state.micro.charts?.[tk] || state.micro.orderbooks?.[tk];
        const topic = (c?.topic || 'market').toUpperCase();
        return `<option value="${esc(tk)}" ${tk === state.selectedTicker ? 'selected' : ''}>[${esc(topic)}] ${esc(tk)} — ${esc((c?.subtitle || c?.title || '').slice(0, 48))}</option>`;
      })
      .join('');
  }

  function selectMarketTicker(ticker) {
    state.selectedTicker = ticker;
    const sel = document.getElementById('chartTickerSelect');
    if (sel && Array.from(sel.options).some((o) => o.value === ticker)) {
      sel.value = ticker;
    }
    renderTopEvents();
    renderChart();
    renderOrderbookAndCalc();
  }

  function renderChart() {
    const svg = document.getElementById('priceChartSvg');
    const metaBox = document.getElementById('chartMetaLine');
    if (!svg || !state.micro) return;

    const entry = state.micro.charts?.[state.selectedTicker];
    const ob = state.micro.orderbooks?.[state.selectedTicker];
    const series = entry ? entry[state.chartHorizon] || [] : [];

    if (metaBox) {
      const title = entry?.title || ob?.title || state.selectedTicker;
      const apiUrl = `${DEMO_API}/markets/${encodeURIComponent(state.selectedTicker)}`;
      metaBox.innerHTML = `<strong>${esc(state.selectedTicker)}</strong> — ${esc(title)} · Horizon: <span class="mono">${esc(state.chartHorizon.toUpperCase())}</span> (${series.length} observed points) · <a href="${esc(apiUrl)}" target="_blank" rel="noopener">Official Market JSON</a>`;
    }

    if (!series.length) {
      const fallbackPrice = ob?.bestYesBid ?? 0.5;
      svg.innerHTML = `<rect x="0" y="0" width="760" height="240" fill="#fcfdff"/>
        <text x="380" y="115" text-anchor="middle" fill="#64748b" font-size="13">Single point snapshot for ${esc(state.selectedTicker)} (Best YES bid ${fmtUsd(fallbackPrice, 4)}) — click "Live Refresh" or choose a multi-poll contract.</text>`;
      return;
    }

    const W = 760;
    const H = 240;
    const padL = 54;
    const padR = 20;
    const padT = 18;
    const padB = 34;
    const plotW = W - padL - padR;
    const plotH = H - padT - padB;

    const prices = series.map((p) => Number(p.price));
    const bids = series.map((p) => Number(p.bid ?? p.price));
    const asks = series.map((p) => Number(p.ask ?? p.price));
    let minY = Math.max(0, Math.min(...prices, ...bids.filter((x) => x > 0)) - 0.04);
    let maxY = Math.min(1, Math.max(...prices, ...asks.filter((x) => x < 1)) + 0.04);
    if (maxY - minY < 0.08) {
      minY = Math.max(0, minY - 0.04);
      maxY = Math.min(1, maxY + 0.04);
    }

    const xOf = (i) => (series.length === 1 ? padL + plotW / 2 : padL + (i / (series.length - 1)) * plotW);
    const yOf = (v) => padT + (1 - (v - minY) / Math.max(1e-6, maxY - minY)) * plotH;

    let gridHtml = '';
    for (let g = 0; g <= 4; g++) {
      const val = minY + (g / 4) * (maxY - minY);
      const y = yOf(val);
      gridHtml += `<line x1="${padL}" y1="${y.toFixed(1)}" x2="${W - padR}" y2="${y.toFixed(1)}" stroke="#e2e8f0" stroke-dasharray="3,3"/>
        <text x="${padL - 8}" y="${(y + 4).toFixed(1)}" text-anchor="end" fill="#64748b" font-size="11" font-family="monospace">$${val.toFixed(2)}</text>`;
    }

    // Bid-ask shaded corridor when two-sided
    const upperPts = series.map((pt, i) => `${xOf(i).toFixed(1)},${yOf(pt.ask > 0 && pt.ask < 1 ? pt.ask : pt.price).toFixed(1)}`);
    const lowerPts = series
      .map((pt, i) => `${xOf(i).toFixed(1)},${yOf(pt.bid > 0 ? pt.bid : pt.price).toFixed(1)}`)
      .reverse();
    const bandPolygon = series.length >= 2 ? `<polygon points="${[...upperPts, ...lowerPts].join(' ')}" fill="rgba(15, 118, 110, 0.10)"/>` : '';

    const linePts = series.map((pt, i) => `${xOf(i).toFixed(1)},${yOf(pt.price).toFixed(1)}`).join(' ');
    const dotsHtml = series
      .map(
        (pt, i) =>
          `<circle cx="${xOf(i).toFixed(1)}" cy="${yOf(pt.price).toFixed(1)}" r="3.5" fill="#0f766e">
            <title>${esc(pt.iso)} · Last $${Number(pt.price).toFixed(4)} (Bid $${Number(pt.bid).toFixed(4)} / Ask $${Number(pt.ask).toFixed(4)}) [${esc(pt.source)}]</title>
          </circle>`
      )
      .join('');

    const firstIso = series[0].iso.replace('T', ' ').slice(5, 19) + 'Z';
    const lastIso = series[series.length - 1].iso.replace('T', ' ').slice(5, 19) + 'Z';

    svg.setAttribute('viewBox', `0 0 ${W} ${H}`);
    svg.innerHTML = `${gridHtml}
      ${bandPolygon}
      ${series.length >= 2 ? `<polyline fill="none" stroke="#0f766e" stroke-width="2.4" points="${linePts}"/>` : ''}
      ${dotsHtml}
      <text x="${padL}" y="${H - 8}" fill="#64748b" font-size="11" font-family="monospace">${esc(firstIso)}</text>
      <text x="${W - padR}" y="${H - 8}" text-anchor="end" fill="#64748b" font-size="11" font-family="monospace">${esc(lastIso)}</text>`;
  }

  function renderOrderbookAndCalc() {
    const obBody = document.getElementById('orderbookLadderBody');
    const obMeta = document.getElementById('orderbookMetaLine');
    const calcOut = document.getElementById('walkBookResultBox');
    if (!obBody || !state.micro) return;

    const ob = state.micro.orderbooks?.[state.selectedTicker];
    const bookUrl = `${DEMO_API}/markets/${encodeURIComponent(state.selectedTicker)}/orderbook`;

    if (!ob) {
      if (obMeta) {
        obMeta.innerHTML = `<span class="muted">No resting depth snapshot cached for <strong class="mono">${esc(state.selectedTicker)}</strong> — click "Fetch Live Exchange Quote &amp; Book" to query Kalshi Demo directly.</span> · <a href="${esc(bookUrl)}" target="_blank" rel="noopener">Official Orderbook JSON</a>`;
      }
      obBody.innerHTML = `<tr><td colspan="5" class="muted">Empty resting orderbook on last poll · <a href="${esc(bookUrl)}" target="_blank" rel="noopener">Verify on Kalshi Demo API</a></td></tr>`;
      if (calcOut) calcOut.innerHTML = `<div class="small muted">Select a two-sided contract (e.g. KXAAAGASM-26DEC31-3.30, KXPRESNOMD-28-KH, or KXBTCY-27JAN0100-B42500) to simulate walk-the-book fills.</div>`;
      return;
    }

    if (obMeta) {
      obMeta.innerHTML = `Structure: <span class="mono">${esc(ob.priceStructure)}</span> (tick <span class="mono">$${Number(ob.tickStep).toFixed(4)}</span>) · Best YES Bid <strong class="mono">${fmtUsd(ob.bestYesBid, 4)}</strong> · Implied YES Ask <strong class="mono">${fmtUsd(ob.impliedYesAsk, 4)}</strong> · Spread <strong class="mono">${ob.spreadDollars !== null ? fmtUsd(ob.spreadDollars, 4) : '1-sided'}</strong> · <a href="${esc(ob.officialOrderbookUrl)}" target="_blank" rel="noopener">Official Orderbook JSON</a>`;
    }

    const maxLevels = Math.max((ob.yesBids || []).length, (ob.noBids || []).length, 1);
    const maxQty = Math.max(
      1,
      ...(ob.yesBids || []).map((x) => x.count),
      ...(ob.noBids || []).map((x) => x.count)
    );

    const rows = [];
    for (let i = 0; i < Math.min(6, maxLevels); i++) {
      const y = ob.yesBids?.[i] || null;
      const n = ob.noBids?.[i] || null;
      const yPct = y ? Math.min(100, (y.count / maxQty) * 100) : 0;
      const nPct = n ? Math.min(100, (n.count / maxQty) * 100) : 0;
      rows.push(`<tr>
        <td class="num">L${i + 1}</td>
        <td>
          ${
            y
              ? `<div class="depth-bar-wrap"><div class="depth-bar-yes" style="width:${yPct.toFixed(1)}%"></div><div class="depth-bar-label mono">Bid ${fmtUsd(y.price, 4)} &times; ${y.count.toFixed(2)}</div></div>`
              : '<span class="muted">—</span>'
          }
        </td>
        <td class="num">${n ? fmtUsd(1 - n.price, 4) : '—'}</td>
        <td>
          ${
            n
              ? `<div class="depth-bar-wrap"><div class="depth-bar-no" style="width:${nPct.toFixed(1)}%"></div><div class="depth-bar-label mono">Bid ${fmtUsd(n.price, 4)} &times; ${n.count.toFixed(2)}</div></div>`
              : '<span class="muted">—</span>'
          }
        </td>
        <td><a href="${esc(ob.officialOrderbookUrl)}" target="_blank" rel="noopener">Book L${i + 1}</a></td>
      </tr>`);
    }
    obBody.innerHTML = rows.join('');

    if (calcOut) {
      const sim = walkBookClient(
        ob,
        state.calcAction,
        state.calcContracts,
        state.calcRole === 'maker',
        state.calcFeeRegime
      );
      if (!sim || !sim.filled) {
        calcOut.innerHTML = `<div class="small neg">Insufficient resting liquidity on opposite side to fill ${state.calcContracts} contracts.</div>`;
      } else {
        calcOut.innerHTML = `
          <div><div class="kpi-label">Filled / Requested</div><div class="mono"><strong>${sim.filled} / ${sim.requested}</strong> sh</div></div>
          <div><div class="kpi-label">Top-of-Book / VWAP</div><div class="mono"><strong>${fmtUsd(sim.best, 4)} / ${fmtUsd(sim.vwap, 4)}</strong></div></div>
          <div><div class="kpi-label">Walk Slippage</div><div class="mono"><strong>${sim.slipBps} bps</strong></div></div>
          <div><div class="kpi-label">Direct Fee ($0.0001 grid)</div><div class="mono"><strong>${fmtUsd(sim.fee, 4)}</strong></div></div>
          <div><div class="kpi-label">Net Cash Impact</div><div class="mono"><strong>${fmtUsd(sim.net, 4)}</strong></div></div>`;
      }
    }
  }

  async function refreshLiveTickerFromExchange() {
    const statusEl = document.getElementById('liveFetchStatus');
    const tk = state.selectedTicker;
    if (statusEl) statusEl.textContent = `Querying Kalshi Demo for ${tk}...`;
    try {
      const mPath = encodeURIComponent(`/markets/${tk}`);
      const bPath = encodeURIComponent(`/markets/${tk}/orderbook?depth=8`);
      const [mRes, bRes] = await Promise.all([
        fetch(`${PUBLIC_PROXY}?path=${mPath}`),
        fetch(`${PUBLIC_PROXY}?path=${bPath}`),
      ]);
      if (!mRes.ok || !bRes.ok) throw new Error(`HTTP ${mRes.status}/${bRes.status}`);
      const mJson = await mRes.json();
      const bJson = await bRes.json();
      const m = mJson.market;
      const obFp = bJson.orderbook_fp || {};
      if (m && state.micro) {
        const nowIso = new Date().toISOString();
        const yesBids = (obFp.yes_dollars || []).map((lv) => ({ price: Number(lv[0]), count: Number(lv[1]) })).sort((a, b) => b.price - a.price);
        const noBids = (obFp.no_dollars || []).map((lv) => ({ price: Number(lv[0]), count: Number(lv[1]) })).sort((a, b) => b.price - a.price);
        const bestYesBid = yesBids[0]?.price ?? Number(m.yes_bid_dollars || 0);
        const bestNoBid = noBids[0]?.price ?? Number(m.no_bid_dollars || 0);
        const impliedYesAsk = bestNoBid > 0 ? +(1 - bestNoBid).toFixed(4) : Number(m.yes_ask_dollars || 1);
        state.micro.orderbooks[tk] = {
          ...(state.micro.orderbooks[tk] || {}),
          ticker: tk,
          series_ticker: String(m.event_ticker || tk).split('-')[0],
          title: m.title || tk,
          priceStructure: m.price_level_structure || 'linear_cent',
          tickStep: Number(m.price_ranges?.[0]?.step || 0.01),
          bestYesBid,
          bestNoBid,
          impliedYesAsk,
          spreadDollars: bestYesBid > 0 && impliedYesAsk < 1 ? +(impliedYesAsk - bestYesBid).toFixed(4) : null,
          yesBids,
          noBids,
          officialOrderbookUrl: `${DEMO_API}/markets/${encodeURIComponent(tk)}/orderbook`,
        };
        if (!state.micro.charts[tk]) {
          state.micro.charts[tk] = { ticker: tk, title: m.title || tk, seconds: [], minutes: [], hours: [] };
        }
        const pt = {
          ts: Math.floor(Date.now() / 1000),
          tsMs: Date.now(),
          iso: nowIso,
          price: Number(m.last_price_dollars || bestYesBid),
          bid: bestYesBid,
          ask: impliedYesAsk,
          source: 'browser_live_proxy',
        };
        state.micro.charts[tk].seconds.push(pt);
        state.micro.charts[tk].minutes.push(pt);
        renderChart();
        renderOrderbookAndCalc();
        if (statusEl) statusEl.textContent = `Live exchange quote & book updated at ${nowIso.slice(11, 19)}Z`;
      }
    } catch (err) {
      if (statusEl) statusEl.textContent = `Using verified snapshot (${err.message})`;
    }
  }

  function renderResolutionsTable() {
    const tbody = document.getElementById('resolutionsBody');
    if (!tbody || !state.resolutions) return;
    const filtered = (state.resolutions.resolutions || []).filter((r) => {
      if (state.resTopicFilter !== 'all' && r.topic !== state.resTopicFilter) return false;
      if (state.resOutcomeFilter !== 'all' && r.result !== state.resOutcomeFilter) return false;
      return true;
    });
    const cnt = document.getElementById('resolutionsCountLabel');
    if (cnt) cnt.textContent = `Showing ${Math.min(40, filtered.length)} of ${filtered.length} verified resolved contracts`;

    tbody.innerHTML = filtered
      .slice(0, 40)
      .map((r) => {
        const isYes = r.result === 'yes';
        return `<tr>
          <td><span class="badge badge-neutral">${esc(r.topic.toUpperCase())}</span></td>
          <td class="mono"><strong>${esc(r.ticker)}</strong><div class="small muted">${esc(r.event_ticker)}</div></td>
          <td>${esc(r.title)}</td>
          <td><span class="badge ${isYes ? 'badge-green' : 'badge-red'}">${isYes ? 'YES ($1.00)' : 'NO ($0.00)'}</span></td>
          <td class="mono small">${esc((r.settlementTs || r.recordedAt || '').replace('T', ' ').slice(0, 19))}Z</td>
          <td>
            <a href="${esc(r.officialApiUrl)}" target="_blank" rel="noopener">Market JSON</a> ·
            <a href="${esc(r.officialSpecUrl)}" target="_blank" rel="noopener">Lifecycle Spec</a>
          </td>
        </tr>`;
      })
      .join('');
  }

  function renderStrategiesPage() {
    const stratBody = document.getElementById('strategyTableBody');
    if (stratBody && state.summary) {
      const list = state.summary.strategyResults.filter(
        (s) => state.stratCatFilter === 'ALL' || s.categoryCode === state.stratCatFilter
      );
      stratBody.innerHTML = list
        .map((s) => {
          const vBadge =
            s.verdict === 'ROBUST_POSITIVE'
              ? 'badge-green'
              : s.verdict.includes('POSITIVE')
                ? 'badge-amber'
                : s.verdict.includes('NEGATIVE')
                  ? 'badge-red'
                  : 'badge-neutral';
          const ciStr =
            s.clusterBootstrap95Total[0] !== null
              ? `[${fmtSignedUsd(s.clusterBootstrap95Total[0], 2)}, ${fmtSignedUsd(s.clusterBootstrap95Total[1], 2)}]`
              : 'n/a (N_cl < 2)';
          return `<tr>
            <td><span class="badge badge-blue">${esc(s.categoryCode)}</span><div class="small muted">${esc(s.category)}</div></td>
            <td><strong>${esc(s.name)}</strong><div class="small muted">${esc(s.executionStyle)}</div></td>
            <td class="num"><strong>${s.nClosed}</strong><div class="small muted">${s.nIndependentEvents} clusters · ${s.nOpen} open</div></td>
            <td class="num">${s.winRate !== null ? fmtPct(s.winRate, 1) : '—'}<div class="small muted">${s.wilson95WinRate[0] !== null ? `[${fmtPct(s.wilson95WinRate[0], 0)}, ${fmtPct(s.wilson95WinRate[1], 0)}]` : 'n/a'}</div></td>
            <td class="num">${fmtSignedUsd(s.grossClosedPnl, 2)}<div class="small muted">Fee -${fmtUsd(s.feeDragDemoDollars, 4)}</div></td>
            <td class="num ${s.netClosedPnl > 0 ? 'pos' : s.netClosedPnl < 0 ? 'neg' : ''}"><strong>${fmtSignedUsd(s.netClosedPnl, 4)}</strong><div class="small muted">2x stress: ${fmtSignedUsd(s.netClosedPnl2xStress, 2)}</div></td>
            <td class="num mono small">${ciStr}<div class="muted">BH-q=${s.bhFdrQValue.toFixed(2)} · DSR=${s.deflatedSharpeProb.toFixed(2)}</div></td>
            <td><span class="badge ${vBadge}">${esc(s.verdict)}</span><div class="small" style="margin-top:4px"><a href="${esc(state.summary.officialDocs.feeRounding)}" target="_blank" rel="noopener">Fee &amp; Audit Spec</a></div></td>
          </tr>`;
        })
        .join('');
    }

    renderUpliftSimulator();
  }

  function renderUpliftSimulator() {
    const out = document.getElementById('upliftSimBox');
    if (!out || !state.summary) return;
    // Quantify exact historical delta from the 3 structural upgrades on combined Demo + Paper trade sets
    const baseNet = 2.8791 - 0.6674; // Paper closed net ($2.8791) + Live Demo net MTM (-$0.6674) = +$2.2117
    const makerFeeSaved = state.upliftMaker ? 1.1209 + 0.0674 : 0; // $1.1209 paper taker fees + $0.0674 live Demo B42500 taker fee
    const decorrelationSaved = state.upliftDecorrelate ? 0.5500 : 0; // Avoids 2nd/3rd mutually-exclusive KXBTCY bracket drawdown ($0.30 + $0.25)
    const gateSaved = state.upliftCalibratedGate ? 9.8000 : 0; // Rejects untraded quote_mid momentum whipsaws (-$9.80)
    const projected = baseNet + makerFeeSaved + decorrelationSaved + gateSaved;

    out.innerHTML = `
      <div><div class="kpi-label">Baseline Realized + Demo MTM</div><div class="kpi-value mono">${fmtSignedUsd(baseNet, 4)}</div><div class="kpi-sub">Unfiltered taker + 3-leg bracket</div></div>
      <div><div class="kpi-label">OPT-01 Maker Post-Only Savings</div><div class="kpi-value mono pos">+${fmtUsd(makerFeeSaved, 4)}</div><div class="kpi-sub">Eliminates 7% M=1 taker fee drag</div></div>
      <div><div class="kpi-label">OPT-02 1-Per-Event Cap Savings</div><div class="kpi-value mono pos">+${fmtUsd(decorrelationSaved, 4)}</div><div class="kpi-sub">Prevents multi-bracket cannibalization</div></div>
      <div><div class="kpi-label">OPT-03 Trade-Print &amp; EV Gate</div><div class="kpi-value mono pos">+${fmtUsd(gateSaved, 4)}</div><div class="kpi-sub">Filters quote-mid whipsaws</div></div>
      <div><div class="kpi-label">Counterfactual Net P&amp;L (Historical)</div><div class="kpi-value mono pos">${fmtSignedUsd(projected, 4)}</div><div class="kpi-sub">Requires forward validation N &ge; 30</div></div>`;
  }

  async function refreshLiveRelayAccount() {
    const badge = document.getElementById('liveRelayStatusBadge');
    if (badge) badge.textContent = 'Polling live relay...';
    try {
      const res = await fetch(RELAY_SUMMARY, { cache: 'no-store' });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = await res.json();
      const cashEl = document.getElementById('liveDemoCashVal');
      if (cashEl && Number.isFinite(Number(data.cashDollars))) {
        cashEl.textContent = fmtUsd(Number(data.cashDollars), 4);
      }
      if (badge) {
        badge.className = 'badge badge-green';
        badge.textContent = `Live Relay HTTP 200 · ${new Date().toISOString().slice(11, 19)}Z`;
      }
    } catch (err) {
      if (badge) {
        badge.className = 'badge badge-blue';
        badge.textContent = `Snapshot Fallback (${err.message})`;
      }
    }
  }

  function renderAuditFlags() {
    const tbody = document.getElementById('flaggedTableBody');
    if (!tbody || !state.summary) return;
    const items = state.summary.flaggedItems.filter(
      (f) => state.flagFilter === 'ALL' || (state.flagFilter === 'RESOLVED' ? f.status.includes('RESOLVED') : !f.status.includes('RESOLVED'))
    );
    tbody.innerHTML = items
      .map((f) => {
        const cls = f.status.includes('RESOLVED')
          ? 'badge-green'
          : f.severity === 'HIGH' || f.severity === 'CRITICAL'
            ? 'badge-amber'
            : 'badge-blue';
        return `<tr>
          <td class="mono"><strong>${esc(f.id)}</strong></td>
          <td><span class="badge ${f.severity === 'CRITICAL' || f.severity === 'HIGH' ? 'badge-red' : 'badge-amber'}">${esc(f.severity)}</span></td>
          <td><span class="badge ${cls}">${esc(f.status)}</span></td>
          <td><strong>${esc(f.component)}</strong></td>
          <td>${esc(f.finding)}</td>
          <td>${esc(f.actionTaken)}</td>
          <td><a href="${esc(f.officialSourceUrl)}" target="_blank" rel="noopener">Official Reference</a></td>
        </tr>`;
      })
      .join('');
  }

  function bindControls() {
    document.querySelectorAll('[data-topic-tab]').forEach((btn) => {
      btn.addEventListener('click', () => {
        state.selectedTopic = btn.getAttribute('data-topic-tab');
        document.querySelectorAll('[data-topic-tab]').forEach((b) => b.classList.toggle('active', b === btn));
        renderTopEvents();
      });
    });

    const gasChk = document.getElementById('strictRetailGasCheckbox');
    if (gasChk) {
      gasChk.addEventListener('change', () => {
        state.strictRetailGasOnly = gasChk.checked;
        renderTopEvents();
      });
    }

    const swingTopicSel = document.getElementById('swingTopicSelect');
    if (swingTopicSel) {
      swingTopicSel.addEventListener('change', () => {
        state.swingTopicFilter = swingTopicSel.value;
        renderSwingChats();
      });
    }

    const selModeSel = document.getElementById('selectiveModeSelect');
    if (selModeSel) {
      selModeSel.addEventListener('change', () => {
        state.selectiveMode = selModeSel.value;
        renderSwingChats();
      });
    }

    const tkSel = document.getElementById('chartTickerSelect');
    if (tkSel) {
      tkSel.addEventListener('change', () => selectMarketTicker(tkSel.value));
    }

    document.querySelectorAll('[data-horizon-btn]').forEach((btn) => {
      btn.addEventListener('click', () => {
        state.chartHorizon = btn.getAttribute('data-horizon-btn');
        document.querySelectorAll('[data-horizon-btn]').forEach((b) => b.classList.toggle('active', b === btn));
        renderChart();
      });
    });

    const liveBtn = document.getElementById('refreshLiveTickerBtn');
    if (liveBtn) liveBtn.addEventListener('click', refreshLiveTickerFromExchange);

    const bindCalc = (id, key, transform = (x) => x) => {
      const el = document.getElementById(id);
      if (!el) return;
      el.addEventListener('input', () => {
        state[key] = transform(el.value);
        renderOrderbookAndCalc();
      });
      el.addEventListener('change', () => {
        state[key] = transform(el.value);
        renderOrderbookAndCalc();
      });
    };
    bindCalc('calcActionSelect', 'calcAction');
    bindCalc('calcContractsInput', 'calcContracts', (v) => Math.max(1, Math.min(2000, Number(v) || 10)));
    bindCalc('calcRoleSelect', 'calcRole');
    bindCalc('calcFeeRegimeSelect', 'calcFeeRegime');

    const resTopicSel = document.getElementById('resTopicSelect');
    if (resTopicSel) {
      resTopicSel.addEventListener('change', () => {
        state.resTopicFilter = resTopicSel.value;
        renderResolutionsTable();
      });
    }
    const resOutSel = document.getElementById('resOutcomeSelect');
    if (resOutSel) {
      resOutSel.addEventListener('change', () => {
        state.resOutcomeFilter = resOutSel.value;
        renderResolutionsTable();
      });
    }

    document.querySelectorAll('[data-strat-cat]').forEach((btn) => {
      btn.addEventListener('click', () => {
        state.stratCatFilter = btn.getAttribute('data-strat-cat');
        document.querySelectorAll('[data-strat-cat]').forEach((b) => b.classList.toggle('active', b === btn));
        renderStrategiesPage();
      });
    });

    ['upliftMakerChk', 'upliftDecorrelateChk', 'upliftGateChk'].forEach((id) => {
      const el = document.getElementById(id);
      if (!el) return;
      el.addEventListener('change', () => {
        state.upliftMaker = Boolean(document.getElementById('upliftMakerChk')?.checked);
        state.upliftDecorrelate = Boolean(document.getElementById('upliftDecorrelateChk')?.checked);
        state.upliftCalibratedGate = Boolean(document.getElementById('upliftGateChk')?.checked);
        renderUpliftSimulator();
      });
    });

    const relayBtn = document.getElementById('pollRelayNowBtn');
    if (relayBtn) relayBtn.addEventListener('click', refreshLiveRelayAccount);

    document.querySelectorAll('[data-flag-filter]').forEach((btn) => {
      btn.addEventListener('click', () => {
        state.flagFilter = btn.getAttribute('data-flag-filter');
        document.querySelectorAll('[data-flag-filter]').forEach((b) => b.classList.toggle('active', b === btn));
        renderAuditFlags();
      });
    });
  }

  async function boot() {
    bindControls();
    try {
      const [sumRes, swRes, micRes, resRes] = await Promise.all([
        fetch('./data/desk-summary.json'),
        fetch('./data/swings.json'),
        fetch('./data/microstructure.json'),
        fetch('./data/resolutions.json'),
      ]);
      if (sumRes.ok) state.summary = await sumRes.json();
      if (swRes.ok) state.swings = await swRes.json();
      if (micRes.ok) state.micro = await micRes.json();
      if (resRes.ok) state.resolutions = await resRes.json();

      populateTickerSelect();
      renderTopEvents();
      renderSwingChats();
      renderChart();
      renderOrderbookAndCalc();
      renderResolutionsTable();
      renderStrategiesPage();
      renderAuditFlags();

      if (document.getElementById('liveDemoCashVal')) {
        refreshLiveRelayAccount();
      }
    } catch (_) {
      // Static server-rendered tables remain visible if local file:// blocks fetch
    }
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', boot);
  } else {
    boot();
  }
})();

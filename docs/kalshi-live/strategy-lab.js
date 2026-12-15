/* Zencoryx1 — Interactive Strategy Hypothesis Lab & 7-Axis Robustness Critique UI.
 * Pure vanilla JS + Canvas (zero CDN deps). Reads ./data/strategy-lab.json.
 */
(function () {
  'use strict';

  const $ = (sel) => document.querySelector(sel);
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const safeUrl = (u) => (/^https?:\/\//i.test(String(u || '')) ? String(u) : '');
  const fmtUsd = (v, d = 2) => {
    const x = Number(v);
    if (!Number.isFinite(x)) return '—';
    return (x < 0 ? '−$' : '$') + Math.abs(x).toFixed(d);
  };
  const fmtSignedUsd = (v, d = 2) => {
    const x = Number(v);
    if (!Number.isFinite(x)) return '—';
    return (x > 0 ? '+$' : x < 0 ? '−$' : '$') + Math.abs(x).toFixed(d);
  };
  const fmtPct = (v, d = 1) => (v == null || !Number.isFinite(Number(v)) ? '—' : (Number(v) * 100).toFixed(d) + '%');
  const verdictTag = (v) => {
    const cls = v === 'ROBUST' ? 'up' : v === 'PROMISING_LOW_N' ? 'hi' : v === 'REJECTED' ? 'down' : '';
    return `<span class="tag ${cls}">${esc(v)}</span>`;
  };
  const pnlCls = (v) => (Number(v) > 0 ? 'up' : Number(v) < 0 ? 'down' : 'flat');

  let LAB = null;

  function drawEquity(canvas, h) {
    if (!canvas) return;
    const curve = (h.baseline && h.baseline.equityCurve) || [];
    const dpr = window.devicePixelRatio || 1;
    const cssW = canvas.clientWidth || 560;
    const cssH = canvas.clientHeight || 300;
    canvas.width = Math.round(cssW * dpr);
    canvas.height = Math.round(cssH * dpr);
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, cssW, cssH);

    if (curve.length < 2) {
      ctx.fillStyle = '#8b9cb3';
      ctx.font = '13px system-ui, sans-serif';
      ctx.fillText('No closed trades yet — open positions await exit or resolution.', 24, cssH / 2);
      return;
    }

    const padL = 62, padR = 16, padT = 18, padB = 34;
    const W = cssW - padL - padR, H = cssH - padT - padB;
    const vals = curve.flatMap((p) => [p.equity, p.grossEquity]);
    const minV = Math.min(...vals) - 0.5;
    const maxV = Math.max(...vals) + 0.5;
    const span = Math.max(1, maxV - minV);
    const xOf = (i) => padL + (i / (curve.length - 1)) * W;
    const yOf = (v) => padT + (1 - (v - minV) / span) * H;

    ctx.strokeStyle = '#1f2a3d';
    ctx.lineWidth = 1;
    ctx.font = '11px ui-monospace, monospace';
    ctx.fillStyle = '#8b9cb3';
    for (let i = 0; i <= 4; i++) {
      const y = padT + (i / 4) * H;
      const v = maxV - (i / 4) * span;
      ctx.beginPath(); ctx.moveTo(padL, y); ctx.lineTo(padL + W, y); ctx.stroke();
      ctx.fillText('$' + v.toFixed(2), 4, y + 4);
    }

    // Gross line (dashed)
    ctx.strokeStyle = '#f59e0b';
    ctx.setLineDash([4, 4]);
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    curve.forEach((p, i) => {
      const x = xOf(i), y = yOf(p.grossEquity);
      if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
    });
    ctx.stroke();
    ctx.setLineDash([]);

    // Net line (solid)
    ctx.strokeStyle = '#22c55e';
    ctx.lineWidth = 2.2;
    ctx.beginPath();
    curve.forEach((p, i) => {
      const x = xOf(i), y = yOf(p.equity);
      if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
    });
    ctx.stroke();

    // Dots
    curve.forEach((p, i) => {
      ctx.fillStyle = '#22c55e';
      ctx.beginPath(); ctx.arc(xOf(i), yOf(p.equity), 3, 0, Math.PI * 2); ctx.fill();
    });

    // Legend
    ctx.fillStyle = '#22c55e'; ctx.fillRect(padL + 6, cssH - 14, 12, 3);
    ctx.fillStyle = '#8b9cb3'; ctx.fillText('Net of official fees', padL + 22, cssH - 10);
    ctx.fillStyle = '#f59e0b'; ctx.fillRect(padL + 165, cssH - 14, 12, 3);
    ctx.fillStyle = '#8b9cb3'; ctx.fillText('Gross (0 fee)', padL + 181, cssH - 10);
  }

  function drawBootstrap(canvas, h) {
    if (!canvas) return;
    const bs = (h.axes && h.axes.bootstrap) || { bins: [] };
    const bins = bs.bins || [];
    const dpr = window.devicePixelRatio || 1;
    const cssW = canvas.clientWidth || 560;
    const cssH = canvas.clientHeight || 300;
    canvas.width = Math.round(cssW * dpr);
    canvas.height = Math.round(cssH * dpr);
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, cssW, cssH);

    if (!bins.length) {
      ctx.fillStyle = '#8b9cb3';
      ctx.font = '13px system-ui, sans-serif';
      ctx.fillText('No closed trades to bootstrap for this hypothesis.', 24, cssH / 2);
      return;
    }

    const padL = 44, padR = 16, padT = 18, padB = 34;
    const W = cssW - padL - padR, H = cssH - padT - padB;
    const maxC = Math.max(1, ...bins.map((b) => b.count));
    const bw = W / bins.length;
    bins.forEach((b, i) => {
      const mid = (b.from + b.to) / 2;
      const bh = (b.count / maxC) * H;
      ctx.fillStyle = mid >= 0 ? '#16a34a' : '#dc2626';
      ctx.fillRect(padL + i * bw + 2, padT + H - bh, Math.max(2, bw - 4), bh);
    });
    ctx.strokeStyle = '#1f2a3d';
    ctx.beginPath(); ctx.moveTo(padL, padT + H); ctx.lineTo(padL + W, padT + H); ctx.stroke();
    ctx.fillStyle = '#8b9cb3';
    ctx.font = '10px ui-monospace, monospace';
    ctx.fillText(fmtSignedUsd(bins[0].from, 2), padL, cssH - 12);
    ctx.fillText(fmtSignedUsd(bins[bins.length - 1].to, 2), padL + W - 52, cssH - 12);
    ctx.fillText('max ' + maxC, 4, padT + 10);
  }

  function renderInspector(id) {
    if (!LAB) return;
    const h = LAB.hypotheses.find((x) => x.id === id) || LAB.hypotheses[0];
    if (!h) return;
    const pill = $('#hypVerdictPill');
    if (pill) pill.innerHTML = verdictTag(h.verdict);
    const th = $('#hypThesis');
    if (th) {
      th.innerHTML = `<b>Thesis:</b> ${esc(h.thesis)}<br><b>Entry:</b> ${esc(h.entryRule)} · <b>Exit:</b> ${esc(h.exitRule)}<br><b>Falsification rule:</b> ${esc(h.falsification)}`;
    }
    const fl = $('#hypFlags');
    if (fl) {
      fl.innerHTML = (h.critiqueFlags || []).length
        ? h.critiqueFlags.map((f) => `<li class="down">${esc(f)}</li>`).join('')
        : '<li class="up">No critique flags triggered.</li>';
    }

    drawEquity($('#labEquityChart'), h);
    const eqNote = $('#labEquityNote');
    if (eqNote) eqNote.textContent = `Closed trades: ${h.baseline.closedCount} · Open: ${h.baseline.openCount} · Closed fees: ${fmtUsd(h.baseline.closedFees)} · Open entry fees: ${fmtUsd(h.baseline.openFees)} · Realized net: ${fmtSignedUsd(h.baseline.realizedNetPnl)}`;

    drawBootstrap($('#labBootChart'), h);
    const bn = $('#labBootNote');
    const bs = h.axes.bootstrap;
    if (bn) {
      bn.textContent = bs.iterations
        ? `Mean: ${fmtSignedUsd(bs.mean, 3)}/trade · 95% CI: [${fmtSignedUsd(bs.ci95Low, 2)}, ${fmtSignedUsd(bs.ci95High, 2)}] · P(mean ≤ 0): ${fmtPct(bs.probLoss)}`
        : 'Insufficient closed trades for bootstrap resampling.';
    }

    const stHost = $('#stressTable');
    if (stHost) {
      const feeRows = h.axes.feeStress.map((f) => `<tr><td>Fee: ${esc(f.label)}</td><td class="num">${f.closed}</td><td class="num">${fmtUsd(f.closedFees)}</td><td class="num ${pnlCls(f.realizedNetPnl)}">${fmtSignedUsd(f.realizedNetPnl)}</td><td class="num ${pnlCls(f.totalNetPnl)}">${fmtSignedUsd(f.totalNetPnl)}</td></tr>`);
      const slipRows = h.axes.slippageStress.map((s) => `<tr><td>Fill: ${esc(s.label)}</td><td class="num">${s.closed}</td><td class="num">—</td><td class="num ${pnlCls(s.realizedNetPnl)}">${fmtSignedUsd(s.realizedNetPnl)}</td><td class="num ${pnlCls(s.totalNetPnl)}">${fmtSignedUsd(s.totalNetPnl)}</td></tr>`);
      stHost.innerHTML = feeRows.concat(slipRows).join('');
    }

    const sens = h.axes.sensitivitySummary;
    const sg = $('#sensGrid');
    if (sg) {
      const cols = [...new Set(sens.grid.map((c) => c.colLabel))];
      const rows = [...new Set(sens.grid.map((c) => c.rowLabel))];
      let html = '<table><thead><tr><th>Param \\ Spread</th>' + cols.map((c) => `<th class="num">${esc(c)}</th>`).join('') + '</tr></thead><tbody>';
      for (const r of rows) {
        html += `<tr><td><b>${esc(r)}</b></td>`;
        for (const c of cols) {
          const cell = sens.grid.find((x) => x.rowLabel === r && x.colLabel === c);
          if (!cell || !cell.closed) html += '<td class="num dim">—</td>';
          else html += `<td class="num ${pnlCls(cell.netPnl)}" title="N=${cell.closed}, totalNet=${fmtSignedUsd(cell.totalNetPnl)}">${fmtSignedUsd(cell.netPnl)} <span class="dim">(${cell.closed})</span></td>`;
        }
        html += '</tr>';
      }
      html += '</tbody></table>';
      sg.innerHTML = html;
      const ss = $('#sensSummary');
      if (ss) ss.textContent = `Active grid cells: ${sens.activeCells}/${sens.totalCells} · Positive net of fees: ${sens.positiveCells}/${sens.activeCells} (${sens.pctPositive == null ? '—' : fmtPct(sens.pctPositive, 0)})`;
    }

    const fa = h.axes.flickerAblation;
    const faEl = $('#flickerAbl');
    if (faEl) {
      faEl.innerHTML = `Raw (unfiltered): <b>${fa.rawClosed}</b> closed · <span class="${pnlCls(fa.rawNetPnl)}">${fmtSignedUsd(fa.rawNetPnl)}</span><br>` +
        `Filtered: <b>${fa.filteredClosed}</b> closed · <span class="${pnlCls(fa.filteredNetPnl)}">${fmtSignedUsd(fa.filteredNetPnl)}</span><br>` +
        `Filter impact: <b class="${pnlCls(fa.deltaNetPnl)}">${fmtSignedUsd(fa.deltaNetPnl)}</b>`;
    }

    const lt = h.axes.latencyStress;
    const ltEl = $('#latencyBox');
    if (ltEl) {
      ltEl.innerHTML = `Immediate t₀ fill: <b>${lt.t0Closed}</b> closed · <span class="${pnlCls(lt.t0NetPnl)}">${fmtSignedUsd(lt.t0NetPnl)}</span><br>` +
        `Delayed t+1 fill: <b>${lt.tPlus1Closed}</b> closed · <span class="${pnlCls(lt.tPlus1NetPnl)}">${fmtSignedUsd(lt.tPlus1NetPnl)}</span><br>` +
        `Delay delta: <b class="${pnlCls(lt.deltaNetPnl)}">${fmtSignedUsd(lt.deltaNetPnl)}</b>`;
    }

    const op = h.axes.outOfSample;
    const pl = h.axes.placebo;
    const opEl = $('#oosPlaceboBox');
    if (opEl) {
      opEl.innerHTML = `In-sample (60%): <b>${op.inSample.closed}</b> closed · <span class="${pnlCls(op.inSample.realizedNetPnl)}">${fmtSignedUsd(op.inSample.realizedNetPnl)}</span><br>` +
        `Out-of-sample (40%): <b>${op.outOfSample.closed}</b> closed · <span class="${pnlCls(op.outOfSample.realizedNetPnl)}">${fmtSignedUsd(op.outOfSample.realizedNetPnl)}</span><br>` +
        `Placebo (${pl.runs} runs): mean ${fmtSignedUsd(pl.meanPlaceboPnl)} · <b>p=${pl.pValue}</b>`;
    }

    const ht = $('#hypTrades');
    if (ht) {
      const trs = h.baseline.closedTrades || [];
      ht.innerHTML = trs.length
        ? trs.map((t) => `<tr>
            <td class="mono small">${esc(t.ticker)}<div class="dim">${esc(t.topic)} · ${esc(t.event_ticker)}</div></td>
            <td>${esc(String(t.side || '').toUpperCase())}</td>
            <td class="num">${(t.entryPrice * 100).toFixed(1)}¢</td>
            <td class="num">${(t.exitPrice * 100).toFixed(1)}¢</td>
            <td class="num ${pnlCls(t.grossPnl)}">${fmtSignedUsd(t.grossPnl)}</td>
            <td class="num">${fmtUsd(t.totalFee, 4)}</td>
            <td class="num ${pnlCls(t.netPnl)}">${fmtSignedUsd(t.netPnl)}</td>
            <td><span class="tag">${esc(t.reason)}</span></td>
            <td class="num">${t.holdHours}</td>
            <td class="small"><a href="${esc(safeUrl(t.kalshi_url))}" target="_blank" rel="noopener noreferrer">Kalshi ↗</a> · <a href="${esc(safeUrl(t.source_url))}" target="_blank" rel="noopener noreferrer">API ↗</a></td>
          </tr>`).join('')
        : '<tr><td colspan="10" class="muted">No closed trades in this historical snapshot.</td></tr>';
    }
  }

  function renderAll(lab) {
    LAB = lab;
    const banner = $('#labVerdictBanner');
    if (banner) {
      const hasRobust = (lab.verdictCounts && lab.verdictCounts.ROBUST) > 0;
      banner.className = 'notice ' + (hasRobust ? 'ok' : 'warn');
      banner.innerHTML = `<b>Executive verdict:</b> ${esc(lab.executiveFinding)} <span class="small muted">(snapshot ${esc(lab.snapshotIso || lab.generatedIso)})</span>`;
    }

    const kpis = $('#labKpis');
    if (kpis) {
      const ds = lab.dataSummary;
      const la = lab.liveAudit;
      const card = (l, v, s) => `<div class="k"><label>${l}</label><b>${v}</b><div class="small muted">${s}</div></div>`;
      kpis.innerHTML = [
        card('Real observations analyzed', ds.observations.toLocaleString('en-US'), `${ds.historyMarkets} markets · ${ds.spanHours}h span · ${ds.resolutions} settled`),
        card('High-ROI suspect/flicker alerts', `${la.highRoiSuspectCount} / ${la.highRoiTotal}`, `${fmtPct(la.highRoiSuspectShare, 0)} dead-book flicker, 1-sided, or wide spread`),
        card('Live paper P&L (gross → net)', `${fmtSignedUsd(la.grossClosedPnl)} → ${fmtSignedUsd(la.netClosedPnlVerified)}`, `official taker fee drag: ${fmtUsd(la.feeDragVerified)}`),
        card('Robust strategies (all 7 gates)', String((lab.verdictCounts && lab.verdictCounts.ROBUST) || 0), `${(lab.verdictCounts && lab.verdictCounts.PROMISING_LOW_N) || 0} promising low-N · ${(lab.verdictCounts && lab.verdictCounts.REJECTED) || 0} rejected`),
      ].join('');
    }

    const hm = $('#hypMatrix');
    if (hm) {
      hm.innerHTML = lab.hypotheses.map((h) => {
        const b = h.baseline;
        const ci = b.wilsonCi95 || {};
        const wr = ci.p == null ? '—' : `${fmtPct(ci.p, 0)} <span class="dim">[${fmtPct(ci.low, 0)}–${fmtPct(ci.high, 0)}]</span>`;
        const c = b.concentration || {};
        return `<tr>
          <td><b>${esc(h.id)}</b><div class="small muted">${esc(h.name)}</div></td>
          <td><span class="tag">${esc(h.group)}</span><div class="small dim">${esc(h.tradeType)}</div></td>
          <td>${verdictTag(h.verdict)}</td>
          <td class="num">${b.closedCount} / ${b.openCount}</td>
          <td class="num">${wr}</td>
          <td class="num ${pnlCls(b.grossPnl)}">${fmtSignedUsd(b.grossPnl)}</td>
          <td class="num">${fmtUsd(b.closedFees)}</td>
          <td class="num ${pnlCls(b.realizedNetPnl)}"><b>${fmtSignedUsd(b.realizedNetPnl)}</b></td>
          <td class="num">${fmtUsd(b.maxDrawdown)}</td>
          <td class="num">${c.hhi} / ${c.effectiveBets}</td>
          <td class="num">${b.minTradesFor80Power == null ? '—' : b.minTradesFor80Power}</td>
          <td class="small"><a href="${esc(safeUrl(h.sourceUrl))}" target="_blank" rel="noopener noreferrer">Official ↗</a></td>
        </tr>`;
      }).join('');
    }

    const sel = $('#hypSelect');
    if (sel) {
      sel.innerHTML = lab.hypotheses.map((h) => `<option value="${esc(h.id)}">${esc(h.id)} — ${esc(h.verdict)}</option>`).join('');
      sel.value = lab.hypotheses[0].id;
      sel.addEventListener('change', () => renderInspector(sel.value));
      renderInspector(sel.value);
    }

    const ak = $('#auditKpis');
    if (ak) {
      const la = lab.liveAudit;
      const q = la.alertQualityCounts || {};
      const card = (l, v, s) => `<div class="k"><label>${l}</label><b>${v}</b><div class="small muted">${s}</div></div>`;
      ak.innerHTML = [
        card('Liquid alerts (≤8¢ spread)', String(q.liquid || 0), `out of ${la.alertsAudited} total stored alerts`),
        card('Illiquid flicker alerts', String(q.illiquid_flicker || 0), '≥$0.60 jump or pin bounce'),
        card('One-sided / wide alerts', String((q.one_sided || 0) + (q.wide_spread || 0)), 'missing opposite side or wide spread'),
        card('Open mirage warnings', String(la.mirageOpenCount || 0), 'open paper positions on noisy/1-sided quotes'),
      ].join('');
    }

    const ct = $('#concTable');
    if (ct) {
      ct.innerHTML = Object.entries(lab.liveAudit.strategyConcentration || {}).map(([id, c]) =>
        `<tr><td><b>${esc(id)}</b></td><td class="num">${c.count}</td><td class="num">${c.uniqueEvents}</td><td class="num">${c.hhi}</td><td class="num">${c.effectiveBets}</td><td class="num mono small">${esc(c.topEvent || '—')} (${fmtPct(c.topEventShare, 0)})</td><td class="num">${fmtPct(c.cryptoShare, 0)}</td></tr>`
      ).join('');
    }

    const mt = $('#microTable');
    if (mt) {
      const ms = lab.microstructure || {};
      mt.innerHTML = Object.entries(ms.byTopic || {}).map(([tp, x]) =>
        `<tr><td><span class="tag ${esc(tp)}">${esc(tp)}</span></td><td class="num">${x.total}</td><td class="num">${x.twoSided}</td><td class="num up">${x.tight5c}</td><td class="num down">${x.wide20c}</td><td class="num muted">${x.zeroQuote}</td></tr>`
      ).join('');
      const msum = $('#microSummary');
      if (msum) msum.textContent = `Two-sided markets: ${ms.twoSidedCount}/${ms.totalMarkets} · median spread: ${ms.medianSpread == null ? '—' : '$' + ms.medianSpread.toFixed(3)} · p75: ${ms.p75Spread == null ? '—' : '$' + ms.p75Spread.toFixed(3)} · p90: ${ms.p90Spread == null ? '—' : '$' + ms.p90Spread.toFixed(3)} · max: ${ms.maxSpread == null ? '—' : '$' + ms.maxSpread.toFixed(3)}`;
    }

    const ft = $('#flickerTable');
    if (ft) {
      const rows = lab.liveAudit.flickerExamples || [];
      ft.innerHTML = rows.length
        ? rows.map((r) => `<tr>
            <td class="mono small">${esc(r.ticker)}<div class="dim">${esc(r.origin)} · ${esc(r.basis)}</div></td>
            <td><span class="tag ${esc(r.topic)}">${esc(r.topic)}</span></td>
            <td class="num mono">${(r.from * 100).toFixed(0)}¢ → ${(r.to * 100).toFixed(0)}¢</td>
            <td class="num">${r.spread == null ? '—' : '$' + r.spread.toFixed(2)}</td>
            <td><span class="tag down">${esc(r.liquidityFlag)}</span></td>
            <td>${r.highRoi ? '<span class="tag hi">HIGH ROI</span>' : '—'}</td>
            <td class="small muted">${esc(r.reason)}</td>
            <td class="small"><a href="${esc(safeUrl(r.kalshi_url))}" target="_blank" rel="noopener noreferrer">Kalshi ↗</a> · <a href="${esc(safeUrl(r.source_url))}" target="_blank" rel="noopener noreferrer">API ↗</a></td>
          </tr>`).join('')
        : '<tr><td colspan="8" class="muted">No flicker or wide-spread alerts flagged.</td></tr>';
    }

    const calt = $('#calTable');
    if (calt) {
      const c = lab.calibration || {};
      calt.innerHTML = (c.byTopic || []).map((t) =>
        `<tr><td><span class="tag ${esc(t.topic)}">${esc(t.topic)}</span></td><td class="num">${t.count}</td><td class="num">${t.yes}</td><td class="num">${t.no}</td><td class="num">${fmtPct(t.yesRate, 1)}</td><td class="num">[${fmtPct(t.ci95Low, 1)}, ${fmtPct(t.ci95High, 1)}]</td><td class="small"><a href="https://kalshi.com/research/kalshi-research-calibration.pdf" target="_blank" rel="noopener noreferrer">Calibration paper ↗</a></td></tr>`
      ).join('');
      const cn = $('#calNote');
      if (cn) cn.textContent = c.note || '';
    }
  }

  async function init() {
    try {
      const res = await fetch('data/strategy-lab.json', { cache: 'no-store' });
      if (!res.ok) throw new Error('HTTP ' + res.status);
      const lab = await res.json();
      renderAll(lab);
      window.addEventListener('resize', () => {
        const sel = $('#hypSelect');
        if (sel && sel.value) renderInspector(sel.value);
      });
    } catch (err) {
      const banner = $('#labVerdictBanner');
      if (banner) {
        banner.className = 'notice err';
        banner.textContent = 'Could not load data/strategy-lab.json: ' + String(err.message || err);
      }
    }
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();

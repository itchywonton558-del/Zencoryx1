(function () {
  const cfg = window.KALSHI_CONFIG;

  function renderNav(activeId) {
    const nav = document.getElementById('nav');
    if (!nav) return;
    const items = [
      { section: "Overview" },
      { id: "index", href: "index.html", label: "Landing / Overview", icon: "⌂" },
      { id: "executive-summary", href: "executive-summary.html", label: "Executive Summary", icon: "▤" },
      { section: "Dashboard" },
      { id: "dashboard", href: "dashboard.html", label: "Live Dashboard", icon: "◔" },
      { id: "portfolio", href: "portfolio.html", label: "Portfolio & Trades", icon: "◷" },
      { id: "strategies", href: "strategies.html", label: "Strategies & Sim", icon: "⚙" },
      { section: "Verification & Ops" },
      { id: "verification", href: "verification.html", label: "Verification Table", icon: "✓" },
      { id: "flagged-review", href: "flagged-review.html", label: "Flagged for Review", icon: "⚑" },
      { id: "integrations", href: "integrations.html", label: "Integrations & Logs", icon: "⇄" },
      { id: "limitations", href: "limitations.html", label: "Limitations", icon: "!" },
    ];
    nav.innerHTML = items.map(it => {
      if (it.section) return `<li class="nav-section">${it.section}</li>`;
      const active = it.id === activeId ? 'active' : '';
      return `<li><a class="${active}" href="${it.href}"><span style="width:18px;display:inline-block;text-align:center">${it.icon}</span><span>${it.label}</span></a></li>`;
    }).join('');
  }

  function statusPill(mode, liveStatus) {
    if (mode === 'live' && liveStatus === 'connected') return '<span class="pill live">LIVE · public API</span>';
    if (mode === 'live' && liveStatus === 'connecting') return '<span class="pill sim">CONNECTING…</span>';
    return '<span class="pill sim">SIMULATED FEED</span>';
  }

  function setStatusBar(engine) {
    const el = document.getElementById('statusBar');
    if (!el) return;
    const s = engine.state;
    const pill = statusPill(s.mode, s.liveStatus);
    const err = s.lastLiveError ? ` · <span style="color:#f2b8b8">live error: ${engine.escapeHtml(s.lastLiveError)}</span>` : '';
    el.innerHTML = `${pill}<span style="margin-left:8px;color:#9bbab1">Last update: ${engine.fmtDateTime(s.lastUpdate || new Date().toISOString())}${err}</span>`;
  }

  function renderFooterNote() {
    const el = document.getElementById('footerNote');
    if (!el) return;
    el.innerHTML = `
      <div>
        <strong>Data honesty note:</strong> Public market values shown as "Live" come from the Kalshi public API when reachable from your browser. Otherwise the dashboard runs a labeled simulated demo feed (not verified market data). No private key is embedded in this static site.
      </div>
      <div class="mono">Build: static GitHub Pages · Session: e14d2f5e6cc7 · 2026-12-14</div>
    `;
  }

  // --- Simple canvas chart ---
  function drawLineChart(canvas, points, opts = {}) {
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    const dpr = window.devicePixelRatio || 1;
    const rect = canvas.getBoundingClientRect();
    const width = Math.max(300, Math.floor(rect.width));
    const height = Math.max(220, Math.floor(rect.height));
    canvas.width = Math.floor(width * dpr);
    canvas.height = Math.floor(height * dpr);
    ctx.setTransform(dpr,0,0,dpr,0,0);
    ctx.clearRect(0,0,width,height);

    const pad = { top: 18, right: 20, bottom: 28, left: 52 };
    const iw = width - pad.left - pad.right;
    const ih = height - pad.top - pad.bottom;

    // Background
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0,0,width,height);

    if (!points || points.length < 2) {
      ctx.fillStyle = '#6b7280';
      ctx.font = '13px Inter, sans-serif';
      ctx.fillText('Waiting for price ticks… (chart needs at least 2 points)', pad.left, pad.top + 20);
      return;
    }

    const xs = points.map(p=>p.t);
    const ys = points.map(p=>p.p);
    let minX = Math.min(...xs), maxX = Math.max(...xs);
    let minY = Math.min(...ys), maxY = Math.max(...ys);
    // pad Y
    const yPad = Math.max(0.02, (maxY - minY) * 0.15);
    minY = Math.max(0, minY - yPad);
    maxY = Math.min(1, maxY + yPad);
    if (minY === maxY) { minY = Math.max(0, minY - 0.05); maxY = Math.min(1, maxY + 0.05); }
    if (maxX === minX) maxX = minX + 1;

    const xFor = t => pad.left + ((t - minX) / (maxX - minX)) * iw;
    const yFor = p => pad.top + ih - ((p - minY) / (maxY - minY)) * ih;

    // Grid
    ctx.strokeStyle = '#e7edf3';
    ctx.lineWidth = 1;
    ctx.fillStyle = '#6b7280';
    ctx.font = '11px ui-monospace, Menlo, Consolas, monospace';
    const yTicks = 5;
    for (let i=0;i<=yTicks;i++) {
      const v = minY + (i*(maxY-minY)/yTicks);
      const y = yFor(v);
      ctx.beginPath(); ctx.moveTo(pad.left, y); ctx.lineTo(width-pad.right, y); ctx.stroke();
      ctx.fillText('$' + v.toFixed(2), 6, y+4);
    }
    // X labels (4)
    const xTicks = 4;
    for (let i=0;i<=xTicks;i++) {
      const t = minX + (i*(maxX-minX)/xTicks);
      const x = xFor(t);
      const d = new Date(t);
      const label = d.toLocaleTimeString([], {hour:'2-digit', minute:'2-digit', second:'2-digit'});
      ctx.fillText(label, x-18, height-6);
    }

    // Line
    ctx.beginPath();
    points.forEach((pt, i) => {
      const x = xFor(pt.t), y = yFor(pt.p);
      if (i===0) ctx.moveTo(x,y); else ctx.lineTo(x,y);
    });
    ctx.strokeStyle = opts.color || '#0b6b5a';
    ctx.lineWidth = 2;
    ctx.stroke();

    // Area fill
    const grad = ctx.createLinearGradient(0, pad.top, 0, pad.top+ih);
    const base = opts.color || '#0b6b5a';
    ctx.fillStyle = base + '22';
    ctx.lineTo(xFor(points[points.length-1].t), pad.top+ih);
    ctx.lineTo(xFor(points[0].t), pad.top+ih);
    ctx.closePath();
    ctx.fill();

    // Last point
    const last = points[points.length-1];
    const lx = xFor(last.t), ly = yFor(last.p);
    ctx.fillStyle = opts.color || '#0b6b5a';
    ctx.beginPath(); ctx.arc(lx, ly, 3.5, 0, Math.PI*2); ctx.fill();
    ctx.fillStyle = '#17212b';
    ctx.font = '12px ui-monospace, Menlo, Consolas, monospace';
    ctx.fillText('$' + last.p.toFixed(2), Math.min(lx+8, width-48), Math.max(ly-8, pad.top+12));

    // Threshold annotation
    if (opts.threshold) {
      ctx.strokeStyle = '#f2c4c0';
      ctx.setLineDash([4,4]);
      // no specific y line for threshold (it's a delta) - skip
      ctx.setLineDash([]);
    }
  }

  function filterPointsByWindow(points, windowKey) {
    if (!points || !points.length) return [];
    const now = Date.now();
    const ms = {
      "60s": 60*1000,
      "5m": 5*60*1000,
      "15m": 15*60*1000,
      "1h": 60*60*1000,
      "6h": 6*60*60*1000
    }[windowKey] || (15*60*1000);
    return points.filter(p => (now - p.t) <= ms);
  }

  function drawBarChart(canvas, items, opts = {}) {
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    const dpr = window.devicePixelRatio || 1;
    const rect = canvas.getBoundingClientRect();
    const width = Math.max(300, Math.floor(rect.width));
    const height = Math.max(220, Math.floor(rect.height));
    canvas.width = Math.floor(width * dpr);
    canvas.height = Math.floor(height * dpr);
    ctx.setTransform(dpr,0,0,dpr,0,0);
    ctx.clearRect(0,0,width,height);
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0,0,width,height);
    const pad = { top: 18, right: 20, bottom: 46, left: 60 };
    const iw = width - pad.left - pad.right;
    const ih = height - pad.top - pad.bottom;
    if (!items || !items.length) {
      ctx.fillStyle = '#6b7280'; ctx.font='13px Inter, sans-serif';
      ctx.fillText('No data to chart yet.', pad.left, pad.top+20); return;
    }
    const maxV = Math.max(...items.map(i=>i.value), 1);
    // grid
    ctx.strokeStyle = '#e7edf3'; ctx.lineWidth=1; ctx.fillStyle='#6b7280';
    ctx.font='11px ui-monospace, Menlo, Consolas, monospace';
    for(let t=0;t<=4;t++){
      const v = maxV * t/4;
      const y = pad.top + ih - (v/maxV)*ih;
      ctx.beginPath(); ctx.moveTo(pad.left,y); ctx.lineTo(width-pad.right,y); ctx.stroke();
      const label = opts.money ? ('$' + (v>=1000 ? (v/1000).toFixed(1)+'k' : v.toFixed(0))) : v.toFixed(0);
      ctx.fillText(label, 4, y+4);
    }
    const slot = iw / items.length;
    const barW = Math.max(10, Math.min(48, slot * 0.62));
    items.forEach((it, idx) => {
      const x = pad.left + idx*slot + (slot-barW)/2;
      const h = Math.max(1, (it.value/maxV)*ih);
      const y = pad.top + ih - h;
      ctx.fillStyle = it.color || '#0b6b5a';
      ctx.fillRect(x, y, barW, h);
      ctx.fillStyle = '#6b7280';
      ctx.font='10px Inter, sans-serif';
      const lbl = (it.label||'').slice(0,10);
      ctx.save();
      ctx.translate(x + barW/2, height-6);
      ctx.rotate(-0.35);
      ctx.textAlign = 'center';
      ctx.fillText(lbl, 0, 0);
      ctx.restore();
    });
  }

  window.UI = { renderNav, statusPill, setStatusBar, renderFooterNote, drawLineChart, filterPointsByWindow, drawBarChart };
})();

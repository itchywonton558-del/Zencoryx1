/* Lightweight canvas line chart — no external dependencies.
 * X axis: time (tick spacing follows selected range: seconds / minutes / hours)
 * Y axis: contract price (0.00–1.00 dollars)
 */
(function () {
  "use strict";

  function fmtTime(ts, spanSec) {
    const d = new Date(ts);
    if (spanSec <= 3600) {
      return d.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", second: "2-digit" });
    }
    if (spanSec <= 86400 * 2) {
      return d.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
    }
    return d.toLocaleDateString([], { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" });
  }

  class PriceChart {
    constructor(canvas) {
      this.canvas = canvas;
      this.ctx = canvas.getContext("2d");
      this.series = [];       // [{label, color, points:[{t, p}]}]
      this.rangeSec = 3600;
      this.tickSec = 600;
      this._ro = new ResizeObserver(() => this.draw());
      this._ro.observe(canvas.parentElement || canvas);
    }

    setRange(rangeSec, tickSec) {
      this.rangeSec = rangeSec;
      this.tickSec = tickSec;
      this.draw();
    }

    setSeries(series) { this.series = series; this.draw(); }

    draw() {
      const c = this.canvas, ctx = this.ctx;
      const dpr = window.devicePixelRatio || 1;
      const w = c.clientWidth || 600, h = c.clientHeight || 300;
      c.width = Math.round(w * dpr); c.height = Math.round(h * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, w, h);

      const padL = 46, padR = 12, padT = 12, padB = 28;
      const plotW = w - padL - padR, plotH = h - padT - padB;

      const now = Date.now();
      const t0 = now - this.rangeSec * 1000;

      // Filter points in window
      const visible = this.series.map(s => ({
        ...s,
        points: s.points.filter(p => p.t >= t0 && p.t <= now)
      })).filter(s => s.points.length > 0);

      if (!visible.length) {
        ctx.fillStyle = "#8b9bb0"; ctx.font = "13px system-ui";
        ctx.fillText("Waiting for live price data…", padL + 8, padT + 20);
        return;
      }

      // Price bounds (0..1 clamped with padding)
      let minP = 0, maxP = 1;
      let dataMin = Infinity, dataMax = -Infinity;
      visible.forEach(s => s.points.forEach(p => {
        if (p.p < dataMin) dataMin = p.p;
        if (p.p > dataMax) dataMax = p.p;
      }));
      if (isFinite(dataMin)) {
        const pad = Math.max(0.03, (dataMax - dataMin) * 0.15);
        minP = Math.max(0, dataMin - pad);
        maxP = Math.min(1, dataMax + pad);
        if (maxP - minP < 0.06) { const m = (maxP + minP) / 2; minP = Math.max(0, m - 0.03); maxP = Math.min(1, m + 0.03); }
      }

      const x = t => padL + ((t - t0) / (this.rangeSec * 1000)) * plotW;
      const y = p => padT + (1 - (p - minP) / (maxP - minP)) * plotH;

      // Grid + Y labels (price)
      ctx.strokeStyle = "#243041"; ctx.fillStyle = "#8b9bb0";
      ctx.font = "11px ui-monospace, monospace"; ctx.lineWidth = 1;
      const ySteps = 5;
      for (let i = 0; i <= ySteps; i++) {
        const p = minP + (maxP - minP) * (i / ySteps);
        const yy = Math.round(y(p)) + .5;
        ctx.beginPath(); ctx.moveTo(padL, yy); ctx.lineTo(w - padR, yy); ctx.stroke();
        ctx.textAlign = "right"; ctx.fillText("$" + p.toFixed(2), padL - 6, yy + 4);
      }

      // X labels (time) at tickSec intervals
      ctx.textAlign = "center";
      const firstTick = Math.ceil(t0 / (this.tickSec * 1000)) * this.tickSec * 1000;
      for (let t = firstTick; t <= now; t += this.tickSec * 1000) {
        const xx = Math.round(x(t)) + .5;
        ctx.strokeStyle = "#1b2433";
        ctx.beginPath(); ctx.moveTo(xx, padT); ctx.lineTo(xx, h - padB); ctx.stroke();
        ctx.fillStyle = "#8b9bb0";
        ctx.fillText(fmtTime(t, this.rangeSec), xx, h - padB + 16);
      }

      // Lines
      visible.forEach(s => {
        ctx.strokeStyle = s.color; ctx.lineWidth = 2;
        ctx.beginPath();
        s.points.forEach((p, i) => {
          const px = x(p.t), py = y(p.p);
          if (i === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
        });
        ctx.stroke();
        // Last point dot
        const last = s.points[s.points.length - 1];
        ctx.fillStyle = s.color;
        ctx.beginPath(); ctx.arc(x(last.t), y(last.p), 3.2, 0, Math.PI * 2); ctx.fill();
      });

      // Legend (top-left inside plot)
      let lx = padL + 8;
      visible.forEach(s => {
        ctx.fillStyle = s.color; ctx.fillRect(lx, padT + 4, 10, 10);
        ctx.fillStyle = "#e6edf5"; ctx.textAlign = "left";
        const label = s.label + "  $" + (s.points[s.points.length - 1].p).toFixed(2);
        ctx.fillText(label, lx + 14, padT + 13);
        lx += 14 + ctx.measureText(label).width + 16;
      });
    }
  }

  window.PriceChart = PriceChart;
  window.fmtChartTime = fmtTime;
})();

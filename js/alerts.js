/* Alert engine — detects price swings >= threshold and feeds the two chat streams.
 * Stream A (allEvents): every qualifying swing across tracked topics.
 * Stream B (highRoi): only events the ROI model scores as high-ROI.
 *
 * ROI score (transparent, deterministic — documented in analysis page):
 *   score = liquidity * swingFreq1h * distFactor
 *   - liquidity: total contracts on top-5 book levels (scaled)
 *   - swingFreq1h: swings >= $0.10 in the last hour / 5 (capped)
 *   - distFactor: contracts closer to 0.50 get slight boost (more two-sided flow)
 * Threshold: highRoi when score >= ROI_HIGH_THRESHOLD.
 */
(function () {
  "use strict";
  const CFG = window.KALSHI_CONFIG;

  class AlertEngine {
    constructor(opts) {
      this.swingThreshold = (opts && opts.swingThresholdCents) || CFG.swingThresholdCents;
      this.onAll = opts.onAll || (() => {});
      this.onHighRoi = opts.onHighRoi || (() => {});
      this.onSystem = opts.onSystem || (() => {});
      this.lastPrice = new Map();     // ticker -> {p, t}
      this.baseline = new Map();      // ticker -> last alert anchor price
      this.swingTimes = new Map();    // ticker -> [ts of recent swings]
      this.liquidity = new Map();     // ticker -> contracts at top levels
      this.meta = new Map();          // ticker -> {title, eventTitle, topic, eventSlug}
      this.roiScore = new Map();      // ticker -> score
      this.highRoiThreshold = 1.0;
      this.alertLog = [];             // retained for analysis page
    }

    setMeta(ticker, meta) { this.meta.set(ticker, meta); }
    setLiquidity(ticker, contracts) {
      this.liquidity.set(ticker, contracts);
      this._recomputeRoi(ticker);
    }

    /* Process a price observation (from REST poll or WS trade tick) */
    observe(ticker, price, ts) {
      if (typeof price !== "number" || !isFinite(price)) return;
      const prev = this.lastPrice.get(ticker);
      this.lastPrice.set(ticker, { p: price, t: ts });

      const anchor = this.baseline.get(ticker);
      if (anchor === undefined) { this.baseline.set(ticker, price); return; }

      const delta = price - anchor;
      if (Math.abs(delta) * 100 >= this.swingThreshold) {
        const dir = delta > 0 ? "up" : "down";
        const meta = this.meta.get(ticker) || {};
        const now = ts;
        const times = (this.swingTimes.get(ticker) || []).concat(now).filter(t => now - t < 3600_000);
        this.swingTimes.set(ticker, times);

        // Reset anchor after a qualifying swing (prevents re-fire on same move)
        this.baseline.set(ticker, price);

        const newsLinks = this._newsLinks(meta, now);
        const alert = {
          ticker, price, anchor, delta, dir, ts: now,
          title: meta.title || ticker,
          eventTitle: meta.eventTitle || "",
          topic: meta.topic || "other",
          links: newsLinks,
          score: this._score(ticker)
        };
        this.alertLog.push(alert);
        if (this.alertLog.length > 500) this.alertLog.shift();

        this.onAll(alert);
        if (alert.score >= this.highRoiThreshold) this.onHighRoi(alert);
      }

      // Recompute ROI periodically (cheap)
      if (!prev || ts - prev.t > 30_000) this._recomputeRoi(ticker);
    }

    /* ROI model — deterministic, documented; not a claim about real returns */
    _score(ticker) {
      const liq = this.liquidity.get(ticker) || 0;
      const swings = (this.swingTimes.get(ticker) || []).length;
      const p = (this.lastPrice.get(ticker) || {}).p ?? 0.5;
      const distFactor = 1 - Math.abs(p - 0.5) * 0.8; // 1.0 at mid, 0.6 at extremes
      const liqTerm = Math.min(3, Math.log10(1 + liq));          // 0..3
      const swingTerm = Math.min(3, swings / 5 * 3);             // 0..3
      return (liqTerm + swingTerm) * distFactor;
    }
    _recomputeRoi(ticker) { this.roiScore.set(ticker, this._score(ticker)); }

    /* Event / news links for a jump — search links only, causation NOT verified (F-06) */
    _newsLinks(meta, ts) {
      const q = encodeURIComponent((meta.eventTitle || meta.title || meta.ticker || "").slice(0, 120));
      const d = new Date(ts);
      const day = d.toISOString().slice(0, 10);
      const links = [
        { label: "News search (jump time)", url: `https://news.google.com/search?q=${q}+when:${day}` },
        { label: "Web search", url: `https://www.google.com/search?q=${q}` }
      ];
      if (meta.eventSlug) {
        links.push({ label: "Kalshi event", url: CFG.kalshiProdEventBase + meta.eventSlug });
      }
      return links;
    }

    system(msg) { this.onSystem({ ts: Date.now(), text: msg }); }
  }

  window.AlertEngine = AlertEngine;
})();

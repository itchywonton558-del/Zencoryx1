/* Simulated (paper) trading strategies against demo prices.
 * These are SIMULATIONS only — no orders are placed by this module.
 * Live signed order placement runs server-side (GitHub Actions) if enabled;
 * see tools/simulate_trades.mjs and flagged F-03.
 */
(function () {
  "use strict";
  const CFG = window.KALSHI_CONFIG;

  const STARTING_CASH = 1000; // paper dollars

  class SimEngine {
    constructor(opts) {
      this.strategy = (opts && opts.strategy) || "momentum";
      this.onTrade = opts.onTrade || (() => {});
      this.onFill = opts.onFill || (() => {});
      this.onLog = opts.onLog || (() => {});
      this.enabled = false;
      this.cash = STARTING_CASH;
      this.positions = new Map(); // ticker -> {qty, avgPrice, side, openedTs, strategy}
      this.trades = [];           // closed round-trips
      this.pending = [];          // open orders (paper)
      this.equityCurve = [];      // [{t, equity}]
      this.lastSwing = new Map(); // ticker -> last alert
      this.maxConcurrent = 3;
      this.sizeUsd = 25;
      this.halted = false;
    }

    start() { this.enabled = true; this._log("Simulation started — strategy: " + CFG.strategies[this.strategy].label); }
    stop() { this.enabled = false; this._log("Simulation stopped."); }
    reset() {
      this.cash = STARTING_CASH; this.positions.clear(); this.trades = [];
      this.pending = []; this.equityCurve = []; this.lastSwing.clear();
      this._log("Simulation reset to $" + STARTING_CASH + " paper cash.");
    }
    setStrategy(s) { if (CFG.strategies[s]) { this.strategy = s; this._log("Strategy → " + CFG.strategies[s].label); } }

    _log(t) { this.onLog({ ts: Date.now(), text: t }); }

    /* Feed alerts from AlertEngine */
    onAlert(alert) {
      if (!this.enabled || this.halted) return;
      this.lastSwing.set(alert.ticker, alert);
      if (this.strategy === "momentum") this._momentum(alert);
      else if (this.strategy === "meanReversion") this._meanReversion(alert);
      else if (this.strategy === "roiFilter") this._roiFilter(alert);
      this._markToMarket(alert.ticker, alert.price, alert.ts);
    }

    /* Feed continuous prices (for exits / MTM) */
    onPrice(ticker, price, ts) {
      if (this.positions.has(ticker)) this._markToMarket(ticker, price, ts);
      this._checkExits(ticker, price, ts);
    }

    _momentum(a) {
      const pos = this.positions.get(a.ticker);
      if (pos) return; // already in
      if (this.positions.size >= this.maxConcurrent) return;
      if (this.cash < this.sizeUsd) return;
      const qty = Math.max(1, Math.floor(this.sizeUsd / a.price));
      const cost = qty * a.price;
      if (cost > this.cash) return;
      this.cash -= cost;
      this.positions.set(a.ticker, {
        qty, avgPrice: a.price, side: a.dir === "up" ? "yes" : "no",
        openedTs: a.ts, strategy: "momentum", entryDelta: a.delta
      });
      this.onTrade({ type: "open", ticker: a.ticker, side: a.dir === "up" ? "YES" : "NO",
        qty, price: a.price, ts: a.ts, strategy: "momentum",
        reason: `Swing ${a.delta >= 0 ? "+" : ""}$${a.delta.toFixed(2)} ≥ $0.10` });
    }

    _meanReversion(a) {
      const pos = this.positions.get(a.ticker);
      if (pos) return;
      if (this.positions.size >= this.maxConcurrent) return;
      // Fade: enter opposite the swing when move is large
      if (Math.abs(a.delta) < 0.15) return;
      if (this.cash < this.sizeUsd) return;
      const qty = Math.max(1, Math.floor(this.sizeUsd / a.price));
      const cost = qty * a.price;
      if (cost > this.cash) return;
      this.cash -= cost;
      const side = a.dir === "up" ? "no" : "yes"; // fade the move
      this.positions.set(a.ticker, {
        qty, avgPrice: a.price, side, openedTs: a.ts, strategy: "meanReversion",
        entryDelta: a.delta
      });
      this.onTrade({ type: "open", ticker: a.ticker, side: side.toUpperCase(),
        qty, price: a.price, ts: a.ts, strategy: "meanReversion",
        reason: `Fade move $${a.delta.toFixed(2)} (≥$0.15 extreme)` });
    }

    _roiFilter(a) {
      if (a.score < this.highRoiMin()) return;
      const pos = this.positions.get(a.ticker);
      if (pos || this.positions.size >= this.maxConcurrent || this.cash < this.sizeUsd) return;
      const qty = Math.max(1, Math.floor(this.sizeUsd / a.price));
      const cost = qty * a.price;
      if (cost > this.cash) return;
      this.cash -= cost;
      this.positions.set(a.ticker, {
        qty, avgPrice: a.price, side: a.dir === "up" ? "yes" : "no",
        openedTs: a.ts, strategy: "roiFilter", entryDelta: a.delta
      });
      this.onTrade({ type: "open", ticker: a.ticker, side: a.dir === "up" ? "YES" : "NO",
        qty, price: a.price, ts: a.ts, strategy: "roiFilter",
        reason: `High-ROI score ${a.score.toFixed(2)} ≥ ${this.highRoiMin().toFixed(2)}` });
    }

    highRoiMin() { return 1.0; }

    _checkExits(ticker, price, ts) {
      const pos = this.positions.get(ticker);
      if (!pos) return;
      const move = price - pos.avgPrice;
      let exit = false, why = "";
      if (pos.strategy === "momentum") {
        // Exit on stall/reversal ≥ $0.05 against entry dir, or profit ≥ $0.12
        const signed = pos.side === "yes" ? move : -move;
        if (signed >= 0.12) { exit = true; why = `Take profit ${signed >= 0 ? "+" : ""}$${signed.toFixed(2)}`; }
        else if (signed <= -0.05) { exit = true; why = `Stop/reversal $${signed.toFixed(2)}`; }
      } else if (pos.strategy === "meanReversion") {
        const signed = pos.side === "yes" ? move : -move;
        if (signed >= 0.05) { exit = true; why = `Reverted +$${signed.toFixed(2)}`; }
        else if (signed <= -0.10) { exit = true; why = `Stop $${signed.toFixed(2)}`; }
      } else if (pos.strategy === "roiFilter") {
        const signed = pos.side === "yes" ? move : -move;
        if (signed >= 0.10 || signed <= -0.06) { exit = true; why = `ROI exit $${signed.toFixed(2)}`; }
      }
      // Time stop: 4 hours
      if (!exit && ts - pos.openedTs > 4 * 3600_000) { exit = true; why = "Time stop (4h)"; }
      if (exit) this.close(ticker, price, ts, why);
    }

    close(ticker, price, ts, reason) {
      const pos = this.positions.get(ticker);
      if (!pos) return;
      const proceeds = pos.qty * price;
      this.cash += proceeds;
      const pnl = proceeds - pos.qty * pos.avgPrice;
      this.trades.push({
        ticker, strategy: pos.strategy, side: pos.side.toUpperCase(),
        qty: pos.qty, entry: pos.avgPrice, exit: price, pnl,
        openedTs: pos.openedTs, closedTs: ts, reason
      });
      this.positions.delete(ticker);
      this.onFill({ type: "close", ticker, qty: pos.qty, price, pnl, ts,
        strategy: pos.strategy, reason });
      this._log(`CLOSE ${ticker} ${pos.qty} @ $${price.toFixed(2)} → P&L ${pnl >= 0 ? "+" : ""}$${pnl.toFixed(2)} (${reason})`);
    }

    closeAll(priceFn, ts) {
      for (const [t, pos] of [...this.positions]) {
        const p = priceFn(t);
        if (typeof p === "number") this.close(t, p, ts, "Manual close-all");
      }
    }

    _markToMarket(ticker, price, ts) {
      const equity = this.cash + [...this.positions.entries()].reduce((s, [t, pos]) => {
        const p = (t === ticker) ? price : (this.lastPriceOf(t) ?? pos.avgPrice);
        return s + pos.qty * p;
      }, 0);
      const last = this.equityCurve[this.equityCurve.length - 1];
      if (!last || ts - last.t > 15_000) this.equityCurve.push({ t: ts, equity });
      if (this.equityCurve.length > 2000) this.equityCurve.shift();
    }

    lastPriceOf(t) {
      // filled by dashboard via engine.lastPrice passthrough
      return this._priceFn ? this._priceFn(t) : undefined;
    }

    setPriceFn(fn) { this._priceFn = fn; }

    stats() {
      const closed = this.trades;
      const wins = closed.filter(t => t.pnl > 0).length;
      const losses = closed.filter(t => t.pnl < 0).length;
      const gross = closed.reduce((s, t) => s + t.pnl, 0);
      const openPnl = [...this.positions.entries()].reduce((s, [t, pos]) => {
        const p = (this._priceFn && this._priceFn(t)) ?? pos.avgPrice;
        return s + pos.qty * (p - pos.avgPrice) * (pos.side === "yes" ? 1 : 1);
      }, 0);
      const equity = this.cash + openPnl + [...this.positions].reduce((s, [t, pos]) => {
        const p = (this._priceFn && this._priceFn(t)) ?? pos.avgPrice;
        return s + pos.qty * p - pos.qty * pos.avgPrice + pos.qty * pos.avgPrice - pos.qty * pos.avgPrice;
      }, 0);
      // simpler equity: cash + market value of positions
      const mv = [...this.positions.entries()].reduce((s, [t, pos]) => {
        const p = (this._priceFn && this._priceFn(t)) ?? pos.avgPrice;
        return s + pos.qty * p;
      }, 0);
      return {
        cash: this.cash, marketValue: mv, equity: this.cash + mv,
        realizedPnl: gross, wins, losses,
        winRate: closed.length ? wins / closed.length : 0,
        openCount: this.positions.size, closedCount: closed.length,
        returnPct: ((this.cash + mv) - STARTING_CASH) / STARTING_CASH * 100
      };
    }

    byCategory() {
      const cats = {};
      for (const t of this.trades) {
        const k = t.strategy;
        cats[k] = cats[k] || { count: 0, pnl: 0, wins: 0 };
        cats[k].count++; cats[k].pnl += t.pnl;
        if (t.pnl > 0) cats[k].wins++;
      }
      return cats;
    }
  }

  SimEngine.STARTING_CASH = STARTING_CASH;
  window.SimEngine = SimEngine;
})();

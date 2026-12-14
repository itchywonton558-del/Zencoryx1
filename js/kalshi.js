/* Kalshi Demo REST + WebSocket client (browser-side, public data only).
 *
 * Field names verified against official docs (2026-12-14):
 *  - Market fields are fixed-point strings: last_price_dollars, yes_bid_dollars,
 *    volume_24h_fp, open_interest_fp … (integer-cent fields were removed;
 *    see https://docs.kalshi.com/api-reference/market/get-market)
 *  - Orderbook: { orderbook_fp: { yes_dollars: [[price,count],…], no_dollars: […] } }
 *    bids only — YES ask = 1 − best NO bid (official reciprocal rule):
 *    https://docs.kalshi.com/getting_started/orderbook_responses
 *  - Events: { events: [{ event_ticker, series_ticker, title, category,
 *    settlement_sources:[{name,url}], markets:[…] }] }
 *    https://docs.kalshi.com/api-reference/events/get-events
 *  - Candlesticks: /series/{series}/markets/{ticker}/candlesticks
 *    ?start_ts&end_ts (seconds) &period_interval=1|60|1440
 *    https://docs.kalshi.com/api-reference/market/get-market-candlesticks
 *  - WebSocket handshake REQUIRES KALSHI-ACCESS-* headers (browsers cannot send
 *    custom WS headers) → REST polling is the browser path; WS is attempted and
 *    falls back gracefully. See flagged F-09.
 *    https://docs.kalshi.com/getting_started/quick_start_websockets
 *
 * Signing (Ed25519) for authenticated REST is NOT done here (CORS preflight, F-03).
 */
(function () {
  "use strict";
  const CFG = window.KALSHI_CONFIG;

  class KalshiClient {
    constructor() {
      this.base = CFG.restBase;
      this.wsUrl = CFG.wsUrl;
      this.ws = null;
      this.wsHandlers = { message: [], open: [], close: [], error: [] };
      this.reconnectDelay = 3000;
      this._subs = new Set();       // market tickers
      this._subId = 1;
      this.wsAvailable = null;      // null=unknown, true/false after attempt
    }

    /* ---------- REST (public, no auth) ---------- */
    async get(path, params) {
      const url = new URL(this.base + path);
      if (params) for (const [k, v] of Object.entries(params)) {
        if (v !== undefined && v !== null && v !== "") url.searchParams.set(k, v);
      }
      const res = await fetch(url.toString(), { headers: { "Accept": "application/json" } });
      if (!res.ok) {
        const body = await res.text().catch(() => "");
        const err = new Error(`Kalshi REST ${res.status} ${path}: ${body.slice(0, 300)}`);
        err.status = res.status;
        throw err;
      }
      return res.json();
    }

    getExchangeStatus() { return this.get("/exchange/status"); }
    getMarket(ticker)   { return this.get("/markets/" + encodeURIComponent(ticker)); }
    getOrderBook(ticker, depth) {
      return this.get("/markets/" + encodeURIComponent(ticker) + "/orderbook", depth ? { depth } : undefined);
    }
    // Events include titles, series_ticker, settlement_sources and nested markets
    getEvents(params) { return this.get("/events", params); }
    getCandlesticks(seriesTicker, marketTicker, params) {
      return this.get(`/series/${encodeURIComponent(seriesTicker)}/markets/${encodeURIComponent(marketTicker)}/candlesticks`, params);
    }

    /* Normalize a fixed-point dollar string to a number; null if absent/invalid */
    static dollars(v) {
      if (v === null || v === undefined || v === "") return null;
      const n = Number(v);
      return Number.isFinite(n) ? n : null;
    }
    static fp(v) {
      if (v === null || v === undefined || v === "") return null;
      const n = Number(v);
      return Number.isFinite(n) ? n : null;
    }

    /* ---------- WebSocket (attempt; graceful fallback) ---------- */
    on(evt, fn) { if (this.wsHandlers[evt]) this.wsHandlers[evt].push(fn); return this; }
    _emit(evt, arg) { (this.wsHandlers[evt] || []).forEach(fn => { try { fn(arg); } catch (e) { console.error(e); } }); }

    connect() {
      if (this.ws && (this.ws.readyState === 0 || this.ws.readyState === 1)) return;
      try { this.ws = new WebSocket(this.wsUrl); }
      catch (e) { this.wsAvailable = false; this._emit("error", e); return; }

      this.ws.onopen = () => {
        this.wsAvailable = true;
        this.reconnectDelay = 3000;
        this._emit("open");
        // Official subscribe shape (quick_start_websockets):
        // {id, cmd:"subscribe", params:{channels:[…], market_tickers:[…]}}
        this._send({ id: this._subId++, cmd: "subscribe",
          params: { channels: ["trade"], market_tickers: [...this._subs] } });
        this._send({ id: this._subId++, cmd: "subscribe",
          params: { channels: ["ticker"], market_tickers: [...this._subs] } });
      };
      this.ws.onmessage = (ev) => {
        let msg; try { msg = JSON.parse(ev.data); } catch { return; }
        this._emit("message", msg);
      };
      this.ws.onerror = (ev) => {
        // Browsers cannot attach KALSHI-ACCESS-* headers to WS handshakes (F-09).
        this.wsAvailable = false;
        this._emit("error", ev);
      };
      this.ws.onclose = () => {
        this._emit("close");
        if (this.wsAvailable !== false) {
          // only retry while we haven't concluded it's an auth/protocol failure
          setTimeout(() => this.connect(), this.reconnectDelay);
          this.reconnectDelay = Math.min(this.reconnectDelay * 1.8, 60000);
        }
      };
    }

    _send(obj) {
      if (this.ws && this.ws.readyState === 1) this.ws.send(JSON.stringify(obj));
    }

    subscribeMarket(ticker) {
      this._subs.add(ticker);
      // Live re-subscribe if connected (add_markets via new subscribe on same channel
      // is not allowed mid-subscription; simplest: send subscribe for trade+ticker
      // only when not yet sent for this ticker — handled by resubscribeAll())
      this._send({ id: this._subId++, cmd: "subscribe",
        params: { channels: ["trade", "ticker"], market_tickers: [ticker] } });
    }

    unsubscribeMarket(ticker) {
      this._subs.delete(ticker);
      this._send({ id: this._subId++, cmd: "unsubscribe",
        params: { channels: ["trade", "ticker"], market_tickers: [ticker] } });
    }

    close() { try { this.ws && this.ws.close(); } catch {} }
  }

  window.KalshiClient = KalshiClient;
})();

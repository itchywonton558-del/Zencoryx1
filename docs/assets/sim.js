/* Zencoryx1 Kalshi demo simulator — deterministic, labeled SIMULATED.
 * Seed: 'zencoryx1-v1'. No network. Mirrors server/simulator.js.
 * Topics (only): gas, elections, culture, crypto, golf.
 */
(function (global) {
  'use strict';
  function hashSeed(str) {
    let h = 2166136261;
    for (let i = 0; i < str.length; i++) { h ^= str.charCodeAt(i); h = Math.imul(h, 16777619); }
    return h >>> 0;
  }
  function mulberry32(a) {
    return function () {
      a |= 0; a = (a + 0x6D2B79F5) | 0;
      let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }
  var TOPICS = ['gas', 'elections', 'culture', 'crypto', 'golf'];
  var TOPIC_LABEL = { gas: 'Gas Prices', elections: 'Elections', culture: 'Culture', crypto: 'Crypto', golf: 'Golf' };
  var CATALYSTS = {
    gas: [
      { label: 'EIA — Petroleum & Other Liquids', url: 'https://www.eia.gov/petroleum/' },
      { label: 'EIA — Gasoline Prices', url: 'https://www.eia.gov/dnav/pet/hist/LeafHandler.ashx?n=PET&s=MTT&f=W' }
    ],
    elections: [
      { label: 'FEC — Election Results', url: 'https://www.fec.gov/introduction/campaign-finance/election-and-voting-information/' },
      { label: 'USA.gov — Voting & Elections', url: 'https://www.usa.gov/voting' }
    ],
    culture: [
      { label: 'Billboard — Charts', url: 'https://www.billboard.com/charts/' },
      { label: 'Box Office Mojo', url: 'https://www.boxofficemojo.com/' }
    ],
    crypto: [
      { label: 'Coinbase — Prices', url: 'https://www.coinbase.com/price' },
      { label: 'SEC — Crypto Assets', url: 'https://www.sec.gov/spotlight/crypto-assets' }
    ],
    golf: [
      { label: 'PGA Tour — Leaderboard', url: 'https://www.pgatour.com/leaderboard' },
      { label: 'USGA — Championships', url: 'https://www.usga.org/' }
    ]
  };
  var EVENT_DEFS = [
    { topic: 'gas', ticker: 'SIM-GAS-01', title: 'US avg gasoline price above $3.50/gal at month-end', base: 0.42, vol: 0.012, volume: 182400, model: 0.48 },
    { topic: 'gas', ticker: 'SIM-GAS-02', title: 'Crude oil closes above $85/bbl this week', base: 0.55, vol: 0.016, volume: 141200, model: 0.50 },
    { topic: 'gas', ticker: 'SIM-GAS-03', title: 'Natural gas futures above $3.00/MMBtu at close', base: 0.38, vol: 0.014, volume: 98600, model: 0.44 },
    { topic: 'gas', ticker: 'SIM-GAS-04', title: 'Diesel price above $4.00/gal nationally', base: 0.31, vol: 0.011, volume: 74300, model: 0.36 },
    { topic: 'elections', ticker: 'SIM-ELE-01', title: 'Incumbent party wins Senate majority', base: 0.52, vol: 0.013, volume: 312500, model: 0.57 },
    { topic: 'elections', ticker: 'SIM-ELE-02', title: 'Turnout above 60% in presidential election', base: 0.61, vol: 0.010, volume: 268900, model: 0.64 },
    { topic: 'elections', ticker: 'SIM-ELE-03', title: 'House majority flips party control', base: 0.47, vol: 0.015, volume: 204700, model: 0.43 },
    { topic: 'elections', ticker: 'SIM-ELE-04', title: 'Governor race decided by <1% margin', base: 0.29, vol: 0.012, volume: 118300, model: 0.33 },
    { topic: 'culture', ticker: 'SIM-CUL-01', title: 'Film tops weekend box office with $50M+', base: 0.44, vol: 0.017, volume: 156800, model: 0.40 },
    { topic: 'culture', ticker: 'SIM-CUL-02', title: 'Album debuts #1 on Billboard 200', base: 0.58, vol: 0.014, volume: 132400, model: 0.62 },
    { topic: 'culture', ticker: 'SIM-CUL-03', title: 'Streaming show renews for Season 2', base: 0.66, vol: 0.009, volume: 89400, model: 0.70 },
    { topic: 'culture', ticker: 'SIM-CUL-04', title: 'Award show viewership above 10M', base: 0.36, vol: 0.013, volume: 67100, model: 0.31 },
    { topic: 'crypto', ticker: 'SIM-CRY-01', title: 'Bitcoin above $100,000 at month-end', base: 0.49, vol: 0.022, volume: 421600, model: 0.45 },
    { topic: 'crypto', ticker: 'SIM-CRY-02', title: 'Ethereum above $4,000 at month-end', base: 0.41, vol: 0.020, volume: 287300, model: 0.47 },
    { topic: 'crypto', ticker: 'SIM-CRY-03', title: 'Bitcoin ETF net inflow above $500M this week', base: 0.63, vol: 0.015, volume: 198500, model: 0.68 },
    { topic: 'crypto', ticker: 'SIM-CRY-04', title: 'Solana above $200 at month-end', base: 0.35, vol: 0.024, volume: 112900, model: 0.39 },
    { topic: 'golf', ticker: 'SIM-GLF-01', title: 'World #1 wins the next major championship', base: 0.28, vol: 0.011, volume: 98400, model: 0.30 },
    { topic: 'golf', ticker: 'SIM-GLF-02', title: 'Defending champion makes the cut', base: 0.72, vol: 0.008, volume: 87600, model: 0.75 },
    { topic: 'golf', ticker: 'SIM-GLF-03', title: 'Final round decided by 1 stroke or less', base: 0.33, vol: 0.012, volume: 71200, model: 0.36 },
    { topic: 'golf', ticker: 'SIM-GLF-04', title: 'Underdog (ranked 50+) wins a PGA Tour event', base: 0.18, vol: 0.010, volume: 54300, model: 0.16 }
  ];

  function createEngine(opts) {
    opts = opts || {};
    var rng = mulberry32(hashSeed(opts.seed || 'zencoryx1-v1'));
    var events = EVENT_DEFS.map(function (d) {
      var hist = [];
      var p = d.base;
      // backfill 120 ticks so minute/hour windows have data
      for (var i = 0; i < 120; i++) {
        p = clamp(p + (rng() - 0.5) * d.vol * 2, 0.02, 0.98);
        hist.push({ t: Date.now() - (120 - i) * 1000, p: round4(p) });
      }
      return {
        ticker: d.ticker, topic: d.topic, title: d.title, price: round4(p), prevPrice: round4(p),
        history: hist, volume: d.volume, modelProb: d.model, volatility: d.vol,
        status: 'live', result: null, resolvedAt: null,
        orderbook: makeBook(rng, p), swings: []
      };
    });
    var engine = {
      events: events, tick: 0, alerts: [], trades: [], equity: [10000],
      bankroll: 10000, rng: rng, listeners: { alert: [], tick: [], trade: [], resolve: [] },
      on: function (k, fn) { this.listeners[k].push(fn); },
      emit: function (k, v) { this.listeners[k].forEach(function (f) { try { f(v); } catch (e) {} }); }
    };
    engine.step = function () {
      engine.tick++;
      events.forEach(function (ev) {
        if (ev.status !== 'live') return;
        var shock = (rng() < 0.06) ? (rng() < 0.5 ? -1 : 1) * (0.10 + rng() * 0.08) : 0;
        var drift = (rng() - 0.5) * ev.volatility * 2;
        var old = ev.price;
        ev.prevPrice = old;
        ev.price = clamp(round4(old + drift + shock), 0.02, 0.98);
        ev.history.push({ t: Date.now(), p: ev.price });
        if (ev.history.length > 600) ev.history.shift();
        ev.volume += Math.floor(rng() * 800);
        ev.orderbook = makeBook(rng, ev.price);
        var windowRef = ev.history.length > 5 ? ev.history[ev.history.length - 6].p : old;
        var swing = round4(ev.price - windowRef);
        if (Math.abs(swing) >= 0.10) {
          var alert = {
            id: 'A' + engine.tick + '-' + ev.ticker, ticker: ev.ticker, topic: ev.topic, title: ev.title,
            time: new Date().toISOString(), from: windowRef, to: ev.price, delta: swing,
            modelProb: ev.modelProb, edge: round4(ev.modelProb - ev.price),
            roi: ev.price > 0 ? round4((ev.modelProb - ev.price) / ev.price) : 0,
            catalysts: CATALYSTS[ev.topic] || []
          };
          alert.highRoi = alert.roi >= 0.25 && alert.edge >= 0.05;
          ev.swings.push(alert); engine.alerts.unshift(alert);
          if (engine.alerts.length > 300) engine.alerts.pop();
          engine.emit('alert', alert);
        }
        // occasional resolution: ~1 per 400 ticks per event after tick 200
        if (engine.tick > 200 && rng() < 0.0025) resolveEvent(ev, rng);
      });
      engine.emit('tick', engine.tick);
    };
    function resolveEvent(ev, r) {
      var yes = r() < ev.modelProb;
      ev.status = 'resolved'; ev.result = yes ? 'yes' : 'no'; ev.resolvedAt = new Date().toISOString();
      ev.price = yes ? 1 : 0;
      ev.history.push({ t: Date.now(), p: ev.price });
      engine.emit('resolve', { ticker: ev.ticker, result: ev.result, time: ev.resolvedAt });
      settleTrades(engine, ev);
    }
    engine.resolveNow = function (ticker) {
      var ev = events.find(function (e) { return e.ticker === ticker; });
      if (ev && ev.status === 'live') resolveEvent(ev, rng);
    };
    return engine;
  }
  function clamp(v, a, b) { return Math.max(a, Math.min(b, v)); }
  function round4(v) { return Math.round(v * 10000) / 10000; }
  function makeBook(rng, mid) {
    var bids = [], asks = [];
    for (var i = 1; i <= 5; i++) {
      bids.push({ price: clamp(round4(mid - i * 0.01), 0.01, 0.99), size: Math.floor(50 + rng() * 900) });
      asks.push({ price: clamp(round4(mid + i * 0.01), 0.01, 0.99), size: Math.floor(50 + rng() * 900) });
    }
    return { bids: bids, asks: asks, spread: round4(asks[0].price - bids[0].price) };
  }
  function settleTrades(engine, ev) {
    engine.trades.forEach(function (tr) {
      if (tr.ticker === ev.ticker && tr.status === 'open') {
        var win = (tr.side === 'yes' && ev.result === 'yes') || (tr.side === 'no' && ev.result === 'no');
        tr.status = 'settled'; tr.settledAt = new Date().toISOString(); tr.result = ev.result;
        tr.pnl = win ? round2(tr.contracts * (1 - tr.price)) : round2(-tr.contracts * tr.price);
        engine.bankroll = round2(engine.bankroll + tr.contracts * (win ? 1 : 0) - 0); // stake already deducted at open
        engine.equity.push(engine.bankroll);
        engine.emit('trade', tr);
      }
    });
  }
  function round2(v) { return Math.round(v * 100) / 100; }

  // ---- Strategies (pure functions over engine state) ----
  var STRATEGIES = {
    momentum: { label: 'Momentum', desc: 'Buy YES when price is rising fast (5-tick Δ > +$0.03) and below $0.85.' },
    meanrev: { label: 'Mean-Reversion', desc: 'Buy YES after a sharp drop (5-tick Δ < −$0.08) when model still favors YES (edge ≥ $0.05).' },
    value: { label: 'Value / High-ROI', desc: 'Buy YES only when ROI ≥ 25% and edge ≥ $0.05 (same filter as the ROI chat).' },
    fade: { label: 'Liquidity Fade', desc: 'Buy NO when YES is extreme (>$0.90 or <$0.10) and model disagrees with the extreme.' }
  };
  function strategySignal(name, ev) {
    var hist = ev.history;
    var ref = hist.length > 5 ? hist[hist.length - 6].p : ev.prevPrice;
    var delta = round4(ev.price - ref);
    var edge = round4(ev.modelProb - ev.price);
    var roi = ev.price > 0 ? (ev.modelProb - ev.price) / ev.price : 0;
    if (name === 'momentum' && delta > 0.03 && ev.price < 0.85) return { side: 'yes', reason: 'Δ' + delta.toFixed(2) + ' momentum' };
    if (name === 'meanrev' && delta < -0.08 && edge >= 0.05) return { side: 'yes', reason: 'drop ' + delta.toFixed(2) + ', edge ' + edge.toFixed(2) };
    if (name === 'value' && roi >= 0.25 && edge >= 0.05) return { side: 'yes', reason: 'ROI ' + (roi * 100).toFixed(0) + '%, edge ' + edge.toFixed(2) };
    if (name === 'fade' && (ev.price > 0.90 || ev.price < 0.10) && Math.abs(edge) > 0.03) return { side: 'no', reason: 'extreme ' + ev.price.toFixed(2) + ', model ' + ev.modelProb.toFixed(2) };
    return null;
  }
  function placeSimTrade(engine, strategy, ev, contracts) {
    contracts = contracts || 10;
    var sig = strategySignal(strategy, ev);
    if (!sig) return null;
    var cost = round2(contracts * (sig.side === 'yes' ? ev.price : 1 - ev.price));
    if (cost > engine.bankroll) return null;
    engine.bankroll = round2(engine.bankroll - cost);
    var tr = {
      id: 'T' + (engine.trades.length + 1), strategy: strategy, ticker: ev.ticker, topic: ev.topic,
      side: sig.side, contracts: contracts, price: sig.side === 'yes' ? ev.price : round4(1 - ev.price),
      cost: cost, reason: sig.reason, time: new Date().toISOString(), status: 'open', pnl: null, result: null
    };
    engine.trades.unshift(tr);
    engine.emit('trade', tr);
    return tr;
  }
  function runStrategies(engine, enabled) {
    enabled = enabled || Object.keys(STRATEGIES);
    engine.events.forEach(function (ev) {
      if (ev.status !== 'live') return;
      enabled.forEach(function (s) {
        var open = engine.trades.some(function (t) { return t.ticker === ev.ticker && t.strategy === s && t.status === 'open'; });
        if (!open) placeSimTrade(engine, s, ev, 10);
      });
    });
  }

  global.ZencoryxSim = { TOPICS: TOPICS, TOPIC_LABEL: TOPIC_LABEL, CATALYSTS: CATALYSTS, EVENT_DEFS: EVENT_DEFS, createEngine: createEngine, STRATEGIES: STRATEGIES, strategySignal: strategySignal, placeSimTrade: placeSimTrade, runStrategies: runStrategies };
})(typeof window !== 'undefined' ? window : globalThis);

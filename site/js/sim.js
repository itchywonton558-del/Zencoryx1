/**
 * Simulated demo feed.
 * IMPORTANT: This is NOT live Kalshi data. It exists so the dashboard remains
 * interactive when the public Kalshi demo API is unreachable from the browser
 * (e.g. CORS/network restrictions). Values are synthetic and labeled unverified.
 */
(function () {
  const cfg = window.KALSHI_CONFIG;

  function mulberry32(a) {
    return function() {
      let t = a += 0x6D2B79F5;
      t = Math.imul(t ^ t >>> 15, t | 1);
      t ^= t + Math.imul(t ^ t >>> 7, t | 61);
      return ((t ^ t >>> 14) >>> 0) / 4294967296;
    };
  }
  const rand = mulberry32(20261214);

  function jitter(price, maxStep=0.03) {
    const delta = (rand() - 0.5) * 2 * maxStep;
    let next = price + delta;
    next = Math.max(0.01, Math.min(0.99, next));
    return Math.round(next * 100) / 100;
  }

  function makeMarket({topic_id, ticker, event_ticker, series_ticker, event_title, title, subtitle, price, volume_24h, open_interest, status, close_time}) {
    const p = price;
    return {
      topic_id,
      ticker,
      event_ticker,
      series_ticker,
      event_title,
      event_sub_title: "",
      category: topic_id,
      title,
      subtitle: subtitle || "",
      status: status || "open",
      yes_bid_dollars: Math.max(0.01, +(p - 0.01).toFixed(2)),
      yes_ask_dollars: Math.min(0.99, +(p + 0.01).toFixed(2)),
      spread_dollars: 0.02,
      last_price_dollars: p,
      display_price_dollars: p,
      previous_price_dollars: p,
      volume_fp: volume_24h,
      volume_24h_fp: volume_24h,
      open_interest_fp: open_interest,
      dollar_volume_24h_approx: +(volume_24h * p).toFixed(2),
      close_time: close_time || null,
      updated_time: new Date().toISOString(),
      result: null,
      rules_primary: "Simulated demo market (not live Kalshi data).",
      rules_secondary: null,
      kalshi_url: series_ticker ? `https://kalshi.com/markets/${series_ticker.toLowerCase()}` : "https://kalshi.com/markets",
      simulated: true
    };
  }

  // Synthetic seed markets across the 5 required topics.
  // Values are SIMULATED (unverified) for demo interactivity.
  const seedMarkets = [
    makeMarket({topic_id:"gas_prices", ticker:"KXGAS-26DEC-AVG-3.25", event_ticker:"KXGAS-26DEC", series_ticker:"KXGAS", event_title:"US national average gas price (monthly)", title:"Will US avg gas price be >= $3.25 in Dec 2026?", subtitle:"Gas Prices", price:0.42, volume_24h:18500, open_interest:9200, close_time:"2026-12-31T23:59:00Z"}),
    makeMarket({topic_id:"gas_prices", ticker:"KXGAS-26DEC-AVG-3.50", event_ticker:"KXGAS-26DEC", series_ticker:"KXGAS", event_title:"US national average gas price (monthly)", title:"Will US avg gas price be >= $3.50 in Dec 2026?", subtitle:"Gas Prices", price:0.28, volume_24h:12400, open_interest:6100, close_time:"2026-12-31T23:59:00Z"}),
    makeMarket({topic_id:"elections", ticker:"KXPRES-2028-GOP-NOM", event_ticker:"KXPRES-2028", series_ticker:"KXPRES", event_title:"2028 US Presidential Election", title:"Will a Republican win the 2028 US Presidential election?", subtitle:"Elections", price:0.51, volume_24h:54000, open_interest:210000, close_time:"2028-11-07T23:59:00Z"}),
    makeMarket({topic_id:"elections", ticker:"KXSENATE-2026-CONTROL", event_ticker:"KXSENATE-2026", series_ticker:"KXSENATE", event_title:"2026 US Senate control", title:"Will Democrats control the Senate after 2026 election?", subtitle:"Elections", price:0.46, volume_24h:33800, open_interest:154000, close_time:"2026-11-04T23:59:00Z"}),
    makeMarket({topic_id:"culture", ticker:"KXOSCAR-2027-BESTPIC", event_ticker:"KXOSCAR-2027", series_ticker:"KXOSCAR", event_title:"Oscars 2027", title:"Will an original screenplay win Best Picture at Oscars 2027?", subtitle:"Culture", price:0.37, volume_24h:8600, open_interest:24000, close_time:"2027-03-15T23:59:00Z"}),
    makeMarket({topic_id:"culture", ticker:"KXBOXOFFICE-2026-1B", event_ticker:"KXBOXOFFICE-2026", series_ticker:"KXCULTURE", event_title:"2026 Box Office", title:"Will any 2026 film gross >= $1B worldwide?", subtitle:"Culture", price:0.63, volume_24h:15200, open_interest:41000, close_time:"2026-12-31T23:59:00Z"}),
    makeMarket({topic_id:"crypto", ticker:"KXBTC-2026-150K", event_ticker:"KXBTC-2026", series_ticker:"KXBTC", event_title:"Bitcoin price milestones 2026", title:"Will Bitcoin trade at or above $150,000 in 2026?", subtitle:"Crypto", price:0.34, volume_24h:78000, open_interest:305000, close_time:"2026-12-31T23:59:00Z"}),
    makeMarket({topic_id:"crypto", ticker:"KXETH-2026-8K", event_ticker:"KXETH-2026", series_ticker:"KXETH", event_title:"Ethereum price milestones 2026", title:"Will Ethereum trade at or above $8,000 in 2026?", subtitle:"Crypto", price:0.29, volume_24h:46300, open_interest:188000, close_time:"2026-12-31T23:59:00Z"}),
    makeMarket({topic_id:"golf", ticker:"KXMASTERS-2027-WINNER-USA", event_ticker:"KXMASTERS-2027", series_ticker:"KXMASTERS", event_title:"The Masters 2027", title:"Will an American golfer win The Masters 2027?", subtitle:"Golf", price:0.58, volume_24h:6900, open_interest:17500, close_time:"2027-04-12T23:59:00Z"}),
    makeMarket({topic_id:"golf", ticker:"KXPGA-2026-MAJOR-LEFTY", event_ticker:"KXPGA-2026", series_ticker:"KXPGA", event_title:"PGA majors 2026", title:"Will a left-handed golfer win a 2026 PGA major?", subtitle:"Golf", price:0.22, volume_24h:4100, open_interest:9800, close_time:"2026-07-20T23:59:00Z"})
  ];

  const state = {
    markets: JSON.parse(JSON.stringify(seedMarkets)),
    lastUpdated: new Date().toISOString(),
    mode: "simulated" // 'simulated' | 'live'
  };

  function tickSimulated() {
    state.markets = state.markets.map(m => {
      const next = jitter(m.display_price_dollars, 0.04);
      const prev = m.display_price_dollars;
      const bid = Math.max(0.01, +(next - 0.01).toFixed(2));
      const ask = Math.min(0.99, +(next + 0.01).toFixed(2));
      // Drift volume slightly
      const vol24 = Math.max(100, Math.round(m.volume_24h_fp * (1 + (rand() - 0.45) * 0.01)));
      return {
        ...m,
        previous_price_dollars: prev,
        last_price_dollars: next,
        display_price_dollars: next,
        yes_bid_dollars: bid,
        yes_ask_dollars: ask,
        spread_dollars: +(ask - bid).toFixed(2),
        volume_24h_fp: vol24,
        volume_fp: Math.max(m.volume_fp, vol24),
        dollar_volume_24h_approx: +(vol24 * next).toFixed(2),
        updated_time: new Date().toISOString()
      };
    });
    state.lastUpdated = new Date().toISOString();
    return state.markets;
  }

  function getMarkets() { return JSON.parse(JSON.stringify(state.markets)); }
  function getState() { return { ...state, markets: getMarkets() }; }

  window.SimFeed = { getMarkets, getState, tickSimulated, seedMarkets };
})();

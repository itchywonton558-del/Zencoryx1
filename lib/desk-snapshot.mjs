import {
  OFFICIAL_SOURCES,
  TOPICS,
  TOPIC_MAP,
  classifySeries,
  compareEventActivity,
  eventActivity,
  eventSource,
  finite,
  marketActivity,
  marketSource,
  quoteOf,
  safeHttpUrl,
  seriesWebsite,
} from './desk-core.mjs';

export function isBinaryEventMarket(market) {
  return market?.market_type === 'binary' && !/^KX(?:MVE|RFQ)/i.test(String(market.ticker || '')) &&
    !/^KX(?:MVE|RFQ)/i.test(String(market.event_ticker || '')) && !(market.mve_selected_legs?.length);
}

export function toSeriesRow(series, classification, observedAt) {
  return {
    ticker: series.ticker,
    title: series.title || '',
    primary_category: series.category || null,
    categories: Array.isArray(series.categories) ? series.categories : [],
    tags: Array.isArray(series.tags) ? series.tags : [],
    topic: classification.topic,
    classification_method: classification.method,
    classification_evidence: classification.evidence,
    fee_type: series.fee_type || null,
    fee_multiplier: finite(series.fee_multiplier) ?? 1,
    volume_fp: finite(series.volume_fp),
    settlement_sources: Array.isArray(series.settlement_sources) ? series.settlement_sources : [],
    contract_url: safeHttpUrl(series.contract_url),
    contract_terms_url: safeHttpUrl(series.contract_terms_url),
    source_url: `https://external-api.demo.kalshi.co/trade-api/v2/series/${encodeURIComponent(series.ticker)}`,
    cataloged_at: observedAt,
  };
}

function roundedMetrics(values) {
  return Object.fromEntries(Object.entries(values).map(([key, value]) => [key, value === null ? null : Number(value.toFixed(6))]));
}

export function toMarketRow(market, event, series, quoteTracked, observedAt) {
  const quote = quoteOf(market);
  const activity = roundedMetrics(marketActivity(market));
  const seriesTicker = event.series_ticker;
  return {
    ticker: market.ticker,
    event_ticker: event.event_ticker,
    series_ticker: seriesTicker,
    topic: event._topic,
    title: market.title || '',
    subtitle: market.subtitle || null,
    yes_sub_title: market.yes_sub_title || null,
    market_type: 'binary',
    status: market.status || '',
    result: ['yes', 'no'].includes(String(market.result || '').toLowerCase()) ? String(market.result).toLowerCase() : null,
    open_time: market.open_time || null,
    close_time: market.close_time || null,
    expected_expiration_time: market.expected_expiration_time || null,
    latest_expiration_time: market.latest_expiration_time || null,
    settlement_ts: market.settlement_ts || null,
    settlement_value_dollars: finite(market.settlement_value_dollars),
    expiration_value: market.expiration_value || null,
    rules_primary: market.rules_primary || null,
    yes_bid_dollars: finite(market.yes_bid_dollars),
    yes_ask_dollars: finite(market.yes_ask_dollars),
    no_bid_dollars: finite(market.no_bid_dollars),
    no_ask_dollars: finite(market.no_ask_dollars),
    yes_bid_size_fp: finite(market.yes_bid_size_fp),
    yes_ask_size_fp: finite(market.yes_ask_size_fp),
    last_price_dollars: finite(market.last_price_dollars),
    previous_price_dollars: finite(market.previous_price_dollars),
    mark_dollars: quote.mark,
    mark_basis: quote.mark_basis,
    volume_fp: activity.volume_fp,
    volume_24h_fp: activity.volume_24h_fp,
    open_interest_fp: activity.open_interest_fp,
    notional_value_dollars: finite(market.notional_value_dollars),
    dollar_volume_24h: activity.dollar_volume_24h,
    lifetime_dollar_volume: activity.lifetime_dollar_volume,
    estimated_turnover_24h: activity.estimated_turnover_24h,
    fee_multiplier: finite(event.fee_multiplier_override) ?? finite(series?.fee_multiplier) ?? 1,
    is_quote_tracked: Boolean(quoteTracked),
    exchange_index: Number.isInteger(market.exchange_index) ? market.exchange_index : null,
    upstream_updated_time: market.updated_time || null,
    observed_at: observedAt,
    source_url: marketSource(market.ticker),
    website_url: event._website || seriesWebsite(seriesTicker),
  };
}

function compareMarkets(a, b) {
  const active = Number(b.status === 'active') - Number(a.status === 'active');
  if (active) return active;
  const day = (finite(b.volume_24h_fp) || 0) - (finite(a.volume_24h_fp) || 0);
  if (day) return day;
  const lifetime = (finite(b.volume_fp) || 0) - (finite(a.volume_fp) || 0);
  return lifetime || String(a.ticker).localeCompare(String(b.ticker));
}

export function contextLinksFor(event, series) {
  const topic = TOPIC_MAP[event._topic];
  const raw = [
    ...(event.settlement_sources || []).map((item) => ({ ...item, kind: 'official_settlement_source' })),
    ...(series?.settlement_sources || []).map((item) => ({ ...item, kind: 'series_settlement_source' })),
    { name: topic.contextLabel, url: topic.contextUrl, kind: 'topic_context' },
    { name: 'Kalshi demo event/series page', url: event._website, kind: 'event_website' },
  ];
  const seen = new Set(), links = [];
  for (const item of raw) {
    const url = safeHttpUrl(item.url);
    if (!url || seen.has(url)) continue;
    seen.add(url);
    links.push({ label: String(item.name || 'Official context source').slice(0, 180), url, kind: item.kind, causality: 'unverified' });
    if (links.length >= 8) break;
  }
  return links;
}

/** Pure strict-series Z7 adapter over raw official series + nested open events. */
export function buildTerminalSnapshot({ rawSeries, rawEvents, observedAt, websites = new Map(), sweep = {} }) {
  const seriesMap = new Map();
  const seriesCounts = Object.fromEntries(TOPICS.map((topic) => [topic.slug, 0]));
  for (const raw of rawSeries) {
    const classification = classifySeries(raw);
    if (!classification) continue;
    const series = {
      ticker: raw.ticker, title: raw.title, category: raw.category, categories: raw.categories,
      tags: raw.tags, fee_type: raw.fee_type, fee_multiplier: raw.fee_multiplier, volume_fp: raw.volume_fp,
      settlement_sources: raw.settlement_sources, contract_url: raw.contract_url, contract_terms_url: raw.contract_terms_url,
    };
    seriesMap.set(series.ticker, { series, classification });
    seriesCounts[classification.topic] += 1;
  }
  const leaders = Object.fromEntries(TOPICS.map((topic) => [topic.slug, []]));
  const eventCounts = Object.fromEntries(TOPICS.map((topic) => [topic.slug, 0]));
  const seenEvents = new Set();
  let inScopeMarkets = 0;
  for (const event of rawEvents) {
    if (!event?.event_ticker || seenEvents.has(event.event_ticker) || /^KX(?:MVE|RFQ)/i.test(event.event_ticker)) continue;
    const entry = seriesMap.get(event.series_ticker);
    if (!entry) continue;
    const markets = (event.markets || []).filter(isBinaryEventMarket);
    if (!markets.some((market) => market.status === 'active')) continue;
    seenEvents.add(event.event_ticker);
    event._topic = entry.classification.topic;
    event._series = entry.series;
    inScopeMarkets += markets.length;
    eventCounts[event._topic] += 1;
    const candidate = { event, activity: eventActivity(markets), markets };
    const list = leaders[event._topic];
    list.push(candidate);
    list.sort((a, b) => compareEventActivity(
      { event_ticker: a.event.event_ticker, ...a.activity },
      { event_ticker: b.event.event_ticker, ...b.activity },
    ));
    if (list.length > 5) list.pop();
  }

  const events = [], quoteMarkets = [], contracts = {}, usedSeries = new Map();
  for (const topic of TOPICS) {
    leaders[topic.slug].forEach((candidate, index) => {
      const { event, activity, markets } = candidate;
      event._website = websites.get(event.event_ticker) || seriesWebsite(event.series_ticker);
      const eventRow = {
        event_ticker: event.event_ticker,
        series_ticker: event.series_ticker,
        topic: topic.slug,
        title: event.title || '',
        sub_title: event.sub_title || null,
        category: event.category || null,
        mutually_exclusive: typeof event.mutually_exclusive === 'boolean' ? event.mutually_exclusive : null,
        settlement_sources: Array.isArray(event.settlement_sources) ? event.settlement_sources : [],
        strike_date: event.strike_date || null,
        strike_period: event.strike_period || null,
        ...roundedMetrics(activity),
        topic_rank: index + 1,
        is_tracked: true,
        last_open_scan_at: observedAt,
        tracking_stopped_at: null,
        all_finalized_at: null,
        market_count: markets.length,
        source_url: eventSource(event.event_ticker),
        website_url: event._website,
        updated_at: observedAt,
      };
      events.push(eventRow);
      const entry = seriesMap.get(event.series_ticker);
      usedSeries.set(event.series_ticker, toSeriesRow(entry.series, entry.classification, observedAt));
      const sorted = [...markets].sort(compareMarkets);
      const quoteTickers = new Set(sorted.filter((market) => market.status === 'active').slice(0, 3).map((market) => market.ticker));
      contracts[event.event_ticker] = sorted.map((market) => toMarketRow(market, event, entry.series, quoteTickers.has(market.ticker), observedAt));
      for (const row of contracts[event.event_ticker]) if (row.is_quote_tracked) quoteMarkets.push(row);
    });
  }
  const totalInScopeEvents = Object.values(eventCounts).reduce((sum, count) => sum + count, 0);
  const meta = {
    demo: true,
    environment: 'Kalshi Demo',
    schema_version: 1,
    generated_at: observedAt,
    data_tier: 'github_actions_verified_snapshot',
    collector: 'scripts/kalshi/collect.mjs + scripts/z7/export.mjs',
    complete_scan: true,
    series_catalog_count: rawSeries.length,
    series_cataloged_at: observedAt,
    in_scope_series: seriesCounts,
    open_events_scanned: sweep.globalOpenEvents ?? rawEvents.length,
    open_event_pages: sweep.pages ?? null,
    cursor_exhausted: true,
    in_scope_open_events: totalInScopeEvents,
    nested_markets_evaluated: inScopeMarkets,
    candidate_events_per_topic: eventCounts,
    quote_ticker_count: quoteMarkets.length,
    ranking: 'Complete cursor-exhausted open nested-event scan -> official series-scope filter -> sum volume_24h_fp * notional_value_dollars over all child binary markets; lifetime payout notional breaks ties.',
    swing_definition: 'YES last-trade move >= $0.1000 from consecutive public trades (last 10 minutes) or rolling observed last trades (5-minute anchor); quote-only changes do not alert.',
    model_caveat: 'Execution-quality heuristic only. Gross winning payoff != expected ROI; expected ROI is null until a calibrated probability model exists.',
    sources: OFFICIAL_SOURCES,
    source: 'https://external-api.demo.kalshi.co/trade-api/v2/events?status=open&with_nested_markets=true',
    series_source: 'https://external-api.demo.kalshi.co/trade-api/v2/series?include_volume=true',
  };
  return {
    snapshot: { schema_version: 1, meta, topics: TOPICS, events, markets: quoteMarkets, series: [...usedSeries.values()] },
    contracts: { schema_version: 1, generated_at: observedAt, complete_scan: true, contracts },
    report: {
      ...meta,
      leaders: events.map((event) => ({
        topic: event.topic, rank: event.topic_rank, event_ticker: event.event_ticker,
        title: event.title, market_count: event.market_count,
        dollar_volume_24h: event.dollar_volume_24h, lifetime_dollar_volume: event.lifetime_dollar_volume,
        source_url: event.source_url, website_url: event.website_url,
      })),
    },
  };
}

export function eventsCsv(events) {
  const headers = ['topic', 'rank', 'event_ticker', 'series_ticker', 'title', 'market_count', 'volume_24h_fp', 'dollar_volume_24h_payout_notional', 'estimated_turnover_24h', 'official_event_api', 'demo_website'];
  const escape = (value) => `"${String(value ?? '').replace(/"/g, '""')}"`;
  const rows = events.map((event) => [event.topic, event.topic_rank, event.event_ticker, event.series_ticker, event.title, event.market_count, event.volume_24h_fp, event.dollar_volume_24h, event.estimated_turnover_24h, event.source_url, event.website_url]);
  return '\ufeff' + [headers, ...rows].map((row) => row.map(escape).join(',')).join('\r\n') + '\r\n';
}

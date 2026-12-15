import fs from 'node:fs';
import path from 'node:path';
import { seriesWebsite, safeHttpUrl } from '../../lib/desk-core.mjs';
import { buildTerminalSnapshot, eventsCsv } from '../../lib/desk-snapshot.mjs';

async function mapLimit(items, limit, worker) {
  const output = new Map();
  let cursor = 0;
  async function run() {
    while (cursor < items.length) {
      const item = items[cursor++];
      output.set(item.event_ticker, await worker(item));
    }
  }
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, run));
  return output;
}

async function resolveDemoWebsite(event, fetchImpl) {
  const fallback = seriesWebsite(event.series_ticker);
  try {
    const response = await fetchImpl(fallback, {
      redirect: 'follow',
      headers: { 'User-Agent': 'ZencoryxDemoLinkVerifier/1.0' },
      signal: AbortSignal.timeout(7000),
    });
    if (!response.ok) { await response.body?.cancel(); return fallback; }
    const finalUrl = safeHttpUrl(response.url) || fallback;
    await response.body?.cancel();
    const parsed = new URL(finalUrl);
    return parsed.origin === 'https://demo.kalshi.co' && finalUrl.toLowerCase().includes(event.event_ticker.toLowerCase()) ? finalUrl : fallback;
  } catch {
    return fallback;
  }
}

function atomicWrite(destination, content) {
  fs.mkdirSync(path.dirname(destination), { recursive: true });
  const temporary = `${destination}.${process.pid}.tmp`;
  fs.writeFileSync(temporary, content);
  fs.renameSync(temporary, destination);
}

/** Called only after the shared Actions collector exhausts the open-event cursor. */
export async function writeTerminalSnapshot({ rawEvents, api, outputDir, now, sweep, fetchImpl = fetch }) {
  if (!sweep?.cursorExhausted) throw new Error('Z7 export refused: open-event cursor was not exhausted.');
  const seriesPayload = await api('/series?include_volume=true');
  if (!Array.isArray(seriesPayload?.series) || !seriesPayload.series.length) throw new Error('Z7 export refused: invalid official series catalog.');
  const observedAt = new Date(now * 1000).toISOString();
  const initial = buildTerminalSnapshot({ rawSeries: seriesPayload.series, rawEvents, observedAt, sweep });
  const websites = await mapLimit(initial.snapshot.events, 6, (event) => resolveDemoWebsite(event, fetchImpl));
  const { snapshot, contracts, report } = buildTerminalSnapshot({ rawSeries: seriesPayload.series, rawEvents, observedAt, websites, sweep });
  if (!snapshot.events.length || snapshot.events.some((event) => !event.source_url || !event.website_url)) {
    throw new Error('Z7 export refused: no fully sourced leaders were produced.');
  }
  const json = (value) => JSON.stringify(value) + '\n';
  atomicWrite(path.join(outputDir, 'live-markets.json'), json(snapshot));
  atomicWrite(path.join(outputDir, 'live-contracts.json'), json(contracts));
  atomicWrite(path.join(outputDir, 'live-events.csv'), eventsCsv(snapshot.events));
  atomicWrite(path.join(outputDir, 'discovery-report.json'), JSON.stringify(report, null, 2) + '\n');
  return {
    events: snapshot.events.length,
    quote_markets: snapshot.markets.length,
    contract_rows: Object.values(contracts.contracts).reduce((sum, rows) => sum + rows.length, 0),
    in_scope_open_events: report.in_scope_open_events,
    candidate_events_per_topic: report.candidate_events_per_topic,
    bytes: ['live-markets.json', 'live-contracts.json', 'live-events.csv', 'discovery-report.json']
      .reduce((sum, name) => sum + fs.statSync(path.join(outputDir, name)).size, 0),
  };
}

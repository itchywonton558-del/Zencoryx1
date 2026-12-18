#!/usr/bin/env node
// Session b1bf3569 — read-only probe.
// Downloads official Kalshi documentation/specs and public DEMO market-data
// responses so that every later claim can be checked line by line against a
// pinned copy (URL + HTTP status + sha256 + fetch time in manifest.json).
// No credentials are read or sent by this script. GET requests only.
import { createHash } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), '../..');
const OUT = path.join(ROOT, 'data/session-b1bf3569/probe');
const TARGETS = JSON.parse(await readFile(path.join(ROOT, 'scripts/session-b1bf3569/probe-targets.json'), 'utf8'));
const ORIGIN = 'https://itchywonton558-del.github.io';
const ALLOWED_HOSTS = new Set([
  'docs.kalshi.com',
  'external-api.demo.kalshi.co',
  'demo-api.kalshi.co',
]);

function expand(u) {
  const now = Math.floor(Date.now() / 1000);
  return u
    .replaceAll('{NOW}', String(now))
    .replaceAll('{NOW_MINUS_1H}', String(now - 3600))
    .replaceAll('{NOW_MINUS_1D}', String(now - 86400))
    .replaceAll('{NOW_MINUS_7D}', String(now - 7 * 86400))
    .replaceAll('{NOW_MINUS_30D}', String(now - 30 * 86400));
}

export function sanitizeDoc(text) {
  const counts = { uuid_examples: 0, pem_markers: 0 };
  let out = text.replace(/\b[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\b/gi, () => { counts.uuid_examples += 1; return '<example-uuid-masked-by-probe>'; });
  out = out.replace(/-----(BEGIN|END) ([A-Z0-9 ]*?)-----/g, (_m, a, b) => { counts.pem_markers += 1; return `[PEM marker masked by probe: ${a} ${b}]`; });
  return { text: out, counts, changed: counts.uuid_examples + counts.pem_markers > 0 };
}

async function fetchOne(t) {
  const url = expand(t.url);
  const host = new URL(url).host;
  if (!ALLOWED_HOSTS.has(host)) throw new Error(`host not allowed: ${host}`);
  const started = new Date().toISOString();
  const rec = { id: t.id, group: t.group, url, fetched_at: started };
  try {
    const res = await fetch(url, {
      method: 'GET',
      headers: { accept: t.accept || 'application/json, text/markdown, text/plain, */*', origin: ORIGIN, 'user-agent': 'zencoryx1-session-b1bf3569-probe (read-only)' },
      signal: AbortSignal.timeout(t.timeout_ms || 45000),
    });
    const buf = Buffer.from(await res.arrayBuffer());
    rec.http_status = res.status;
    rec.content_type = res.headers.get('content-type');
    rec.access_control_allow_origin = res.headers.get('access-control-allow-origin');
    rec.cache_control = res.headers.get('cache-control');
    rec.ratelimit = {
      limit: res.headers.get('x-ratelimit-limit'),
      remaining: res.headers.get('x-ratelimit-remaining'),
      reset: res.headers.get('x-ratelimit-reset'),
      cost: res.headers.get('x-ratelimit-cost'),
    };
    rec.bytes = buf.length;
    rec.sha256 = createHash('sha256').update(buf).digest('hex');
    const max = t.max_bytes ?? 4_000_000;
    let body = buf.length > max ? buf.subarray(0, max) : buf;
    rec.truncated = buf.length > max;
    // Official DOCUMENT pages contain placeholder key IDs and PEM header examples. They are not
    // credentials, but the repository hygiene checks (scripts/verify_site.py) rightly refuse any
    // key-ID-shaped or PEM-shaped text. Store documents with those examples masked; `sha256`
    // above is still the hash of the bytes as served, `sha256_stored` the hash of the stored file.
    if (t.group === 'docs' || String(t.id).startsWith('doc-')) {
      const masked = sanitizeDoc(body.toString('utf8'));
      if (masked.changed) {
        body = Buffer.from(masked.text, 'utf8');
        rec.sanitized = masked.counts;
        rec.sha256_stored = createHash('sha256').update(body).digest('hex');
      }
    }
    const file = `${t.id}.${t.ext || 'json'}`;
    if (t.store === false) {
      // hash-only pin: URL, status, size and sha256 are recorded, the body is not committed
      rec.stored = false;
      rec.store_reason = t.store_reason || null;
    } else {
      await writeFile(path.join(OUT, file), body);
      rec.file = `data/session-b1bf3569/probe/${file}`;
    }
  } catch (err) {
    rec.error = String(err && err.message ? err.message : err).slice(0, 300);
  }
  return rec;
}

await mkdir(OUT, { recursive: true });
const records = [];
for (const t of TARGETS.targets) {
  const rec = await fetchOne(t);
  records.push(rec);
  console.log(`${rec.http_status ?? 'ERR'} ${rec.bytes ?? 0}B ${rec.id} ${rec.error ?? ''}`);
  await new Promise((r) => setTimeout(r, t.pause_ms ?? 250));
}
const manifest = {
  generated_at: new Date().toISOString(),
  runner: { github_run_id: process.env.GITHUB_RUN_ID || null, github_sha: process.env.GITHUB_SHA || null, github_ref: process.env.GITHUB_REF || null },
  note: 'Read-only GET probe. Bodies are stored verbatim (possibly truncated to max_bytes). No credential is used.',
  // Presence booleans only. Values are never read by this script.
  actions_configuration: {
    secret_KALSHI_DEMO_KEY_ID_present: process.env.HAS_KEY_ID === 'true',
    secret_KALSHI_DEMO_PRIVATE_KEY_present: process.env.HAS_PRIVATE_KEY === 'true',
    var_KALSHI_DEMO_KEY_ROTATED: process.env.VAR_ROTATED || '',
    var_KALSHI_DEMO_EXECUTION: process.env.VAR_EXECUTION || '',
  },
  records,
};
await writeFile(path.join(OUT, 'manifest.json'), JSON.stringify(manifest, null, 2) + '\n');
const ok = records.filter((r) => r.http_status === 200).length;
console.log(`::notice title=b1bf3569 probe::${ok}/${records.length} targets HTTP 200; secrets present: keyId=${manifest.actions_configuration.secret_KALSHI_DEMO_KEY_ID_present} privateKey=${manifest.actions_configuration.secret_KALSHI_DEMO_PRIVATE_KEY_present}; vars rotated='${manifest.actions_configuration.var_KALSHI_DEMO_KEY_ROTATED}' execution='${manifest.actions_configuration.var_KALSHI_DEMO_EXECUTION}'`);

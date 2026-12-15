#!/usr/bin/env node
// Credential-free release probe. Never sends an order or reads a private route
// with credentials; raw response bodies are never printed.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const SUPABASE = 'https://feaxzaenefobyfiuyyur.supabase.co/functions/v1';
const FORBIDDEN = /"(?:order_id|client_order_id|fill_id|trade_id|subaccount_number|user_id|request_payload|response_payload|private_key|service_role_key)"\s*:/i;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export async function runProbes({ fetcher = fetch, requirePages = false, pageAttempts = 24, pageDelayMs = 10_000, pause = sleep, cacheBust = Date.now() } = {}) {
  const results = [];
  async function probe(name, url, expected, validate = () => true, { attempts = 1, delayMs = 0 } = {}) {
    let failure = null;
    for (let attempt = 1; attempt <= attempts; attempt++) {
      const started = Date.now();
      try {
        const response = await fetcher(url, { headers: { Accept: 'application/json,text/html' }, signal: AbortSignal.timeout(20_000) });
        const text = await response.text();
        if (FORBIDDEN.test(text)) throw Object.assign(new Error('privacy_schema_rejected'), { transient: false });
        const body = text && response.headers.get('content-type')?.includes('json') ? JSON.parse(text) : text;
        if (!expected.includes(response.status)) throw Object.assign(new Error(`HTTP ${response.status}`), { transient: true });
        if (!validate(body)) throw Object.assign(new Error('schema_or_content_assertion'), { transient: true });
        results.push({ name, url, ok: true, http_status: response.status, attempts: attempt, duration_ms: Date.now() - started });
        return;
      } catch (error) {
        failure = { name, url, ok: false, attempts: attempt, http_status: Number(/^HTTP (\d+)$/.exec(error?.message || '')?.[1]) || null, error: String(error?.message || 'probe_failed').slice(0, 160) };
        if (attempt < attempts && error?.transient !== false) { await pause(delayMs); continue; }
        results.push(failure); return;
      }
    }
  }

  await probe('autopilot_health', `${SUPABASE}/demo-autopilot/health`, [200], (b) => b.demo_only === true && b.public_order_endpoint === false && b.preregistration_sha256 === '586b343547e38555ae374112dc8344019acfa1280f6be3ab6c061b27b86bc572');
  await probe('autopilot_public_snapshot', `${SUPABASE}/demo-autopilot/snapshot`, [200], (b) => b.meta?.demo === true && Array.isArray(b.paper_summary) && b.pilot && typeof b.pilot === 'object');
  await probe('kalshi_portfolio_locked', `${SUPABASE}/kalshi/portfolio`, [403], (b) => b.error === 'private_routes_locked');
  await probe('desk_selftest_locked', `${SUPABASE}/desk-api/selftest`, [403], (b) => b.error?.code === 'private_routes_locked');
  await probe('desk_public_snapshot_gated', `${SUPABASE}/desk-api/snapshot?topic=gas`, [200], (b) => b.meta?.account_gated === false && b.account?.connected === false && Array.isArray(b.demo_orders) && b.demo_orders.length === 0);
  await probe('vercel_sanitized_account', 'https://zencoryx1-kalshi-relay.vercel.app/api/account/summary', [200], (b) => b.environment === 'demo' && typeof b.balance?.cashDollars === 'number' && Array.isArray(b.positions));
  if (requirePages) {
    await probe('github_pages_operator', `https://itchywonton558-del.github.io/Zencoryx1/docs/session-90276244/?release=${encodeURIComponent(cacheBust)}`, [200], (text) => String(text).includes('Z902 forward experiment') && String(text).includes('app.mjs'), { attempts: pageAttempts, delayMs: pageDelayMs });
  }
  return { schema_version: 1, generated_at: new Date().toISOString(), credential_free: true, orders_submitted: 0, all_ok: results.every((r) => r.ok), checks: results };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const output = await runProbes({ requirePages: process.env.REQUIRE_PAGES === '1', cacheBust: process.env.GITHUB_SHA || Date.now() });
  const json = JSON.stringify(output, null, 2) + '\n';
  if (process.argv[2]) fs.writeFileSync(process.argv[2], json);
  console.log(json);
  if (!output.all_ok) process.exitCode = 1;
}

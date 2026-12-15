#!/usr/bin/env node
/**
 * Client for the gated Vercel demo-exec function (api/demo-exec.js, session 6c13b7ea).
 * For operators/CI with outbound network. Reads nothing sensitive from the repo:
 * the function URL and DESK token come from flags or environment.
 *
 * Usage:
 *   node tools/demo_exec_client.mjs --url https://<project>.vercel.app/api/demo-exec --token <desk> health
 *   node tools/demo_exec_client.mjs --url ... --token ... account
 *   node tools/demo_exec_client.mjs --url ... --token ... trade --ticker X --side bid --price 0.42 --count 2 --strategy swing-reversion
 *   node tools/demo_exec_client.mjs --url ... --token ... strategy-run [--plan-ref main]
 *
 * Execute-capable commands additionally require --execute and the server-side
 * ALLOW_DEMO_TRADES=true. Never prints the token.
 */
const args = process.argv.slice(2);
const flag = (name, def = '') => {
  const i = args.indexOf(`--${name}`);
  return i >= 0 && args[i + 1] && !args[i + 1].startsWith('--') ? args[i + 1] : def;
};
const positional = args.filter((a, i) => !a.startsWith('--') && (i === 0 || !args[i - 1].startsWith('--')));
const cmd = positional[0] || 'health';

const base = (flag('url') || process.env.DEMO_EXEC_URL || '').replace(/\/+$/, '');
const token = flag('token') || process.env.DESK_TOKEN || '';
if (!base) {
  console.error('missing --url (or DEMO_EXEC_URL)');
  process.exit(2);
}

const u = new URL(base);
u.searchParams.set('action', cmd === 'strategy-run' ? 'strategy_run' : cmd);
if (token) u.searchParams.set('token', token);

if (cmd === 'trade') {
  u.searchParams.set('execute', '1');
  u.searchParams.set('ticker', flag('ticker'));
  u.searchParams.set('side', flag('side', 'bid'));
  u.searchParams.set('price', flag('price'));
  u.searchParams.set('count', flag('count', '1'));
  u.searchParams.set('strategy', flag('strategy', 'manual'));
}
if (cmd === 'strategy-run') {
  u.searchParams.set('execute', '1');
  const ref = flag('plan-ref');
  if (ref) u.searchParams.set('plan_ref', ref);
}

fetch(u, { signal: AbortSignal.timeout(30000) })
  .then(async (r) => {
    const text = await r.text();
    console.log(text);
    process.exit(r.ok ? 0 : 1);
  })
  .catch((e) => {
    console.error(JSON.stringify({ ok: false, error: e.message }));
    process.exit(1);
  });

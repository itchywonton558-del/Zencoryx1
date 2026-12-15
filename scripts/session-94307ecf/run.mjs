#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import analytics from '../../docs/session-94307ecf/analytics.js';
import { runDemo, POLICY } from './demo.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const args = process.argv.slice(2);
const has = name => args.includes(name);
const value = (name, fallback) => { const i = args.indexOf(name); return i >= 0 && args[i + 1] && !args[i + 1].startsWith('--') ? args[i + 1] : fallback; };
const output = path.resolve(root, value('--output', 'docs/session-94307ecf/data/demo.json'));
const read = (file, fallback) => { try { return JSON.parse(fs.readFileSync(path.resolve(root, file), 'utf8')); } catch { return fallback; } };
const write = data => { fs.mkdirSync(path.dirname(output), { recursive: true }); fs.writeFileSync(output, `${JSON.stringify(data, null, 2)}\n`); };
const paper = read('data/live/portfolio.json', {});
const alerts = read('data/live/alerts.json', {});
const markets = read('data/live/markets.json', []);
const prior = read(path.relative(root, output), {});
const friction = Number(value('--friction', '0.02'));
const strategy = value('--strategy', 'all');
const topic = value('--topic', 'all');
const rows = Array.isArray(paper.closedTrades) ? paper.closedTrades : [];
const result = analytics.analyze(rows, { friction, strategy, topic });
const fixture = analytics.replay(undefined, { strategy: 'fade', delay: 1, friction: 0.02, slippage: 0.01 });
const fixtureMomentum = analytics.replay(undefined, { strategy: 'momentum', delay: 1, friction: 0.02, slippage: 0.01 });
console.log(JSON.stringify({ paper: { generatedAt: paper.generatedAt || null, source: 'data/live/portfolio.json', trades: result.trades, events: result.events, topics: result.topics, days: result.days, gross: result.gross, net: result.net, leaveOneOut: result.leaveOneOut, status: result.status, rejected: result.rejected.length }, synthetic: { label: fixture.label, fade: fixture.net, momentum: fixtureMomentum.net }, policy: POLICY }, null, 2));

if (has('--demo')) {
  const execute = process.env.STRATEGY_LAB_DEMO_EXECUTION !== '0' && process.env.STRATEGY_LAB_DEMO_EXECUTION !== 'false';
  const state = await runDemo({ keyId: process.env.KALSHI_DEMO_KEY_ID || '', pem: process.env.KALSHI_DEMO_PRIVATE_KEY || '', prior, alerts: alerts.alerts || [], markets, snapshotAt: alerts.generatedAt || null, execute, persist: write });
  const priorTime = prior && prior.checked_at ? Date.parse(prior.checked_at) : NaN;
  if (['missing_credentials', 'exposed_key_blocked', 'invalid_credentials'].includes(state.status) && prior.status === state.status && Number.isFinite(priorTime) && Date.now() - priorTime < 3600000) state.checked_at = prior.checked_at;
  write(state);
  console.log(JSON.stringify({ account: { status: state.status, checked_at: state.checked_at, attempts: state.attempts.length, errors: state.errors.length } }));
} else if (has('--write-offline')) {
  write({ schema: 1, status: 'not_run', checked_at: null, environment: 'demo', execution: 'disabled', credential: 'not_requested', message: 'No account request was made. This static baseline is not a verified zero balance.', policy: POLICY, balance: null, positions: null, fills: null, attempts: [], errors: [], privacy: 'No user IDs or raw order/fill IDs are published.' });
}

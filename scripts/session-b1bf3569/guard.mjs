#!/usr/bin/env node
// Session b1bf3569 — decides whether a workflow trigger should run a bot cycle.
// Triggers arrive irregularly (own cron, other workflows finishing, pushes). A cycle runs when
//   - the event is a push or a manual run, or
//   - the previous cycle is older than control.min_interval_seconds, or
//   - a new hour has completed that the bot has not decided yet (hourly rules must not wait).
// Runs on the runner's stock Node before setup-node; reads two small JSON files; no network.
import { appendFileSync, readFileSync } from 'node:fs';

export function shouldRun({ control = {}, status = null, nowMs = Date.now(), event = '', ref = '' }) {
  const enabled = control.enabled !== false;
  const continuous = control.continuous === true && ref === 'main';
  const minInterval = Number(control.min_interval_seconds) || 600;
  const ageSec = status && status.generated_at ? (nowMs - Date.parse(status.generated_at)) / 1000 : Infinity;
  const hour = Math.floor(nowMs / 3600000) * 3600; // unix seconds of the last completed hour boundary
  const decided = status && status.last_decided_hour ? Date.parse(status.last_decided_hour) / 1000 : 0;
  const hourPending = hour > decided && nowMs / 1000 >= hour + 90;
  let reason = 'previous cycle is too recent';
  let run = false;
  if (!enabled) reason = 'disabled in control.json';
  else if (event === 'workflow_dispatch' || event === 'push') { run = true; reason = `forced by ${event}`; }
  else if (ageSec >= minInterval) { run = true; reason = `previous cycle ${Number.isFinite(ageSec) ? Math.round(ageSec) : 'never'} s ago`; }
  else if (hourPending) { run = true; reason = 'a completed hour has not been decided yet'; }
  return { run, continuous: enabled && continuous, reason, age_seconds: Number.isFinite(ageSec) ? Math.round(ageSec) : null, hour_pending: hourPending };
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const rd = (p) => { try { return JSON.parse(readFileSync(p, 'utf8')); } catch { return null; } };
  const r = shouldRun({ control: rd('data/session-b1bf3569/control.json') || {}, status: rd('data/session-b1bf3569/live/status.json'), event: process.env.GITHUB_EVENT_NAME || '', ref: process.env.GITHUB_REF_NAME || '' });
  console.log(`event=${process.env.GITHUB_EVENT_NAME || 'local'} -> run=${r.run} (${r.reason}); continuous=${r.continuous}`);
  if (process.env.GITHUB_OUTPUT) appendFileSync(process.env.GITHUB_OUTPUT, `run=${r.run}\ncontinuous=${r.continuous}\n`);
}

#!/usr/bin/env node
import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const out = path.join(root, 'data/session-06d0df4b/automation-evidence.json');
const baseSha = execFileSync('git', ['rev-parse', 'origin/main'], { cwd: root, encoding: 'utf8' }).trim();
const repo = 'itchywonton558-del/Zencoryx1';
const configs = [
  { key: 'marketCollector', name: 'Kalshi demo live collector', file: '.github/workflows/kalshi-live.yml', role: 'Public market data collection and paper/simulated engine' },
  { key: 'coreStrategyLab', name: 'Strategy Lab (Collect, Backtest & Demo Paper Runner)', file: '.github/workflows/strategy-lab.yml', role: 'Scheduled strategy evaluation; schedule defaults to paper mode' },
  { key: 'paperLab82', name: 'Strategy lab 82e871ee (demo paper)', file: '.github/workflows/strategy-lab-82e871ee.yml', role: 'Scheduled public-data/paper lab; account reads and orders are explicit inputs' },
  { key: 'paperLabEed', name: 'Session eed557b7 lab and paper loop', file: '.github/workflows/session-eed557b7.yml', role: 'Public market data and paper/simulated trade loop' },
  { key: 'demoCapableLab943', name: 'Strategy lab 94307ecf (paper + demo)', file: '.github/workflows/session-94307ecf-strategy-lab.yml', role: 'Scheduled lab with a credential-gated signed demo path; workflow config passes execute=true by default unless disabled' },
  { key: 'portfolioSync', name: 'Portfolio sync (demo)', file: '.github/workflows/sync.yml', role: 'Scheduled signed account snapshot; no order placement in this workflow' },
];
const fields = 'databaseId,workflowName,event,status,conclusion,createdAt,updatedAt,headBranch,headSha,url';
function ghRuns(name) {
  const text = execFileSync('gh', ['run', 'list', '--workflow', name, '--limit', '30', '--json', fields], { cwd: root, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
  return JSON.parse(text);
}
function readCron(file) {
  const lines = readFileSync(path.join(root, file), 'utf8').split(/\r?\n/);
  const start = lines.findIndex(line => /^\s{0,4}schedule:\s*(?:#.*)?$/.test(line));
  if (start < 0) return null;
  for (let i = start + 1; i < lines.length; i++) {
    if (/^\s{0,4}[A-Za-z_][\w-]*:\s*(?:#.*)?$/.test(lines[i])) break;
    const match = lines[i].match(/^\s*-\s*cron:\s*['"]([^'"]+)['"]/);
    if (match) return match[1];
  }
  return null;
}
function runRef(run) { return run?.url ?? null; }
const workflows = configs.map(config => {
  const runs = ghRuns(config.name);
  const main = runs.filter(run => run.headBranch === 'main');
  const latestMainSchedule = main.find(run => run.event === 'schedule') ?? null;
  const latestMain = main[0] ?? null;
  const recentMainSchedules = main.filter(run => run.event === 'schedule').slice(0, 4);
  return {
    ...config,
    workflowSource: `https://github.com/${repo}/blob/${baseSha}/${config.file}`,
    cron: readCron(config.file),
    latestMainRun: latestMain,
    latestMainScheduledRun: latestMainSchedule,
    recentMainScheduledRuns: recentMainSchedules,
    latestMainRunSource: runRef(latestMain),
    latestScheduledRunSource: runRef(latestMainSchedule),
  };
});
const tradingConfig = '.github/workflows/kalshi-demo-trading.yml';
const tradingRuns = ghRuns('Kalshi demo forward-test trader').filter(run => run.headBranch === 'main');
const tradingText = readFileSync(path.join(root, tradingConfig), 'utf8');
const evidence = {
  schemaVersion: 1,
  capturedAt: new Date().toISOString(),
  repository: `https://github.com/${repo}`,
  inspectedBaseCommit: baseSha,
  method: 'GitHub CLI workflow-run metadata plus checked-out workflow and runner source. No external app connector, Kalshi API, demo key, account request, or order operation.',
  observationLimit: 'This is a point-in-time Actions history sample, not a complete uptime SLA, proof that secrets are present, proof of account state, or a count of orders/fills.',
  workflows,
  gatedOrderWorkflow: {
    name: 'Kalshi demo forward-test trader',
    file: tradingConfig,
    workflowSource: `https://github.com/${repo}/blob/${baseSha}/${tradingConfig}`,
    scheduleConfigured: /\bschedule:\s*\n\s*-\s*cron:/m.test(tradingText),
    dispatchOnlyOrderWrites: /workflow_dispatch:[\s\S]*?place_orders:[\s\S]*?default:\s*['"]false['"]/m.test(tradingText),
    requiresDispatchPlaceOrders: tradingText.includes("github.event.inputs.place_orders == 'true'"),
    requiresExecutionVariable: tradingText.includes("vars.KALSHI_DEMO_EXECUTION == '1'"),
    requiresRotatedKeyFlag: tradingText.includes("vars.KALSHI_DEMO_KEY_ROTATED == '1'"),
    latestMainRun: tradingRuns[0] ?? null,
    latestMainRunSource: tradingRuns[0]?.url ?? null,
    sourceNote: 'The workflow has no schedule trigger. Dispatch defaults to read-only. Its push-triggered run passes the script an explicit no-orders gate.',
  },
  repositoryVariableRead: {
    attempted: true,
    result: 'denied_403',
    source: 'GitHub REST repository Actions variables endpoint',
    verifiedNames: [],
    note: 'The session token did not have permission to read repository Actions variables; values and presence are unverified, and no setting was changed.',
  },
  parallelReview: {
    pullRequest: 180,
    url: `https://github.com/${repo}/pull/180`,
    title: 'Stress test demo fades by event and publish simulation ledger',
    fileScope: ['COORDINATION.md', 'reports/efbd.html', 'scripts/efbd.mjs'],
    note: 'Checked before implementation; this session avoids strategy replay and shared index changes to prevent overlap.',
  },
};
mkdirSync(path.dirname(out), { recursive: true });
writeFileSync(out, `${JSON.stringify(evidence, null, 2)}\n`);
console.log(`Wrote ${path.relative(root, out)} (${workflows.length} scheduled workflows, ${workflows.filter(x => x.latestMainScheduledRun).length} observed main schedule records).`);

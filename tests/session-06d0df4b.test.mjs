import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const evidence = JSON.parse(fs.readFileSync(path.join(root, 'data/session-06d0df4b/automation-evidence.json'), 'utf8'));
const read = file => fs.readFileSync(path.join(root, file), 'utf8');

const byKey = Object.fromEntries(evidence.workflows.map(row => [row.key, row]));

test('automation evidence is timestamped, bounded, and does not claim uptime or account returns', () => {
  assert.ok(Number.isFinite(Date.parse(evidence.capturedAt)));
  assert.match(evidence.inspectedBaseCommit, /^[a-f0-9]{40}$/);
  assert.match(evidence.observationLimit, /not a complete uptime SLA/i);
  assert.match(evidence.method, /No external app connector, Kalshi API, demo key, account request, or order operation/i);
  assert.equal(evidence.workflows.length, 6);
  for (const row of evidence.workflows) {
    assert.ok(row.workflowSource.startsWith('https://github.com/itchywonton558-del/Zencoryx1/blob/'));
    assert.ok(row.latestMainScheduledRun, `${row.key} must have a captured main schedule run`);
    assert.equal(row.latestMainScheduledRun.headBranch, 'main');
    assert.equal(row.latestMainScheduledRun.event, 'schedule');
    assert.equal(row.latestMainScheduledRun.conclusion, 'success');
    assert.ok(row.latestMainScheduledRun.url.startsWith('https://github.com/itchywonton558-del/Zencoryx1/actions/runs/'));
  }
});

test('captured schedules match checked-in GitHub workflow configuration', () => {
  const expected = {
    marketCollector: '*/15 * * * *',
    coreStrategyLab: '17 */6 * * *',
    paperLab82: '*/15 * * * *',
    paperLabEed: '17,47 * * * *',
    demoCapableLab943: '7,22,37,52 * * * *',
    portfolioSync: '43 */2 * * *',
  };
  for (const [key, cron] of Object.entries(expected)) {
    assert.equal(byKey[key].cron, cron, `${key} cron should match the checked-in source`);
    const source = read(byKey[key].file);
    assert.ok(source.includes('schedule:'), `${key} workflow must include a schedule`);
    assert.ok(source.includes(cron), `${key} source should include its captured cron expression`);
  }
});

test('captured successful run timestamps expose cadence gaps without claiming why', () => {
  const elapsed = row => Date.parse(evidence.capturedAt) - Date.parse(row.latestMainScheduledRun.createdAt);
  assert.ok(elapsed(byKey.marketCollector) > 5 * 60 * 60 * 1000);
  assert.ok(elapsed(byKey.paperLab82) > 2 * 60 * 60 * 1000);
  assert.match(evidence.observationLimit, /or a count of orders\/fills/i);
});

test('automated order workflows preserve manual gates and disclose the separate scheduled gate', () => {
  const manual = evidence.gatedOrderWorkflow;
  assert.equal(manual.scheduleConfigured, false);
  assert.equal(manual.dispatchOnlyOrderWrites, true);
  assert.equal(manual.requiresDispatchPlaceOrders, true);
  assert.equal(manual.requiresExecutionVariable, true);
  assert.equal(manual.requiresRotatedKeyFlag, true);
  assert.equal(manual.latestMainRun.event, 'push');
  const scheduledSource = read('.github/workflows/session-94307ecf-strategy-lab.yml');
  const runnerSource = read('scripts/session-94307ecf/run.mjs');
  const credentialSource = read('scripts/session-94307ecf/demo.mjs');
  assert.match(scheduledSource, /run\.mjs --demo/);
  assert.match(scheduledSource, /vars\.STRATEGY_LAB_DEMO_EXECUTION \|\| '1'/);
  assert.match(runnerSource, /process\.env\.STRATEGY_LAB_DEMO_EXECUTION !== '0'/);
  assert.match(credentialSource, /EXPOSED_ID_FINGERPRINT/);
});

test('GitHub Actions variables access failure remains explicitly unverified', () => {
  assert.equal(evidence.repositoryVariableRead.result, 'denied_403');
  assert.deepEqual(evidence.repositoryVariableRead.verifiedNames, []);
  assert.match(evidence.repositoryVariableRead.note, /no setting was changed/i);
});

test('each evidence table row has a GitHub source link', () => {
  for (const file of ['docs/session-06d0df4b/index.html', 'docs/session-06d0df4b/flagged.html']) {
    const html = read(file);
    const rows = html.match(/<tr>\s*<td[\s\S]*?<\/tr>/g) ?? [];
    assert.ok(rows.length > 2, `${file} should include evidence rows`);
    for (const row of rows) {
      assert.match(row, /href="https:\/\/github\.com\/itchywonton558-del\/Zencoryx1\//, `${file} evidence row needs a GitHub source link`);
    }
  }
});

test('the isolated report and evidence contain no private-key block or credential literal', () => {
  for (const file of [
    'data/session-06d0df4b/automation-evidence.json',
    'docs/session-06d0df4b/index.html',
    'docs/session-06d0df4b/flagged.html',
    'scripts/session-06d0df4b/capture.mjs',
  ]) {
    const text = read(file);
    assert.doesNotMatch(text, /-----BEGIN [A-Z ]*PRIVATE KEY-----/i);
  }
});

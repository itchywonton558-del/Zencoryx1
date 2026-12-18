import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { buildReports } from '../scripts/session-1c3faa12/build-report.mjs';

const read = (file) => fs.readFileSync(file, 'utf8');
const pages = ['index.html', 'verification.html', 'limitations.html', 'flagged.html'];

test('generated executive, verification, limitations, and flagged pages are byte-stable', () => {
  const generated = buildReports();
  assert.deepEqual(Object.keys(generated).sort(), [...pages, 'style.css'].sort());
  for (const [name, content] of Object.entries(generated)) {
    assert.equal(read(`docs/session-1c3faa12/${name}`), content, `${name} is stale`);
  }
});

for (const page of pages) {
  test(`${page} preserves the negative verdict and source links without active content`, () => {
    const html = read(`docs/session-1c3faa12/${page}`);
    assert.match(html, /NO STRATEGY PROVEN PROFITABLE/);
    assert.match(html, /live acceptance is <strong>false<\/strong>/);
    assert.match(html, /paper acceptance is <strong>false<\/strong>/);
    assert.match(html, /https:\/\/docs\.kalshi\.com\//);
    assert.match(html, /https:\/\/github\.com\/itchywonton558-del\/Zencoryx1\/blob\/arena\/1c3faa12-zencoryx1\//);
    assert.match(html, /href="verification\.html"/);
    assert.match(html, /href="limitations\.html"/);
    assert.match(html, /href="flagged\.html"/);
    assert.doesNotMatch(html, /<script\b|\bfetch\s*\(|BEGIN [A-Z ]*PRIVATE KEY/i);
    assert.doesNotMatch(html, /PAPER_ACCEPTED|LIVE_ACCEPTED|>STRATEGY PROVEN PROFITABLE</);
  });
}

test('workflow is read-only, unscheduled, credential-free, and runs combined QA', () => {
  const workflow = read('.github/workflows/session-1c3faa12.yml');
  assert.match(workflow, /permissions:\n  contents: read/);
  assert.doesNotMatch(workflow, /contents:\s*write|secrets\.|KALSHI_PRIVATE_KEY|ALLOW_DEMO_AUTO_TRADE|BEGIN [A-Z ]*PRIVATE KEY/);
  assert.doesNotMatch(workflow, /^\s*schedule:/m);
  assert.doesNotMatch(workflow, /git\s+push|node\s+scripts\/(?:kalshi\/demo-trade|strategy-lab\/demo-trader)\.mjs/);
  assert.match(workflow, /run: npm run check/);
  assert.match(workflow, /causal-replay\.mjs --check/);
  assert.match(workflow, /paper-harness\.mjs --check/);
  assert.match(workflow, /forward-ledger\.mjs --check/);
  assert.match(workflow, /build-report\.mjs --check/);
  assert.match(workflow, /node --test tests\/session-1c3faa12-\*\.test\.mjs/);
  assert.match(workflow, /expected_batch_sha256/);
  assert.match(workflow, /canonicalBatchHash\(batch\)/);
  assert.match(workflow, /persist-credentials: false/);
});

test('integration status never fabricates remote evidence or account activity', () => {
  const status = JSON.parse(read('data/session-1c3faa12/integration-status.json'));
  assert.equal(status.account.authenticatedReads, false);
  assert.equal(status.account.realOrders, 0);
  assert.equal(status.account.balance, null);
  assert.equal(status.account.realizedPnl, null);
  assert.equal(status.sharedNavigation, 'NOT_EDITED');
  if (status.fullNpmCheck.status === 'PASS') {
    assert.ok(status.fullNpmCheck.runAt);
    assert.match(status.fullNpmCheck.commit, /^[0-9a-f]{40}$/);
    assert.ok(status.fullNpmCheck.details);
    assert.match(status.fullNpmCheck.scope, /exact pushed-head evidence must come from GitHub Actions/);
  }
  if (status.workflow.status === 'PASS') {
    assert.match(status.workflow.headSha, /^[0-9a-f]{40}$/);
    assert.match(status.workflow.scope, /exact head [0-9a-f]{7} before this status-only refresh; later heads require new runs/);
    assert.equal(status.workflow.pushConclusion, 'success');
    assert.equal(status.workflow.pullRequestConclusion, 'success');
    assert.ok(status.workflow.pushRunUrl.includes(status.workflow.pushRunId));
    assert.ok(status.workflow.pullRequestRunUrl.includes(status.workflow.pullRequestRunId));
    assert.ok(status.workflow.dashboardRunUrl);
    assert.ok(status.workflow.demoExecRunUrl);
  }
  if (status.workflow.legacyEvaluate) {
    assert.ok(status.workflow.legacyEvaluate.url.includes(status.workflow.legacyEvaluate.runId));
    assert.ok(status.workflow.legacyEvaluate.conclusion);
    assert.match(status.workflow.legacyEvaluate.scope, /UNRELATED_EXISTING_SESSION/);
    assert.ok(status.workflow.legacyEvaluate.localReproduction);
  }
  if (status.workflow.manualRunId) {
    assert.ok(status.workflow.manualRunUrl);
    assert.ok(status.workflow.conclusion);
  } else {
    assert.equal(status.workflow.manualRunUrl, null);
    assert.equal(status.workflow.conclusion, null);
  }
  if (status.pullRequest.number) assert.ok(status.pullRequest.url);
  else assert.equal(status.pullRequest.url, null);
  if (status.pages.url) assert.ok(status.pages.runUrl);
  else assert.equal(status.pages.runUrl, null);
  assert.match(status.vercel.operations, /no Vercel resource, deployment, setting, or status operation performed/i);
});

test('all session runtime, evidence, Pages, and workflow files are free of key material', () => {
  const roots = ['scripts/session-1c3faa12', 'data/session-1c3faa12', 'docs/session-1c3faa12'];
  const files = ['.github/workflows/session-1c3faa12.yml'];
  for (const root of roots) {
    for (const entry of fs.readdirSync(root, { withFileTypes: true })) {
      if (entry.isFile()) files.push(`${root}/${entry.name}`);
    }
  }
  const pemBlock = /-----BEGIN (?:[A-Z]+ )*PRIVATE KEY-----[\sA-Za-z0-9+/=]{40,}-----END (?:[A-Z]+ )*PRIVATE KEY-----/;
  const signature = /KALSHI-ACCESS-SIGNATURE\s*[:=]\s*['"][A-Za-z0-9+/=]{20}/;
  for (const file of files) {
    const content = read(file);
    assert.doesNotMatch(content, pemBlock, file);
    assert.doesNotMatch(content, signature, file);
  }
});

test('report generator and workflow contain no live-acceptance output path', () => {
  const generator = read('scripts/session-1c3faa12/build-report.mjs');
  const forward = read('scripts/session-1c3faa12/forward-ledger.mjs');
  assert.match(generator, /acceptedLive: false/);
  assert.match(forward, /ledger\.acceptedLive = false/);
  assert.doesNotMatch(generator, /acceptedLive:\s*true|acceptedLive\s*=\s*true/);
  assert.doesNotMatch(forward, /acceptedLive\s*=\s*true/);
});

#!/usr/bin/env node
/**
 * Reproduce the frozen EED lab from immutable Git objects.
 *
 * This is an audit harness, not a replacement trading engine. It extracts the
 * exact runner, hypothesis, and input bytes from a recorded commit into a
 * temporary shadow root, verifies their SHA-256 hashes, and runs the unchanged
 * lab with output redirected. No network request, credential, or order is used.
 */
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { execFileSync } from 'node:child_process';
import crypto from 'node:crypto';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const SESSION = path.join(ROOT, 'data/session-d69d5d37/replay');
const REPOSITORY = 'itchywonton558-del/Zencoryx1';
const LAB = 'scripts/session-eed557b7/lab.mjs';
const HYPOTHESIS = 'scripts/session-eed557b7/HYPOTHESIS.md';
const INPUTS = [
  'data/live/alerts.json',
  'data/live/resolutions.json',
  'docs/strategy-lab/data/history-dataset.json',
  HYPOTHESIS,
  LAB,
];

const common = {
  'scripts/session-eed557b7/HYPOTHESIS.md': 'f246f16b5c85be0b80061ba6dcd46ba0d1a993bdba903357ffc22937917926d3',
  'scripts/session-eed557b7/lab.mjs': 'd025130c7d343a3e7f49f43944dd43d65d5574d4c054b8e10c0b9d6e459862f2',
};

export const RUNS = {
  frozen: {
    label: 'frozen-original',
    commit: '3618e0148b92e65369b92c7efb121248d164ed10',
    nowMs: 1797403731042,
    hashes: {
      'data/live/alerts.json': '8d70d3b46aeb90190d062cba64cb70be22fb6032295afab5553fb81523cca727',
      'data/live/resolutions.json': '6802d41f9cf021e24e8c18c4df1ebd78d63935b38e27be87b635b4498c73ab5a',
      'docs/strategy-lab/data/history-dataset.json': '648f7c164b0938927949f81cb2789f80891589f4bb23a0fac6b9fc8fc1c5a103',
      ...common,
    },
  },
  snapshot: {
    label: 'pinned-snapshot',
    commit: '9568ad52deec2557382d1d40c92b953fd848a5b4',
    nowMs: 1797578237897,
    hashes: {
      'data/live/alerts.json': '813219b4b00b56d059dedd2c6f4eccb5ec1f053cafc7976d0373d1e528b3faca',
      'data/live/resolutions.json': '13ae022b8135c60d0c5646a3f542a0f703618ffab9e625494a2e63adcef342a9',
      'docs/strategy-lab/data/history-dataset.json': '2f13c803ad6df742ea0f691605b223c3e4c1755af22eed0a2848701c44b325b0',
      ...common,
    },
  },
};

function sha256(data) {
  return crypto.createHash('sha256').update(data).digest('hex');
}

function gitBytes(commit, file) {
  return execFileSync('git', ['show', `${commit}:${file}`], {
    cwd: ROOT,
    maxBuffer: 64 * 1024 * 1024,
  });
}

function writeBytes(file, data) {
  mkdirSync(path.dirname(file), { recursive: true });
  writeFileSync(file, data);
}

function sourceUrl(commit, file) {
  return `https://github.com/${REPOSITORY}/blob/${commit}/${file}`;
}

/** Extract and verify one run without changing any repository input file. */
export function runReplay(name, outputDir = path.join(SESSION, name)) {
  const run = RUNS[name];
  if (!run) throw new Error(`Unknown replay run: ${name}`);
  const shadow = mkdtempSync(path.join(os.tmpdir(), `d69d5d37-${name}-`));
  const shadowOut = path.join(shadow, 'output');
  const provenanceInputs = [];
  try {
    for (const file of INPUTS) {
      const bytes = gitBytes(run.commit, file);
      const actual = sha256(bytes);
      const expected = run.hashes[file];
      if (actual !== expected) {
        throw new Error(`${name}: ${file} hash mismatch at ${run.commit}: expected ${expected}, got ${actual}`);
      }
      writeBytes(path.join(shadow, file), bytes);
      provenanceInputs.push({
        path: file,
        sha256: actual,
        bytes: bytes.length,
        sourceCommit: run.commit,
        sourceUrl: sourceUrl(run.commit, file),
      });
    }

    // Keep credentials out of the lab process environment. The lab is offline.
    execFileSync(process.execPath, [path.join(shadow, LAB)], {
      cwd: shadow,
      env: {
        PATH: process.env.PATH || '',
        EED_LAB_OUT: shadowOut,
        EED_LAB_NOW: String(run.nowMs),
      },
      stdio: 'inherit',
      maxBuffer: 16 * 1024 * 1024,
    });

    for (const file of ['results.json', 'report.md']) {
      const source = path.join(shadowOut, file);
      if (!existsSync(source)) throw new Error(`${name}: lab did not produce ${file}`);
      mkdirSync(outputDir, { recursive: true });
      copyFileSync(source, path.join(outputDir, file));
    }

    const resultsBytes = readFileSync(path.join(outputDir, 'results.json'));
    const reportBytes = readFileSync(path.join(outputDir, 'report.md'));
    const provenance = {
      schema: 'zencoryx-d69d5d37-replay-provenance-v1',
      run: name,
      label: run.label,
      sourceCommit: run.commit,
      sourceRepository: REPOSITORY,
      generatedIso: new Date(run.nowMs).toISOString(),
      method: 'Unchanged frozen lab executed in a temporary shadow root; inputs extracted from Git objects and SHA-256 verified; output redirected.',
      network: 'none',
      credentials: 'none; child environment contains only PATH and the two lab output variables',
      inputs: provenanceInputs,
      outputs: [
        { path: 'results.json', sha256: sha256(resultsBytes), bytes: resultsBytes.length },
        { path: 'report.md', sha256: sha256(reportBytes), bytes: reportBytes.length },
      ],
    };
    writeBytes(path.join(outputDir, 'provenance.json'), `${JSON.stringify(provenance, null, 2)}\n`);
    return { name, outputDir, provenance };
  } finally {
    rmSync(shadow, { recursive: true, force: true });
  }
}

function main() {
  const args = process.argv.slice(2);
  const requested = args.find((arg) => !arg.startsWith('--')) || 'all';
  const names = requested === 'all' ? Object.keys(RUNS) : [requested];
  for (const name of names) {
    if (!RUNS[name]) throw new Error(`Usage: node scripts/session-d69d5d37/replay.mjs [all|frozen|snapshot]`);
    const result = runReplay(name);
    console.log(`[d69d5d37 replay] ${name}: ${result.outputDir}`);
  }
  const manifest = {
    schema: 'zencoryx-d69d5d37-replay-manifest-v1',
    repository: REPOSITORY,
    runner: LAB,
    runnerSha256: common[LAB],
    hypothesis: HYPOTHESIS,
    hypothesisSha256: common[HYPOTHESIS],
    runs: Object.fromEntries(Object.entries(RUNS).map(([name, run]) => [name, {
      label: run.label,
      sourceCommit: run.commit,
      generatedIso: new Date(run.nowMs).toISOString(),
      inputHashes: run.hashes,
      outputDirectory: `data/session-d69d5d37/replay/${name}`,
    }])),
    note: 'These are immutable historical repository snapshots, not fresh Kalshi API verification. No production trading, authenticated request, or order is performed.',
  };
  mkdirSync(SESSION, { recursive: true });
  writeBytes(path.join(SESSION, 'manifest.json'), `${JSON.stringify(manifest, null, 2)}\n`);
  console.log(`[d69d5d37 replay] wrote ${path.relative(ROOT, path.join(SESSION, 'manifest.json'))}`);
}

if (process.argv[1] && path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url))) {
  main();
}

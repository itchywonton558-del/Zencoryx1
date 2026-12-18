// Session d20b602f — full pipeline: ingest -> stats -> lab -> challenge ->
// publish copies for the session sub-site. Deterministic; no credentials;
// offline over committed evidence only. Intended to run 24/7 from GitHub
// Actions (see .github/workflows/session-d20b602f.yml).

import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { nowIso, sha256Hex } from './lib.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '..', '..');

const steps = ['ingest.mjs', 'stats.mjs', 'lab.mjs', 'challenge.mjs'];
for (const step of steps) {
  const r = spawnSync(process.execPath, [path.join(HERE, step)], { encoding: 'utf8', stdio: 'inherit' });
  if (r.status !== 0) {
    console.error(`step failed: ${step}`);
    process.exit(r.status ?? 1);
  }
}

// Copy evidence JSON to the session sub-site data dir (served by GitHub Pages).
const src = path.join(ROOT, 'data', 'session-d20b602f');
const dst = path.join(ROOT, 'docs', 'session-d20b602f', 'data');
fs.mkdirSync(dst, { recursive: true });
const files = ['unified-ledger.json', 'category-stats.json', 'derivation.json', 'results.json', 'challenge-log.json'];
for (const f of files) {
  fs.copyFileSync(path.join(src, f), path.join(dst, f));
}

// run-meta.json: small provenance stamp for the site ("last refresh").
const meta = {
  generatedIso: nowIso(),
  files: files.map((f) => ({ file: f, sha256: sha256Hex(fs.readFileSync(path.join(src, f), 'utf8')) })),
};
fs.writeFileSync(path.join(dst, 'run-meta.json'), JSON.stringify(meta, null, 1) + '\n');
fs.writeFileSync(path.join(src, 'run-meta.json'), JSON.stringify(meta, null, 1) + '\n');
console.log('run-all complete; docs/session-d20b602f/data refreshed');

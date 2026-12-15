#!/usr/bin/env node
// Reproducible release artifacts: readable single-file Edge source, pinned
// minified Deno bundle, and all static terminal HTML pages.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';
import { buildDeskEdge } from './build-desk-edge.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const check = process.argv.includes('--check');
const readable = buildDeskEdge();
const readablePath = path.join(root, 'supabase/functions/desk-api/index.ts');
const bundlePath = path.join(root, 'supabase/functions/desk-api/bundle.js');
const esbuildOptions = {
  bundle: true,
  minify: true,
  format: 'esm',
  platform: 'neutral',
  target: 'es2022',
  external: ['node:*'],
  logLevel: 'silent',
};

if (check) {
  if (!fs.existsSync(readablePath) || fs.readFileSync(readablePath, 'utf8') !== readable) {
    throw new Error('supabase/functions/desk-api/index.ts is stale; run npm run build:desk');
  }
  const result = await build({
    ...esbuildOptions,
    stdin: { contents: readable, resolveDir: path.dirname(readablePath), loader: 'ts', sourcefile: 'index.ts' },
    write: false,
  });
  const expected = result.outputFiles[0].text;
  if (!fs.existsSync(bundlePath) || fs.readFileSync(bundlePath, 'utf8') !== expected) {
    throw new Error('supabase/functions/desk-api/bundle.js is stale; run npm run build:desk');
  }
  execFileSync('python3', ['scripts/build-terminal.py', '--check'], { cwd: root, stdio: 'inherit' });
  console.log(`Desk release artifacts are current (SHA-256 ${crypto.createHash('sha256').update(expected).digest('hex')}).`);
} else {
  fs.writeFileSync(readablePath, readable);
  await build({ ...esbuildOptions, entryPoints: [readablePath], outfile: bundlePath });
  execFileSync('python3', ['scripts/build-terminal.py'], { cwd: root, stdio: 'inherit' });
  const hash = crypto.createHash('sha256').update(fs.readFileSync(bundlePath)).digest('hex');
  console.log(`Built desk release bundle: ${hash}`);
}

#!/usr/bin/env node
// Compile the gated Supabase Edge Function `kalshi` (supabase/functions/kalshi/index.ts)
// into the single-file bundle that is deployed to Supabase (session 6820540e).
// Mirrors scripts/build-desk-release.mjs: deterministic esbuild settings, --check mode.
//
// Why a bundle: the deployed function body is plain JavaScript that runs in Deno;
// the readable TypeScript source in supabase/functions/kalshi/index.ts stays the
// source of truth. The bundle contains the F-45-01 fail-closed DESK_ACCESS_TOKEN gate
// (private routes 403 `private_routes_locked` until the function secret is set).
//
// Usage:
//   node scripts/build-kalshi-edge.mjs            # write supabase/functions/kalshi/bundle.js
//   node scripts/build-kalshi-edge.mjs --check    # fail if bundle is stale (no write)
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const sourcePath = path.join(root, 'supabase/functions/kalshi/index.ts');
const bundlePath = path.join(root, 'supabase/functions/kalshi/bundle.js');
const check = process.argv.includes('--check');

const options = {
  bundle: true,
  minify: true,
  format: 'esm',
  platform: 'neutral',
  target: 'es2022',
  external: ['node:*'],
  logLevel: 'silent',
};

const result = await build({
  ...options,
  stdin: { contents: fs.readFileSync(sourcePath, 'utf8'), resolveDir: path.dirname(sourcePath), loader: 'ts', sourcefile: 'index.ts' },
  write: false,
});
const expected = result.outputFiles[0].text;
const hash = crypto.createHash('sha256').update(expected).digest('hex');

if (check) {
  const current = fs.existsSync(bundlePath) ? fs.readFileSync(bundlePath, 'utf8') : '';
  if (current !== expected) {
    console.error('supabase/functions/kalshi/bundle.js is stale; run node scripts/build-kalshi-edge.mjs');
    process.exit(1);
  }
  console.log(`Kalshi Edge bundle is current (SHA-256 ${hash}).`);
} else {
  fs.writeFileSync(bundlePath, expected);
  console.log(`Built supabase/functions/kalshi/bundle.js (${Buffer.byteLength(expected)} bytes, SHA-256 ${hash}).`);
}

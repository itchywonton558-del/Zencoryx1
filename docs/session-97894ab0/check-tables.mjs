#!/usr/bin/env node
// Session 97894ab0 — line-by-line table source-link audit (read-only).
// For every static <tr> in <tbody> of the given HTML files, classifies:
//   LINKED         — the row itself contains an external http(s) link
//   HEADER_SOURCE  — the row has no link but its table's <thead> does (site pattern:
//                    one "official source" link covering the whole table)
//   NO_SOURCE      — neither; reported with a snippet for manual review
// Usage: node docs/session-97894ab0/check-tables.mjs [file ...]
import { readFileSync, existsSync, readdirSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';

const root = process.cwd();
const args = process.argv.slice(2);
const files = args.length ? args : defaultFiles();

function defaultFiles() {
  const out = [];
  const pushDir = (d, recursive = false) => {
    if (!existsSync(d)) return;
    for (const e of readdirSync(d)) {
      const p = join(d, e);
      if (statSync(p).isDirectory()) { if (recursive) pushDir(p, true); }
      else if (e.endsWith('.html')) out.push(p);
    }
  };
  pushDir('docs/kalshi-live');
  pushDir('audit', true);
  for (const e of readdirSync('.')) if (e.endsWith('.html')) out.push(e);
  return out;
}

const ext = /href=["']https?:\/\//i;
const strip = (s) => s.replace(/<script[\s\S]*?<\/script>/gi, ' ')
  .replace(/<[^>]+>/g, ' ').replace(/&[a-z]+;/gi, ' ')
  .replace(/\s+/g, ' ').trim();

let total = 0, linked = 0, headerSrc = 0; const noSrc = [];
for (const f of files) {
  const html = readFileSync(f, 'utf8');
  const tables = [...html.matchAll(/<table[\s\S]*?<\/table>/gi)].map((m) => m[0]);
  tables.forEach((tbl, ti) => {
    const thead = (tbl.match(/<thead[\s\S]*?<\/thead>/i) || [''])[0];
    const headHasLink = ext.test(thead);
    const body = (tbl.match(/<tbody[\s\S]*?<\/tbody>/i) || [tbl])[0];
    const rows = [...body.matchAll(/<tr[\s\S]*?<\/tr>/gi)].map((m) => m[0]);
    rows.forEach((row, ri) => {
      total++;
      if (ext.test(row)) linked++;
      else if (headHasLink) headerSrc++;
      else noSrc.push({ file: relative(root, f), table: ti, row: ri, snippet: strip(row).slice(0, 160) });
    });
  });
}

console.log(JSON.stringify({
  filesScanned: files.length, rowsTotal: total, rowsLinked: linked,
  rowsHeaderSource: headerSrc, rowsNoSource: noSrc.length, noSourceRows: noSrc,
}, null, 2));

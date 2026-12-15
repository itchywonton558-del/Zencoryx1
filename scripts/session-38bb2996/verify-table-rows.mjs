#!/usr/bin/env node
// Generate the line-by-line static table audit for session 38bb2996.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { scanHtmlFiles, REPO_BRANCH } from './table-row-scanner.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(__dirname, '../..');
const output = path.join(root, 'data/session-38bb2996/table-row-audit.json');
const audit = scanHtmlFiles(root, { branch: REPO_BRANCH });
fs.mkdirSync(path.dirname(output), { recursive: true });
fs.writeFileSync(output, `${JSON.stringify(audit, null, 2)}\n`);
const { summary } = audit;
console.log(`Session 38bb2996 table audit: ${summary.htmlDocuments} HTML documents, ${summary.totalRows} <tr> rows.`);
console.log(`Source-linked: ${summary.sourceLinkedRows}; flagged: ${summary.flaggedRows}; headers: ${summary.headerRows}; placeholders/empty: ${summary.placeholderOrEmptyRows}.`);
console.log(`Wrote ${path.relative(root, output)}`);

// Syntax-check every committed JavaScript file. No dependencies required.
const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');

const root = path.join(__dirname, '..');
const excluded = new Set(['.git', 'node_modules', '.venv', 'dist', 'build', 'coverage', 'Unselected files']);
const files = [];

function walk(dir) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (excluded.has(entry.name)) continue;
    const p = path.join(dir, entry.name);
    if (entry.isDirectory()) walk(p);
    else if (entry.name.endsWith('.js')) files.push(p);
  }
}
walk(root);

let failures = 0;
for (const file of files.sort()) {
  const result = spawnSync(process.execPath, ['--check', file], { encoding: 'utf8' });
  if (result.status !== 0) {
    failures++;
    console.error(`FAIL ${path.relative(root, file)}\n${result.stderr || result.stdout}`);
  }
}
console.log(`JavaScript syntax check: ${files.length} files, ${failures} failure(s).`);
process.exit(failures ? 1 : 0);

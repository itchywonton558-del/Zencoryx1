import { access, readdir, readFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(process.argv[2] || fileURLToPath(new URL('../', import.meta.url)));
const htmlFiles = [];
async function walk(dir) {
  for (const entry of await readdir(dir, { withFileTypes: true })) {
    if (entry.name.startsWith('.')) continue;
    const full = join(dir, entry.name);
    if (entry.isDirectory()) await walk(full);
    else if (entry.name.endsWith('.html')) htmlFiles.push(full);
  }
}
await walk(root);
const failures = [];
for (const file of htmlFiles) {
  const source = await readFile(file, 'utf8');
  for (const match of source.matchAll(/\b(?:href|src)=["']([^"']+)["']/gi)) {
    const target = match[1];
    if (/^(?:https?:|mailto:|tel:|#|javascript:|data:)/i.test(target)) continue;
    const path = decodeURIComponent(target.split(/[?#]/, 1)[0]);
    if (!path) continue;
    const resolved = resolve(dirname(file), path);
    try { await access(resolved); }
    catch { failures.push(`${file.slice(root.length + 1)} → ${target}`); }
  }
}
if (failures.length) {
  console.error('Broken local links:');
  for (const failure of failures) console.error(`- ${failure}`);
  process.exitCode = 1;
} else {
  console.log(`Checked ${htmlFiles.length} HTML pages; all local href/src targets exist.`);
}

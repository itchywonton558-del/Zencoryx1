// Verify every relative href/src in every HTML document resolves on disk.
// This covers both the canonical root desk and the /docs research archive.
const fs = require('fs');
const path = require('path');

const root = path.join(__dirname, '..');
const excluded = new Set(['.git', 'node_modules', '.venv', 'dist', 'build', 'coverage', 'Unselected files']);
const htmlFiles = [];

function walk(dir) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (excluded.has(entry.name)) continue;
    const p = path.join(dir, entry.name);
    if (entry.isDirectory()) walk(p);
    else if (entry.name.endsWith('.html')) htmlFiles.push(p);
  }
}
walk(root);

let checked = 0;
let broken = 0;
for (const file of htmlFiles.sort()) {
  const html = fs.readFileSync(file, 'utf8');
  // Honour <base href="...">: a document that declares a base resolves every relative link
  // against it, so checking against the file's own folder produced false "broken" rows on
  // reports/a9a54808/a9_landing.html (served from the repo root via <base href="../../">).
  const baseMatch = html.match(/<base\s+[^>]*href=["']([^"']+)["']/i);
  const baseDir = baseMatch ? path.resolve(path.dirname(file), baseMatch[1]) : path.dirname(file);
  const re = /(?:href|src)=["']([^"']+)["']/g;
  let match;
  while ((match = re.exec(html))) {
    const url = match[1].trim();
    if (/^(https?:|mailto:|data:|javascript:|\/\/|#)/.test(url) || url.includes('${')) continue;
    if (baseMatch && /^<base\s/i.test(match[0])) continue;
    checked++;
    const target = path.resolve(baseDir, url.split('#')[0].split('?')[0]);
    if (!fs.existsSync(target)) {
      broken++;
      console.error(`BROKEN ${path.relative(root, file)} -> ${url}`);
    }
  }
}
console.log(`HTML link check: ${htmlFiles.length} documents, ${checked} relative links, ${broken} broken.`);
process.exit(broken ? 1 : 0);

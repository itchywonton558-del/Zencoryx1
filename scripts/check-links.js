// Verify every relative href/src in every HTML document resolves on disk.
// Honors <base href="..."> when present (for example reports/a9a54808/a9_landing.html).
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
  const baseMatch = html.match(/<base\s+[^>]*href=["']([^"']+)["']/i);
  let resolveDir = path.dirname(file);
  if (baseMatch && !/^(https?:|\/\/)/i.test(baseMatch[1].trim())) {
    resolveDir = path.resolve(path.dirname(file), baseMatch[1].trim());
  }
  const re = /(?:href|src)=["']([^"']+)["']/g;
  let match;
  while ((match = re.exec(html))) {
    const url = match[1].trim();
    if (/^(https?:|mailto:|data:|javascript:|\/\/|#)/.test(url) || url.includes('${')) continue;
    // Skip the <base href="..."> tag itself; it sets resolveDir above.
    if (baseMatch && url === baseMatch[1].trim() && /^<base\s/i.test(html.slice(Math.max(0, match.index - 20), match.index + 6))) continue;
    checked++;
    const clean = url.split('#')[0].split('?')[0];
    if (!clean) continue;
    const target = path.resolve(resolveDir, clean);
    if (!fs.existsSync(target)) {
      broken++;
      console.error(`BROKEN ${path.relative(root, file)} -> ${url}`);
    }
  }
}
console.log(`HTML link check: ${htmlFiles.length} documents, ${checked} relative links, ${broken} broken.`);
process.exit(broken ? 1 : 0);

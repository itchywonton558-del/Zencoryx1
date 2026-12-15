import { cp, mkdir, rm, writeFile } from 'node:fs/promises';

const out = new URL('../site-build/', import.meta.url);
await rm(out, { recursive: true, force: true });
await mkdir(out, { recursive: true });
for (const file of ['index.html','resolved.html','executive-summary.html','methodology.html','integrations.html','flagged-review.html','styles.css','app.js','README.md']) {
  await cp(new URL(`../${file}`, import.meta.url), new URL(file, out));
}
await cp(new URL('../topics/', import.meta.url), new URL('topics/', out), { recursive: true });
await writeFile(new URL('.nojekyll', out), '');
console.log(`Static site assembled at ${out.pathname}`);

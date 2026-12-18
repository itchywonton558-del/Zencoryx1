import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import crypto from 'node:crypto';

const reportPath = new URL('../docs/session-46bed488/index.html', import.meta.url);
const html = readFileSync(reportPath, 'utf8');

function findingRows() {
  const body = html.match(/<tbody>([\s\S]*?)<\/tbody>/i)?.[1];
  assert.ok(body, 'findings table tbody exists');
  return [...body.matchAll(/<tr>([\s\S]*?)<\/tr>/gi)].map((m) => m[1]);
}

test('readiness report has a stable, non-empty finding register', () => {
  const rows = findingRows();
  assert.equal(rows.length, 9);
  for (const id of ['R46-01','R46-02','R46-03','R46-04','R46-05','R46-06','R46-07','R46-08','R46-09']) {
    assert.ok(rows.some((row) => row.includes(`<td>${id}</td>`)), `missing ${id}`);
  }
});

test('every finding row contains at least one HTTPS primary or repository evidence link', () => {
  for (const [index, row] of findingRows().entries()) {
    const links = [...row.matchAll(/href="(https:\/\/[^\"]+)"/g)].map((m) => m[1]);
    assert.ok(links.length > 0, `row ${index + 1} has no external source`);
    assert.ok(links.some((url) => url.startsWith('https://docs.kalshi.com/')
      || url.startsWith('https://kalshi.com/docs/')
      || url.startsWith('https://docs.github.com/')
      || url.startsWith('https://github.com/itchywonton558-del/Zencoryx1/')),
    `row ${index + 1} lacks an official Kalshi/GitHub source`);
  }
});

test('report explicitly distinguishes reproduced facts from unverified/live claims', () => {
  for (const phrase of ['not verified','unverified','zero authenticated requests','zero orders','LOW_N','REJECTED','establish a profitable strategy']) {
    assert.ok(html.toLowerCase().includes(phrase.toLowerCase()), `missing caveat: ${phrase}`);
  }
});

test('H-EED-2 stored output is flagged if its recorded dataset provenance is stale', () => {
  const stored = JSON.parse(readFileSync(new URL('../data/session-eed557b7/results.json', import.meta.url), 'utf8'));
  const currentBytes = readFileSync(new URL('../docs/strategy-lab/data/history-dataset.json', import.meta.url));
  const currentHash = crypto.createHash('sha256').update(currentBytes).digest('hex');
  const storedHash = stored.inputs.find((item) => item.path === 'docs/strategy-lab/data/history-dataset.json')?.sha256;
  assert.ok(storedHash, 'stored result records the history input hash');
  if (storedHash !== currentHash) {
    assert.ok(html.includes(storedHash), 'report identifies the stored provenance hash');
    assert.ok(html.includes(currentHash), 'report identifies the current provenance hash');
    assert.match(html, /published H-EED-2 detail is stale/i);
  }
});

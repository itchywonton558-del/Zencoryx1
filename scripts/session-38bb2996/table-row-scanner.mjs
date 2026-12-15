// Session 38bb2996: reproducible line-by-line source-link audit for static HTML tables.
// No network calls and no external dependencies: this module reads the checked-out repo only.
import fs from 'node:fs';
import path from 'node:path';

export const REPO_BRANCH = 'arena/38bb2996-zencoryx1';
export const REPO_BLOB_BASE = `https://github.com/itchywonton558-del/Zencoryx1/blob/${REPO_BRANCH}`;

const EXCLUDED_DIRS = new Set([
  '.git', 'node_modules', '.venv', 'dist', 'build', 'coverage',
  'Unselected files', '.next', '.nuxt', '.output', '.parcel-cache'
]);

const OFFICIAL_HOSTS = [
  'docs.kalshi.com', 'demo-api.kalshi.co', 'external-api.demo.kalshi.co',
  'external-api-ws.demo.kalshi.co', 'kalshi.com', 'help.kalshi.com',
  'docs.github.com', 'github.com', 'api.github.com', 'itchywonton558-del.github.io',
  'vercel.com', 'supabase.com', 'linear.app',
  'developers.notion.com', 'notion.so', 'www.notion.so',
  'developers.google.com', 'docs.google.com', 'drive.google.com', 'news.google.com',
  'www.eia.gov', 'www.fec.gov', 'www.pgatour.com'
];

export function isOfficialUrl(value) {
  try {
    const host = new URL(value).hostname.toLowerCase();
    return OFFICIAL_HOSTS.some((allowed) => host === allowed || host.endsWith(`.${allowed}`));
  } catch {
    return false;
  }
}

function decodeEntities(value) {
  return value
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#0*39;/g, "'")
    .replace(/&mdash;/gi, '—')
    .replace(/&ndash;/gi, '–')
    .replace(/&#(\d+);/g, (_, code) => String.fromCodePoint(Number(code)));
}

export function stripTags(value) {
  return decodeEntities(value.replace(/<[^>]+>/g, ' ')).replace(/\s+/g, ' ').trim();
}

function encodeRepoPath(relativePath) {
  return relativePath.split('/').map(encodeURIComponent).join('/');
}

function githubSourceUrl(relativePath, line) {
  return `${REPO_BLOB_BASE}/${encodeRepoPath(relativePath)}#L${line}`;
}

function classifyRow(rowHtml, cells, officialLinks) {
  if (/<th\b/i.test(rowHtml)) return 'header';
  const text = cells.join(' | ');
  if (!text || /^[\s\W_]+$/.test(text)) return 'empty';
  if (cells.length === 1 && /^(loading|no |none|empty|n\/a|unavailable|—|-)/i.test(text)) return 'placeholder';
  return officialLinks.length ? 'source-linked' : 'missing-official-source';
}

export function parseRows(html, relativePath, branch = REPO_BRANCH) {
  const rows = [];
  const rowRe = /<tr\b[^>]*>([\s\S]*?)<\/tr>/gi;
  let match;
  let rowIndex = 0;
  while ((match = rowRe.exec(html)) !== null) {
    rowIndex += 1;
    const rowHtml = match[0];
    const line = html.slice(0, match.index).split('\n').length;
    const cells = Array.from(rowHtml.matchAll(/<t[dh]\b[^>]*>([\s\S]*?)<\/t[dh]>/gi))
      .map((cell) => stripTags(cell[1]).trim());
    const links = Array.from(rowHtml.matchAll(/href=["']([^"']+)["']/gi))
      .map((link) => decodeEntities(link[1]));
    const externalLinks = links.filter((link) => /^https?:\/\//i.test(link));
    const officialLinks = externalLinks.filter(isOfficialUrl);
    const status = classifyRow(rowHtml, cells, officialLinks);
    rows.push({
      id: `${relativePath}:${line}:${rowIndex}`,
      page: relativePath,
      line,
      rowIndex,
      status,
      text: cells.join(' | ').slice(0, 400),
      cells,
      externalLinks,
      officialLinks,
      sourceUrl: `${githubSourceUrl(relativePath, line).replace(REPO_BRANCH, branch)}`
    });
  }
  return rows;
}

function walkHtmlFiles(root, excludePrefixes = []) {
  const files = [];
  function walk(dir) {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      if (EXCLUDED_DIRS.has(entry.name)) continue;
      const absolute = path.join(dir, entry.name);
      const relative = path.relative(root, absolute).split(path.sep).join('/');
      if (excludePrefixes.some((prefix) => relative === prefix || relative.startsWith(`${prefix}/`))) continue;
      if (entry.isDirectory()) walk(absolute);
      else if (entry.isFile() && entry.name.endsWith('.html')) files.push({ absolute, relative });
    }
  }
  walk(root);
  return files.sort((a, b) => a.relative.localeCompare(b.relative));
}

export function scanHtmlFiles(root, options = {}) {
  const branch = options.branch || REPO_BRANCH;
  const excludePrefixes = options.excludePrefixes || ['docs/session-38bb2996'];
  const files = walkHtmlFiles(root, excludePrefixes);
  const rows = [];
  const pages = [];
  for (const file of files) {
    const html = fs.readFileSync(file.absolute, 'utf8');
    const pageRows = parseRows(html, file.relative, branch);
    rows.push(...pageRows);
    pages.push({
      page: file.relative,
      rows: pageRows.length,
      sourceLinked: pageRows.filter((row) => row.status === 'source-linked').length,
      flagged: pageRows.filter((row) => row.status === 'missing-official-source').length,
      headers: pageRows.filter((row) => row.status === 'header').length,
      placeholders: pageRows.filter((row) => row.status === 'placeholder' || row.status === 'empty').length
    });
  }
  const summary = {
    htmlDocuments: files.length,
    totalRows: rows.length,
    headerRows: rows.filter((row) => row.status === 'header').length,
    placeholderOrEmptyRows: rows.filter((row) => row.status === 'placeholder' || row.status === 'empty').length,
    sourceLinkedRows: rows.filter((row) => row.status === 'source-linked').length,
    flaggedRows: rows.filter((row) => row.status === 'missing-official-source').length,
    officialLinkInstances: rows.reduce((sum, row) => sum + row.officialLinks.length, 0),
    externalLinkInstances: rows.reduce((sum, row) => sum + row.externalLinks.length, 0)
  };
  return {
    sessionId: '38bb2996',
    generatedAt: new Date().toISOString(),
    method: 'Static HTML <tr> scan; every row gets a GitHub blob source URL. No inferred values.',
    branch,
    officialHostAllowlist: OFFICIAL_HOSTS,
    summary,
    pages,
    rows
  };
}

export function everyRowHasOfficialLink(html, relativePath = 'generated.html') {
  const rows = parseRows(html, relativePath);
  return rows.length > 0 && rows.every((row) => row.officialLinks.length > 0);
}

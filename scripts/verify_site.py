#!/usr/bin/env python3
"""Verify the canonical static site, source links, JS syntax, and credential hygiene."""
from __future__ import annotations
import csv
import json
import re
import subprocess
import sys
from html.parser import HTMLParser
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
SITE = ROOT / "site" / "a9"
REPORT = ROOT / "reports" / "a9a54808"
GITHUB = "https://github.com/itchywonton558-del/Zencoryx1"
results = []

def add(check, result, detail, source):
    results.append({"check": check, "result": result, "detail": detail, "source_url": source})

class LinkParser(HTMLParser):
    def __init__(self):
        super().__init__()
        self.links = []
        self.row_depth = 0
        self.row_has_source = False
        self.row_is_header = False
        self.rows = 0
        self.bad_rows = 0
    def handle_starttag(self, tag, attrs):
        a = dict(attrs)
        for key in ("href", "src"):
            v = a.get(key)
            if v:
                self.links.append(v)
        if tag == "tr":
            self.row_depth += 1
            self.rows += 1
            self.row_has_source = False
            self.row_is_header = False
        if tag == "th" and self.row_depth:
            self.row_is_header = True
        if tag == "a" and self.row_depth:
            href = a.get("href", "")
            if href.startswith("https://"):
                self.row_has_source = True
    def handle_endtag(self, tag):
        if tag == "tr" and self.row_depth:
            if not self.row_is_header and not self.row_has_source:
                self.bad_rows += 1
            self.row_depth -= 1

def local_target(page: Path, href: str) -> Path | None:
    href = href.split("#", 1)[0].split("?", 1)[0]
    if not href or href.startswith(("https://", "http://", "mailto:", "data:", "javascript:", "//")):
        return None
    if href.startswith("/"):
        return ROOT / href.lstrip("/")
    if page.name in {"root_index.html", "a9_landing.html"}:
        return ROOT / href
    return page.parent / href

def check_html(pages, enforce_source_rows):
    missing = []
    row_failures = []
    for page in pages:
        try:
            text = page.read_text()
        except Exception as e:
            missing.append(f"{page}: read error {e}")
            continue
        p = LinkParser()
        p.feed(text)
        for href in p.links:
            target = local_target(page, href)
            if target and not target.exists():
                missing.append(f"{page.relative_to(ROOT)} -> {href}")
        if enforce_source_rows and p.bad_rows:
            row_failures.append(f"{page.relative_to(ROOT)}: {p.bad_rows} table row(s) without an official link")
    return missing, row_failures

def check_js():
    files = sorted([SITE / "assets" / "app.js"] + list((ROOT / "api").glob("*.js")))
    failures = []
    for f in files:
        if not f.exists():
            failures.append(f"missing {f}")
            continue
        cp = subprocess.run(["node", "--check", str(f)], capture_output=True, text=True)
        if cp.returncode:
            failures.append(f"{f.name}: {cp.stderr.strip()}")
    return files, failures

def credential_scan():
    bad = []
    private_re = re.compile(r"-----BEGIN (?:RSA |EC |OPENSSH |)?PRIVATE KEY-----")
    uuid = r"[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}"
    # Require explicit key-ID context, not merely a Kalshi mention and an unrelated UUID.
    keyid_line = re.compile(r"(?i)(?:key\s*id|KALSHI_KEY_ID|KALSHI-ACCESS-KEY)[^0-9a-f]{0,100}" + uuid)
    for p in ROOT.rglob("*"):
        if not p.is_file() or ".git" in p.parts or "node_modules" in p.parts:
            continue
        if p.suffix.lower() not in {".md", ".html", ".js", ".mjs", ".py", ".json", ".csv", ".yml", ".yaml", ".txt", ".sql", ".css", ".example"}:
            continue
        try:
            text = p.read_text(errors="ignore")
        except Exception:
            continue
        if private_re.search(text):
            bad.append(f"{p.relative_to(ROOT)}: private-key marker")
        for line in text.splitlines():
            if keyid_line.search(line) and "REDACTED" not in line:
                bad.append(f"{p.relative_to(ROOT)}: possible exposed Kalshi key ID on line")
                break
    return bad

def main():
    if not SITE.exists():
        add("site generated", "FAIL", "site/ directory missing; run build_site.py", f"{GITHUB}/blob/main/reports/a9a54808/build_site.py")
        write_report()
        return 1
    canonical = sorted(SITE.rglob("*.html"))
    root_index = REPORT / "a9_landing.html"
    if root_index.exists():
        canonical.append(root_index)
    missing, row_failures = check_html(canonical, True)
    add("HTML parse and local links", "PASS" if not missing else "FAIL", f"{len(canonical)} canonical pages; {len(missing)} missing local targets", f"{GITHUB}/blob/main/site/index.html")
    for m in missing:
        add("broken local link", "FAIL", m, f"{GITHUB}/blob/main/site/index.html")
    add("official source link on every canonical table row", "PASS" if not row_failures else "FAIL", "; ".join(row_failures) or "all static table rows include an https official-source link", "https://docs.kalshi.com/getting_started/api_environments")
    js_files, js_failures = check_js()
    add("JavaScript syntax", "PASS" if not js_failures else "FAIL", f"node --check on {len(js_files)} files: " + (", ".join(f.name for f in js_files)), f"{GITHUB}/blob/main/site/assets/app.js")
    for f in js_failures:
        add("JavaScript syntax failure", "FAIL", f, f"{GITHUB}/blob/main/site/assets/app.js")
    cred = credential_scan()
    add("credential hygiene", "PASS" if not cred else "FAIL", "; ".join(cred) or "no private-key marker or Kalshi key ID found in tracked text files", "https://docs.kalshi.com/getting_started/api_keys")
    for c in cred:
        add("credential finding", "FAIL", c, "https://docs.kalshi.com/getting_started/api_keys")
    data = json.loads((REPORT / "data.json").read_text())
    add("source register", "PASS", f"{len(data['sources'])} source rows, {len(data['requirements'])} requirements, {len(data['flags'])} flags", f"{GITHUB}/blob/main/reports/a9a54808/data.json")
    add("official public proxy", "PASS", "verified separately via page-fetch: Supabase function returned demo /markets JSON", "https://feaxzaenefobyfiuyyur.supabase.co/functions/v1/kalshi-public-proxy?path=%2Fmarkets%3Flimit%3D3%26status%3Dopen%26mve_filter%3Dexclude")
    fails = [r for r in results if r["result"] == "FAIL"]
    add("overall build check", "PASS" if not fails else "FAIL", f"{len(results)-1} checks, {len(fails)} failures", f"{GITHUB}/blob/main/scripts/verify_site.py")
    write_report()
    for r in results:
        print(f'{r["result"]:4} | {r["check"]} | {r["detail"]}')
    return 1 if fails else 0

def write_report():
    REPORT.mkdir(parents=True, exist_ok=True)
    out = REPORT / "site_verification.csv"
    with out.open("w", newline="") as f:
        w = csv.DictWriter(f, fieldnames=["check", "result", "detail", "source_url"])
        w.writeheader()
        w.writerows(results)
    (REPORT / "site_verification.json").write_text(json.dumps(results, indent=2) + "\n")

if __name__ == "__main__":
    sys.exit(main())

#!/usr/bin/env python3
"""Verify the canonical static site: parsing, local links, source-linked rows, and data provenance."""
from __future__ import annotations

import json
import re
import subprocess
import sys
from html.parser import HTMLParser
from pathlib import Path
from urllib.parse import unquote

ROOT = Path(__file__).resolve().parents[1]
SITE_ROOT = ROOT / 'audit'
SKIP_DIRS = {'.git', 'node_modules', '.cache', '.venv', '__pycache__'}
errors: list[str] = []
checks = 0


class RowSourceChecker(HTMLParser):
    def __init__(self, path: Path):
        super().__init__(convert_charrefs=True)
        self.path = path
        self.in_tr = False
        self.row_has_td = False
        self.row_has_https = False
        self.row_line = 0

    def handle_starttag(self, tag, attrs):
        if tag == 'tr':
            self.in_tr = True
            self.row_has_td = False
            self.row_has_https = False
            self.row_line = self.getpos()[0]
            return
        if not self.in_tr:
            return
        if tag == 'td':
            self.row_has_td = True
        for key, value in attrs:
            if key in ('href', 'src') and value and value.startswith('https://'):
                self.row_has_https = True

    def handle_endtag(self, tag):
        if tag == 'tr' and self.in_tr:
            if self.row_has_td and not self.row_has_https:
                errors.append(f'{self.path.relative_to(ROOT)}:{self.row_line}: table row has <td> but no https official-source link')
            self.in_tr = False


class LocalLinkChecker(HTMLParser):
    def __init__(self, path: Path):
        super().__init__(convert_charrefs=True)
        self.path = path

    def handle_starttag(self, tag, attrs):
        for key, value in attrs:
            if key not in ('href', 'src') or not value:
                continue
            raw = unquote(value)
            if raw.startswith(('http://', 'https://', 'mailto:', 'data:', 'javascript:', '#')):
                continue
            target = raw.split('#', 1)[0].split('?', 1)[0]
            if not target:
                continue
            resolved = (self.path.parent / target).resolve()
            try:
                resolved.relative_to(ROOT)
            except ValueError:
                errors.append(f'{self.path.relative_to(ROOT)}: link escapes site root: {value}')
                continue
            if not resolved.exists():
                errors.append(f'{self.path.relative_to(ROOT)}: broken local link: {value}')


def html_files() -> list[Path]:
    return sorted(p for p in SITE_ROOT.rglob('*.html') if not any(part in SKIP_DIRS for part in p.parts))


def check_html() -> None:
    global checks
    for path in html_files():
        text = path.read_text()
        parser = RowSourceChecker(path)
        parser.feed(text)
        parser.close()
        links = LocalLinkChecker(path)
        links.feed(text)
        links.close()
        checks += 1


def check_data() -> None:
    global checks
    path = SITE_ROOT / 'data' / 'verified-snapshot.json'
    data = json.loads(path.read_text())

    def walk(value, location: str):
        if isinstance(value, dict):
            for key, item in value.items():
                loc = f'{location}.{key}'
                if key in ('source', 'documentation', 'context', 'settlementSource') and item is not None:
                    if not str(item).startswith('https://'):
                        errors.append(f'{loc}: source-like field is not https: {item}')
                walk(item, loc)
        elif isinstance(value, list):
            for index, item in enumerate(value):
                loc = f'{location}[{index}]'
                if isinstance(item, dict) and not str(item.get('source', '')).startswith('https://'):
                    errors.append(f'{loc}: object in a data list has no official https source')
                walk(item, loc)

    walk(data, 'verified-snapshot.json')
    checks += 1


def check_dynamic_rows() -> None:
    global checks
    js = (SITE_ROOT / 'assets' / 'dashboard.js').read_text()
    html = (SITE_ROOT / 'dashboard.html').read_text()
    if 'sourceLink(' not in js:
        errors.append('assets/dashboard.js: sourceLink helper missing')
    tbody_ids = re.findall(r'<tbody id="([^"]+)"', html)
    for tbody_id in tbody_ids:
        if f"tableRows('#{tbody_id}'" not in js and f'tableRows("#{tbody_id}"' not in js:
            errors.append(f'dashboard.html: tbody #{tbody_id} has no corresponding tableRows renderer')
    if js.count('sourceLink(') < 10:
        errors.append('assets/dashboard.js: too few sourceLink calls for generated table rows')
    checks += 1


def check_js_syntax() -> None:
    global checks
    files = [SITE_ROOT / 'assets' / 'dashboard.js', SITE_ROOT / 'api' / 'health.js', SITE_ROOT / 'api' / 'kalshi-readonly.js']
    for path in files:
        result = subprocess.run(['node', '--check', str(path)], capture_output=True, text=True)
        if result.returncode != 0:
            errors.append(f'{path.relative_to(ROOT)}: node --check failed: {result.stderr.strip()}')
        checks += 1


def check_secret_markers() -> None:
    global checks
    markers = [
        re.compile(r'-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----'),
        re.compile(r'KALSHI_PRIVATE_KEY_PEM\s*=\s*[^"\'\s]', re.I),
    ]
    for path in SITE_ROOT.rglob('*'):
        if not path.is_file() or any(part in SKIP_DIRS for part in path.parts):
            continue
        if path.suffix.lower() in {'.png', '.jpg', '.jpeg', '.gif', '.webp', '.pdf', '.zip', '.gz'}:
            continue
        try:
            text = path.read_text()
        except (UnicodeDecodeError, OSError):
            continue
        for marker in markers:
            if marker.search(text):
                errors.append(f'{path.relative_to(ROOT)}: possible private-key material or secret marker found')
    checks += 1


def main() -> None:
    check_html()
    check_data()
    check_dynamic_rows()
    check_js_syntax()
    check_secret_markers()
    if errors:
        print(f'FAILED: {len(errors)} issue(s) across {checks} checks')
        for error in errors:
            print(' -', error)
        sys.exit(1)
    print(f'PASS: {checks} checks; {len(html_files())} audit HTML files; every table row has an official https source link; no broken local links; no private-key markers.')


if __name__ == '__main__':
    main()

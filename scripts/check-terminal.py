#!/usr/bin/env python3
"""Zero-dependency static audit for docs/terminal (safe for GitHub Actions)."""
from __future__ import annotations
import csv
import json
import re
import sys
from collections import Counter
from html.parser import HTMLParser
from pathlib import Path
from urllib.parse import unquote, urlsplit

ROOT = Path(__file__).resolve().parents[1]
SITE = ROOT / 'docs' / 'terminal'
EXPECTED = {
    'index.html', 'gas-prices.html', 'elections.html', 'culture.html', 'crypto.html', 'golf.html',
    'portfolio.html', 'strategies.html', 'resolutions.html', 'connections.html',
    'verification.html', 'sources.html', 'executive-summary.html', 'flagged.html',
}

class AuditParser(HTMLParser):
    def __init__(self):
        super().__init__(convert_charrefs=True)
        self.refs: list[str] = []
        self.ids: list[str] = []
        self.scripts: list[str] = []
        self.in_script = False
        self.csp = False
        self.inline_handlers: list[str] = []
        self.tables = 0

    def handle_starttag(self, tag, attrs):
        attrs = dict(attrs)
        if 'id' in attrs:
            self.ids.append(attrs['id'])
        for key, value in attrs.items():
            if key.lower().startswith('on'):
                self.inline_handlers.append(key)
            if key in ('href', 'src') and value:
                self.refs.append(value)
        if tag == 'meta' and attrs.get('http-equiv', '').lower() == 'content-security-policy':
            self.csp = bool(attrs.get('content'))
        if tag == 'script':
            self.in_script = True
            self.scripts.append('')
        if tag == 'table':
            self.tables += 1

    def handle_endtag(self, tag):
        if tag == 'script':
            self.in_script = False

    def handle_data(self, data):
        if self.in_script and self.scripts:
            self.scripts[-1] += data


def main() -> int:
    errors: list[str] = []
    pages = {path.name: path for path in SITE.glob('*.html')}
    if set(pages) != EXPECTED:
        errors.append(f'HTML page set mismatch: missing={EXPECTED-set(pages)}, extra={set(pages)-EXPECTED}')
    parsed = {}
    for name, path in sorted(pages.items()):
        parser = AuditParser()
        parser.feed(path.read_text())
        parsed[name] = parser
        duplicates = [key for key, count in Counter(parser.ids).items() if count > 1]
        if duplicates:
            errors.append(f'{name}: duplicate IDs {duplicates}')
        if not parser.csp:
            errors.append(f'{name}: missing Content-Security-Policy')
        if parser.inline_handlers:
            errors.append(f'{name}: inline event handlers {parser.inline_handlers}')
        for script in parser.scripts:
            if script.strip():
                errors.append(f'{name}: inline script is not permitted')
        for ref in parser.refs:
            if ref.startswith(('mailto:', 'tel:', 'javascript:', 'data:')):
                if not ref.startswith('data:image/'):
                    errors.append(f'{name}: disallowed ref {ref}')
                continue
            parts = urlsplit(ref)
            if parts.scheme:
                if parts.scheme != 'https':
                    errors.append(f'{name}: non-HTTPS external ref {ref}')
                continue
            if ref.startswith('//'):
                errors.append(f'{name}: protocol-relative ref {ref}')
                continue
            target = (path.parent / unquote(parts.path)).resolve() if parts.path else path.resolve()
            if parts.path.endswith('/'):
                target = target / 'index.html'
            if not target.exists():
                errors.append(f'{name}: missing local ref {ref}')
                continue
            if parts.fragment and target.suffix == '.html':
                target_name = target.name
                target_parser = parsed.get(target_name)
                if target_parser is None:
                    target_parser = AuditParser()
                    target_parser.feed(target.read_text())
                    parsed[target_name] = target_parser
                if parts.fragment not in target_parser.ids:
                    errors.append(f'{name}: missing fragment target {ref}')

    connections = json.loads((SITE / 'data' / 'connections.json').read_text())
    systems = {row['system'] for row in connections['connections']}
    required_systems = {'GitHub', 'Vercel', 'Supabase', 'Linear', 'Notion', 'Google Docs', 'Google Sheets', 'Google Drive'}
    if not required_systems <= systems:
        errors.append(f'Connection registry missing {required_systems-systems}')
    for row in connections['connections']:
        if not row.get('url', '').startswith('https://') or not row.get('review_url', '').startswith('https://'):
            errors.append(f"Connection row lacks HTTPS review links: {row.get('system')}")

    for required_data in ['live-markets.json', 'live-contracts.json', 'discovery-report.json', 'live-events.csv']:
        if not (SITE / 'data' / required_data).exists():
            errors.append(f'missing verified live artifact: {required_data}')
    if not errors:
        report = json.loads((SITE / 'data' / 'discovery-report.json').read_text())
        if report.get('complete_scan') is not True or report.get('cursor_exhausted') is not True or len(report.get('leaders', [])) != 25:
            errors.append('discovery report is not a complete 25-leader cursor-exhausted artifact')
        with (SITE / 'data' / 'live-events.csv').open(newline='', encoding='utf-8-sig') as handle:
            rows = list(csv.reader(handle))
        if len(rows) != 26:
            errors.append(f'live-events.csv expected 25 data rows + header, found {len(rows)}')
        for index, row in enumerate(rows[1:], 2):
            if len(row) != 11 or not row[9].startswith('https://external-api.demo.kalshi.co/') or not row[10].startswith('https://demo.kalshi.co/'):
                errors.append(f'live-events.csv row {index} lacks official source links')

    for asset in [SITE / 'assets' / 'terminal.js', SITE / 'config.js']:
        text = asset.read_text()
        for forbidden in ['BEGIN PRIVATE KEY', 'external-api.kalshi.com', 'api.elections.kalshi.com', 'SYNTH-', 'SIM-']:
            if forbidden in text:
                errors.append(f'{asset.relative_to(ROOT)}: forbidden content {forbidden}')
    js = (SITE / 'assets' / 'terminal.js').read_text()
    if 'innerHTML' in js:
        errors.append('terminal.js: dynamic innerHTML is disallowed')
    for required in ['official_event_api', 'official_trade_source', 'official_market_api', 'demo_website', 'fee_schedule']:
        if required not in js:
            errors.append(f'terminal.js: CSV/source field missing {required}')

    if errors:
        print('\n'.join(f'ERROR: {error}' for error in errors))
        return 1
    print(f'Terminal audit passed: {len(pages)} HTML pages, all local refs/fragments, unique IDs, CSP, no inline scripts/handlers, 8 connected systems, HTTPS resource links, demo-only browser assets.')
    return 0

if __name__ == '__main__':
    sys.exit(main())

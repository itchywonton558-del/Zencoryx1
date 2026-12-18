#!/usr/bin/env python3
"""Session 678fb3c7 — generate SVG charts from frozen H-678 results (stdlib only)."""
import json
import os

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '..', '..'))
RES = json.load(open(os.path.join(ROOT, 'data/session-678fb3c7/h678-results.json')))
OUT = os.path.join(ROOT, 'docs/session-678fb3c7/assets')
os.makedirs(OUT, exist_ok=True)


def calibration_svg():
    cal = RES['descriptives']['calibration']
    W, H, M = 640, 380, 46
    pw, ph = W - 2 * M, H - 2 * M
    def X(v): return M + v * pw
    def Y(v): return H - M - v * ph
    pts = [(b['lo'] + 0.05, b['meanPrice'], b['empYesRate'], b['n']) for b in cal['bins'] if b['n']]
    # scale y to 0..1.05
    def YY(v): return H - M - (v / 1.05) * ph
    parts = [f'<svg xmlns="http://www.w3.org/2000/svg" width="{W}" height="{H}" viewBox="0 0 {W} {H}" role="img" aria-label="Calibration curve: binned price vs empirical YES rate">']
    parts.append(f'<rect width="{W}" height="{H}" fill="#0d1117"/>')
    parts.append(f'<text x="{W/2}" y="20" fill="#e6edf3" font-family="monospace" font-size="13" text-anchor="middle">Calibration at 72h-before-close (n={cal["n"]} observation bars; Brier {cal["brierScore"]})</text>')
    # grid
    for g in range(0, 11, 2):
        v = g / 10
        parts.append(f'<line x1="{X(v):.1f}" y1="{YY(1.0):.1f}" x2="{X(v):.1f}" y2="{YY(0.0):.1f}" stroke="#21262d"/>')
        parts.append(f'<text x="{X(v):.1f}" y="{H-M+16}" fill="#8b949e" font-family="monospace" font-size="10" text-anchor="middle">{v:.1f}</text>')
        parts.append(f'<text x="{M-8}" y="{YY(v)+4:.1f}" fill="#8b949e" font-family="monospace" font-size="10" text-anchor="end">{v:.1f}</text>')
    # diagonal (perfect calibration)
    parts.append(f'<line x1="{X(0)}" y1="{YY(0)}" x2="{X(0.99)}" y2="{YY(0.99)}" stroke="#3fb950" stroke-width="1" stroke-dasharray="4 3"/>')
    # empirical line
    line = ' '.join(f'{X(p):.1f},{YY(e):.1f}' for (p, mp, e, n) in pts)
    parts.append(f'<polyline points="{line}" fill="none" stroke="#58a6ff" stroke-width="2"/>')
    for (p, mp, e, n) in pts:
        parts.append(f'<circle cx="{X(p):.1f}" cy="{YY(e):.1f}" r="4" fill="#58a6ff"/>')
        parts.append(f'<text x="{X(p):.1f}" y="{YY(e)-8:.1f}" fill="#e6edf3" font-family="monospace" font-size="9" text-anchor="middle">n={n}</text>')
    parts.append(f'<text x="{M+6}" y="{H-8}" fill="#8b949e" font-family="monospace" font-size="10">x = mean price in bin · y = empirical P(YES) · green dashed = perfect calibration</text>')
    parts.append('</svg>')
    open(os.path.join(OUT, 'calibration.svg'), 'w').write('\n'.join(parts))


def pnl_svg():
    trades = sorted(RES['trades'], key=lambda t: t['close_ts'])
    W, H, M = 640, 300, 46
    pw, ph = W - 2 * M, H - 2 * M - 10
    maxv = max(max((t['pnl'] for t in trades), default=1), 1) * 1.15
    def YY(v): return (H - M - 10) - ((v + maxv) / (2 * maxv)) * ph
    zero = YY(0)
    n = len(trades)
    bw = pw / n * 0.8
    parts = [f'<svg xmlns="http://www.w3.org/2000/svg" width="{W}" height="{H}" viewBox="0 0 {W} {H}" role="img" aria-label="H-678-A per-trade P&L">']
    parts.append(f'<rect width="{W}" height="{H}" fill="#0d1117"/>')
    parts.append(f'<text x="{W/2}" y="18" fill="#e6edf3" font-family="monospace" font-size="13" text-anchor="middle">H-678-A per-trade P&amp;L after fees (n={n}, net ${RES["h678a"]["netPnl"]:.2f}, by market close date)</text>')
    parts.append(f'<line x1="{M}" y1="{zero:.1f}" x2="{W-M}" y2="{zero:.1f}" stroke="#30363d"/>')
    for i, t in enumerate(trades):
        x = M + i * pw / n
        y = YY(t['pnl'])
        color = '#3fb950' if t['pnl'] > 0 else '#f85149'
        top = min(y, zero)
        hgt = max(abs(zero - y), 1)
        parts.append(f'<rect x="{x:.1f}" y="{top:.1f}" width="{bw:.1f}" height="{hgt:.1f}" fill="{color}" opacity="0.85"><title>{t["ticker"]} {t["side"]} @ {t["price"]} -> ${t["pnl"]:.2f}</title></rect>')
    parts.append(f'<text x="{M-8}" y="{YY(maxv)+8:.1f}" fill="#8b949e" font-family="monospace" font-size="10" text-anchor="end">+${maxv:.0f}</text>')
    parts.append(f'<text x="{M-8}" y="{YY(-maxv):.1f}" fill="#8b949e" font-family="monospace" font-size="10" text-anchor="end">-${maxv:.0f}</text>')
    parts.append('</svg>')
    open(os.path.join(OUT, 'h678a-pnl.svg'), 'w').write('\n'.join(parts))


calibration_svg()
pnl_svg()
print('charts written to', OUT)

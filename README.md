# Market Monitor

A static, review-first Kalshi demo dashboard shell for GitHub Pages. It does **not** connect to Kalshi, stream prices, place trades, simulate strategies, calculate ROI, or show portfolio data. Empty states are intentional; do not use this site for trading decisions.

Open `index.html` locally or serve the repository with `python3 -m http.server 8000`. Topic filters and chart-range controls are presentation only. Review the findings and official source links in the site and `COORDINATION.md`.

**Security:** A private API key was provided in the project request. Treat it as compromised and revoke/replace it before any integration. No key is included in this repository. A production-grade implementation needs a private server-side secret store, demo-only endpoint enforcement, authentication, persistent ingestion and reconciliation, and tested trading risk controls.

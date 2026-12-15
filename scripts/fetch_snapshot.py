#!/usr/bin/env python3
"""
Fetch a verified Kalshi demo market snapshot for the 5 tracked topics.
Uses only Python stdlib. No secrets required (public market data).

Usage:
  python3 scripts/fetch_snapshot.py > data/markets_snapshot.json

Notes:
- This script calls the official Kalshi DEMO API (public endpoints).
- It does NOT place orders and does NOT require API keys.
- Run from a network that can reach the Kalshi demo API.
- The sandbox used to build this repo may block outbound access; run locally if needed.

Official docs:
- https://docs.kalshi.com/getting_started/api_environments
- https://docs.kalshi.com/getting_started/quick_start_market_data
"""
import json, sys, urllib.request, urllib.parse, datetime

BASE = "https://external-api.demo.kalshi.co/trade-api/v2"
TOPIC_SERIES = {
    "gas": ["KXAAAGASM", "KXWEEKLYGAS"],
    "elections": ["KXNEWPOPE", "KXNEXTNATOSECGEN", "KXPRESPERSON", "KXHOUSECONTROL", "KXSENATECONTROL"],
    "culture": ["KXCRITICSSCORE", "KXOSCARSPICTURE", "KXEMMY", "KXGOLDENGLOBES"],
    "crypto": ["KXBTC15M", "KXBTCD", "KXBTC", "KXETH", "KXSOL"],
    "golf": ["KXPGATOUR", "KXMASTERS", "KXPGA"],
}

def get_json(path, params=None):
    url = BASE + path
    if params:
        url += "?" + urllib.parse.urlencode(params)
    req = urllib.request.Request(url, headers={"User-Agent": "zencoryx-snapshot/1.0"})
    with urllib.request.urlopen(req, timeout=30) as r:
        return json.loads(r.read().decode("utf-8"))

def classify(topic_hint, market, event):
    # Trust the series bucket we queried; this is the dashboard's transparent mapping.
    return topic_hint

def norm_market(topic, m, event):
    series = event.get("series_ticker") or m.get("series_ticker")
    ticker = m.get("ticker")
    def f(v):
        try:
            return float(v) if v is not None and v != "" else None
        except Exception:
            return None
    return {
        "topic": topic,
        "category": event.get("category") or m.get("category") or "",
        "eventTicker": event.get("event_ticker") or m.get("event_ticker"),
        "seriesTicker": series,
        "eventTitle": event.get("title") or "",
        "ticker": ticker,
        "title": m.get("title") or "",
        "subtitle": m.get("yes_sub_title") or m.get("subtitle") or "",
        "status": m.get("status") or "",
        "result": m.get("result") or "",
        "yesBid": f(m.get("yes_bid_dollars")),
        "yesAsk": f(m.get("yes_ask_dollars")),
        "noBid": f(m.get("no_bid_dollars")),
        "noAsk": f(m.get("no_ask_dollars")),
        "last": f(m.get("last_price_dollars")),
        "prev": f(m.get("previous_price_dollars")),
        "volume": f(m.get("volume_fp")),
        "volume24h": f(m.get("volume_24h_fp")),
        "openInterest": f(m.get("open_interest_fp")),
        "closeTime": m.get("close_time"),
        "updatedTime": m.get("updated_time"),
        "rulesPrimary": m.get("rules_primary") or "",
        "marketUrl": f"https://kalshi.com/markets/{str(series).lower()}" if series else "https://kalshi.com/markets",
        "apiUrl": f"{BASE}/markets/{urllib.parse.quote(str(ticker))}",
        "eventApiUrl": f"{BASE}/events/{urllib.parse.quote(str(event.get('event_ticker') or m.get('event_ticker') or ''))}",
        "settlementSourceName": (event.get("settlement_sources") or [{}])[0].get("name") if isinstance(event.get("settlement_sources"), list) and event.get("settlement_sources") else None,
        "settlementSourceUrl": (event.get("settlement_sources") or [{}])[0].get("url") if isinstance(event.get("settlement_sources"), list) and event.get("settlement_sources") else None,
    }

def main():
    markets = []
    seen = set()
    for topic, series_list in TOPIC_SERIES.items():
        for series in series_list:
            try:
                data = get_json("/events", {"status": "open", "limit": 20, "with_nested_markets": "true", "series_ticker": series})
            except Exception as e:
                print(f"WARN: failed {series}: {e}", file=sys.stderr)
                continue
            for event in data.get("events", []) or []:
                for m in event.get("markets", []) or []:
                    t = m.get("ticker")
                    if not t or t in seen:
                        continue
                    seen.add(t)
                    markets.append(norm_market(topic, m, event))
    # Keep highest dollar-amount proxy first within each topic
    markets.sort(key=lambda m: (m.get("topic") or "", -(m.get("volume24h") or 0), -(m.get("openInterest") or 0)))
    out = {
        "snapshot_utc": datetime.datetime.utcnow().replace(microsecond=0).isoformat() + "Z",
        "source": "Kalshi Demo API (public market data, no authentication)",
        "official_api_base": BASE,
        "official_docs": [
            "https://docs.kalshi.com/getting_started/api_environments",
            "https://docs.kalshi.com/getting_started/demo_env",
            "https://docs.kalshi.com/getting_started/quick_start_market_data",
            "https://docs.kalshi.com/api-reference"
        ],
        "notes": "Generated by scripts/fetch_snapshot.py. Verify values against the linked official API endpoints/market pages.",
        "markets": markets,
    }
    json.dump(out, sys.stdout, indent=2)
    sys.stdout.write("\n")

if __name__ == "__main__":
    main()

#!/usr/bin/env python3
"""Decide whether the collector's slim site-data changes are worth a commit.

Reads the committed (HEAD) versions of docs/kalshi-live/data/*.json and compares
with the working-tree versions just written by collect.mjs. Prints a reason and
exits 0 (commit) or 1 (skip) so scheduled 15-minute runs do not bloat git history
when nothing meaningful changed. A 45-minute heartbeat keeps the site visibly fresh.
"""
import datetime
import json
import subprocess
import sys


def show(path):
    try:
        out = subprocess.check_output(["git", "show", f"HEAD:{path}"], stderr=subprocess.DEVNULL)
        return json.loads(out)
    except Exception:
        return None


def load(path):
    try:
        with open(path, encoding="utf-8") as fh:
            return json.load(fh)
    except Exception:
        return {}


def main():
    old_alerts = show("docs/kalshi-live/data/alerts.json") or {"alerts": []}
    new_alerts = load("docs/kalshi-live/data/alerts.json")
    old_res = show("docs/kalshi-live/data/resolutions.json") or {"resolutions": []}
    new_res = load("docs/kalshi-live/data/resolutions.json")
    old_pf = show("docs/kalshi-live/data/portfolio.json") or {}
    new_pf = load("docs/kalshi-live/data/portfolio.json")
    old_ob = show("docs/kalshi-live/data/orderbooks.json") or {"orderbooks": {}}
    new_ob = load("docs/kalshi-live/data/orderbooks.json")
    old_meta = show("docs/kalshi-live/data/meta.json") or {}
    new_meta = load("docs/kalshi-live/data/meta.json")
    old_lab = show("docs/kalshi-live/data/strategy-lab.json") or {}
    new_lab = load("docs/kalshi-live/data/strategy-lab.json")
    old_z7 = show("docs/terminal/data/live-markets.json") or {}
    new_z7 = load("docs/terminal/data/live-markets.json")
    # Durable engine state: commit it when git has no copy yet, or at least every 3 runs,
    # so alert baselines survive an Actions-cache miss without committing every 15 minutes.
    old_state = show("data/live/engine-state.json")
    new_state = load("data/live/engine-state.json")
    old_runs = (old_state or {}).get("runCount")
    new_runs = (new_state or {}).get("runCount")

    why = []
    if len(new_alerts.get("alerts", [])) != len(old_alerts.get("alerts", [])):
        why.append("alerts")
    if len(new_res.get("resolutions", [])) != len(old_res.get("resolutions", [])):
        why.append("resolutions")
    if len(new_pf.get("openPositions", [])) != len(old_pf.get("openPositions", []) or []):
        why.append("positions")
    if len(new_pf.get("closedTrades", [])) != len(old_pf.get("closedTrades", []) or []):
        why.append("closed-trades")
    if set((new_ob.get("orderbooks") or {}).keys()) != set((old_ob.get("orderbooks") or {}).keys()):
        why.append("orderbooks")
    if (new_lab.get("verdictCounts") != old_lab.get("verdictCounts")) or (
        (new_lab.get("dataSummary") or {}).get("observations") != (old_lab.get("dataSummary") or {}).get("observations")
    ):
        why.append("strategy-lab")
    old_leaders = [(row.get("topic"), row.get("topic_rank"), row.get("event_ticker")) for row in old_z7.get("events", [])]
    new_leaders = [(row.get("topic"), row.get("topic_rank"), row.get("event_ticker")) for row in new_z7.get("events", [])]
    if new_leaders and not old_leaders:
        why.append("z7-first-run")
    elif new_leaders != old_leaders:
        why.append("z7-leaders")
    if old_state is None and new_runs:
        why.append("state-first-commit")
    elif isinstance(old_runs, int) and isinstance(new_runs, int) and new_runs - old_runs >= 3:
        why.append("state-checkpoint")

    try:
        old_t = datetime.datetime.fromisoformat(old_meta.get("generatedIso", "").replace("Z", "+00:00"))
        new_t = datetime.datetime.fromisoformat(new_meta.get("generatedIso", "").replace("Z", "+00:00"))
        if (new_t - old_t).total_seconds() >= 2700:
            why.append("heartbeat")
    except Exception:
        why.append("first-run")
    try:
        old_z7_t = datetime.datetime.fromisoformat(old_z7.get("meta", {}).get("generated_at", "").replace("Z", "+00:00"))
        new_z7_t = datetime.datetime.fromisoformat(new_z7.get("meta", {}).get("generated_at", "").replace("Z", "+00:00"))
        if (new_z7_t - old_z7_t).total_seconds() >= 2700:
            if "z7-heartbeat" not in why:
                why.append("z7-heartbeat")
    except Exception:
        if new_z7 and "z7-first-run" not in why:
            why.append("z7-first-run")

    reason = ",".join(why) or "none"
    print(f"meaningful change: {reason}")
    return 0 if why else 1


if __name__ == "__main__":
    sys.exit(main())

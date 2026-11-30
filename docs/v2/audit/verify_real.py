"""Compare a pinned public fixture's raw event stream with a local HTTP export.

Usage: app/.venv/bin/python docs/v2/audit/verify_real.py match.dem export.json
Requires the default 5 s trade window. No application module imports.
"""
import argparse
import hashlib
import json
import math
from collections import Counter, defaultdict
from pathlib import Path

import numpy as np
from demoparser2 import DemoParser

# Hand-checked native freeze ends, round starts and scoreboard transitions.
# Each half-open interval includes scoreboard-counted post-round deaths.
FIXTURES = {
    "84a1a4191302bdd2a3bbb5a727842093744b1fb1a228aeec630369e44b622cb2": [
        (1761, 9419), (10699, 15680), (16960, 21905), (23185, 26512),
        (27792, 31645), (32925, 39268), (40548, 45540), (46820, 52166),
        (53446, 56407)],
    "ab09a78268e24db2fe6c21672c9faadd631452cdc735b20aa193e86d2173801f": [
        (9682, 14012), (15292, 17917)],
}
DIMS = ("kill", "damage", "survival", "kast", "multi_kill", "swing")


def win(own, other):
    # Probability of >= other successes in the first own+other-1 fair trials.
    n = own + other - 1
    return sum(math.comb(n, k) for k in range(other, n + 1)) / 2**n


def recompute(demo, intervals):
    p = DemoParser(str(demo))
    deaths = p.parse_event("player_death", player=["team_num"])
    hurts = p.parse_event("player_hurt", player=["team_num"])
    plants = p.parse_event("bomb_planted")
    ends = p.parse_event("round_end")
    counters = defaultdict(Counter)
    for start, stop in intervals:
        roster = p.parse_ticks(["is_alive", "team_num"], ticks=[start])
        side = {str(r.steamid): r.team_num for r in roster.itertuples() if r.is_alive}
        assert sorted(Counter(side.values()).values()) == [5, 5]
        tally = defaultdict(Counter)
        kills = []
        end = int(ends.loc[ends.tick.between(start, stop-1), "tick"].item())
        plant_tick = min(plants.loc[plants.tick.between(start, end), "tick"], default=end+1)
        alive = Counter(side.values())
        events = deaths[deaths.tick.between(start, stop-1)].sort_values("tick")
        assert not events[events.tick < plant_tick].tick.duplicated().any()
        for e in events.itertuples():
            a, v, assist = e.attacker_steamid, e.user_steamid, e.assister_steamid
            tally[v]["deaths"] += 1
            if a in side and v in side and side[a] != side[v]:
                tally[a]["kill"] += 1
                kills.append((e.tick, a, v))
                if assist in side and assist != a and side[assist] == side[a]:
                    tally[assist]["assists"] += 1
                if e.tick < plant_tick:
                    own, other = alive[side[a]], alive[side[v]]
                    delta = 100 * (win(own, other-1) - win(own, other))
                    tally[a]["swing"] += delta
                    tally[v]["swing"] -= delta
            if e.tick < plant_tick:
                alive[side[v]] -= 1
        for e in hurts[hurts.tick.between(start, stop-1)].itertuples():
            if e.attacker_steamid in side and e.user_steamid in side and side[e.attacker_steamid] != side[e.user_steamid]:
                tally[e.attacker_steamid]["damage"] += e.dmg_health
        for t, a, v in kills:
            if any(0 < t2-t <= 320 and v2 == a and a2 != v for t2, a2, v2 in kills):
                tally[v]["trade"] = 1
        for pid, team in side.items():
            row = tally[pid]
            row["survival"] = int(row["deaths"] == 0)
            row["multi_kill"] = int(row["kill"] >= 2)
            row["kast"] = int(any(row[x] for x in ("kill","assists","survival","trade")))
            row["rounds"] = 1
            for cohort in (None, team):
                counters[cohort, pid].update(row)
    return counters


def verify(demo, report):
    digest = hashlib.sha256(demo.read_bytes()).hexdigest()
    intervals = FIXTURES[digest]
    assert report["demo"]["demo_hash"] == digest
    assert report["config"]["parameters"]["basic_stats"]["trade_seconds"] == 5
    assert report["demo"]["tick_seconds"] == 1/64
    assert [(r["live_tick"], r["next_tick"]) for r in report["rounds"] if r["complete"]] == intervals
    metrics = {(m["scope"].get("team"),m["scope"]["player_id"],m["metric_id"]): m["value"]
               for m in report["modules"]["basic_stats"]["metrics"]
               if set(m["scope"]) in ({"player_id"},{"player_id","team"})}
    raw = recompute(demo,intervals)
    checks = 0
    for team in (None,2,3):
        ids = [p for (t,p) in raw if team == t]
        n = np.array([raw[team,p]["rounds"] for p in ids])
        dimensions = []
        for dim in DIMS:
            vals = np.array([raw[team,p][dim] for p in ids])/n
            mean = np.average(vals, weights=n)
            sd = np.sqrt(np.average((vals-mean)**2,weights=n))
            expected = np.ones(len(ids)) if sd < 1e-12 else 1 + .2*(vals-mean)/sd
            actual = [metrics[team,p,"lab_"+dim+"_rating"] for p in ids]
            np.testing.assert_allclose(actual, expected, rtol=0, atol=1e-10,err_msg=str((team,dim)))
            dimensions.append(expected)
            checks += len(ids)
        np.testing.assert_allclose([metrics[team,p,"lab_rating_3_raw"] for p in ids],
                                   np.mean(dimensions,axis=0),rtol=0,atol=1e-10)
        checks += len(ids)
    print(json.dumps({"demo_sha256":digest,"official_rounds":len(intervals),
                      "kills":sum(v["kill"] for (s,_),v in raw.items() if s is None),
                      "rating_values_verified":checks}))


if __name__ == "__main__":
    cli = argparse.ArgumentParser(description=__doc__)
    cli.add_argument("demo", type=Path)
    cli.add_argument("report", type=Path)
    args = cli.parse_args()
    verify(args.demo, json.loads(args.report.read_text()))

"""Estimate P(CT wins | observed enemy firearm death, pre-kill equipment bracket)."""
import argparse
import hashlib
import json
import sys
from collections import Counter, defaultdict
from pathlib import Path

import pandas as pd
from demoparser2 import DemoParser

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from backend.core.common import hash_file
from backend.core.context import AnalysisContext
from backend.research.round_probability import calibration

FIELD = "CCSPlayerPawn.m_unCurrentEquipmentValue"
VERSION = "lab-firearm-equipment-v1"
FIREARMS = set("""ak47 aug awp bizon cz75a deagle elite famas fiveseven g3sg1 galilar glock
    hkp2000 m249 m4a1 m4a1_silencer mac10 mag7 mp5sd mp7 mp9 negev nova p250 p90
    revolver sawedoff scar20 sg556 ssg08 tec9 ump45 usp_silencer xm1014""".split())


def bracket(value):
    # Research bins for an observed value (not purchase intent, draw probability or a price table).
    if not isinstance(value, int) or value < 0:
        raise ValueError("Expected a nonnegative integer equipment value")
    if value < 1000:
        return "0-999"
    if value < 3000:
        return "1000-2999"
    return "3000+"


def snapshot(frame):
    """Keep anomalous player or side data unavailable; never replace a missing value with 0."""
    players, team_values = {}, {}
    duplicates = set(frame.loc[frame.steamid.duplicated(keep=False), "steamid"])
    for team in (2, 3):
        side = frame[frame.team_num.eq(team)]
        for pid, rows in side.groupby("steamid"):
            if not pid or pid in duplicates:
                continue
            row = rows.iloc[0]
            if pd.notna(row[FIELD]) and pd.notna(row.is_alive) and row[FIELD] >= 0:
                players[(str(pid), team)] = (int(row[FIELD]), bool(row.is_alive))
        values = [v for (_,s),v in players.items() if s == team]
        if len(side) == len(values) == 5:
            team_values[team] = sum(value for value,alive in values if alive)
    return players, team_values


def extract(demo, facts):
    ctx = AnalysisContext(facts)
    digest = hash_file(demo)
    if digest != ctx.meta["demo_hash"]:
        raise ValueError("Demo and fact-cache SHA-256 differ")
    windows = {r["round_id"]:r for r in ctx.rounds() if r["complete"]}
    events = ctx.query("events")
    deaths = events[events.event_name.eq("player_death") & events.round_id.isin(windows)].drop_duplicates("event_id")
    ticks = {r["live_tick"] for r in windows.values()}
    ticks.update(int(t)-1 for t in deaths.tick)
    frames = DemoParser(str(demo)).parse_ticks(["team_num","is_alive",FIELD],ticks=sorted(ticks))
    observations = {int(t):snapshot(frame) for t,frame in frames.groupby("tick")}
    rows, excluded = [], Counter()
    missing_players = set()
    for death in deaths.itertuples():
        r = windows[death.round_id]
        a, v = str(death.attacker_steamid), str(death.user_steamid)
        at, vt = death.attacker_team_num, death.user_team_num
        if not (r["live_tick"] < death.tick <= r["end_tick"]):
            excluded["outside_live_window"] += 1
            continue
        if at not in (2,3) or vt != 5-at or a == v or death.weapon not in FIREARMS:
            excluded["non_enemy_or_non_firearm"] += 1
            continue
        participants = {int(at):a,int(vt):v}
        last, team_last = observations.get(death.tick-1, ({},{}))
        opening, team_open = observations.get(r["live_tick"], ({},{}))
        if any((pid,s) not in last or not last[pid,s][1] for s,pid in participants.items()):
            excluded["missing_live_duelist_snapshot"] += 1
            missing_players.update((a, v))
            continue
        current = {s:last[pid,s][0] for s,pid in participants.items()}
        initial = {s:opening.get((pid,s),(None,None))[0] for s,pid in participants.items()}
        rows.append(dict(round_id=death.round_id, tick=int(death.tick), event_id=death.event_id,
                         weapon=death.weapon, ct_won=int(at==3), participants=participants,
                         current=current, initial=initial, live_team_current=team_last,
                         live_team_initial=team_open, cell=f"{bracket(current[3])}/{bracket(current[2])}"))
    return dict(hash=digest,map=ctx.meta["header"].get("map_name"),patch=ctx.meta["header"].get("patch_version"),
                cache_key=Path(facts).name,rounds=len(windows),deaths=len(deaths),duels=len(rows),excluded=dict(excluded),
                missing_live_duelist_ids=sorted(missing_players),
                team_context_complete=sum(len(x["live_team_initial"])==len(x["live_team_current"])==2 for x in rows),
                equipment_change_duels=sum(any(row["initial"][s] is not None and row["initial"][s]!=row["current"][s]
                                               for s in (2,3)) for row in rows)), rows


def fit(rows):
    if not rows:
        raise ValueError("Training partition contains no known duels")
    counts = defaultdict(lambda:[0,0])
    for row in rows:
        counts[row["cell"]][0] += row["ct_won"]
        counts[row["cell"]][1] += 1
    return dict(version=VERSION, prior=(1+sum(x["ct_won"] for x in rows))/(2+len(rows)),
                strength=8, counts=dict(counts))


def predict(model, row):
    wins, n = model["counts"].get(row["cell"],(0,0))
    p = (wins+model["strength"]*model["prior"])/(n+model["strength"])
    winner_p = p if row["ct_won"] else 1-p
    return dict(p_ct=p, adjusted_kill_weight=2*(1-winner_p), training_cell_duels=n)


def study(train, validation):
    if train[0] == validation[0]:
        raise ValueError("Train and validation require different match groups")
    a, training = extract(*train[1:])
    b, held = extract(*validation[1:])
    if a["hash"] == b["hash"] or not held:
        raise ValueError("Expected independent, nonempty validation demo")
    model = fit(training)
    scored = [{**row,**predict(model,row)} for row in held]
    metrics = {key:calibration([(p,row["ct_won"],1) for p,row in zip(probs,scored)])
               for key,probs in (("equipment",[r["p_ct"] for r in scored]),("global",[model["prior"]]*len(scored)),
                                 ("fair",[.5]*len(scored)))}
    checksum = hashlib.sha256(json.dumps(model, sort_keys=True).encode()).hexdigest()
    return dict(model=model, model_sha256=checksum, training={**a,"match_group":train[0]},validation={**b,"match_group":validation[0]},
                heldout_unseen_cell_duels=sum(x["training_cell_duels"]==0 for x in scored), metrics=metrics,
                heldout_weight_range=[min(r["adjusted_kill_weight"] for r in scored),max(r["adjusted_kill_weight"] for r in scored)]), scored


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    for arg in ("train","validation"):
        parser.add_argument("--"+arg,nargs=3,required=True,metavar=("MATCH_GROUP","DEMO","FACT_DIR"))
    parser.add_argument("--ledger",type=Path)
    args=parser.parse_args()
    report, ledger=study(args.train,args.validation)
    if args.ledger:
        with args.ledger.open("x",encoding="utf-8") as file:
            json.dump(ledger,file,allow_nan=False)
    print(json.dumps(report,indent=2,allow_nan=False))

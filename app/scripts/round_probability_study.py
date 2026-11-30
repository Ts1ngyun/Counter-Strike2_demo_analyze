"""Fit on named matches and evaluate on disjoint development matches. Run from app/."""
import argparse
import hashlib
import json
import sys
from collections import Counter, defaultdict
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from backend.core.context import AnalysisContext
from backend.research.bomb_window import BombEvidence
from backend.research.logistic_probability import fit_logistic, logistic_probability
from backend.modules.basic_stats.experimental import elimination_probability
from backend.research.round_probability import State, calibration, fit, probabilities, kill_credit


def observed_states(states, first_plant):
    observed = {}
    for tick, frame in states.groupby("tick"):
        frame = frame[frame.team_num.isin([2, 3])]
        if (frame.player_id.duplicated().any() or frame.player_id.isin(["0", "None", ""]).any()
                or frame.is_alive.isna().any() or frame.player_id.isna().any()
                or frame.team_num.value_counts().to_dict() != {2: 5, 3: 5}):
            continue
        ct = int(frame[frame.team_num.eq(3)].is_alive.sum())
        t = int(frame[frame.team_num.eq(2)].is_alive.sum())
        observed[int(tick)] = State(bool(first_plant is not None and tick >= first_plant), ct, t)
    return observed


def extract(root):
    ctx = AnalysisContext(root)
    rows, excluded = [], Counter()
    for r in ctx.rounds():
        if not r["complete"] or r["winner_team_num"] not in (2, 3):
            excluded["incomplete_or_unclassified"] += 1
            continue
        start, end = r["live_tick"], r["end_tick"]
        if start is None or end is None or start >= end:
            excluded["missing_live_interval"] += 1
            continue
        # Freeze end and subsequent 5-second snapshots, strictly before decision.
        stride = round(5/ctx.meta["tick_seconds"])
        ticks = list(range(start, end, stride))
        states = ctx.query("player_states", ticks=ticks)
        events = ctx.query("events", round_id=r["round_id"])
        plants = events[events.event_name.eq("bomb_planted") & events.tick.between(start,end)]
        first_plant = plants.tick.min() if not plants.empty else None
        by_tick = observed_states(states, first_plant)
        by_tick = {tick:state for tick,state in by_tick.items() if state.ct and (state.t or state.planted)}
        excluded["snapshots_without_playable_5v5_roster"] += len(ticks)-len(by_tick)
        if by_tick:
            rows.append((int(r["winner_team_num"] == 3), list(by_tick.values())))
        else:
            excluded["no_valid_snapshots"] += 1
    return dict(hash=ctx.meta["demo_hash"], map=ctx.meta["header"].get("map_name"),
                cache_version=ctx.meta["normalization_version"], rounds=len(rows),
                samples=sum(len(xs) for _,xs in rows), excluded=dict(excluded)), rows


def event_ledger(root, model, demo=None):
    """Local evidence export. Keep mixed-tick, time and objective changes in a CT residual."""
    ctx = AnalysisContext(root)
    results = []
    bomb = BombEvidence(demo, ctx.meta["demo_hash"]) if demo else None
    for r in ctx.rounds():
        if not r["complete"] or r["winner_team_num"] not in (2, 3):
            continue
        start, end = r["live_tick"], r["end_tick"]
        ev = ctx.query("events", round_id=r["round_id"]).drop_duplicates("event_id")
        ev = ev[ev.tick.between(start, end) & ev.event_name.isin(
            ["player_death", "bomb_planted", "bomb_defused", "bomb_exploded", "player_disconnect"])]
        plants = ev[ev.event_name.eq("bomb_planted")]
        plant = int(plants.tick.min()) if not plants.empty else None
        bomb_states = bomb.read(plant, ev.loc[ev.event_name.eq("player_death"),"tick"]) if bomb else {}
        ticks = {start, end}
        for tick in ev.tick:
            ticks.update([max(start, int(tick)-1), int(tick)])
        states = observed_states(ctx.query("player_states", ticks=sorted(ticks)),
                                 None if plants.empty else plants.tick.min())
        last = None
        for tick in sorted(ticks):
            batch = ev[ev.tick.eq(tick)]
            state = states.get(tick)
            terminal = tick == end
            p = float(r["winner_team_num"] == 3) if terminal else (
                probabilities(model, state)["CT"] if state is not None and (state.ct or state.t or state.planted) else None)
            delta = p-last[1] if p is not None and last is not None and last[1] is not None else None
            reason = "decision" if terminal else ("unknown_state" if delta is None else "state_change")
            if last is None:
                reason = "round_start"
            ct_credit = 0.0
            shares = {}
            if (not terminal and delta is not None and len(batch)==1 and last[0]==tick-1
                    and batch.iloc[0].event_name=="player_death"):
                k = batch.iloc[0]
                team = k.attacker_team_num
                side_sign = 1 if team == 3 else -1
                victim = k.user_team_num
                before = states.get(last[0])
                if (team in (2,3) and victim == 5-team and k.attacker_steamid and k.user_steamid
                        and k.attacker_steamid != k.user_steamid and before is not None
                        and before.ct-state.ct == int(victim==3) and before.t-state.t == int(victim==2)):
                    context = bomb_states.get(tick, {})
                    credit, _, reason = kill_credit(side_sign*delta, planted=state.planted,
                        seconds_bounds=context.get("seconds_bounds"), kit=context.get("kit"),
                        defusing=context.get("defusing"))
                    if credit is not None:
                        ct_credit = side_sign*credit
                        shares = {str(k.attacker_steamid):credit, str(k.user_steamid):-credit}
            elif len(batch)>1 and not terminal:
                reason = "same_tick_batch"
            results.append(dict(model_version=model["version"], demo_hash=ctx.meta["demo_hash"],
                                round_id=r["round_id"], tick=tick, previous_tick=last[0] if last else None,
                                phase="terminal" if terminal else "live", observed_state=vars(state) if state else None,
                                bomb_evidence=bomb_states.get(tick), ct_before=last[1] if last else None, ct_after=p, ct_delta=delta,
                                ct_player_credit=ct_credit if delta is not None else None,
                                ct_residual=None if delta is None else delta-ct_credit,
                                signed_player_credit=shares, reason=reason, event_ids=batch.event_id.tolist()))
            last = (tick,p)
    return results


def study(train, validation):
    manifests, sets, seen = {}, {}, set()
    train_groups = {g for g,_ in train}
    if any(g in train_groups for g,_ in validation):
        raise ValueError("Match group occurs in both partitions")
    for name, roots in (("train",train), ("validation",validation)):
        manifests[name], sets[name] = [], []
        for group, root in roots:
            manifest, rounds = extract(root)
            if manifest["hash"] in seen:
                raise ValueError("Repeated demo")
            seen.add(manifest["hash"])
            manifest["match_group"] = group
            manifests[name].append(manifest)
            sets[name].extend(rounds)
    model = fit(sets["train"])
    logistic = fit_logistic(sets["train"])
    observations = defaultdict(list)
    for outcome, states in sets["validation"]:
        for state in states:
            p = probabilities(model,state)["CT"]
            item = (p,outcome,1/len(states))
            observations["all"].append(item)
            logit_item = (logistic_probability(logistic, state), outcome, 1/len(states))
            observations["logistic_all"].append(logit_item)
            observations["logistic_postplant" if state.planted else "logistic_preplant"].append(logit_item)
            observations["postplant" if state.planted else "preplant"].append(item)
            observations["neutral_50"].append((0.5,outcome,1/len(states)))
            observations["global_prior"].append((model["global_ct"],outcome,1/len(states)))
            if not state.planted:
                observations["fair_duel_preplant"].append((elimination_probability(state.ct,state.t),outcome,1/len(states)))
            if min(state.ct,state.t) <= 2:
                observations["at_most_two_on_one_side"].append(item)
    if not observations:
        raise ValueError("No validation snapshots")
    return dict(schema_version=2,model=model, logistic_model=logistic,
                logistic_sha256=hashlib.sha256(json.dumps(logistic,sort_keys=True).encode()).hexdigest(),
                model_sha256=hashlib.sha256(json.dumps(model,sort_keys=True).encode()).hexdigest(),
                dataset=manifests,metrics={k:calibration(v) for k,v in observations.items()})


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    for arg in ("train","validation"):
        parser.add_argument("--"+arg, nargs=2, action="append", required=True, metavar=("MATCH_GROUP","FACT_DIR"))
    parser.add_argument("--ledger", type=Path, help="Save validation event evidence locally (contains player IDs)")
    parser.add_argument("--validation-demo", action="append", nargs=2, metavar=("DEMO_HASH","DEMO"),
                        default=[], help="Optional hash-matched raw replay for bomb clock and kit evidence")
    args = parser.parse_args()
    report = study(args.train,args.validation)
    if args.ledger:
        demos = dict(args.validation_demo)
        expected = {m["hash"] for m in report["dataset"]["validation"]}
        if not demos.keys() <= expected:
            parser.error("--validation-demo hash must belong to validation partition")
        ledger = [row for (_,root),meta in zip(args.validation,report["dataset"]["validation"])
                  for row in event_ledger(root,report["model"],demos.get(meta["hash"]))]
        with args.ledger.open("x", encoding="utf-8") as f:
            json.dump(ledger, f, allow_nan=False)
    print(json.dumps(report,indent=2,allow_nan=False))

"""Attribute a death to a recorded state; a physical distance is not line of sight."""
import math
from collections import Counter, defaultdict

from ..basic_stats.experimental import preplant_swing


def team_roster(rows):
    counts = Counter(x.get('player_id') for x in rows)
    return {x['player_id']:x for x in rows if counts[x.get('player_id')] == 1
            and x.get('player_id') not in (None,'','0') and x.get('team_num') in (2,3)
            and x.get('is_alive') is True}


def nearby(victim, team, rows, opening_roster):
    expected = {pid for pid,x in opening_roster.items() if x['team_num']==team}
    team_rows = [x for x in rows if x.get('team_num')==team]
    known = {x.get('player_id'):x for x in team_rows}
    victim_state = known.get(victim)
    complete = (len(expected)==5 and len(known)==len(team_rows)==5 and set(known)==expected
                and victim_state is not None and victim_state.get('is_alive') is True)
    allies = [x for pid,x in known.items() if pid!=victim and x.get('is_alive') is True]
    base = dict(status='incomplete_roster', player_ids=[], distance_units=None,
                observed_alive_teammates=len(allies))
    if not complete or any(x.get('is_alive') is None for x in team_rows):
        return base
    if not allies:
        return {**base,'status':'no_living_teammates'}
    positions = {}
    for row in [victim_state,*allies]:
        xyz = [row.get(k) for k in ('X','Y','Z')]
        if not all(isinstance(n,(float,int)) and math.isfinite(n) for n in xyz):
            return {**base,'status':'missing_position'}
        positions[row['player_id']] = xyz
    origin = positions.pop(victim)
    distances = {pid: math.dist(origin,pos) for pid,pos in positions.items()}
    nearest = min(distances.values())
    return {**base,'status':'observed','distance_units':nearest,
            'player_ids':sorted(pid for pid,d in distances.items() if d == nearest)}


def freeze_equipment(round_info, death):
    info = round_info.get('opening_equipment') or {}
    teams = info.get('teams') or {}
    out = {'tick':info.get('tick')}
    for player_key,team_key,pid,side in (
            ('player_value','team_value',death.get('user_steamid'),death.get('user_team_num')),
            ('attacker_value','opponent_team_value',death.get('attacker_steamid'),death.get('attacker_team_num'))):
        team = teams.get(str(int(side)),{}) if side in (2,3) else {}
        values = [x['value'] for x in team.get('players',[]) if x.get('player_id')==pid]
        out[player_key] = values[0] if len(values)==1 else None
        out[team_key] = team.get('value')
    return out


def round_context(round_info, states, events, enemy_deaths):
    by_tick = defaultdict(list)
    for row in states:
        by_tick[row['tick']].append(row)
    roster = team_roster(by_tick[round_info['live_tick']])
    _, credits, swing_error = preplant_swing(roster,events,round_info['round_id'])
    by_event = {(r['event_refs'][0],r['player_id']):r for r in credits}
    opening_tick = min((e['tick'] for e in enemy_deaths),default=None)
    opening = [e['event_id'] for e in enemy_deaths if e['tick']==opening_tick]
    return roster, by_tick, by_event, swing_error, opening


def death_context(card, event, round_info, context):
    roster, by_tick, credits, swing_error, opening = context
    victim = event['user_steamid']
    pre_tick = event['tick']-1
    credit = credits.get((event['event_id'],victim))
    value = credit['values']['signed_percentage_points'] if credit else None
    return dict(snapshot_tick=pre_tick,
                opening_status=('unique' if len(opening)==1 else 'same_tick') if event['event_id'] in opening else 'other',
                nearest_teammate=nearby(victim,event.get('user_team_num'),by_tick.get(pre_tick,[]),roster),
                freeze_equipment=freeze_equipment(round_info,event),
                trade=card.get('trade'), first_shot_status=card['first_shot']['status'],
                blind_event_ids=[e['event_id'] for e in card['timeline'] if e['event_name']=='player_blind'
                                 and e['user_steamid']==victim and e['tick']<=event['tick']],
                swing_status='estimated' if credit else (swing_error or 'no_eligible_preplant_enemy_kill'),
                swing=(dict(version='preplant-fair-duel-v1',signed_pp=value,evidence_id=credit['evidence_id'])
                       if credit else None))

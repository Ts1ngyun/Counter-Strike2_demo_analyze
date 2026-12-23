"""Non-overlapping, per-player episodes anchored by opposing damage or death."""
from collections import Counter, defaultdict
import json

from ..basic_stats.analyzer import enemy
from ..stop_shooting.analyzer import classify_speed


def first_shot_status(shot, margin=5):
    if not shot:
        return {'status': 'no_shot'}
    a, b = json.loads(shot['pre_json']), json.loads(shot['end_json'])
    profile = json.loads(shot['profile_json'])
    threshold = profile.get('threshold') if profile else None
    reasons = json.loads(shot.get('unknown_reasons') or '[]')
    if not a or not b or reasons:
        status = 'unknown'
    elif a.get('is_airborne') is not False or b.get('is_airborne') is not False:
        status = 'airborne_or_unknown'
    else:
        status = classify_speed(a.get('speed_xy'), b.get('speed_xy'), threshold, margin)
    return {'status': status, 'tick': shot['tick'], 'shot_id': shot['shot_id'], 'threshold': threshold,
            'pre_speed': a.get('speed_xy') if a else None, 'end_speed': b.get('speed_xy') if b else None,
            'sample_notes': reasons, 'limitation': '首枪相邻区间地速；不是移动后首枪资格，也不是准确率'}


def round_episodes(rid, events, shots, dt, params):
    # Equal ticks enter the same group irrespective of cross-event ordering.
    timeline = defaultdict(list)
    for e in events:
        if e['event_name'] not in ('player_hurt', 'player_death') or not enemy(e):
            continue
        for role in ('attacker', 'user'):
            pid = e[role + '_steamid']
            timeline[pid].append((e['tick'], e[role + '_team_num'], None))
    for s in shots:
        if s.get('is_gun') and s['player_id'] in timeline:
            timeline[s['player_id']].append((s['tick'], None, s))
    episodes = []
    for pid, anchors in timeline.items():
        groups = []
        for anchor in sorted(anchors, key=lambda x: x[0]):
            if not groups or (anchor[0] - groups[-1][-1][0]) * dt > params['engagement_gap_seconds']:
                groups.append([])
            groups[-1].append(anchor)
        for group in groups:
            teams = {team for _, team, _ in group if team is not None}
            if not teams:
                continue
            first = next((shot for _, _, shot in group if shot is not None), None)
            observation = first_shot_status(first, params['speed_margin'])
            episodes.append({'round_id': rid, 'player_id': pid, 'team': next(iter(teams)) if len(teams) == 1 else None,
                             'start_tick': group[0][0], 'end_tick': group[-1][0],
                             'weapon': first['weapon'] if first else None, **observation})
    return episodes


def summarize(rows):
    states = Counter(row['status'] for row in rows)
    evaluated = states['moving'] + states['ready']
    return {'eligible_count': len(rows), 'evaluated_count': evaluated, 'moving_count': states['moving'],
            'unknown_count': len(rows) - evaluated, 'coverage': evaluated / len(rows) if rows else None,
            'moving_rate': states['moving'] / evaluated if evaluated else None,
            'unknown_reasons': {k: v for k, v in states.items() if k not in ('ready', 'moving')}}


def report(episodes, params):
    players = defaultdict(list)
    for row in episodes:
        players[row['player_id']].append(row)
    return {'version': 1, 'gap_seconds': params['engagement_gap_seconds'], 'speed_margin': params['speed_margin'],
            'method': '完整正式回合内按玩家聚合枪械开火、敌对伤害与击杀，相邻事件间隔超限时分段。仅保留有敌对伤害或击杀的片段；每段只判首个已配置枪械开火。纯未命中交火不在此分母中。',
            'players': {pid: {**summarize(rows), 'episodes': rows} for pid, rows in players.items()}}

"""Weapon-use roles describe observed shooting, not a tactical assignment."""
from collections import defaultdict, Counter
from ...core.common import clean, metric, check_cancel


def analyze(ctx, parameters, cancel, progress):
    groups = defaultdict(list)
    evidence = []
    for r in ctx.rounds():
        if not r.get('complete'):
            continue
        check_cancel(cancel)
        progress('人物定位：武器使用观测', r['round_id'])
        events = clean(ctx.query('events', round_id=r['round_id']).to_dict('records'))
        counts = defaultdict(Counter)
        examples = defaultdict(dict)
        seen = set()
        for event in events:
            if event.get('event_name') != 'weapon_fire' or not event.get('in_live_round'):
                continue
            eid = event.get('event_id')
            if not eid or eid in seen:
                continue
            seen.add(eid)
            pid = str(event.get('player_id') or '')
            team = event.get('user_team_num')
            if team not in (2, 3):
                team = None
            profile = ctx.providers.weapons.get(event.get('weapon'))
            if not pid.isdecimal() or pid == '0' or not profile:
                continue
            category = profile['group']
            counts[(pid, team)][category] += 1
            if category in ('rifle','sniper') and isinstance(event.get('tick'), (int, float)):
                sample = {'tick':int(event['tick']), 'round_id':r['round_id'], 'weapon':profile['weapon'], 'event_id':eid}
                earlier = examples[(pid,team)].get(category)
                if earlier is None or sample['tick'] < earlier['tick']:
                    examples[(pid,team)][category] = sample
        for (pid, team), weapons in counts.items():
            row = dict(evidence_id=f'role:{r["round_id"]}:{pid}:{team}', player_id=pid,
                       round_id=r['round_id'], team=team, tick=r['live_tick'],
                       end_tick=r['end_tick'], weapon_shots=dict(weapons), examples=examples[(pid,team)],
                       raw_field_paths=['weapon_fire', 'weapon', 'player_id', 'team_num'],
                       reason='记录本回合枪械开火类型；不是战术职责或水平评分')
            evidence.append(row)
            groups[(pid, None)].append(row)
            if team in (2, 3):
                groups[(pid, team)].append(row)
    metrics, roles = [], []
    for (pid, team), rows in groups.items():
        counts = Counter()
        for row in rows:
            counts.update(row['weapon_shots'])
        total = sum(counts.values())
        enough = len({x['round_id'] for x in rows}) >= parameters['min_rounds'] and total >= parameters['min_shots']
        scope = {'player_id': pid, **({'team': team} if team is not None else {})}
        shares = {k: counts[k] / total for k in ('sniper', 'rifle')}
        role = next((k for k in ('sniper', 'rifle') if enough and shares[k] >= parameters['dominant_share']), 'unknown')
        examples_by_group = {}
        for row in rows:
            for category,sample in row['examples'].items():
                if category not in examples_by_group or sample['tick'] < examples_by_group[category]['tick']:
                    examples_by_group[category] = sample
        roles.append(dict(scope=scope, role=role, rounds=len({x['round_id'] for x in rows}), shots=total,
                          weapon_shots=dict(counts), examples=examples_by_group,
                          reason='dominant_observed_weapon_use' if role != 'unknown' else 'insufficient_or_mixed_sample'))
        for weapon in ('sniper', 'rifle'):
            metrics.append(metric('role_analysis', weapon + '_shot_share', shares[weapon] if enough else None,
                scope, 'ratio', n=counts[weapon] if enough else None, d=total if enough else None,
                eligible=total, evaluated_count=total if enough else 0, unknown=0 if enough else total,
                quality='estimated' if enough else 'unknown', sample_unit='weapon_fire',
                method='该类枪械开火事件数 / 已识别枪械开火事件数；按回合实际阵营分组',
                limitations=['武器射速影响开火次数；仅描述武器使用倾向，不推断指挥、突破或辅助职责'],
                evidence=[x['evidence_id'] for x in rows]))
    return {'status': 'partial', 'metrics': metrics, 'evidence': evidence,
            'details': {'roles': roles, 'scope': 'match', 'side_support': {'supported': True, 'teams': [2, 3]}}}

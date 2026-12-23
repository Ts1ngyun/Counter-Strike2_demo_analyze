"""Offline Rating 3.0 approximation from the recorded opening buys and round evidence."""
from collections import Counter, defaultdict
from functools import lru_cache
from math import isfinite, tanh
from pathlib import Path

from ...core.common import fingerprint, metric, read_json

VERSION = 'lab-calibrated-1'
METRIC = 'rating_3_estimate'
FEATURES = ('kills', 'damage', 'survival', 'kast', 'multi', 'swing')


def scoring_rounds(rounds):
    """Recognize an explicitly replayed score after an interrupted round.

    Require a rollback, the same recorded round number and subsequent progression.
    If the score history is ambiguous, decline the projection.
    """
    scored = {}
    seen_ids = set()
    for i, row in enumerate(rounds):
        if not row.get('complete'):
            continue
        rid = row.get('round_id')
        if not isinstance(rid, str) or not rid or rid in seen_ids:
            return []
        seen_ids.add(rid)
        score = row.get('score_after_total')
        if (type(score) not in (int, float) or not isfinite(score) or row.get('score_delta') != 1
                or row.get('score_before_total') != score - 1):
            return []
        if score in scored:
            prev = scored[score]
            if not (i >= 2 and rounds[i-2] is prev and not rounds[i-1].get('complete')
                    and rounds[i-1].get('live_tick') is None
                    and row.get('raw_round') is not None and prev.get('raw_round') == row['raw_round']
                    and i+1 < len(rounds) and rounds[i+1].get('complete')
                    and rounds[i+1].get('score_after_total') == score+1):
                return []
        elif score != len(scored) + 1:
            return []
        scored[score] = row
    return list(scored.values())


def _weights(round_info, roster):
    equipment = round_info.get('opening_equipment')
    if not isinstance(equipment, dict) or not isinstance(equipment.get('teams'), dict):
        return None
    teams = equipment['teams']
    values = {}
    for side in (2, 3):
        group = teams.get(str(side))
        players = group.get('players') if isinstance(group, dict) else None
        if not isinstance(players, list) or len(players) != 5 or group.get('observed') != 5:
            return None
        for player in players:
            if not isinstance(player, dict):
                return None
            pid, value = player.get('player_id'), player.get('value')
            if (roster.get(pid) != side or pid in values or not isinstance(value, (float, int))
                    or not isfinite(value) or value < 0):
                return None
            values[pid] = value
    if len(roster) != 10 or len(values) != 10:
        return None
    # A bounded advantage proxy. Team buys are less volatile than a single loadout.
    average = {side: sum(values[p] for p in roster if roster[p] == side)/5 for side in (2, 3)}
    return {p: 1 - .30*tanh((.5*(values[p]+average[s])-average[5-s])/3000) for p,s in roster.items()}


def _share_swing(evidence, roster):
    """Give 40% of each pre-plant gain to contributors by damage share."""
    damage = defaultdict(Counter)
    dealt = Counter()
    points = Counter()
    for e in sorted(evidence, key=lambda event: (event['tick'], event['kind'] != 'damage', event.get('event_index') or 0)):
        pid, victim = e['player_id'], e.get('target_id')
        if pid not in roster or victim not in roster or roster[pid] == roster[victim]:
            continue
        if e['kind'] == 'damage':
            amount = min(100 - sum(damage[victim].values()), max(0, e['values'].get('raw_damage') or 0))
            damage[victim][pid] += amount
            dealt[pid] += amount
            continue
        gain = e['values']['signed_percentage_points']
        if gain <= 0:
            continue
        points[victim] -= gain
        total = sum(damage[victim].values())
        if total:
            for helper, amount in damage[victim].items():
                points[helper] += .4 * gain * amount/total
        points[pid] += (.6 if total else 1) * gain
    return points, dealt


def rating_inputs(rounds, basic):
    details = basic.get('details') or {}
    by_round = defaultdict(list)
    for row in details.get('round_stats') or []:
        if not {'round_id','player_id','team','values'} <= row.keys():
            return {}
        by_round[row['round_id']].append(row)
    evidence = defaultdict(list)
    for row in basic.get('evidence') or []:
        if row.get('kind') in ('damage', 'round_swing'):
            field = 'signed_percentage_points' if row['kind'] == 'round_swing' else 'raw_damage'
            value = (row.get('values') or {}).get(field)
            if (not row.get('round_id') or not row.get('player_id') or not row.get('target_id')
                    or type(row.get('tick')) is not int or not isinstance(value,(float,int)) or not isfinite(value)):
                return {}
            evidence[row['round_id']].append(row)
    totals = defaultdict(Counter)
    refs = defaultdict(list)
    for rd in scoring_rounds(rounds):
        rid = rd['round_id']
        rows = by_round[rid]
        roster = {r['player_id']:r['team'] for r in rows}
        weights = _weights(rd, roster)
        if not weights or len(rows) != 10:
            return {}
        if any(not {'kast','survived','swing_rounds'} <= (r.get('values') or {}).keys() for r in rows):
            return {}
        # Sparse Counter exports omit zero damage. A missing event stream is different.
        sample = evidence[rid]
        recorded = Counter()
        damage = Counter()
        pairs = Counter()
        for event in sample:
            pid, target = event['player_id'], event['target_id']
            if pid not in roster or target not in roster or roster[pid] == roster[target]:
                return {}
            if event['kind'] == 'damage':
                amount = event['values']['raw_damage']
                if amount < 0:
                    return {}
                recorded[pid] += 1
                damage[pid] += amount
            else:
                swing = event['values']['signed_percentage_points']
                attacker, victim = (pid, target) if swing > 0 else (target, pid)
                pairs[(event['tick'], attacker, victim, abs(swing))] += 1 if swing > 0 else -1
        if any(pairs.values()) or any(
            recorded[r['player_id']] != r['values'].get('hurt_events', 0)
            or damage[r['player_id']] != r['values'].get('raw_damage', 0) for r in rows
        ):
            return {}
        expected = Counter({r['player_id']: r['values'].get('swing_points') or 0 for r in rows})
        observed = Counter()
        for event in sample:
            if event['kind'] == 'round_swing':
                observed[event['player_id']] += event['values']['signed_percentage_points']
        if any(abs(expected[p]-observed[p]) > 1e-7 for p in roster):
            return {}
        gains, dealt = _share_swing(sample, roster)
        for r in rows:
            pid, v = r['player_id'], r['values']
            weight = weights[pid]
            for scope in ((pid, None), (pid, r['team'])):
                c = totals[scope]
                c['rounds'] += 1
                refs[scope].append(f'{rid}:{pid}')
                if v['kast'] is None or v['survived'] is None or (v.get('hurt_events') and v.get('raw_damage') is None):
                    c['missing'] += 1
                    continue
                kills = v.get('kills', 0)
                c['kills'] += kills * weight
                c['damage'] += dealt[pid] * weight
                c['survival'] += 1 - (1 - v['survived']) * (2-weight)
                c['kast'] += v['kast']
                c['multi'] += max(0, kills-1) * weight
                if v['swing_rounds']:
                    c['swing'] += gains[pid]
                    c['observed'] += 1
    result = {}
    for scope, c in totals.items():
        if c['rounds'] < 5 or c['missing'] or c['observed'] < .8*c['rounds']:
            continue
        result[scope] = {k: c[k]/(c['observed'] if k == 'swing' else c['rounds']) for k in FEATURES}
        result[scope].update(rounds=c['rounds'], observed=c['observed'], refs=refs[scope])
    return result


@lru_cache(maxsize=1)
def model_metadata():
    folder = Path(__file__).parent
    return read_json(folder/'module.yaml')['version'], read_json(folder/'metrics.json')[METRIC]


@lru_cache(maxsize=1)
def calibration():
    model = read_json(Path(__file__).with_name('rating_fit.json'))
    _, definition = model_metadata()
    # The definition is part of the module cache identity. Changing the weights
    # requires a matching digest in the manifest and a new module version.
    if (model['version'] != VERSION or tuple(model['features']) != FEATURES
            or fingerprint(model) != definition['parameters']['fit_digest']):
        raise ValueError('Incompatible rating coefficients')
    return model


def project(basic, rounds):
    """Also used to read old local exports when the full evidence is available."""
    existing = basic.get('metrics', [])
    if not existing or any(m.get('metric_id') == METRIC for m in existing):
        return basic
    players = {m['scope']['player_id']: m for m in existing if m.get('metric_id') == 'participated_rounds'
               and set(m.get('scope', {})) == {'player_id'}}
    if len(players) < 10:
        return basic
    features = rating_inputs(rounds, basic)
    if not features:
        return basic
    fit = calibration()
    module_version, definition = model_metadata()
    output = []
    for (pid, team), row in features.items():
        if pid not in players:
            continue
        scope = {'player_id':pid}
        if team is not None:
            scope['team'] = team
        terms = {key: w*(row[key]-mean)/scale for key, w, mean, scale in zip(
            fit['features'], fit['weights'], fit['means'], fit['scales'], strict=True)}
        value = max(0., fit['intercept'] + sum(terms.values()))
        item = metric('basic_stats', METRIC, value, scope, 'index', quality='estimated',
                      eligible=row['rounds'], evaluated_count=row['observed'], unknown=row['rounds']-row['observed'],
                      method='Standardized six-feature ridge with opening equipment and damage-shared Swing',
                      model_version=VERSION, inputs={k: row[k] for k in FEATURES}, contributions=terms,
                      intercept=fit['intercept'], evidence=row['refs'], sample_unit='round',
                      limitations=['本地近似值。经济采用开局装备，Swing 仅覆盖下包前。'])
        # Historical exports have already been through the pipeline's annotation pass.
        source = players[pid]
        identity = {**(source.get('identities') or {}),
                    'projection': {'model_version': VERSION, 'source_config_hash': source.get('config_hash'),
                                   'fit_digest': definition['parameters']['fit_digest']}}
        item.update(aggregation='weighted_mean', aggregation_weight=row['rounds'],
                    side_basis='both' if team is None else 'observed_round_roster',
                    parameter_snapshot=source.get('parameter_snapshot', {}), algorithm_version=module_version,
                    identities=identity, config_hash=fingerprint(identity), definition=definition)
        output.append(item)
    return {**basic, 'metrics': [*existing, *output]}

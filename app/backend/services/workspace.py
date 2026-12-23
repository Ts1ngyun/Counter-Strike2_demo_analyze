"""Small, version-aware projections for the personal match desk."""
import json

from ..core.common import fingerprint


def recorded_outcome(result, player_id):
    """Require a match-end signal, a stable clan for the player and matching terminal scores."""
    demo = result.get('demo', {})
    if 'cs_win_panel_match' not in (demo.get('event_inventory') or {}).get('available', []):
        return None
    rounds = [r for r in result.get('rounds', []) if r.get('complete') and r.get('phase') == 'official']
    if not rounds:
        return None
    final = rounds[-1].get('score_after_by_clan') or {}
    if len(final) != 2 or any(type(n) is not int or n < 0 for n in final.values()):
        return None
    observed = {name: set() for name in final}
    for row in demo.get('final_state') or []:
        if row.get('team_clan_name') in observed and row.get('team_rounds_total') is not None:
            observed[row['team_clan_name']].add(row['team_rounds_total'])
    if any(observed[name] != {score} for name, score in final.items()):
        return None
    clans = set()
    for r in rounds:
        try:
            players = json.loads(r.get('participants_json') or '[]')
        except (TypeError, ValueError):
            continue
        for person in players or []:
            if str(person.get('player_id')) == player_id and person.get('team_clan_name'):
                clans.add(person['team_clan_name'])
    if len(clans) != 1 or not clans.issubset(final):
        return None
    clan = clans.pop()
    other = next(score for name, score in final.items() if name != clan)
    return 'win' if final[clan] > other else 'loss' if final[clan] < other else 'draw'


def desk_metrics(summary, player_id):
    keys = {'rating3': ('basic_stats', 'rating_3_estimate'),
            'rating2': ('player_ability', 'rating_estimate'), 'lab_rating3': ('basic_stats', 'lab_rating_3_raw'),
            'swing': ('basic_stats', 'round_swing'), 'rounds': ('basic_stats', 'participated_rounds')}
    values, versions = {}, {}
    for field, (module, metric_id) in keys.items():
        metrics = summary.get('modules', {}).get(module, {}).get('metrics', [])
        metric = next((m for m in metrics if m.get('metric_id') == metric_id and m.get('scope') == {'player_id': player_id}), {})
        values[field] = metric.get('value')
        versions[field] = metric.get('comparison_key')
    return {**values, 'versions': versions}


def recent_patterns(matches, summaries):
    patterns = {}
    for match, summary in zip(matches, summaries):
        seen = set()
        for event in summary.get('modules', {}).get('combat_review', {}).get('evidence', []):
            eid = event.get('evidence_id')
            if not eid or eid in seen or type(event.get('tick')) is not int or not event.get('round_id'):
                continue
            seen.add(eid)
            for code in {tag.get('code') for tag in (event.get('tags') or []) if tag.get('code')}:
                key = fingerprint([code, event.get('algorithm_version'), event.get('parameter_snapshot')])
                pattern = patterns.setdefault(key, {'key': key, 'code': code, 'count': 0, 'demos': set(),
                    'algorithm_version': event.get('algorithm_version'), 'parameter_snapshot': event.get('parameter_snapshot'),
                    'example': None})
                pattern['count'] += 1
                pattern['demos'].add(match['demo_hash'])
                if pattern['example'] is None or not pattern['example']['job_id'] and match['job_id']:
                    pattern['example'] = {'job_id': match['job_id'], 'round_id': event['round_id'],
                                          'tick': event['tick'], 'evidence_id': eid}
    for pattern in patterns.values():
        pattern['match_count'] = len(pattern.pop('demos'))
    return sorted(patterns.values(), key=lambda row: (-row['match_count'], -row['count'], row['key']))

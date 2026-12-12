"""Read-only cached result access; consumers must not mutate returned objects."""
from functools import lru_cache, wraps
import json
from pathlib import Path
from threading import Lock
from weakref import WeakValueDictionary
from fastapi import HTTPException
from ..adapters.demo.parser import supplement_players
from ..core import jobs
from ..modules.basic_stats.kast import project_round_evidence
from ..modules.basic_stats.rating_projection import project as project_rating
from ..core.common import official_round_numbers, read_json


def preview_metrics(module_id, module):
    """Keep a bounded reference list and a real interval attaining each reported aim quantile."""
    geometry = {row['evidence_id']: row for row in module.get('evidence', [])
                if row.get('kind') == 'head_geometry' and isinstance(row.get('vertical_error'), (float, int))
                and row.get('round_id') and isinstance(row.get('tick'), int)} if module_id == 'head_line' else {}
    projected = []
    for metric in module.get('metrics', []):
        refs = metric.get('evidence_refs') or []
        item = {**metric, 'evidence_count': len(refs), 'evidence_refs': refs[:5]}
        if geometry and metric.get('metric_id') in ('head_abs_error_p50', 'head_abs_error_p90'):
            for ref in refs:
                row = geometry.get(ref)
                if row and abs(row['vertical_error']) == metric.get('value'):
                    item['quantile_sample'] = {key: row[key] for key in ('evidence_id', 'round_id', 'tick')}
                    break
        projected.append(item)
    return projected


def _round_identity(round_row):
    """Derive display-only winner identity for older reports.

    Historical result files are never rewritten. The roster is the only
    authority for which clan occupied T or CT in this particular round, so a
    missing/contradictory roster remains unknown instead of using final names.
    """
    if not isinstance(round_row, dict):
        return round_row
    winner = round_row.get('winner')
    winner_side = {2: 'T', 3: 'CT', 'T': 'T', 'CT': 'CT'}.get(winner)
    if 'winner_clan' in round_row:
        if not round_row.get('winner_side') and winner_side:
            return {**round_row, 'winner_side': winner_side}
        return round_row
    try:
        roster = json.loads(round_row.get('participants_json') or '[]')
    except (TypeError, ValueError):
        roster = []
    names = {}
    for team in (2, 3):
        values = {str(x.get('team_clan_name')).strip() for x in roster
                  if x.get('team_num') == team and str(x.get('team_clan_name') or '').strip()}
        names[team] = next(iter(values)) if len(values) == 1 else None
    winner_team = {'T': 2, 'CT': 3}.get(winner_side)
    winner_clan = names.get(winner_team) if winner_team in (2, 3) else None
    known = sum(bool(v) for v in names.values())
    return {**round_row,
            'team_names': {str(k): v for k, v in names.items()},
            'winner_side': winner_side,
            'winner_team_num': winner_team if winner_team in (2, 3) else None,
            'winner_clan': winner_clan,
            'team_identity_status': 'known' if winner_clan and known == 2 else 'partial' if winner_clan else 'unknown',
            'team_identity_basis': 'derived_from_participants_json_read_projection'}


def scored_round_coverage(rounds):
    """Describe gaps through the last observed score, without assuming how the recording ended."""
    counted = [r for r in rounds if r.get('complete')]
    if not counted:
        return {'status': 'unknown', 'recorded': 0}
    gaps = []
    first = previous = None
    for r in counted:
        number = r.get('score_after_total')
        if (type(number) not in (int, float) or (isinstance(number, float) and not number.is_integer()) or number < 1
                or r.get('score_delta') != 1 or r.get('score_before_total') != number - 1
                or (previous is not None and number <= previous)):
            return {'status': 'unknown', 'recorded': len(counted)}
        number = int(number)
        if first is None:
            first = number
        start = (previous or 0) + 1
        if number > start:
            gaps.append([start, number - 1])
        previous = number
    return {'status': 'partial' if gaps else 'continuous',
            'recorded': len(counted), 'first': first, 'last': previous, 'gaps': gaps}


def _result_projection(result):
    if not isinstance(result, dict) or not isinstance(result.get('rounds'), list):
        return without_retired_impact(result)
    numbers = official_round_numbers(result['rounds'])
    projected = []
    for row in result['rounds']:
        rid = row.get('round_id', '')
        recorded = row.get('recorded_round_number', row.get('round_number'))
        if recorded is None and isinstance(rid, str) and rid.startswith('r') and rid[1:].isdigit():
            recorded = int(rid[1:])
        number = numbers.get(rid)
        projected.append({**_round_identity(row), 'round_number': number,
                          'recorded_round_number': recorded,
                          'round_number_basis': 'scoreboard' if number is not None else 'recording_only'})
    identities = {'players': supplement_players(result['players'], projected)} if 'players' in result else {}
    basic = result.get('modules', {}).get('basic_stats')
    if basic:
        result = {**result, 'modules': {**result['modules'], 'basic_stats': project_rating(basic, projected)}}
    return without_retired_impact({**result, **identities, 'rounds': projected,
                                   'round_coverage': scored_round_coverage(result['rounds'])})


def cached_report(load):
    """Share even cold loads of a large report while letting other versions proceed."""
    cached = lru_cache(maxsize=2)(load)
    locks = WeakValueDictionary()
    guard = Lock()

    @wraps(load)
    def read(path, modified, size):
        key = path, modified, size
        # lru_cache alone lets concurrent misses compute the same value repeatedly.
        # Only active readers and waiters keep this version's lock alive.
        with guard:
            lock = locks.setdefault(key, Lock())
        with lock:
            return cached(*key)

    return read


@cached_report
def _read(path: str, modified: int, size: int):
    return _result_projection(read_json(path))


def _damage_samples(basic):
    """Index real hurt events by the exact player, side and round used in ADR."""
    rounds = basic.get('details', {}).get('round_stats', [])
    sides = {(r.get('round_id'), r.get('player_id')): r.get('team') for r in rounds}
    samples = {}
    for e in basic.get('evidence', []):
        rid, pid = e.get('round_id'), e.get('player_id')
        values = e.get('values') or {}
        if (e.get('kind') != 'damage' or not rid or not pid or not e.get('evidence_id')
                or type(e.get('tick')) is not int or 'effective_damage' not in values):
            continue
        unknown = values['effective_damage'] is None
        sample = {k: e[k] for k in ('evidence_id', 'round_id', 'tick')}
        samples.setdefault((pid, None, None, unknown), sample)
        side = sides.get((rid, pid))
        if side in (2, 3):
            samples.setdefault((pid, None, side, unknown), sample)
            samples.setdefault((pid, rid, side, unknown), sample)
    return samples


def without_retired_impact(result):
    """Hide retired metrics in historical reports without rewriting their files."""
    basic = result.get('modules', {}).get('basic_stats')
    if not basic:
        return result
    details = basic.get('details', {})
    parameters = ((result.get('config') or {}).get('parameters') or {}).get('basic_stats') or {}
    projected = project_round_evidence(basic, parameters, (result.get('demo') or {}).get('tick_seconds'))
    samples = _damage_samples(basic)
    if any(row.get('team') is None for row in projected.get('evidence', [])):
        sides = {}
        for row in details.get('round_stats', []):
            sides.setdefault((row.get('round_id'), row.get('player_id')), set()).add(row.get('team'))
        evidence = []
        for row in projected['evidence']:
            observed = sides.get((row.get('round_id'), row.get('player_id')))
            if row.get('team') is None and observed in ({2}, {3}):
                row = {**row, 'team': next(iter(observed))}
            evidence.append(row)
        projected = {**projected, 'evidence': evidence}

    def project_metrics(metrics):
        kept = []
        for item in metrics:
            mid = item.get('metric_id')
            if mid == 'impact':
                continue
            if mid == 'kast_local' and 'parameter_snapshot' not in item:
                item = {**item, 'parameter_snapshot': parameters}
            if mid == 'adr_effective':
                scope = item.get('scope') or {}
                key = (scope.get('player_id'), scope.get('round_id'), scope.get('team'), bool(item.get('unknown_count')))
                if key in samples:
                    item = {**item, 'damage_sample': samples[key]}
            kept.append(item)
        return kept

    projected = {**projected, 'metrics': project_metrics(basic.get('metrics', []))}
    if 'round_stats' in details:
        projected['details'] = {**details, 'round_stats': [
            {**row, 'metrics': project_metrics(row.get('metrics', []))} for row in details['round_stats']]}
    return {**result, 'modules': {**result['modules'], 'basic_stats': projected}}


def result_file_key(jid: str):
    job = jobs.get(jid)
    if not job:
        raise HTTPException(404, '任务不存在')
    if not job.get('result'):
        raise HTTPException(409, '结果尚未就绪')
    path = Path(job['result'])
    if not path.is_file():
        raise HTTPException(410, '任务结果文件已不存在')
    stat = path.stat()
    return str(path), stat.st_mtime_ns, stat.st_size


def load_result(jid: str):
    return _read(*result_file_key(jid))


def result_preview(r, compact):
    # Project without mutating the shared read-only result cache.
    modules={}
    for mid,m in r['modules'].items():
        modules[mid]={**{k:v for k,v in m.items() if k not in ('evidence','metrics')},'evidence_count':len(m.get('evidence',[])),
            'metrics':preview_metrics(mid, m)}
        if compact:
            for item in modules[mid]['metrics']:
                item.pop('identities', None)
            details = m.get('details', {})
            if mid == 'basic_stats' and 'round_stats' in details:
                modules[mid]['details'] = {**details, 'round_stats': [
                    {k: row.get(k) for k in ('round_id','player_id','team')}
                    for row in details['round_stats']]}
        review = m.get('details', {}).get('first_shot_review')
        if review:
            # Full episode rows stay in the export. The UI requests only its selected scope.
            modules[mid]['details'] = {**m['details'], 'first_shot_review': {'version': review['version']}}
    return {**r,'modules':modules}

"""Read-only cached result access; consumers must not mutate returned objects."""
from functools import lru_cache
import json
from pathlib import Path
from fastapi import HTTPException
from ..core import jobs
from ..core.common import read_json


def _round_identity(round_row):
    """Derive display-only winner identity for older reports.

    Historical result files are never rewritten. The roster is the only
    authority for which clan occupied T or CT in this particular round, so a
    missing/contradictory roster remains unknown instead of using final names.
    """
    if not isinstance(round_row, dict):
        return round_row
    if 'winner_clan' in round_row:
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
    winner_side = round_row.get('winner')
    winner_team = {'T': 2, 'CT': 3}.get(winner_side) if isinstance(winner_side, str) else winner_side
    winner_clan = names.get(winner_team) if winner_team in (2, 3) else None
    known = sum(bool(v) for v in names.values())
    return {**round_row, 'round_number': int(str(round_row.get('round_id', 'r0')).lstrip('r') or 0)
            if str(round_row.get('round_id', '')).startswith('r') else None,
            'team_names': {str(k): v for k, v in names.items()},
            'winner_side': winner_side if winner_side in ('T', 'CT') else None,
            'winner_team_num': winner_team if winner_team in (2, 3) else None,
            'winner_clan': winner_clan,
            'team_identity_status': 'known' if winner_clan and known == 2 else 'partial' if winner_clan else 'unknown',
            'team_identity_basis': 'derived_from_participants_json_read_projection'}


def _result_projection(result):
    if not isinstance(result, dict) or not isinstance(result.get('rounds'), list):
        return without_retired_impact(result)
    return without_retired_impact({**result, 'rounds': [_round_identity(r) for r in result['rounds']]})


@lru_cache(maxsize=2)
def _read(path: str, modified: int, size: int):
    return _result_projection(read_json(path))


def without_retired_impact(result):
    """Hide retired metrics in historical reports without rewriting their files."""
    basic = result.get('modules', {}).get('basic_stats')
    if not basic:
        return result
    keep = lambda metrics: [m for m in metrics if m.get('metric_id') != 'impact']
    details = basic.get('details', {})
    projected = {**basic, 'metrics': keep(basic.get('metrics', []))}
    if 'round_stats' in details:
        projected['details'] = {**details, 'round_stats': [
            {**row, 'metrics': keep(row.get('metrics', []))} for row in details['round_stats']]}
    return {**result, 'modules': {**result['modules'], 'basic_stats': projected}}


def load_result(jid: str):
    job = jobs.get(jid)
    if not job:
        raise HTTPException(404, '任务不存在')
    if not job.get('result'):
        raise HTTPException(409, '结果尚未就绪')
    path = Path(job['result'])
    if not path.is_file():
        raise HTTPException(410, '任务结果文件已不存在')
    stat = path.stat()
    return _read(str(path), stat.st_mtime_ns, stat.st_size)

"""Small read projections for the interactive match desk."""
from typing import Literal

from fastapi import APIRouter, HTTPException

from ..services.results import load_result

router = APIRouter(prefix='/api/jobs', tags=['review'])
COLUMNS = {'kills', 'deaths', 'kd', 'adr_raw', 'kast_local'}


def project(row, keys):
    return {key: row[key] for key in keys if key in row}


def whole_match(metric):
    scope = metric.get('scope') or {}
    return scope.get('player_id') and not any(scope.get(key) for key in
        ('round_id', 'weapon', 'self_pose', 'distance_bucket'))


@router.get('/{jid}/review')
def review(jid: str):
    result = load_result(jid)
    demo = result['demo']
    modules = {name: {'status': module.get('status'), 'evidence_count': len(module.get('evidence', []))}
               for name, module in result['modules'].items()}
    if 'basic_stats' in modules:
        modules['basic_stats']['metrics'] = [
            project(m, ('metric_id', 'value', 'unit', 'scope'))
            for m in result['modules']['basic_stats'].get('metrics', [])
            if m['metric_id'] in COLUMNS and whole_match(m)]
    return {
        'demo': {'demo_hash': demo.get('demo_hash'), 'header': project(demo.get('header') or {}, ('map_name',)),
                 'final_state': [project(s, ('team_num', 'team_rounds_total', 'team_clan_name'))
                                 for s in demo.get('final_state') or []]},
        'rounds': [project(r, ('round_id', 'round_number', 'complete', 'score_delta', 'score_after_total'))
                   for r in result['rounds']],
        'players': [project(p, ('player_id', 'name')) for p in result['players']],
        'modules': modules,
    }


@router.get('/{jid}/review/{module_id}/{player_id}')
def player_metrics(jid: str, module_id: str, player_id: str, side: Literal['T', 'CT', 'both'] = 'both'):
    module = load_result(jid)['modules'].get(module_id)
    if module is None:
        raise HTTPException(404, '无该模块结果')
    team = {'T': 2, 'CT': 3, 'both': None}[side]
    rows = []
    for metric in module.get('metrics', []):
        scope = metric.get('scope') or {}
        if not whole_match(metric) or str(scope['player_id']) != player_id or scope.get('team') != team:
            continue
        row = project(metric, ('metric_id', 'scope', 'value', 'unit', 'evaluated_count', 'eligible_count', 'unknown_count'))
        row['definition'] = project(metric.get('definition') or {}, ('title', 'title_en', 'definition', 'definition_en'))
        rows.append(row)
    return rows

"""Range summaries over the saved per-player, per-round sufficient statistics."""
from collections import defaultdict
from typing import Literal

from fastapi import APIRouter, HTTPException

from ..services.results import load_result

router = APIRouter(prefix='/api')
COUNTS = ('participated_rounds', 'kills', 'deaths', 'assists', 'hs_kills', 'opening_kills', 'opening_deaths')
RATIOS = ('adr_raw', 'adr_effective', 'kast_local', 'multi_kill_rate', 'survival_rate', 'round_swing', 'hs_kill_pct')


def summarize_player(player_id, rows):
    metrics, coverage = {}, {}
    for key in (*COUNTS, *RATIOS):
        eligible = evaluated = unknown = missing = numerator = denominator = 0
        sample_unit = None
        for values, metrics_by_id in rows:
            m = metrics_by_id.get(key)
            if not m:
                missing += 1
                continue
            sample_unit = m.get('sample_unit')
            eligible += m.get('eligible_count', 0)
            opening_unknown = key in ('opening_kills','opening_deaths') and (
                values.get(key + '_unknown', values.get('opening_unknown', 0)))
            if opening_unknown:
                unknown += 1
                continue
            evaluated += m.get('evaluated_count', 0)
            unknown += m.get('unknown_count', 0)
            if key in COUNTS:
                if m.get('value') is None:
                    missing += 1
                else:
                    numerator += m['value']
            elif m.get('numerator') is not None and m.get('denominator') is not None:
                numerator += m['numerator']
                denominator += m['denominator']
            elif not m.get('unknown_count'):
                missing += 1
        strict_unknown = unknown and key != 'round_swing'
        value = None if missing or strict_unknown else numerator if key in COUNTS else (
            numerator/denominator if denominator else None)
        metrics[key] = value
        coverage[key] = dict(eligible_count=eligible, evaluated_count=evaluated, unknown_count=unknown,
                             missing_metric_rounds=missing, sample_unit=sample_unit)
    return dict(player_id=player_id, metrics=metrics, metric_coverage=coverage)


def summarize(report, first, last, side):
    details = report.get('modules', {}).get('basic_stats', {}).get('details', {})
    if 'round_stats_schema_version' not in details:
        raise HTTPException(409, '该结果未保存单回合统计，请启用基础统计后重新分析')
    all_ids = [r['round_id'] for r in sorted((r for r in report.get('rounds', []) if r.get('complete')),
                                              key=lambda r: r['live_tick'])]
    if first not in all_ids or last not in all_ids or all_ids.index(first) > all_ids.index(last):
        raise HTTPException(422, '请选择按时间先后排列的完整计分回合')
    selected = all_ids[all_ids.index(first):all_ids.index(last)+1]
    selected_ids = set(selected)
    team = {'T': 2, 'CT': 3}.get(side)
    grouped, seen = defaultdict(list), set()
    for row in details.get('round_stats', []):
        if row['round_id'] not in selected_ids or (team and row.get('team') != team):
            continue
        identity = row['player_id'], row['round_id']
        if identity in seen:
            raise HTTPException(409, '重复的玩家回合记录，无法可靠聚合')
        seen.add(identity)
        grouped[row['player_id']].append((row.get('values', {}),
                                         {m['metric_id']: m for m in row.get('metrics', [])}))
    return dict(schema_version=1, round_ids=selected, side=side, side_basis='observed_round_roster',
                rows=[summarize_player(pid, rows) for pid, rows in sorted(grouped.items())])


@router.get('/jobs/{jid}/scoreboard-range')
def scoreboard_range(jid: str, first: str, last: str, side: Literal['both', 'T', 'CT']='both'):
    return summarize(load_result(jid), first, last, side)

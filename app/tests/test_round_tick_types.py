"""A round without freeze end makes the parquet live_tick column nullable, which reads back as float."""
import json

import pandas as pd

from backend.core.context import AnalysisContext
from backend.core.registry import discover
from backend.modules.stop_shooting.analyzer import analyze as stop_analyze
from backend.providers import WeaponProfiles


def write_facts(root, tables):
    for name, content in [('demos', {'tick_seconds': .01}),
                          ('capabilities', {'estimated_velocity': {'usable': True}}), ('fields', {})]:
        (root / (name + '.json')).write_text(json.dumps(content), encoding='utf-8')
    for name, rows in tables.items():
        (root / name).mkdir()
        pd.DataFrame(rows).to_parquet(root / name / 'part.parquet', index=False)
    return AnalysisContext(root)


def round_rows():
    return [
        dict(round_id='r001', complete=False, phase='incomplete', tick=1, start_tick=1, live_tick=None, end_tick=30, next_tick=31),
        dict(round_id='r002', complete=True, phase='official', tick=31, start_tick=31, live_tick=40, end_tick=200, next_tick=201),
    ]


def test_rounds_tick_fields_are_int_or_none(tmp_path):
    rounds = write_facts(tmp_path, {'rounds': round_rows()}).rounds()
    assert rounds[0]['live_tick'] is None
    assert rounds[1]['live_tick'] == 40 and type(rounds[1]['live_tick']) is int
    assert all(type(r[k]) is int for r in rounds for k in ('tick', 'start_tick', 'end_tick', 'next_tick'))


def test_stop_shooting_survives_round_without_live_tick(tmp_path):
    provider = WeaponProfiles()
    state = dict(is_airborne=False, is_alive=True, speed_xy=0, weapon_handle=10, duck_amount=0, team_num=2)
    movement = [dict(player_id='1', round_id='r002', tick=t, speed_xy=120 if t < 90 else 0, interval_start_tick=t - 1,
                     interval_seconds=.01, is_airborne=False, is_alive=True, weapon_handle=10) for t in range(41, 101)]
    shots = [dict(shot_id='s1', player_id='1', round_id='r002', tick=100, pre_json=json.dumps(state), end_json=json.dumps(state),
                  profile_json=json.dumps(provider.get('ak47')), unknown_reasons='[]', is_gun=True, weapon='ak47',
                  weapon_group=provider.get('ak47')['group'], weapon_handle='10', previous_fire_tick=None, event_index=0,
                  time_start=.99, time_end=1.0)]
    ctx = write_facts(tmp_path, {'rounds': round_rows(), 'shots': shots, 'movement': movement})
    assert ctx.query('rounds')['live_tick'].dtype == float
    result = stop_analyze(ctx, discover()['stop_shooting']['defaults'], None, lambda *a: None)
    assert [e['round_id'] for e in result['evidence']] == ['r002']

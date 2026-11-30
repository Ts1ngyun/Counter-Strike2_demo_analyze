"""An unpopulated spectator partition must not hide later observed weapon fields."""
import json

import pandas as pd

from backend.adapters.demo import parser
from backend.core.context import AnalysisContext


class SparseRecording:
    def parse_header(self):
        return {'map_name': 'de_ancient'}

    def list_updated_fields(self):
        return []

    def list_game_events(self):
        return ['round_start', 'round_freeze_end', 'round_end']

    def parse_events(self, *args, **kwargs):
        return [(event, pd.DataFrame([dict(tick=tick, is_warmup_period=False, **fields)]))
                for event, tick, fields in [('round_start', 8192, {}), ('round_freeze_end', 8193, {}),
                                            ('round_end', 8194, {'winner': 'CT'})]]

    def parse_player_info(self):
        return pd.DataFrame([dict(steamid=1, name='Viewer')])

    def parse_ticks(self, props, ticks):
        rows = []
        for tick in (1, 8193, 8194, 8195):
            if tick not in ticks:
                continue
            if tick == 1:
                rows.append(dict(tick=tick, steamid=1, name='Viewer', game_time=tick/64))
            else:
                for team, pid in ((2, 2), (3, 3)):
                    row = dict(tick=tick, steamid=pid, name=str(pid), team_num=team,
                               team_rounds_total=int(tick>=8194 and team==3), is_alive=True,
                               game_time=tick/64)
                    if 'active_weapon_name' in props:
                        row['active_weapon_name'] = 'glock'
                    rows.append(row)
        return pd.DataFrame(rows)


def test_sparse_probe_and_absent_clan_remain_nullable(tmp_path, monkeypatch):
    demo = tmp_path/'match.dem'
    demo.touch()
    root = tmp_path/'facts'
    monkeypatch.setattr(parser, 'scan', lambda *args: dict(last_command_tick=8195,
                        playback_seconds=8195/64, playback_ticks=8195, command_count=2))
    monkeypatch.setattr(parser, 'DemoParser', lambda path: SparseRecording())
    parser.extract(demo, root, 'a'*64, ['active_weapon_name'], lambda *args: None, None)
    ctx = AnalysisContext(root)
    assert ctx.capabilities['active_weapon_name']['coverage'] == 6/7
    assert ctx.capabilities['active_weapon_name']['column_present']
    assert 'team_clan_name' not in ctx.meta['extracted_fields']
    assert ctx.rounds()[0]['complete']
    assert ctx.rounds()[0]['winner_clan'] is None
    assert all(row['team_clan_name'] is None for row in json.loads(ctx.rounds()[0]['participants_json']))
    states = ctx.query('player_states').sort_values('tick')
    assert pd.isna(states.iloc[0]['active_weapon_name'])
    assert states.iloc[-1]['active_weapon_name'] == 'glock'

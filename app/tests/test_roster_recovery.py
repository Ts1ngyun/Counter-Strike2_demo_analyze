import json
from backend.adapters.demo.parser import supplement_players
from backend.services.results import _result_projection


def test_empty_native_scoreboard_and_disconnected_roster():
    def rnd(rid, entries):
        return dict(round_id=rid, complete=True, participants_json=json.dumps([
            dict(player_id=pid, team_num=side, name=pid) for pid,side in entries]))
    rounds = [rnd('r1', [('1',2),('2',3),('0',3)]), rnd('r2', [('1',3),('3',2),('3',3)])]
    result = _result_projection(dict(players=[], rounds=rounds, modules={}))
    assert [(p['player_id'],p['team_number']) for p in result['players']] == [('1',3),('2',None)]
    existing = dict(player_id='1',name='original')
    assert supplement_players([existing], rounds)[0] == existing

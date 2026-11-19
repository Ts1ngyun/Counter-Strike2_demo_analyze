import numpy as np
import pandas as pd
import pytest
from backend.adapters.demo.parser import make_rounds, finalize_round_scores, score_total
from backend.modules.head_line.analyzer import window_measure
from backend.modules.basic_stats.analyzer import analyze
from backend.providers import WeaponProfiles
from test_algorithms import event
from test_revision_v2 import aim_states
from test_module_scenarios import Context

def round_events():
    return [event('round_start',1),event('round_freeze_end',10),event('round_end',80,winner=3)]

@pytest.mark.parametrize('weapon',['knife','weapon_knife_karambit','bayonet','ak47',None])
@pytest.mark.parametrize('delta',[0,1])
def test_score_not_weapon_decides(weapon,delta):
    rounds=make_rounds(round_events()+[event('player_death',30,weapon=weapon)],100)
    r=finalize_round_scores(rounds,{'r001':{'before':0,'after':delta,'after_tick':99}})[0]
    assert r['complete']==(delta==1)
    assert r['phase']==('official' if delta==1 else 'unscored')

@pytest.mark.parametrize('before,after,phase',[(None,1,'score_unknown'),(5,0,'score_reset'),(5,7,'score_ambiguous')])
def test_score_missing_reset_jump(before,after,phase):
    r=finalize_round_scores(make_rounds(round_events(),100),{'r001':{'before':before,'after':after,'after_tick':99}})[0]
    assert not r['complete'] and r['phase']==phase

def test_score_snapshots_sides_and_inconsistency():
    assert score_total([{'team_num':2,'team_rounds_total':6},{'team_num':3,'team_rounds_total':7}])==13
    assert score_total([{'team_num':2,'team_rounds_total':7},{'team_num':3,'team_rounds_total':6}])==13
    assert score_total([{'team_num':2,'team_rounds_total':6}]) is None
    assert score_total([{'team_num':2,'team_rounds_total':6},{'team_num':2,'team_rounds_total':7},{'team_num':3,'team_rounds_total':7}]) is None

def test_three_unscored_faceit_rounds_not_counted():
    events=[];snapshots={}
    for i in range(4):
        events.extend([event('round_start',i*100+1),event('round_freeze_end',i*100+10),event('round_end',i*100+80,winner=3)])
        snapshots[f'r{i+1:03d}']={'before':0,'after':int(i==3),'after_tick':i*100+99}
    rounds=finalize_round_scores(make_rounds(events,400),snapshots)
    assert [r['round_id'] for r in rounds if r['complete']]==['r004']

def test_unknown_warmup_and_numpy_flag():
    ev=round_events();ev[0]['is_warmup_period']=None
    assert make_rounds(ev,100)[0]['phase']=='unknown'
    ev[0]['is_warmup_period']=np.bool_(False)
    assert make_rounds(ev,100)[0]['complete']
    ev[1]['is_warmup_period']=True
    assert make_rounds(ev,100)[0]['phase']=='warmup'

def test_float_ticks_endpoint_and_threshold():
    rows=aim_states(1,51);rows[-1]['pitch']=25.25
    m=window_measure(rows,1.0,51.0,.01,WeaponProfiles())
    assert m['valid_seconds']==.5
    assert m['curve'][-1]['tick']==51 and m['pitch_range']==20.25
    assert m['sample_count']==51
    with pytest.raises(ValueError):window_measure(rows,1.5,51,.01,WeaponProfiles())

def test_nonfinite_pitch_never_filled():
    rows=aim_states(1,4);rows[1]['pitch']=float('nan')
    m=window_measure(rows,1.,4.,.01,WeaponProfiles())
    assert m['curve'][0]['view_pitch'] is None
    assert m['valid_seconds']==.01

def test_round_metrics_separate_and_sum():
    class Rounds(Context):
        def rounds(self):return [dict(round_id=f'r00{i}',complete=True,live_tick=i*100,end_tick=i*100+50) for i in [1,2]]
    states=[dict(player_id=pid,round_id=f'r00{i}',tick=t,team_num=team,is_alive=True) for i in [1,2] for t in [i*100,i*100+50] for pid,team in [('1',2),('2',3)]]
    events=[dict(event_name='player_death',event_id=f'd:{i}',round_id=f'r00{i}',tick=i*100+20,in_live_round=True,attacker_steamid='1',user_steamid='2',attacker_team_num=2,user_team_num=3,weapon='ak47') for i in [1,2]]
    r=analyze(Rounds({'events':pd.DataFrame(events),'player_states':pd.DataFrame(states)}),{'trade_seconds':5},None,lambda *a:None)
    rows=r['details']['round_stats']
    assert len(rows)==4
    assert sum(x['values'].get('kills',0) for x in rows if x['player_id']=='1')==2
    assert all('round_id' not in m['scope'] for m in r['metrics'])
    assert all(m['evidence_refs']==[f"{row['round_id']}:{row['player_id']}"] for row in rows for m in row['metrics'])

def test_post_round_kill_counts_but_not_as_opening():
    class Rounds(Context):
        def rounds(self):return [dict(round_id='r001',complete=True,live_tick=100,end_tick=150,next_tick=200)]
    states=[dict(player_id=pid,round_id='r001',tick=t,team_num=team,is_alive=True) for t in [100,150] for pid,team in [('1',2),('2',3),('3',3)]]
    death=lambda i,tick,live,att,vic:dict(event_name='player_death',event_id=f'd:{i}',round_id='r001',tick=tick,in_live_round=live,attacker_steamid=att,user_steamid=vic,
        attacker_team_num=2 if att=='1' else 3,user_team_num=2 if vic=='1' else 3,weapon='ak47',headshot=True)
    events=[death(1,120,True,'1','2'),death(2,170,False,'1','3')]
    r=analyze(Rounds({'events':pd.DataFrame(events),'player_states':pd.DataFrame(states)}),{'trade_seconds':5},None,lambda *a:None)
    rows={x['player_id']:x['values'] for x in r['details']['round_stats']}
    assert rows['1']['kills']==2 and rows['1']['hs_kills']==2 and rows['1']['opening_kills']==1
    assert rows['3']['deaths']==1 and rows['3']['survived']==0 and rows['3'].get('opening_deaths',0)==0
    assert [(m['player_id'],m['kills']) for m in r['details']['highlights']['multi_kills']]==[('1',2)]


def test_round_stats_api_filters_and_old_result(monkeypatch):
    from fastapi.testclient import TestClient
    from backend import main
    result={'modules':{'basic_stats':{'details':{'round_stats_schema_version':1,'round_stats':[{'round_id':'r001','player_id':'1'},{'round_id':'r002','player_id':'1'}]}}}}
    monkeypatch.setattr(main,'result_of',lambda jid:result)
    client=TestClient(main.app)
    response=client.get('/api/jobs/synthetic/round-stats?round_id=r002&player=1')
    assert response.status_code==200 and response.json()['rows']==[{'round_id':'r002','player_id':'1'}]
    assert len(result['modules']['basic_stats']['details']['round_stats'])==2
    result['modules']['basic_stats']['details']={}
    assert client.get('/api/jobs/synthetic/round-stats').status_code==409


def test_overtime_uses_only_consistent_observed_game_rules():
    from backend.adapters.demo.parser import OVERTIME_FIELD, annotate_overtime

    class Parser:
        def parse_ticks(self, fields, ticks):
            assert fields == [OVERTIME_FIELD] and ticks == [100, 200, 300, 400]
            return pd.DataFrame({'tick':[100,200,200,300,300,400], OVERTIME_FIELD:[0,1,1,1,2,np.nan]})

    rounds = [{'complete':True,'live_tick':t} for t in [100,200,300,400]] + [{'complete':False,'live_tick':200}]
    annotate_overtime(rounds,Parser(),[OVERTIME_FIELD])
    assert [r['overtime_period'] for r in rounds] == [0,1,None,None,None]
    annotate_overtime(rounds,Parser(),[])
    assert all(r['overtime_period'] is None for r in rounds)

def test_geometry_percentile_preview_resolves_only_a_matching_interval_in_its_scope():
    from backend.services.results import preview_metrics

    evidence = [dict(evidence_id=str(i), kind='head_geometry', vertical_error=value,
                     round_id='r001', tick=100+i) for i, value in enumerate([4, 3, 2, 3, 4, -1, 1])]
    metric = dict(metric_id='head_abs_error_p50', value=1, evidence_refs=[str(i) for i in range(6)])
    missing = {**metric, 'evidence_refs': ['0', 'missing']}
    projected, unknown = preview_metrics('head_line', {'evidence': evidence, 'metrics': [metric, missing]})
    assert projected['quantile_sample'] == dict(evidence_id='5', round_id='r001', tick=105)
    assert projected['evidence_count'] == 6 and projected['evidence_refs'] == ['0','1','2','3','4']
    assert 'quantile_sample' not in unknown and len(metric['evidence_refs']) == 6

def test_team_score_follows_clan_across_halftime_and_preserves_unknown_identities():
    from backend.adapters.demo.parser import score_snapshot

    rows = [dict(team_num=2, team_rounds_total=11, team_clan_name='A'),
            dict(team_num=3, team_rounds_total=13, team_clan_name='B')]
    assert score_snapshot(rows) == (24, {'A': 11, 'B': 13})
    assert score_snapshot([{**row, 'team_num': 5-row['team_num']} for row in rows]) == (24, {'A': 11, 'B': 13})
    assert score_snapshot([rows[0], {**rows[1], 'team_clan_name': ''}]) == (24, None)
    assert score_snapshot([rows[0], {**rows[1], 'team_clan_name': 'A'}]) == (24, None)
    assert score_snapshot(rows + [{**rows[0], 'team_rounds_total': 12}]) == (None, None)


def test_scored_round_coverage_only_claims_observed_round_numbers():
    from backend.services.results import scored_round_coverage
    def scored(n):
        return {'complete': True, 'score_before_total': n - 1, 'score_after_total': n, 'score_delta': 1}
    rounds = [{'complete': False}, scored(4), scored(5), scored(7)]
    assert scored_round_coverage(rounds) == {'status': 'partial', 'recorded': 3, 'first': 4, 'last': 7,
                                             'gaps': [[1, 3], [6, 6]]}
    assert scored_round_coverage([scored(1)])['status'] == 'continuous'
    for uncertain in ([], [{'complete': True}], [scored(3), scored(2)], [scored(2), scored(2)]):
        assert scored_round_coverage(uncertain)['status'] == 'unknown'


def test_official_round_projection_keeps_recording_index_and_historical_input():
    from copy import deepcopy
    from backend.services.results import _result_projection
    def row(rid, recorded, score):
        return {'round_id':rid, 'round_number':recorded, 'complete':True, 'score_delta':1,
                'score_before_total':score-1, 'score_after_total':score}
    rounds = [row('r001', 1, 4), row('r002', 2, 5), row('r003', 3, 5),
              {'round_id':'r004', 'complete':False}, {'round_id':'r005', 'complete':True},
              {**row('r006', 6, 7), 'score_before_total':11}]
    source={'rounds':rounds}
    saved=deepcopy(source)
    result=_result_projection(source)['rounds']
    assert [(x['round_number'],x['recorded_round_number']) for x in result]==[(4,1),(None,2),(None,3),(None,4),(None,5),(None,6)]
    assert result[0]['round_number_basis']=='scoreboard' and all(x['round_number_basis']=='recording_only' for x in result[1:])
    assert source==saved

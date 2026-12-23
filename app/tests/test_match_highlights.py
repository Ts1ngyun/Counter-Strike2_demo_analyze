from copy import deepcopy
import pytest
from backend.modules.basic_stats.highlights import round_highlights
from backend.services.results import without_retired_impact


def roster():
    return {str(i): {'player_id':str(i), 'team_num':2 if i<=5 else 3, 'is_alive':True} for i in range(1,11)}


def death(tick, attacker, victim):
    return dict(event_name='player_death',event_id=f'd:{tick}:{victim}',tick=tick,
                attacker_steamid=attacker,user_steamid=victim,
                attacker_team_num=roster().get(attacker,{}).get('team_num'),
                user_team_num=roster()[victim]['team_num'],weapon='ak47',headshot=True)


def run(events, winner='T', members=None, final=None):
    dead={e['user_steamid'] for e in events}
    final=final if final is not None else [dict(s,is_alive=pid not in dead) for pid,s in roster().items()]
    return round_highlights({'round_id':'r001','end_tick':100,'winner':winner},members or roster(),events,final)


def one_v_three():
    # First two CTs die, then four Ts: player 1 now faces 8, 9, 10.
    return [death(1,'1','6'),death(2,'2','7')]+[death(i,'8',str(i-1)) for i in range(3,7)]


def test_exact_multi_kills_and_opponent_counts():
    rows=run([death(1,'1','6'),death(2,'1','7'),death(3,'1','8'),death(4,'2','3'),death(5,'0','9')])
    assert len(rows['duels'])==3
    assert [(r['player_id'],r['kills']) for r in rows['multi_kills']]==[('1',3)]
    assert all(d['headshot'] for d in rows['duels'])


def test_one_v_three_counted_once_even_after_reaching_one_v_one():
    rows=run(one_v_three()+[death(7,'1','8'),death(8,'1','9'),death(9,'1','10')])
    assert rows['clutch_unknown_reason'] is None
    own=[r for r in rows['clutches'] if r['player_id']=='1']
    assert len(own)==1 and own[0]['opponents']==3 and own[0]['outcome']=='won'
    assert own[0]['tick']==6 and own[0]['survived']
    assert rows['multi_kills'][0]['kills']==4
    assert next(r for r in rows['clutches'] if r['player_id']=='10')['outcome']=='lost'


def test_same_tick_deaths_are_atomic_no_false_one_v_two():
    events=[death(i,'1',str(i+5)) for i in range(1,4)]
    events += [death(i+3,'9',str(i+1)) for i in range(1,4)]
    events += [death(7,'1','9'),death(7,'9','5')]
    rows=run(events)
    assert sorted((r['player_id'],r['opponents']) for r in rows['clutches'])==[('1',1),('10',1)]


def test_enemy_eliminated_on_same_tick_no_new_clutch():
    events=[death(i,'1',str(i+5)) for i in range(1,5)]
    events += [death(i+4,'10',str(i+1)) for i in range(1,4)]
    events += [death(8,'1','10'),death(8,'10','5')]
    rows=run(events)
    assert not any(r['player_id']=='1' for r in rows['clutches'])


@pytest.mark.parametrize('winner,outcome',[('T','won'),('CT','lost'),(None,'unknown'),(2,'won')])
def test_round_winner_controls_outcome_including_posthumous_bomb_win(winner,outcome):
    rows=run(one_v_three()+[death(7,'8','1')],winner)
    row=next(r for r in rows['clutches'] if r['player_id']=='1')
    assert row['outcome']==outcome and not row['survived']


def test_dead_thrower_can_kill_without_invalidating_state():
    rows=run([death(1,'6','1'),dict(death(2,'1','6'),weapon='hegrenade')])
    assert rows['clutch_unknown_reason'] is None and len(rows['duels'])==2


@pytest.mark.parametrize('fault',['roster','end_missing','end_mismatch','duplicate','team'])
def test_incomplete_data_is_unknown_not_zero(fault):
    events=one_v_three();members=roster();final=None
    if fault=='roster': members.pop('10')
    if fault=='end_missing':final=[]
    if fault=='end_mismatch':final=list(roster().values())
    if fault=='duplicate':events.append(events[0])
    if fault=='team':events[0]['user_team_num']=2
    rows=run(events,members=members,final=final)
    assert rows['clutch_unknown_reason'] and rows['clutches']==[]


def test_retired_impact_projection_leaves_original_and_other_modules_intact():
    metrics=[{'metric_id':'impact','value':1.3},{'metric_id':'kast_local','value':.8}]
    original={'modules':{'basic_stats':{'metrics':metrics,'details':{'round_stats':[{'metrics':metrics}]}},'other':{'metrics':metrics}}}
    snapshot=deepcopy(original)
    projected=without_retired_impact(original)
    assert original==snapshot
    assert [m['metric_id'] for m in projected['modules']['basic_stats']['metrics']]==['kast_local']
    assert len(projected['modules']['basic_stats']['details']['round_stats'][0]['metrics'])==1
    assert projected['modules']['other'] is original['modules']['other']
    assert without_retired_impact({})=={}


@pytest.mark.parametrize('window,clip', [(10, True), (1.5, False), (0, False), (None, False)])
def test_saved_kast_window_and_trade_ticks(window, clip):
    from backend.modules.basic_stats.kast import project_round_evidence
    raw = {'kind':'round_stats', 'round_id':'r2', 'player_id':'p', 'values':{'traded':1}}
    if window is not None:
        raw['parameter_snapshot'] = {'trade_seconds': window}
    pairs = [{'round_id':'r2','attacker_id':'e','victim_id':'p','tick':100},
             {'round_id':'r2','attacker_id':'t','victim_id':'e','tick':200}]
    details = {'round_stats':[{'round_id':'r2','player_id':pid,'team':side} for pid,side in [('p',2),('e',3),('t',2)]],
               'highlights':{'duels':pairs}}
    basic = {'evidence':[raw],'details':details}
    snapshot = deepcopy(basic)
    item = project_round_evidence(basic, {'trade_seconds':5} if window is not None else {}, 1/64)['evidence'][0]
    assert basic == snapshot
    assert ('trade_clip' in item) == clip
    if clip:
        assert item['trade_clip'] == {'death_tick':100,'trade_tick':200,'seconds':100/64}
    assert ('未记录' in item['reason']) if window is None else (f'{window:g} 秒内' in item['reason'])
    details['round_stats'][2]['team'] = 3
    assert 'trade_clip' not in project_round_evidence(basic, {}, 1/64)['evidence'][0]


def test_adr_sample_uses_same_player_round_and_side_and_keeps_unknown():
    def metric(rid=None, team=None, unknown=0):
        scope={'player_id':'a'}
        if rid: scope['round_id']=rid
        if team: scope['team']=team
        return {'metric_id':'adr_effective','scope':scope,'unknown_count':unknown}
    def hurt(rid, tick, hp):
        return {'kind':'damage','evidence_id':str(tick),'round_id':rid,'tick':tick,'player_id':'a','values':{'effective_damage':hp}}
    basic={'metrics':[metric(unknown=1),metric(team=3),metric(team=2,unknown=1)],
           'evidence':[hurt('first',15,10),hurt('second',35,None)],
           'details':{'round_stats':[{'round_id':'first','player_id':'a','team':3,'metrics':[metric('first',3)]},
                                     {'round_id':'second','player_id':'a','team':2,'metrics':[metric('second',2,1)]}]}}
    source={'modules':{'basic_stats':basic}}
    old=deepcopy(source)
    read=without_retired_impact(source)['modules']['basic_stats']
    assert [m['damage_sample']['tick'] for m in read['metrics']]==[35,15,35]
    assert [row['metrics'][0]['damage_sample']['tick'] for row in read['details']['round_stats']]==[15,35]
    assert source==old
    basic['evidence']=[hurt('first',15,10)]
    assert 'damage_sample' not in without_retired_impact(source)['modules']['basic_stats']['metrics'][0]

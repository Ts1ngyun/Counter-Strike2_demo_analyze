import pandas as pd
from backend.modules.basic_stats.analyzer import analyze, prior_health
from test_module_scenarios import Context
from test_experimental_scores import roster, kill


def test_unknown_survival_and_damage_propagate_to_round_side_and_match():
    states = [dict(row, tick=1) for row in roster().values()]
    hurt = dict(kill(20, victim='7'), event_name='player_hurt', event_index=0,
                weapon='hegrenade', health=40, dmg_health=None)
    events = pd.DataFrame([kill(), hurt])
    result = analyze(Context({'events': events, 'player_states': pd.DataFrame(states)}),
                     {'trade_seconds': 5}, None, lambda *args: None)
    assert result['status'] == 'partial'
    rounds = result['details']['round_stats']
    player = next(row for row in rounds if row['player_id'] == '1')
    assert player['values']['kast'] == 1
    assert player['values']['survived'] is None
    assert player['values']['effective_damage'] is None
    for m in player['metrics'] + result['metrics']:
        if 'weapon' in m['scope'] and m['scope']['weapon'] != 'hegrenade':
            continue
        if m['scope']['player_id'] == '1' and m['metric_id'] in {
                'survival_rate', 'adr_raw', 'adr_effective', 'grenade_damage_raw', 'raw_damage'}:
            assert m['value'] is None and m['unknown_count'] == 1 and m['coverage'] == 0
    idle = next(row for row in rounds if row['player_id'] == '2')
    assert idle['values']['kast'] is None
    victim = next(row for row in rounds if row['player_id'] == '6')
    assert victim['values']['survived'] == 0


def test_prior_tick_lookup_ignores_duplicates_dead_and_missing_health():
    events = [kill(tick) for tick in range(10, 15)]
    states = [(9, True, 50), (10, True, 49), (10, True, 49),
              (11, False, 0), (12, True, None), (13, True, 101)]
    frame = pd.DataFrame(states, columns=['tick','is_alive','health']).assign(player_id='6')
    assert prior_health(Context({'player_states': frame}), events) == {(9,'6'): 50}


def test_old_swing_evidence_has_side_and_kind_before_pagination(monkeypatch):
    from fastapi.testclient import TestClient
    from backend import main
    from backend.services.results import without_retired_impact
    basic = {'details': {'round_stats': [{'round_id':'r1','player_id':'9','team':3}]},
             'metrics': [], 'evidence': [
                 {'evidence_id': str(n), 'player_id':'9', 'round_id':'r1','kind':kind}
                 for n,kind in enumerate(['damage','round_swing','round_swing'])]}
    projected = without_retired_impact({'modules': {'basic_stats':basic}})
    monkeypatch.setattr(main, 'result_of', lambda jid: projected)
    client = TestClient(main.app)
    result = client.get('/api/jobs/x/evidence/basic_stats?side=CT&kind=round_swing&offset=1&limit=1').json()
    assert result['total'] == 2 and result['rows'][0]['evidence_id'] == '2'
    assert 'team' not in basic['evidence'][0]


def test_ability_rating_zero_opportunities_and_unobserved_state():
    from test_player_ability import fixture, pick
    from backend.modules.player_ability.analyzer import analyze as ability
    ctx = fixture()
    ctx.meta['event_inventory'] = {'extraction_complete':True,'returned':['player_death','player_hurt']}
    # Player 2 records neither an enemy kill nor damage; both event streams exist.
    recorded = ability(ctx,{},None,lambda *args:None)
    assert pick(recorded,'rating_estimate','2')['value'] is not None
    states = ctx.tables['player_states']
    ctx.tables['player_states'] = states[~((states.player_id=='2') & (states.tick==500))]
    missing = ability(ctx,{},None,lambda *args:None)
    rating = pick(missing,'rating_estimate','2')
    assert rating['value'] is None and rating['coverage'] == .5


def test_compact_result_retains_round_lookup_and_full_export(monkeypatch):
    from backend import main
    metric = {'metric_id':'kpr', 'identities':{'facts':{'parser':'version'}},'value':1}
    row = {'round_id':'r1','player_id':'1','team':2,'metrics':[metric]}
    report = {'modules':{'basic_stats':{'metrics':[metric],'details':{'round_stats':[row]}}}}
    monkeypatch.setattr(main, 'result_of', lambda jid:report)
    compact = main.result('job',compact=True)['modules']['basic_stats']
    assert compact['details']['round_stats'] == [{'round_id':'r1','player_id':'1','team':2}]
    assert 'identities' not in compact['metrics'][0]
    assert main.result('job')['modules']['basic_stats']['metrics'][0]['identities']
    assert main.result('job')['modules']['basic_stats']['details']['round_stats'][0]['metrics'] == [metric]


def test_missing_scoring_tables_invalidate_cache_without_blocking_existing_replay(tmp_path):
    from backend.core.fact_cache import replay_gaps, fact_gaps
    demo = {'state_rows':0, 'event_inventory':{'counts':{}},'fact_table_counts':{'rounds':2,'players':2}}
    for name in ('players','rounds'):
        (tmp_path/name).mkdir()
        pd.DataFrame({'n':[1,2]}).to_parquet(tmp_path/name/'part.parquet')
    assert fact_gaps(tmp_path,demo) == []
    (tmp_path/'players'/'part.parquet').unlink()
    assert fact_gaps(tmp_path,demo) == ['players']
    assert replay_gaps(tmp_path,demo) == []


def test_unavailable_weapon_column_preserves_independent_ability_metrics():
    from test_player_ability import fixture, pick
    from backend.modules.player_ability.analyzer import analyze as ability
    ctx = fixture()
    ctx.tables['player_states'] = ctx.tables['player_states'].drop(columns='active_weapon_name')
    result = ability(ctx,{},None,lambda *args:None)
    assert pick(result,'kills_per_round')['value'] == .5
    for mid in ('sniper_round_share','awp_round_share'):
        row = pick(result,mid)
        assert row['value'] is None and row['coverage']==0

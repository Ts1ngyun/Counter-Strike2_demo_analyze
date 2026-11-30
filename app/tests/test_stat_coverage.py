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

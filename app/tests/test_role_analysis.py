import pandas as pd
from test_module_scenarios import Context
from backend.modules.role_analysis.analyzer import analyze


def test_roles_preserve_sides_unknown_and_duplicate_events():
    events = [dict(event_id=str(i), event_name='weapon_fire', player_id='1',
                   user_team_num=2, weapon='awp', tick=i, in_live_round=True) for i in range(30)]
    ctx = Context({'events': pd.DataFrame(events + events[:1])})
    p = dict(min_rounds=1, min_shots=30, dominant_share=.6)
    result = analyze(ctx, p, None, lambda *args: None)
    assert all(r['role'] == 'sniper' and r['shots'] == 30 for r in result['details']['roles'])
    assert all(r['weapon_shots']=={'sniper':30} and r['examples']['sniper']['tick']==0 for r in result['details']['roles'])
    assert {m['scope'].get('team') for m in result['metrics']} == {None, 2}
    p['min_rounds'] = 5
    result = analyze(ctx, p, None, lambda *args: None)
    assert all(m['value'] is None for m in result['metrics'])
    assert all(r['role'] == 'unknown' for r in result['details']['roles'])

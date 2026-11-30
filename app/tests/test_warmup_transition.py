import pytest
from backend.adapters.demo.parser import make_rounds, finalize_round_scores
from test_algorithms import event


@pytest.mark.parametrize('delta,settled,live_flag,restart,expected', [
    (1, True, False, False, True),
    (0, True, False, False, False),
    (1, False, False, False, False),
    (1, True, True, False, False),
    (1, True, None, False, False),
    (1, True, False, True, False),
])
def test_score_confirmed_warmup_transition(delta, settled, live_flag, restart, expected):
    events = [dict(event('round_start', 65), is_warmup_period=True),
              dict(event('round_freeze_end', 1761), is_warmup_period=live_flag),
              dict(event('round_end', 8971, winner=2), is_warmup_period=False)]
    if restart:
        events.append(event('cs_pre_restart', 2000))
    rounds = make_rounds(events, 9000)
    finalize_round_scores(rounds, {'r001': {'before':0, 'after':delta, 'after_tick':8999 if settled else 8900}})
    assert rounds[0]['complete'] == expected


def test_leading_freeze_keeps_bookmark_ids_and_requires_settled_score():
    events = [event('round_freeze_end',1240), event('round_end',5478,winner=2),
              event('round_start',5798),event('round_freeze_end',6000),event('round_end',7000,winner=3)]
    rounds = make_rounds(events,7200)
    assert [r['round_id'] for r in rounds] == ['r000','r001']
    assert rounds[0]['source_start'] is None and rounds[0]['start_basis']=='round_freeze_end'
    assert rounds[0]['start_tick']==rounds[0]['live_tick']==1240
    assert rounds[1]['recorded_round_number']==2
    assert not finalize_round_scores(rounds,{})[0]['complete']
    assert finalize_round_scores(make_rounds(events,7200),{'r000':{'before':0,'after':1,'after_tick':5700}})[0]['complete']
    ambiguous = [event('round_freeze_end',100), *events]
    assert [r['round_id'] for r in make_rounds(ambiguous,7200)] == ['r001']

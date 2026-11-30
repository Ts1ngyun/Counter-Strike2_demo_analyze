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

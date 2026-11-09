import pytest
from backend.adapters.demo.parser import make_rounds, finalize_round_scores, mark_knife_rounds, weapon_kind
from test_algorithms import event


def match_events():
    """r001 = pre-match knife round, r002 = normal round; both raise the score by one."""
    ev = []
    for i in range(2):
        base = i * 100
        ev += [event('round_start', base + 1), event('round_freeze_end', base + 10), event('round_end', base + 80, winner=3)]
    return ev


def classify(extra):
    events = match_events() + extra
    rounds = make_rounds(events, 200)
    snaps = {'r001': {'before': 0, 'after': 1, 'after_tick': 99}, 'r002': {'before': 1, 'after': 2, 'after_tick': 199}}
    return mark_knife_rounds(finalize_round_scores(rounds, snaps), events)


@pytest.mark.parametrize('name', ['knife', 'knife_t', 'weapon_knife', 'bayonet', 'weapon_bayonet', 'knife_karambit',
                                  'weapon_knife_butterfly', 'm9_bayonet', 'fists', 'axe'])
def test_melee_names(name):
    assert weapon_kind(name) == 'melee'


@pytest.mark.parametrize('name', ['hegrenade', 'weapon_flashbang', 'inferno', 'world', None, '', float('nan')])
def test_neutral_names(name):
    assert weapon_kind(name) == 'neutral'


@pytest.mark.parametrize('name', ['ak47', 'weapon_awp', 'taser', 'deagle', 'some_future_gun'])
def test_firearm_names(name):
    assert weapon_kind(name) == 'firearm'


def test_scored_knife_round_before_match_is_excluded():
    rounds = classify([event('weapon_fire', 20, weapon='weapon_knife'), event('player_hurt', 21, weapon='knife'),
                       event('player_death', 30, weapon='knife_t'), event('weapon_fire', 40, weapon='weapon_hegrenade'),
                       event('weapon_fire', 120, weapon='weapon_glock'), event('player_death', 130, weapon='glock')])
    knife, normal = rounds
    assert knife['phase'] == 'knife' and not knife['complete'] and knife['exclusion_reason'] == 'knife'
    assert knife['melee_attack_events'] == 3 and knife['firearm_attack_events'] == 0
    assert normal['phase'] == 'official' and normal['complete']


def test_knife_kill_in_gun_round_stays_official():
    rounds = classify([event('player_death', 30, weapon='knife'), event('weapon_fire', 25, weapon='weapon_usp_silencer')])
    assert rounds[0]['phase'] == 'official'


def test_round_without_attacks_stays_official():
    assert classify([])[0]['phase'] == 'official'


def test_guns_outside_live_window_do_not_rescue_knife_round():
    # Shots during freeze time or after round_end belong to no live window.
    rounds = classify([event('weapon_fire', 5, weapon='weapon_ak47'), event('weapon_fire', 90, weapon='weapon_ak47'),
                       event('player_death', 30, weapon='knife')])
    assert rounds[0]['phase'] == 'knife'


def test_warmup_keeps_warmup_phase():
    events = [{**event('round_start', 1), 'is_warmup_period': True}, event('round_freeze_end', 10),
              event('round_end', 80, winner=3), event('player_death', 30, weapon='knife')]
    rounds = mark_knife_rounds(make_rounds(events, 100), events)
    assert rounds[0]['phase'] == 'warmup'


def test_duplicate_start_and_out_of_order_round_events():
    events = [event('round_start', 1), event('round_start', 1),
              event('round_freeze_end', 90), event('round_end', 80, winner=3)]
    rounds = make_rounds(events, 100)
    assert len(rounds) == 1
    assert not rounds[0]['complete']
    assert rounds[0]['live_tick'] is None


def test_invalid_winner_does_not_complete_round():
    rounds = make_rounds([event('round_start', 1), event('round_freeze_end', 10),
                          event('round_end', 80, winner=0)], 100)
    assert not rounds[0]['complete']

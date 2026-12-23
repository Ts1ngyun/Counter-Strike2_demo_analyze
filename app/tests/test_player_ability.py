"""Synthetic side-scope and ability contract tests; no recorded player performance."""
import json
import pandas as pd
import pytest
from backend.core.context import AnalysisContext
from backend.modules.player_ability.analyzer import analyze
from backend.adapters.demo.parser import round_team_identity
from backend.services.results import _round_identity
from backend.providers import Providers


class SideContext:
    def __init__(self, rounds, states, events, dt=.01):
        self._rounds = rounds
        self.tables = {'player_states': pd.DataFrame(states), 'events': pd.DataFrame(events)}
        self.meta = {'tick_seconds': dt, 'header': {'map_name': 'synthetic'}}
        self.providers = Providers(self.meta)
        self.capabilities = {}
    def rounds(self): return self._rounds
    def query(self, table, **filters):
        d = self.tables.get(table, pd.DataFrame()).copy()
        if filters.get('round_id') is not None and 'round_id' in d:
            d = d[d.round_id == filters['round_id']]
        if 'tick' in d:
            if filters.get('start') is not None: d = d[d.tick >= filters['start']]
            if filters.get('end') is not None: d = d[d.tick <= filters['end']]
        return d


def fixture():
    rounds = [
        {'round_id': 'r001', 'complete': True, 'live_tick': 100, 'end_tick': 500, 'winner': 'T', 'winner_side': 'T',
         'winner_team_num': 2, 'winner_clan': 'Alpha', 'team_names': {'2': 'Alpha', '3': 'Bravo'}, 'team_identity_status': 'known'},
        {'round_id': 'r002', 'complete': True, 'live_tick': 600, 'end_tick': 1000, 'winner': 'CT', 'winner_side': 'CT',
         'winner_team_num': 3, 'winner_clan': 'Alpha', 'team_names': {'2': 'Bravo', '3': 'Alpha'}, 'team_identity_status': 'known'},
    ]
    states = []
    # Half-time swap: players 1-5 are Alpha (T in r001, CT in r002).
    for rid, start, end, alpha_side in [('r001', 100, 500, 2), ('r002', 600, 1000, 3)]:
        for tick in [start, start + 50, end]:
            for n in range(1, 11):
                team = alpha_side if n <= 5 else (5 - alpha_side)
                states.append({'player_id': str(n), 'tick': tick, 'round_id': rid, 'X': 0, 'Y': 0, 'Z': 0,
                               'team_num': team, 'team_clan_name': 'Alpha' if team == alpha_side else 'Bravo',
                               'is_alive': True, 'health': 100, 'active_weapon_name': 'ak47', 'name': 'P' + str(n)})
    def ev(name, tick, rid, **kw):
        base = {'event_name': name, 'event_id': f'{rid}:{tick}:{name}:{kw.get("user_steamid", kw.get("player_id",""))}',
                'round_id': rid, 'tick': tick, 'in_live_round': True, 'event_index': 0, 'weapon': kw.get('weapon', 'ak47')}
        base.update(kw)
        return base
    events = [
        ev('player_hurt', 150, 'r001', attacker_steamid='1', user_steamid='6', attacker_team_num=2, user_team_num=3, dmg_health=60),
        ev('player_death', 200, 'r001', attacker_steamid='1', user_steamid='6', attacker_team_num=2, user_team_num=3, headshot=True),
        ev('bomb_planted', 300, 'r001', user_steamid='1', user_team_num=2),
        ev('player_hurt', 650, 'r002', attacker_steamid='1', user_steamid='6', attacker_team_num=3, user_team_num=2, dmg_health=40),
        ev('player_death', 700, 'r002', attacker_steamid='6', user_steamid='7', attacker_team_num=2, user_team_num=2, headshot=False),
        ev('grenade_thrown', 720, 'r002', user_steamid='1', user_team_num=3, weapon='smokegrenade'),
    ]
    return SideContext(rounds, states, events)


def pick(result, metric_id, player_id='1', team='both'):
    wanted = None if team == 'both' else (2 if team == 'T' else 3)
    return next(m for m in result['metrics'] if m['metric_id'] == metric_id and m['scope']['player_id'] == player_id
                and m['scope'].get('team') == wanted)


def test_side_counts_recompose_without_averaging():
    result = analyze(fixture(), {}, None, lambda *a: None)
    both = pick(result, 'kills_per_round')
    t = pick(result, 'kills_per_round', team='T')
    ct = pick(result, 'kills_per_round', team='CT')
    assert (both['numerator'], both['denominator']) == (1, 2)
    assert (t['numerator'], t['denominator']) == (1, 1)
    assert (ct['numerator'], ct['denominator']) == (0, 1)
    assert both['numerator'] == t['numerator'] + ct['numerator']
    assert both['denominator'] == t['denominator'] + ct['denominator']
    assert ct['value'] == 0 and ct['quality'] == 'derived'
    kill_diff = pick(result, 'kill_diff_per_round')
    assert kill_diff['metric_id'] == 'kill_diff_per_round' and kill_diff['numerator'] == both['numerator'] - 0


def test_first_contact_medians_follow_side_and_round():
    ctx = fixture()
    events = ctx.tables['events']
    events.loc[(events.round_id == 'r002') & (events.event_name == 'player_hurt'), 'tick'] = 800
    # A teammate fights first in r002, so player 1 is second there but first in r001.
    extra = events[(events.round_id == 'r002') & (events.event_name == 'player_hurt')].copy()
    extra[['tick', 'attacker_steamid', 'event_id']] = [750, '2', 'r002:750:player_hurt:2']
    ctx.tables['events'] = pd.concat([events, extra], ignore_index=True)
    result = analyze(ctx, {}, None, lambda *a: None)
    value = lambda mid, team=None: next(m['value'] for m in result['metrics'] if m['metric_id'] == mid
                                        and m['scope'].get('player_id') == '1' and m['scope'].get('team') == team)
    assert value('first_contact_time_median', 2) == pytest.approx(0.5)
    assert value('first_contact_time_median', 3) == pytest.approx(2.0)
    assert value('first_contact_time_median') == pytest.approx(1.25)
    rows = {e['round_id']: e['values'] for e in result['evidence'] if e.get('kind') == 'ability_round' and e['player_id'] == '1'}
    assert rows['r001']['first_contact_order'] == value('first_contact_order_p50', 2)
    assert rows['r002']['first_contact_order'] == value('first_contact_order_p50', 3)
    assert rows['r001']['first_contact_order'] != rows['r002']['first_contact_order']


def test_zero_denominator_is_unknown_not_zero():
    result = analyze(fixture(), {}, None, lambda *a: None)
    traded = pick(result, 'deaths_traded_share')
    assert traded['value'] is None
    assert traded['quality'] == 'unknown'
    assert traded['denominator'] == 0


def test_unknown_side_is_not_assigned():
    ctx = fixture()
    # Remove P1 from the live roster of r002: side becomes unavailable for that round.
    ctx.tables['player_states'] = ctx.tables['player_states'][~((ctx.tables['player_states'].round_id == 'r002') & (ctx.tables['player_states'].player_id == '1'))]
    result = analyze(ctx, {}, None, lambda *a: None)
    both = pick(result, 'kills_per_round')
    assert both['denominator'] == 1
    assert not any(m['metric_id'] == 'kills_per_round' and m['scope']['player_id'] == '1' and m['scope'].get('team') == 3 for m in result['metrics'])


def test_rating_swing_and_awards_are_transparent():
    result = analyze(fixture(), {}, None, lambda *a: None)
    rating = pick(result, 'rating_estimate')
    swing = pick(result, 'round_swing')
    assert rating['quality'] == 'estimated' and result['details']['formulas']['rating']['official'] is False
    assert rating['aggregation'] == 'weighted_mean' and rating['numerator'] is None and rating['eligible_count'] > 0
    assert swing['quality'] == 'estimated' and swing['unit'] == 'pp/round'
    awards = result['details']['awards']
    assert awards['weights'] == {'rating': .65, 'swing': .35}
    assert awards['rule_id'] == 'app-rating-swing-mvp-v1'
    assert awards['mvp'] and awards['liability']
    assert awards['excluded'] and all(x['reason'] for x in awards['excluded'])


def test_round_team_identity_swaps_and_unknowns():
    roster = [{'player_id': '1', 'team_num': 2, 'team_clan_name': 'Alpha'}, {'player_id': '6', 'team_num': 3, 'team_clan_name': 'Bravo'}]
    r = round_team_identity({'round_id': 'r001', 'winner': 'T'}, roster)
    assert r['winner_clan'] == 'Alpha' and r['winner_side'] == 'T' and r['team_names'] == {'2': 'Alpha', '3': 'Bravo'}
    r = round_team_identity({'round_id': 'r002', 'winner': 'CT'}, [{**roster[0], 'team_num': 3}, {**roster[1], 'team_num': 2}])
    assert r['winner_clan'] == 'Alpha' and r['winner_team_num'] == 3
    assert round_team_identity({'round_id': 'r003', 'winner': 'T'}, [])['winner_clan'] is None


def test_round_team_identity_after_halftime_and_overtime():
    roster = [{'player_id': '1', 'team_num': 2, 'team_clan_name': 'Alpha'}, {'player_id': '6', 'team_num': 3, 'team_clan_name': 'Bravo'}]
    # Round 13 and 25 use the observed roster, not a fixed historical team_num.
    for rid, number, winner, roster_now, expected in [
        ('r013', 13, 'CT', [{**roster[0], 'team_num': 3}, {**roster[1], 'team_num': 2}], 'Alpha'),
        ('r025', 25, 'T', roster, 'Alpha'),
        ('r026', 26, 'CT', [{**roster[0], 'team_num': 3}, {**roster[1], 'team_num': 2}], 'Alpha'),
    ]:
        r = round_team_identity({'round_id': rid, 'round_number': number, 'winner': winner}, roster_now)
        assert r['winner_clan'] == expected
        assert r['winner_side'] == winner
        assert r['team_identity_status'] == 'known'
    # Missing roster is explicit, never a side-derived team guess.
    assert round_team_identity({'round_id': 'r027', 'round_number': 27, 'winner': 'T'}, [])['winner_clan'] is None


def test_old_result_round_identity_is_read_only_projection():
    old = {'round_id': 'r001', 'winner': 'T', 'participants_json': json.dumps([{'player_id': '1', 'team_num': 2, 'team_clan_name': 'Alpha'}])}
    projected = _round_identity(old)
    assert projected['winner_clan'] == 'Alpha'
    assert projected['team_identity_status'] == 'partial'
    assert old.get('winner_clan') is None


def test_awards_recompute_side_and_preserve_ties_and_missing():
    from backend.modules.player_ability.analyzer import rank_awards
    metrics = [dict(metric_id=mid, scope=dict(player_id=pid, **({'team': side} if side else {})), value=value)
               for pid, side, value in [('1', None, 2), ('2', None, 1), ('1', 2, 1), ('2', 2, 2)]
               for mid in ['rating_estimate', 'round_swing']]
    assert rank_awards(metrics)['mvp'][0]['player_id'] == '1'
    assert rank_awards(metrics, 2)['mvp'][0]['player_id'] == '2'
    assert not rank_awards(metrics, 3)['mvp']
    for m in metrics: m['value'] = 1
    assert len(rank_awards(metrics)['mvp']) == 2
    metrics[0]['value'] = float('nan')
    assert rank_awards(metrics)['excluded'][0]['player_id'] == '1'


def test_missing_throw_stream_is_unknown_not_zero():
    ctx = fixture()
    ctx.meta['event_inventory'] = {'extraction_complete': True, 'available': ['player_death']}
    result = analyze(ctx, {}, None, lambda *args: None)
    throws = [m for m in result['metrics'] if m['metric_id'] in ('smokes_per_round', 'flashbangs_per_round', 'molotovs_per_round', 'he_per_round')]
    assert throws and all(m['value'] is None and m['numerator'] is None and m['quality'] == 'unknown' for m in throws)


def test_numeric_round_winner_side_in_reports_with_and_without_identity_fields():
    for number, side in [(2, 'T'), (3, 'CT'), (0, None)]:
        for fields in [{}, {'winner_side': None, 'winner_clan': None}]:
            saved = {'round_id': 'r002', 'winner': number, **fields}
            displayed = _round_identity(saved)
            assert displayed['winner_side'] == side
            assert displayed['winner_clan'] is None and saved.get('winner_side') is None

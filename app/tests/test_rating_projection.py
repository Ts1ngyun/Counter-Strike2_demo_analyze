"""Regression checks for offline scoring, using only invented player IDs."""
from copy import deepcopy

import pytest

from backend.core.common import fingerprint
from backend.core.contracts import metric_validator
from backend.modules.basic_stats.rating_projection import (
    FEATURES, METRIC, VERSION, _share_swing, calibration, model_metadata, project,
    rating_inputs, scoring_rounds,
)
from scripts.calibrate_rating import calibrate
from scripts.rating_study import predict


def round_row(i):
    return dict(round_id=f'r{i}', raw_round=i, complete=True, score_before_total=i-1,
                score_after_total=i, score_delta=1, live_tick=i*100)


def test_rollback_requires_an_interruption_same_raw_round_and_confirmed_progress():
    first, annulled, final = map(round_row, (1, 2, 3))
    interruption = dict(round_id='void', complete=False, live_tick=None)
    replacement = dict(annulled, round_id='rerun')
    sequence = [first, annulled, interruption, replacement, final]
    assert scoring_rounds(sequence) == [first, replacement, final]
    assert not scoring_rounds(sequence[:-1])
    assert not scoring_rounds([first, annulled, replacement, final])
    assert not scoring_rounds([first, final])
    for index, changes in [(2, {'live_tick': 15}), (3, {'raw_round': 3}), (3, {'round_id': 'r2'}),
                           (4, {'complete': False}), (4, {'score_before_total': 3})]:
        invalid = deepcopy(sequence)
        invalid[index].update(changes)
        assert not scoring_rounds(invalid)


def hit(pid, victim, amount, tick, index=0):
    return dict(kind='damage', player_id=pid, target_id=victim, tick=tick, event_index=index,
                values={'raw_damage': amount})


def swing(pid, victim, gain, tick):
    return dict(kind='round_swing', player_id=pid, target_id=victim, tick=tick,
                values={'signed_percentage_points': gain})


def test_damage_credit_is_capped_in_event_order_and_swing_conserves_points():
    events = [swing('1', '6', 10, 7), swing('6', '1', -10, 7),
              hit('1', '6', 90, 7, 5), hit('2', '6', 70, 7, 1), hit('2', '7', 25, 4)]
    points, dealt = _share_swing(events, {'1': 2, '2': 2, '6': 3, '7': 3})
    assert dealt == {'1': 30, '2': 95}
    assert points == pytest.approx({'1': 7.2, '2': 2.8, '6': -10})
    assert sum(points.values()) == pytest.approx(0)
    points, _ = _share_swing(events[:2], {'1': 2, '6': 3})
    assert points == {'1': 10, '6': -10}


def match(count=10):
    players = [str(i+1) for i in range(10)]
    rounds, stats, evidence = [], [], []
    for n in range(1, count+1):
        rd = round_row(n)
        groups = {'2': dict(observed=5, players=[]), '3': dict(observed=5, players=[])}
        rd['opening_equipment'] = {'teams': groups}
        rounds.append(rd)
        for i, pid in enumerate(players):
            team = 2 if (i < 5) == (n <= 5) else 3
            groups[str(team)]['players'].append(dict(player_id=pid, value=3000))
            values = dict(survived=1, kast=1, swing_rounds=1)
            if n <= 5 and pid == '1':
                values.update(kills=1, hurt_events=1, raw_damage=110, swing_points=10)
                evidence.extend(dict(e, round_id=rd['round_id']) for e in
                                (hit('1', '6', 110, 8), swing('1', '6', 10, 8), swing('6', '1', -10, 8)))
            if n <= 5 and pid == '6':
                values.update(survived=0, kast=0, swing_points=-10)
            stats.append(dict(round_id=rd['round_id'], player_id=pid, team=team, values=values))
    metrics = [dict(metric_id='participated_rounds', scope={'player_id': pid}, value=count,
                    parameter_snapshot={'trade_seconds': 5}, identities={'module_version': '1.6.0'},
                    config_hash='old') for pid in players]
    return rounds, dict(details={'round_stats': stats}, evidence=evidence, metrics=metrics)


def test_projection_is_read_only_idempotent_and_scopes_use_the_observed_side():
    rounds, basic = match()
    old = deepcopy(basic)
    updated = project(basic, rounds)
    assert basic == old
    assert project(updated, rounds) is updated
    scores = [m for m in updated['metrics'] if m['metric_id'] == METRIC]
    assert len(scores) == 30
    for row in scores:
        metric_validator.validate(row)
        assert row['algorithm_version'] == model_metadata()[0]
        assert row['config_hash'] == fingerprint(row['identities'])
        assert row['identities']['projection']['source_config_hash'] == 'old'
        assert row['parameter_snapshot'] == {'trade_seconds': 5}
        assert row['model_version'] == VERSION
        assert set(row['contributions']) == set(FEATURES)
        expected = max(0, row['intercept'] + sum(row['contributions'].values()))
        assert row['value'] == pytest.approx(expected)
        assert row['value'] == pytest.approx(max(0, predict(calibration(), row['inputs'])))
        assert row['aggregation_weight'] == len(row['evidence_refs']) == row['eligible_count']
    by_side = {m['scope'].get('team'): m['inputs'] for m in scores if m['scope']['player_id'] == '1'}
    assert by_side[None]['damage'] == 50
    assert by_side[2]['damage'] == 100
    assert by_side[3]['damage'] == by_side[3]['kills'] == 0
    assert by_side[None]['swing'] == 5


def test_short_side_and_coverage_threshold_do_not_substitute_zero_scores():
    rounds, basic = match(9)
    data = rating_inputs(rounds, basic)
    assert ('1', None) in data and ('1', 2) in data and ('1', 3) not in data
    for n in (6, 7):
        for row in basic['details']['round_stats']:
            if row['round_id'] == f'r{n}':
                row['values']['swing_rounds'] = 0
        assert (('1', None) in rating_inputs(rounds, basic)) == (n == 6)


@pytest.mark.parametrize('problem', ['equipment', 'roster', 'evidence', 'filtered', 'swing', 'damage', 'order'])
def test_incomplete_or_mismatched_archive_is_left_alone(problem):
    rounds, basic = match()
    if problem == 'equipment':
        del rounds[0]['opening_equipment']
    elif problem == 'roster':
        rounds[0]['opening_equipment']['teams']['2']['players'][1]['player_id'] = '1'
    elif problem == 'evidence':
        del basic['evidence']
    elif problem == 'filtered':
        basic['metrics'].pop()
    elif problem == 'swing':
        basic['evidence'].pop(1)
    elif problem == 'damage':
        basic['evidence'][0]['values']['raw_damage'] = 109
    else:
        rounds.pop(2)
    assert project(basic, rounds) is basic


def test_mixed_archive_and_current_aggregation_drops_single_game_explanation(monkeypatch):
    from backend import main
    rounds, basic = match()
    metric = next(m for m in project(basic, rounds)['metrics'] if m['metric_id'] == METRIC)
    newer = dict(metric, value=1.5, aggregation_weight=20, eligible_count=20, evaluated_count=20,
                 identities={'module_version': model_metadata()[0]})
    def result(job):
        return {'demo': {'demo_hash': job}, 'modules': {'basic_stats': {'metrics': [metric if job == 'a' else newer]}}}
    monkeypatch.setattr(main, 'result_of', result)
    response = main.aggregate({'job_ids': ['a', 'b', 'a']})
    assert response['distinct_demos'] == 2
    combined, = response['metrics']
    assert combined['value'] == pytest.approx((metric['value'] + 3)/3)
    assert combined['weight_total'] == combined['aggregation_weight'] == 30
    assert not {'inputs', 'contributions', 'intercept'}.intersection(combined)
    assert metric['inputs']


@pytest.mark.parametrize('collision', ['event', 'series', 'hash', 'mapid'])
def test_calibration_rejects_cross_partition_duplicates_before_loading_files(collision):
    game = dict(event='A', series='B', hash='C', mapid=1, split='train')
    duplicate = dict(event='D', series='E', hash='F', mapid=2, split='test')
    duplicate[collision] = game[collision]
    with pytest.raises(ValueError, match='distinct'):
        calibrate([game, duplicate])


def test_workspace_uses_whole_match_estimate_and_respects_missing_archives():
    from backend.services.workspace import desk_metrics
    match_score = dict(scope={'player_id': '1'}, metric_id=METRIC, value=1.3, comparison_key='stable')
    side_score = dict(match_score, scope={'player_id': '1', 'team': 2}, value=2.4)
    metrics = [side_score]
    report = {'modules': {'basic_stats': {'metrics': metrics}}}
    assert desk_metrics(report, '1')['rating3'] is None
    metrics.append(match_score)
    data = desk_metrics(report, '1')
    assert data['rating3'] == 1.3 and data['versions']['rating3'] == 'stable'
    assert data['lab_rating3'] is None

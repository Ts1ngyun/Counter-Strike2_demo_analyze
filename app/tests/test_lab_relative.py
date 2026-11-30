import pytest

from backend.modules.basic_stats.lab_relative import COMPONENTS, relative_ratings


def readings(pid, rounds, value, unknown=False, team=None):
    scope = {"player_id": pid}
    if team is not None:
        scope["team"] = team
    return [dict(metric_id=key, scope=scope, value=rounds if key=="participated_rounds" else value,
                 sample_unit="round", eligible_count=rounds, evaluated_count=rounds-int(unknown),
                 unknown_count=int(unknown and key=="round_swing"), evidence_refs=[pid])
            for key in [*COMPONENTS.values(), "participated_rounds"]]


def test_weighted_center_and_independent_sides():
    rows = relative_ratings(readings("1", 2, 2) + readings("2", 6, 0) +
                            readings("1", 1, 1, team=2) + readings("2", 1, 1, team=2))
    for key in [*COMPONENTS, "lab_rating_3_raw"]:
        a,b,c,d = [r for r in rows if r["metric_id"] == key]
        assert (2*a["value"] + 6*b["value"])/8 == pytest.approx(1)
        assert a["value"] == pytest.approx(1 + .2*3**.5)
        assert c["value"] == d["value"] == 1
        assert c["scope"]["team"] == 2


def test_partial_input_invalidates_six_dimensional_rating_and_is_not_in_reference():
    rows = relative_ratings(readings("1",3,1,True) + readings("2",4,2) + readings("3",2,3))
    partial = {r["metric_id"]:r for r in rows if r["scope"]["player_id"] == "1"}
    assert partial["lab_swing_rating"]["value"] is None
    assert partial["lab_swing_rating"]["reference_players"] == 2
    assert partial["lab_rating_3_raw"]["coverage"] == pytest.approx(5/6)
    assert partial["lab_rating_3_raw"]["value"] is None

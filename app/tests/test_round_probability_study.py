import pytest
from backend.research.round_probability import State, calibration, fit, kill_credit, probabilities


def test_smoothed_tables_equal_round_weights_and_complement():
    state = State(False,4,5)
    model = fit([(1,[state]*10),(0,[state])])
    assert probabilities(model,state)["CT"] == pytest.approx(.5)
    for phase in (True,False):
        for ct in range(6):
            p = probabilities(model,State(phase,ct,1))
            assert 0 <= p["CT"] <= 1 and sum(p.values()) == pytest.approx(1)


def test_calibration_and_empty_set():
    result = calibration([(.25,1,1),(.75,0,1)])
    assert result["brier"] == .75**2
    assert result["ece"] == .75
    assert len(result["reliability"]) == 2
    assert calibration([]) is None


@pytest.mark.parametrize("seconds,kit,defusing,expected",[(5,True,False,.2),(4.9,True,False,0),
    (9.9,False,False,0),(10,False,False,.2),(1,False,True,None),(9,None,False,None)])
def test_defuse_condition_retains_delta_in_residual(seconds,kit,defusing,expected):
    credit,residual,_ = kill_credit(.2,planted=True,seconds_left=seconds,kit=kit,defusing=defusing)
    assert credit == expected
    assert (credit or 0)+residual == pytest.approx(.2)
    assert kill_credit(-.1,planted=False)[:2] == (0,-.1)


def test_nonplaying_states_and_partition_rejection():
    from scripts.round_probability_study import study
    m = fit([(1,[State(False,5,5)])])
    assert probabilities(m,State(False,1,0))["CT"] == 1
    assert probabilities(m,State(True,1,0))["CT"] < 1
    assert probabilities(m,State(True,0,1))["CT"] == 0
    with pytest.raises(ValueError,match="Simultaneous"):
        probabilities(m,State(False,0,0))
    with pytest.raises(ValueError,match="group"):
        study([("shared","unused")],[("shared","unused")])

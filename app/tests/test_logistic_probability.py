import numpy as np
import pytest

from backend.research.round_probability import State
from backend.research.logistic_probability import features, fit_logistic, logistic_probability


def test_logistic_matches_optimality_condition_and_preserves_round_weights():
    state = State(False, 4, 2)
    model = fit_logistic([(1, [state]*9), (0,[state])])
    assert logistic_probability(model,state) == pytest.approx(.5)
    rows = [(1,[state]),(0,[State(False,2,4)]),(1,[State(True,3,2),state])]
    model = fit_logistic(rows)
    gradient = np.asarray(model["coefficients"]).copy()
    for outcome,states in rows:
        for s in states:
            gradient += (logistic_probability(model,s)-outcome)*np.asarray(features(s))/len(states)
    assert np.linalg.norm(gradient,ord=np.inf) < 1e-8


def test_one_class_is_finite_and_elimination_rules_match():
    m=fit_logistic([(0,[State(False,3,3)])])
    assert 0 < logistic_probability(m,State(True,2,3)) < 1
    assert logistic_probability(m,State(False,3,0)) == 1
    assert logistic_probability(m,State(True,0,1)) == 0
    assert logistic_probability(m,State(True,3,0)) < 1
    with pytest.raises(ValueError):
        logistic_probability(m,State(False,0,0))

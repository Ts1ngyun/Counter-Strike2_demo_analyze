import pandas as pd
import pytest

from scripts.economy_study import FIELD, bracket, fit, predict, snapshot, study


def test_known_and_unknown_equipment():
    assert [bracket(n) for n in (0,999,1000,2999,3000)] == ["0-999","0-999","1000-2999","1000-2999","3000+"]
    with pytest.raises(ValueError):
        bracket(-1)
    frame = pd.DataFrame([{FIELD:100, "steamid":i, "team_num":2,"is_alive":i!=5} for i in range(1,6)])
    players, totals = snapshot(frame)
    assert totals == {2:400}
    assert players["5",2] == (100,False)
    frame.loc[0,FIELD] = None
    players, totals = snapshot(frame)
    assert ("1",2) not in players and totals == {}
    frame.loc[0,FIELD] = 0
    frame.loc[1,"steamid"] = 1
    assert ("1",2) not in snapshot(frame)[0]


def test_smoothed_winrate_before_weighting_and_group_guard():
    rows=[dict(cell="low/high",ct_won=y) for y in [1,0,0]]
    m=fit(rows)
    assert m["prior"] == .4
    expected=(1+8*.4)/11
    assert predict(m,rows[0])["p_ct"] == expected
    assert predict(m,rows[1])["adjusted_kill_weight"] == pytest.approx(2*expected)
    r=predict(m,dict(cell="unseen",ct_won=1))
    assert r["p_ct"] == .4 and r["training_cell_duels"] == 0
    with pytest.raises(ValueError,match="groups"):
        study(("same","unused","unused"),("same","unused","unused"))

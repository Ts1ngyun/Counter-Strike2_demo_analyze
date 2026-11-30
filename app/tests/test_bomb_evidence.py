import pandas as pd
import pytest

from backend.research.bomb_window import DEFUSING, KIT, bomb_window, ct_flag, timer_at_plant
from backend.research.round_probability import kill_credit


def frame(time, defusing=False):
    return pd.DataFrame([{"steamid":s,"team_num":3,"is_alive":True,KIT:False,
                          DEFUSING:defusing and s==1,"game_time":time} for s in range(1,6)])


def test_only_observed_timer_and_tick_interval_can_prove_too_late():
    cvars = pd.DataFrame([dict(tick=-1,name="mp_c4timer",value="40"),
                          dict(tick=800,name="mp_c4timer",value="60")])
    frames = {1:frame(50),2:frame(50.02),699:frame(81),700:frame(81.02)}
    row = bomb_window(frames,cvars,2,700)
    assert row["seconds_bounds"] == pytest.approx([8.98,9.02])
    assert row["timer_seconds"] == 40
    assert kill_credit(.2,planted=True,seconds_bounds=row["seconds_bounds"],
                       kit=row["kit"],defusing=row["defusing"]) == (0,.2,"bomb_too_late")
    assert bomb_window(frames,cvars,700,700) == {}
    assert bomb_window(frames,cvars,None,700) == {}
    assert timer_at_plant(cvars,800) is None
    assert timer_at_plant(cvars.iloc[1:],2) is None
    assert timer_at_plant(pd.concat([cvars,cvars.iloc[:1].assign(value="35")]),2) is None


def test_ambiguous_threshold_missing_flags_and_ongoing_defuse():
    assert ct_flag(frame(5).iloc[:4],KIT) is None
    assert ct_flag(frame(5,True).iloc[:4],DEFUSING) is True
    for bounds, kit, defusing, expected in [
        ([9.99,10.01],False,False,None),([4.5,4.7],None,False,0),
        ([4.5,4.7],None,None,None),([10.1,10.2],None,None,.2),
        (None,True,False,None),(None,None,True,None),([12,13],False,True,.2)
    ]:
        credit,residual,_ = kill_credit(.2,planted=True,seconds_bounds=bounds,kit=kit,defusing=defusing)
        assert credit == expected
        assert (credit or 0)+residual == pytest.approx(.2)

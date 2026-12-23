from backend.modules.combat_review.death_context import nearby, team_roster, freeze_equipment, round_context
from backend.modules.combat_review.analyzer import trade_after


def lineup():
    return [dict(player_id=str(i),team_num=2 if i<=5 else 3,tick=1,is_alive=True,
                 X=i*10,Y=0,Z=0) for i in range(1,11)]


def test_nearest_team_distance_tie_unknown_and_no_other_living_player():
    rows=lineup()
    roster=team_roster(rows)
    assert nearby("3",2,rows,roster) == dict(status="observed",distance_units=10.0,
        player_ids=["2","4"],observed_alive_teammates=4)
    assert nearby("3",2,rows[1:],roster)["distance_units"] is None
    rows[1]["X"] = None
    assert nearby("3",2,rows,roster)["status"]=="missing_position"
    for i in (0,1,3,4):
        rows[i]["is_alive"]=False
    assert nearby("3",2,rows,roster)["status"]=="no_living_teammates"
    assert nearby("3",2,rows+rows[:1],roster)["status"]=="incomplete_roster"


def test_observed_zero_and_missing_opening_equipment():
    death = dict(user_steamid="2",user_team_num=2,attacker_steamid="9",attacker_team_num=3)
    econ = freeze_equipment(dict(opening_equipment=dict(tick=5,teams={
        "2":{"players":[{"player_id":"2","value":0}],"value":1000},
        "3":{"players":[],"value":None}})),death)
    assert econ == dict(tick=5,player_value=0,team_value=1000,attacker_value=None,opponent_team_value=None)


def test_simultaneous_openings_are_not_ordered_and_swing_not_imputed():
    def kill(a,v):
        return dict(event_id="d"+v,event_name="player_death",tick=50,user_steamid=v,attacker_steamid=a,
                    user_team_num=2,attacker_team_num=3)
    deaths=[kill("8","4"),kill("7","5")]
    _,_,credits,error,opening=round_context(dict(live_tick=1,round_id="r1"),lineup(),deaths,deaths)
    assert set(opening)=={"d4","d5"}
    assert not credits and error=="same_tick_death_order"


def test_victim_posthumous_kill_is_not_a_teammate_trade():
    death = dict(tick=2,attacker_steamid="1",user_steamid="6",user_team_num=3)
    revenge = dict(event_name="player_death",tick=3,attacker_steamid="6",user_steamid="1",
                  attacker_team_num=3,user_team_num=2,event_id="posthumous")
    assert trade_after(death,[revenge],1,5) is None

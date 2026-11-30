import json
import pandas as pd
import pytest
from backend.adapters.demo.parser import annotate_opening_equipment, EQUIPMENT_FIELD


@pytest.mark.parametrize('available',[False,True])
def test_freeze_value_requires_five_identified_players_and_complete_observations(available):
    class Parser:
        def parse_ticks(self, fields, ticks):
            assert fields==[EQUIPMENT_FIELD] and ticks==[20]
            return pd.DataFrame({'tick':[20]*10,'steamid':list(range(1,11)),
                                 EQUIPMENT_FIELD:[0,200,300,400,500,100,None,200,300,400]})
    rows=[{'round_id':'r1','live_tick':20,'complete':True},
          {'round_id':'r2','live_tick':50,'complete':False}]
    roster=[{'player_id':str(i),'is_alive':True,'team_num':2 if i<=5 else 3} for i in range(1,11)]
    annotate_opening_equipment(rows,{'r1':roster},Parser(),[EQUIPMENT_FIELD] if available else [])
    teams=json.loads(rows[0]['opening_equipment_json'])['teams']
    assert teams['2']['value']==(1400 if available else None)
    assert teams['2']['observed']==(5 if available else 0)
    assert teams['3']['value'] is None and teams['3']['observed']==(4 if available else 0)
    assert 'opening_equipment_json' not in rows[1]

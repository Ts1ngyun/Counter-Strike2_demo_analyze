from fastapi.testclient import TestClient
from backend.main import app
from backend.core.common import metric
from backend.routers import scoreboard


def fixture():
    def row(r, side, kills, head, points, damage_unknown=False):
        ms = [metric('basic_stats','kills',kills,eligible=1),
              metric('basic_stats','opening_kills',0,eligible=1),
              metric('basic_stats','participated_rounds',1,eligible=1),
              metric('basic_stats','hs_kill_pct',None if not kills else head/kills,n=head,d=kills),
              metric('basic_stats','round_swing',points,n=points or 0,d=int(points is not None),
                     eligible=1,unknown=int(points is None),evaluated_count=int(points is not None)),
              metric('basic_stats','adr_raw',None if damage_unknown else 20,n=None if damage_unknown else 20,
                     d=1,eligible=4,unknown=int(damage_unknown),evaluated_count=4-int(damage_unknown))]
        return dict(round_id=r,player_id='p',team=side,metrics=ms,values={'opening_unknown': int(r=='a')})
    return dict(rounds=[dict(round_id=r,live_tick=t,complete=r!='w') for t,r in enumerate(('w','a','b'))],
                modules={'basic_stats':{'details':{'round_stats_schema_version':1,
                    'round_stats':[row('a',2,0,0,None,True),row('b',3,4,2,1.)]}}})


def test_range_uses_sums_and_nullable_coverage(monkeypatch):
    monkeypatch.setattr(scoreboard,'load_result',lambda jid:fixture())
    url='/api/jobs/j/scoreboard-range?first=a&last=b'
    client=TestClient(app)
    report=client.get(url).json()
    assert report['round_ids']==['a','b']
    row=report['rows'][0]
    assert row['metrics']['kills']==4 and row['metrics']['hs_kill_pct']==.5
    assert row['metrics']['round_swing']==1 and row['metric_coverage']['round_swing']['unknown_count']==1
    assert row['metrics']['adr_raw'] is None and row['metrics']['opening_kills'] is None
    assert row['metrics']['deaths'] is None and row['metric_coverage']['deaths']['missing_metric_rounds']==2
    ct=client.get(url+'&side=CT').json()['rows'][0]['metrics']
    assert ct['participated_rounds']==1 and ct['opening_kills']==0 and ct['adr_raw']==20
    assert client.get(url.replace('first=a','first=w')).status_code==422
    assert client.get(url.replace('first=a&last=b','first=b&last=a')).status_code==422

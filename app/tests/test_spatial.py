import json
import pandas as pd
import pytest
from backend.services import spatial
from backend.routers.spatial import filters
from fastapi import HTTPException

@pytest.fixture
def snapshot(tmp_path,monkeypatch):
    monkeypatch.setattr(spatial,'DATA',tmp_path)
    root=tmp_path/'facts'/'demo'
    (root/'events').mkdir(parents=True);(root/'player_states').mkdir()
    rounds=[{'round_id':'r1','live_tick':100,'end_tick':200,'complete':True},
            {'round_id':'warmup','live_tick':0,'end_tick':99,'complete':False}]
    states=[{'tick':t,'player_id':pid,'X':float(t*2),'Y':float(t*3),'Z':z,'team_num':team,'is_alive':True}
            for pid,team,z in [('1',2,10.),('2',3,110.)] for t in (99,100,110,120,130)]
    events=[{'event_id':'fire:0','event_name':'weapon_fire','round_id':'r1','tick':110,'user_steamid':'1','weapon':'ak47','x':999.,'y':999.,'z':999.},
            {'event_id':'fire:1','event_name':'weapon_fire','round_id':'r1','tick':111,'user_steamid':'1','weapon':'ak47'},
            {'event_id':'death:0','event_name':'player_death','round_id':'r1','tick':120,'user_steamid':'2','attacker_steamid':'1','weapon':'ak47'},
            {'event_id':'throw:0','event_name':'grenade_thrown','round_id':'r1','tick':120,'user_steamid':'1','weapon':'flashbang'},
            {'event_id':'det:0','event_name':'flashbang_detonate','round_id':'r1','tick':130,'user_steamid':'1','x':800.,'y':900.,'z':100.},
            {'event_id':'warm:0','event_name':'weapon_fire','round_id':'warmup','tick':99,'user_steamid':'1','weapon':'ak47'}]
    pd.DataFrame(states).to_parquet(root/'player_states'/'p.parquet',index=False)
    pd.DataFrame(events).to_parquet(root/'events'/'p.parquet',index=False)
    (root/'demos.json').write_text(json.dumps({'normalization_version':'v1','parser':{'version':'1'}}))
    result={'facts_path':str(root),'rounds':rounds,'demo':{'demo_hash':'a'*64,'header':{'map_name':'de_test','patch_version':'1'}}}
    return result,spatial.build_snapshot(result,'1')

def test_snapshot_exact_observations_and_explicit_detonations(snapshot):
    result,snap=snapshot
    assert snap['status']=='ready'
    assert snap['rounds']==[{'round_id':'r1','team':2}]
    by_layer={p[0]:p for p in snap['points']}
    assert by_layer['fire'][3:6]==[220.,330.,10.]  # payload x/y is not shooter position
    assert by_layer['throw'][3:6]==[240.,360.,10.]
    assert by_layer['detonation'][3:6]==[800.,900.,100.]
    assert 'death' not in by_layer  # death layer belongs to victim, not attacker
    assert snap['missing_positions']=={'fire':1}  # no nearest-tick fallback for tick111
    victim=spatial.build_snapshot(result,'2')
    assert victim['points'][0][0]=='death' and victim['points'][0][3:6]==[240.,360.,110.]

def test_all_records_aggregate_pagination_normalization_and_elevation(snapshot):
    _,snap=snapshot
    sources=[{'snapshot':snap,'job_id':'j'}]
    bounds={'xMin':0.,'xMax':1000.,'yMin':0.,'yMax':1000.}
    view=spatial.aggregate(sources,layer='utility',bounds=bounds,normalize=True,limit=1)
    assert view['total']==2 and len(view['events'])==1 and view['has_more']
    assert sum(c['count'] for c in view['cells'])==2
    assert sum(c['value'] for c in view['cells'])==200
    assert view['round_count']==1
    upper=spatial.aggregate(sources,layer='utility',bounds=bounds,z_min=50,normalize=True)
    assert upper['total']==1 and upper['round_count']==1
    assert upper['events'][0]['layer']=='detonation'
    assert spatial.aggregate(sources,side='3')['round_count']==0
    outside=spatial.aggregate(sources,bounds={**bounds,'xMax':100.})
    assert outside['clipped']==1 and outside['total']==1 and not outside['cells']

def test_projection_orientation_and_version_safety(snapshot):
    _,snap=snapshot
    b={'xMin':-100,'xMax':300,'yMin':-500,'yMax':500}
    assert spatial.project(-100,500,b)==(0,0)
    assert spatial.project(300,-500,b)==(1,1)
    other={**snap,'group':'different-map-build'}
    with pytest.raises(ValueError):spatial.aggregate([{'snapshot':snap},{'snapshot':other}])

def test_requested_native_utility_endpoints_keep_original_coordinates(snapshot):
    from pathlib import Path
    from backend.adapters.demo.parser import EVENTS, SPATIAL_EVENTS
    result,_=snapshot
    rows=[{'event_id':name+':0','event_name':name,'round_id':'r1','tick':130,
           'user_steamid':'1','x':900.+i,'y':800.,'z':50.} for i,name in enumerate(SPATIAL_EVENTS)]
    pd.DataFrame(rows).to_parquet(Path(result['facts_path'])/'events'/'native-utility.parquet',index=False)
    assert set(SPATIAL_EVENTS)<=set(EVENTS)
    snap=spatial.build_snapshot(result,'1')
    native=[p for p in snap['points'] if p[8] in {r['event_id'] for r in rows}]
    assert len(native)==4
    assert sorted(p[3] for p in native)==[900.,901.,902.,903.]
    assert all(p[0]=='detonation' for p in native)

def test_missing_facts_legacy_and_nonfinite_filters(snapshot):
    result,_=snapshot
    result['facts_path']='Z:/missing-facts'
    assert spatial.build_snapshot(result,'1')['status']=='needs_refresh'
    assert spatial.aggregate([])['status']=='needs_refresh'
    with pytest.raises(HTTPException):
        filters('fire','','',float('nan'),None,40,False,0,100,None,None,None,None)

def test_unknown_live_participation_is_not_assumed(snapshot):
    from pathlib import Path
    result,_=snapshot
    states=Path(result['facts_path'])/'player_states'/'p.parquet'
    frame=pd.read_parquet(states).drop(columns=['is_alive'])
    frame.to_parquet(states,index=False)
    assert spatial.build_snapshot(result,'1')['status']=='needs_refresh'

def test_api_boundaries_and_archive_survives_fact_cleanup(snapshot,tmp_path,monkeypatch):
    import sqlite3
    import shutil
    from fastapi import FastAPI
    from fastapi.testclient import TestClient
    from backend.routers import spatial as routes
    result,snap=snapshot
    result['players']=[{'player_id':'1','name':'Player'}]
    monkeypatch.setattr(routes,'_result',lambda jid:(result,None))
    database=tmp_path/'archive.sqlite'
    def connect():
        con=sqlite3.connect(database);con.row_factory=sqlite3.Row;return con
    with connect() as con:
        con.executescript('CREATE TABLE profiles(id TEXT); CREATE TABLE entries(snapshot TEXT,job_id TEXT,player_id TEXT,profile_id TEXT,hidden INT,saved INT);')
        con.execute('INSERT INTO profiles VALUES (?)',('p',))
        con.execute('INSERT INTO profiles VALUES (?)',('empty',))
        for n in range(2):
            archive={'player':{'name':'Player'},'spatial':snap}
            con.execute('INSERT INTO entries VALUES (?,?,?,?,?,?)',(json.dumps(archive),'j'+str(n),'1','p',0,n))
    monkeypatch.setattr(routes,'connect',connect)
    app=FastAPI();app.include_router(routes.router);client=TestClient(app)
    assert client.get('/api/jobs/j/spatial?player_id=1').json()['total']==1
    assert client.get('/api/jobs/j/spatial?player_id=99').status_code==422
    assert client.get('/api/jobs/j/spatial?limit=301').status_code==422
    assert client.get('/api/jobs/j/spatial?layer=bad').status_code==422
    assert client.get('/api/jobs/j/spatial?x_min=0').status_code==422
    shutil.rmtree(result['facts_path'])
    saved=client.get('/api/profiles/p/spatial?player_id=1&layer=utility&normalize=true').json()
    assert saved['status']=='ready' and saved['source_count']==2 and saved['round_count']==2
    assert saved['total']==4 and sum(c['value'] for c in saved['cells'])==200
    assert client.get('/api/profiles/p/spatial?group=other').status_code==422
    assert client.get('/api/profiles/p/spatial?player_id=missing').status_code==422
    empty=client.get('/api/profiles/empty/spatial').json()
    assert empty['status']=='empty' and empty['players']==[] and empty['legacy_sources']==0


def test_archive_filters_align_scored_rounds_and_keep_uncertain_rounds_source_local(snapshot):
    _, snap = snapshot
    # The first scored round has a different internal id in each demo.
    def source(job, prefix):
        entries = [{'round_id': prefix + n, 'team': 2} for n in ('2','3','4','5')]
        points = [['fire', 100+i, r['round_id'], 0., 0., 0., 2, 'glock', 'f'+str(i)] for i,r in enumerate(entries)]
        saved = {**snap, 'rounds': entries, 'points': points, 'demo_hash': job}
        report = [dict(round_id=r['round_id'], complete=True, score_after_total=score, score_delta=1)
                  for r,score in zip(entries, [1,2,2,None])]
        return spatial.map_source(saved, job, report)
    sources = [source('one','a'), source('two','b')]
    view = spatial.aggregate(sources, official_round=1)
    assert view['numbered_rounds'] == [{'number': 1, 'sources': 2}]
    assert view['round_count'] == 2 and view['total'] == 2
    assert {(e['job_id'], e['round_id'], e['official_round']) for e in view['events']} == {('one','a2',1),('two','b2',1)}
    assert len(view['unnumbered_rounds']) == 6
    old = spatial.aggregate(sources, round_id='a3', source_job='one')
    assert old['round_count'] == old['total'] == 1
    assert old['events'][0]['official_round'] is None
    assert spatial.aggregate(sources, round_id='a3', source_job='two')['total'] == 0

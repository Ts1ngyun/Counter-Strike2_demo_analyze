import json
import pandas as pd
import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient
from backend.routers import replay

@pytest.fixture
def replay_client(tmp_path,monkeypatch):
    root=tmp_path/'facts'/'fixture';root.mkdir(parents=True)
    result={'facts_path':str(root),'demo':{'demo_hash':'a'*64,'tick_seconds':.015625,'header':{'map_name':'de_anubis'}},
        'rounds':[{'round_id':'r001','start_tick':100,'live_tick':110,'end_tick':200}],
        'players':[{'player_id':'1','name':'A'}]}
    result_path=tmp_path/'result.json';result_path.write_text(json.dumps(result))
    monkeypatch.setattr(replay,'DATA',tmp_path)
    monkeypatch.setattr(replay.jobs,'get',lambda jid:{'result':str(result_path)} if jid=='job' else None)
    states=[{'tick':t,'round_id':'r001','player_id':'1','name':'A','X':t*2.,'Y':-t*1.,'Z':1.,
        'yaw':90.,'health':100,'is_alive':True,'team_num':2,'active_weapon_name':'AK-47'} for t in range(100,201)]
    for name,rows in [('player_states',states),('events',[{'tick':133,'round_id':'r001','event_name':'player_death','event_id':'player_death:0','event_index':0,'attacker_name':'A','user_name':'B','attacker_team_num':2,'user_team_num':3,'assister_steamid':'76561199800092351','raw_json':'{}'}])]:
        (root/name).mkdir();pd.DataFrame(rows).to_parquet(root/name/'part.parquet',index=False)
    app=FastAPI();app.include_router(replay.router)
    return TestClient(app),tmp_path,result

def test_replay_sampling_keeps_events_and_bounds(replay_client):
    client,_,_=replay_client
    meta=client.get('/api/jobs/job/replay/meta').json()
    assert meta['bounds']['x_min']==200 and meta['map_mode']=='world_coordinates'
    response=client.get('/api/jobs/job/replay/frames?round_id=r001&start=0&end=300&step=8')
    assert response.status_code==200
    data=response.json();assert (data['start'],data['end'])==(100,200)
    assert all((s['tick']-100)%8==0 or s['tick']==200 for s in data['states'])
    assert data['states'][-1]['tick']==200
    assert data['events'][0]['tick']==133  # event remains exact even between sampled state ticks
    assert [data['events'][0][key] for key in ('attacker_team_num','user_team_num','assister_steamid')] == [2,3,'76561199800092351']
    assert 'raw_json' not in data['events'][0]
    precise=client.get('/api/jobs/job/replay/frames?round_id=r001&start=133&end=133&step=1').json()
    assert [x['tick'] for x in precise['states']]==[133]

def test_invalid_replay_ranges(replay_client):
    client,_,_=replay_client
    for query in ['round_id=no','round_id=r001&start=400','round_id=r001&step=0']:
        assert client.get('/api/jobs/job/replay/frames?'+query).status_code in (404,422)
    assert client.get('/api/jobs/unknown/replay/meta').status_code==404

def test_bookmark_persistence_validation_and_soft_delete(replay_client):
    client,path,_=replay_client;base='/api/jobs/job/replay/bookmarks'
    item={'round_id':'r001','tick':133,'player_id':'1','title':'复盘','note':'跟进时机','lines':[[{'x':10,'y':-20},{'x':30,'y':40}]]}
    saved=client.post(base,json=item);assert saved.status_code==200
    bid=saved.json()['id'];assert client.get(base).json()['bookmarks'][0]['note']=='跟进时机'
    assert client.post(base,json={**item,'tick':300}).status_code==422
    assert client.post(base,json={**item,'player_id':'missing'}).status_code==422
    assert client.post(base,json={**item,'end_tick':120}).status_code==422
    assert client.delete(base+'/'+bid).status_code==200
    assert client.get(base).json()['bookmarks']==[]
    assert json.loads((path/'replay'/('a'*64+'.json')).read_text())['trash'][0]['id']==bid
    assert client.post(base+'/'+bid+'/restore').status_code==200
    restored=client.get(base).json()
    assert restored['bookmarks'][0]['lines']==item['lines'] and restored['trash']==[]
    assert client.delete(base+'/../../bad').status_code==404

def test_reject_fact_path_escape(replay_client,monkeypatch,tmp_path):
    client,path,r=replay_client;r['facts_path']=str(path.parent/'outside')
    (path/'result.json').write_text(json.dumps(r))
    assert client.get('/api/jobs/job/replay/meta').status_code==400


def test_bookmark_uses_post_round_playback_bounds(replay_client):
    client, path, result = replay_client
    result['rounds'][0]['next_tick'] = 221
    (path/'result.json').write_text(json.dumps(result))
    base = '/api/jobs/job/replay/bookmarks'
    bookmark = {'round_id': 'r001', 'tick': 201, 'end_tick': 220}
    assert client.post(base, json=bookmark).status_code == 200
    assert client.post(base, json={**bookmark, 'end_tick': 221}).status_code == 422
    assert client.post(base, json={**bookmark, 'tick': 221, 'end_tick': None}).status_code == 422


def test_missing_partition_keeps_bookmarks_and_offers_recovery(replay_client):
    client, path, result = replay_client
    result['demo']['state_rows'] = 102  # 101 rows remain, one partition was lost
    (path/'result.json').write_text(json.dumps(result))
    meta = client.get('/api/jobs/job/replay/meta').json()
    assert meta['recovery'] == {'missing_tables':['player_states'], 'source_available':False}
    assert meta['bounds'] is None
    assert client.get('/api/jobs/job/replay/frames?round_id=r001').status_code == 410
    assert client.get('/api/jobs/job/replay/bookmarks').status_code == 200
    root = path/'facts'/'fixture'/'player_states'
    kept = pd.read_parquet(root/'part.parquet')
    kept.iloc[:1].to_parquet(root/'restored.parquet')
    assert client.get('/api/jobs/job/replay/meta').json()['recovery'] is None


def test_stats_only_analysis_replays_without_aim_or_weapon_columns(replay_client):
    client, path, result = replay_client
    part = path/'facts'/'fixture'/'player_states'/'part.parquet'
    states = pd.read_parquet(part).drop(columns=['yaw','active_weapon_name'])
    states.to_parquet(part)
    result['demo']['extracted_fields'] = ['X','Y','Z','health','is_alive','team_num']
    (path/'result.json').write_text(json.dumps(result))
    at_tick = client.get('/api/jobs/job/replay/frames?round_id=r001&start=133&end=133').json()['states'][0]
    assert at_tick['X'] == 266 and at_tick['yaw'] is None and at_tick['active_weapon_name'] is None


def test_3d_scene_tracks_posture_and_event_positions_between_frames(replay_client):
    client, path, _ = replay_client
    directory = path/'facts'/'fixture'
    part = directory/'player_states'/'part.parquet'
    states = pd.read_parquet(part)
    states['pitch'] = -12.5
    states['duck_amount'] = 0.75
    states.to_parquet(part, index=False)
    raw_events = [
        dict(tick=133, event_name='weapon_fire', user_steamid='1', event_id='fire:1'),
        dict(tick=133, event_name='weapon_fire', user_steamid='9', event_id='fire:2'),
        dict(tick=134, event_name='smokegrenade_detonate', x=1., y=2., z=3., event_id='smoke:1'),
    ]
    pd.DataFrame(raw_events).assign(round_id='r001', event_index=0).to_parquet(
        directory/'events'/'scene.parquet', index=False)
    meta = client.get('/api/jobs/job/replay/meta').json()
    assert 'weapon_fire' in meta['scene_event_types'] and 'weapon_fire' not in meta['event_types']
    url = '/api/jobs/job/replay/frames?round_id=r001&step=16'
    basic = client.get(url).json()
    assert 'pitch' not in basic['states'][0] and len(basic['events']) == 1
    data = client.get(url+'&scene=3d').json()
    assert all(s['tick'] != 133 for s in data['states'])
    assert data['states'][0]['pitch'] == -12.5 and data['states'][0]['duck_amount'] == .75
    events = {e['event_id']: e for e in data['events']}
    assert events['fire:1']['subject_position'] == {'x': 266., 'y': -133., 'z': 1.}
    assert 'subject_position' not in events['fire:2']
    assert [events['smoke:1'][k] for k in 'xyz'] == [1., 2., 3.]
    assert 'subject_position' not in events['smoke:1']


def test_3d_old_facts_keep_unknown_pose_and_missing_projectiles(replay_client):
    client, _, _ = replay_client
    state = client.get('/api/jobs/job/replay/frames?round_id=r001&scene=3d').json()['states'][0]
    assert state['pitch'] is None and state['duck_amount'] is None
    resp = client.get('/api/jobs/job/replay/projectiles?round_id=r001')
    assert resp.status_code == 200 and resp.json()['reason'] == 'source_unavailable'
    assert resp.json()['tracks'] == []
    assert client.get('/api/jobs/job/replay/projectiles?round_id=nonexistent').status_code == 404


def test_compact_frame_rows_restore_exact_legacy_payload(replay_client):
    client, _, _ = replay_client
    base = '/api/jobs/job/replay/frames?round_id=r001&scene=3d'
    legacy = client.get(base).json()
    compact = client.get(base + '&compact=true').json()
    assert compact['events'] == legacy['events']
    assert compact['encoding'] == 'replay-rows-v1'
    restored = []
    for index, *fields in compact['rows']:
        player_id, name = compact['actors'][index]
        restored.append(dict(player_id=player_id, name=name, round_id=compact['round_id'],
                             **dict(zip(compact['columns'], fields, strict=True))))
    assert restored == legacy['states']
    paused = client.get(base + '&compact=true&states_only=true&start=133&end=133&step=1').json()
    assert paused['events'] == [] and len(paused['rows']) == 1


def test_compact_frames_keep_aliases_nulls_and_escaped_values(replay_client):
    client, path, _ = replay_client
    part = path/'facts'/'fixture'/'player_states'/'part.parquet'
    states = pd.read_parquet(part).iloc[:4].copy()
    player_id = '9' * 17
    states['player_id'] = player_id
    states['name'] = ['名"字', None, '新名字', '名"字']
    states['active_weapon_name'] = '特殊"字段\n\\'
    states['X'] = [1.123456789123, None, float('inf'), -1.]
    states.to_parquet(part, index=False)
    url = '/api/jobs/job/replay/frames?round_id=r001&step=1&scene=3d'
    compact = client.get(url + '&compact=true').json()
    assert compact['actors'] == [[player_id, '名"字'], [player_id, None], [player_id, '新名字']]
    assert [row[0] for row in compact['rows']] == [0, 1, 2, 0]
    legacy = client.get(url).json()
    assert [row[1:] for row in compact['rows']] == [
        [state[field] for field in compact['columns']] for state in legacy['states']]
    empty = client.get(url + '&start=133&end=133&compact=true').json()
    assert empty['actors'] == empty['rows'] == []
    assert empty['events'] == legacy['events']

"""Archive dashboard regressions: weighted rates, live events, persistent snapshots."""
import copy
import json
import pytest
from fastapi import FastAPI, HTTPException
from fastapi.testclient import TestClient
from backend.routers import profiles
from backend.services import player_analytics as analytics
from backend.core.common import metric


def row(digest, rounds, n, d, side=2, version='1', stale=False, saved=10):
    m = metric('stop_shooting', 'ready_rate', n/d, {'player_id':'111','team':side}, 'ratio', n=n, d=d)
    m.update(algorithm_version=version, identities={}, parameter_snapshot={})
    overall = {**m, 'scope':{'player_id':'111'}}
    snapshot = {'player':{'player_id':'111','name':'P'}, 'map_name':'de_test','modules':{
        'stop_shooting':{'metrics':[m,overall],'evidence':[]}},
        'analytics':{'version':analytics.VERSION,'status':'needs_refresh' if stale else 'ready','rounds':rounds,
        'weapons_by_round':None if stale else [{'round_id':r['round_id'],'team':r['team'],'weapon':'ak47','kills':r['values'].get('kills',0),'fire_events':4,'hs_kills':1,'raw_damage':150} for r in rounds]}}
    return dict(id=digest,demo_hash=digest,player_id='111',job_id=digest,saved=saved,revision=1,hidden=0,snapshot=json.dumps(snapshot))


def rnd(rid, kills, team=2):
    return dict(round_id=rid,team=team,values={'kills':kills,'deaths':1,'participated_rounds':1})


def dash(rows, **kwargs):
    return analytics.dashboard(rows,'111',profiles.summarize,profiles.compact_summary,**kwargs)


def test_weighted_all_metrics_dedup_versions_and_summary():
    a = row('a',[rnd('r1',2)],1,2)
    b = row('b',[rnd('r2',1),rnd('r3',0)],9,10)
    result = dash([a,b,a])
    assert result['summary']['match_count'] == 2
    assert result['summary']['kpr'] == 1
    assert result['summary']['dpr'] == 1
    assert result['metrics'][0]['value'] == 10/12
    assert result['multikills']['multi_kill_rate'] == 1/3
    changed = row('c',[rnd('r4',1)],1,3,version='2')
    assert len(dash([a,b,changed])['metrics']) == 2


def test_side_map_and_save_date_filter():
    a = row('a',[rnd('r1',2),rnd('r2',0,3)],1,2)
    b = row('b',[rnd('r3',1)],9,10,saved=20)
    result = dash([a,b],side='CT',saved_before=15)
    assert result['summary']['rounds'] == 1
    assert result['summary']['kills'] == 0
    assert result['metrics'] == []  # Only T-scoped metric present, no overall fallback.
    assert result['filters']['date_basis'] == 'saved'
    assert dash([a,b],saved_after=16)['summary']['match_count'] == 1
    assert dash([a,b],map_name='de_other')['summary']['match_count'] == 0


def test_missing_enrichment_and_unknown_ratio_do_not_become_zero():
    a = row('a',[rnd('r1',2)],1,2,stale=True)
    payload = dash([a])
    assert payload['summary']['needs_refresh_count'] == 1
    assert payload['weapons'] == []
    raw = json.loads(a['snapshot'])
    raw.pop('analytics')
    raw['modules']['stop_shooting']['metrics'][1].update(value=None,numerator=None)
    a['snapshot'] = json.dumps(raw)
    payload = dash([a])
    assert payload['summary']['rounds'] is None
    assert payload['multikills']['rounds'] is None
    assert payload['metrics'][0]['value'] is None


def test_weapon_events_live_round_dedup_enemy_and_side():
    rounds = [rnd('r1',1)]
    base = dict(round_id='r1',in_live_round=True,weapon='ak47',user_steamid='222',attacker_steamid='111',user_team_num=3,attacker_team_num=2)
    kill = dict(base,event_id='kill',event_name='player_death',headshot=True)
    fire = dict(base,event_id='fire',event_name='weapon_fire',user_steamid='111')
    hurt = dict(base,event_id='hurt',event_name='player_hurt',dmg_health=150)
    events = [kill,kill,fire,hurt,dict(kill,event_id='warmup',in_live_round=False),
              dict(kill,event_id='incomplete',round_id='r2'),dict(kill,event_id='teamkill',user_team_num=2)]
    result = analytics.summarize_events(rounds,events,'111')
    assert result == [dict(round_id='r1',team=2,weapon='ak47',kills=1,fire_events=1,hs_kills=1,raw_damage=150)]
    payload = dash([row('a',rounds,1,2)])
    assert payload['weapons'][0]['accuracy'] is None
    assert payload['weapons'][0]['kill_share'] == 1


def test_batch_failure_continues_uniqueness_and_snapshot_persists(tmp_path,monkeypatch):
    monkeypatch.setattr(profiles,'DATA',tmp_path)
    source = row('a',[rnd('r1',2)],1,2)
    archived = json.loads(source['snapshot'])
    def load(job):
        if job == 'bad':
            raise HTTPException(410,'cache removed')
        return dict(job_id=job,demo={'demo_hash':'same','header':{'map_name':'de_test'}},
                    players=[archived['player']],rounds=[],modules=archived['modules'])
    monkeypatch.setattr(profiles,'load_result',load)
    app = FastAPI(); app.include_router(profiles.router)
    with TestClient(app) as client:
        pid = client.post('/api/profiles',json={'name':'Archive'}).json()['id']
        url = '/api/profiles/'+pid
        result = client.post(url+'/batch-entries',json={'job_ids':['bad','a','b'],'player_ids':['111']}).json()
        assert result['failed_count'] == 1 and result['saved_count'] == 2
        assert result['jobs'][2]['entries'][0]['action'] == 'already_saved'
        assert client.get(url+'/players/111/dashboard').json()['summary']['match_count'] == 1
        monkeypatch.setattr(profiles,'load_result',lambda _: (_ for _ in ()).throw(HTTPException(410,'gone')))
        assert client.get(url+'/players/111/dashboard').status_code == 200
        entry = result['jobs'][1]['entries'][0]['id']
        assert client.post(url+'/entries/'+entry+'/refresh').status_code == 410
        assert client.get(url+'/players/111/dashboard?side=BAD').status_code == 422
        assert client.get(url+'/players/111/dashboard?saved_after=20&saved_before=10').status_code == 422

def test_multikill_metrics_have_participation_denominators_and_sides():
    import pandas as pd
    from backend.modules.basic_stats.analyzer import analyze
    rounds = [dict(round_id='r1',complete=True,live_tick=1,end_tick=100),
              dict(round_id='r2',complete=True,live_tick=201,end_tick=300)]
    states = [dict(player_id=pid,tick=tick,round_id=rid,team_num=team,is_alive=tick in (1,201) or pid=='111')
              for rid,ticks in [('r1',(1,100)),('r2',(201,300))] for tick in ticks
              for pid,team in [('111',2),('222',3),('333',3)]]
    events = [dict(event_id=str(i),event_index=i,event_name='player_death',round_id=rid,tick=tick,
                   in_live_round=True,attacker_steamid='111',user_steamid=victim,
                   attacker_team_num=2,user_team_num=3,assister_steamid=None,headshot=True,weapon='ak47')
              for i,(rid,tick,victim) in enumerate([('r1',20,'222'),('r1',30,'333'),('r2',220,'222')])]
    class Context:
        meta = {'tick_seconds':.01}
        def rounds(self): return rounds
        def query(self,table,**kwargs):
            frame = pd.DataFrame(states if table=='player_states' else events)
            for col,key in [('round_id','round_id'),('tick','start'),('tick','end')]:
                if key in kwargs:
                    frame = frame[frame[col]>=kwargs[key]] if key=='start' else frame[frame[col]<=kwargs[key]] if key=='end' else frame[frame[col]==kwargs[key]]
            return frame
    result = analyze(Context(),{'trade_seconds':5},None,lambda *args:None)
    values = {m['metric_id']:m for m in result['metrics'] if m['scope']=={'player_id':'111'}}
    assert values['multi_kill_rate']['numerator'] == 1
    assert values['multi_kill_rate']['denominator'] == 2
    assert values['multi_kill_rate']['value'] == .5
    assert values['multikill_2k']['value'] == 1
    assert values['multikill_5k_plus']['value'] == 0
    assert any(m['metric_id']=='multi_kill_rate' and m['scope']=={'player_id':'111','team':2} for m in result['metrics'])


def test_mixed_basic_versions_keep_per_match_trends_but_no_combined_summary():
    a = row('a',[rnd('r1',2)],1,2)
    b = row('b',[rnd('r2',1)],1,2)
    for item,version in [(a,'1'),(b,'2')]:
        snapshot = json.loads(item['snapshot'])
        m = metric('basic_stats','kills',1,{'player_id':'111'})
        m.update(algorithm_version=version)
        snapshot['modules']['basic_stats']={'metrics':[m],'evidence':[]}
        item['snapshot']=json.dumps(snapshot)
    result = dash([a,b])
    assert result['summary']['kills'] is None
    assert len([m for m in result['metrics'] if m['module_id']=='basic_stats']) == 2
    assert [t['kills'] for t in result['trends']] == [2,1]
    assert result['trends'][0]['compatibility_key'] != result['trends'][1]['compatibility_key']


def test_read_only_fact_enrichment_is_durable_and_rejects_incomplete_inventory(tmp_path,monkeypatch):
    import pandas as pd
    monkeypatch.setattr(analytics,'DATA',tmp_path)
    root = tmp_path/'facts'/'demo'
    (root/'events').mkdir(parents=True)
    pd.DataFrame([dict(event_id='f',event_name='weapon_fire',round_id='r1',in_live_round=True,
                       user_steamid='111',attacker_steamid=None,weapon='weapon_ak47')]).to_parquet(root/'events'/'0000.parquet')
    snapshot = dict(modules={'basic_stats':{'evidence':[dict(kind='round_stats',round_id='r1',team=2,values={'kills':0})]}})
    source = dict(facts_path=str(root),demo={'event_inventory':dict(extraction_complete=True,requested=['weapon_fire','player_hurt','player_death'])})
    before = (root/'events'/'0000.parquet').read_bytes()
    enriched = analytics.enrich_snapshot(source,'111',snapshot)
    assert enriched['status'] == 'ready'
    assert enriched['weapons_by_round'][0]['weapon'] == 'ak47'
    assert enriched['weapons_by_round'][0]['fire_events'] == 1
    assert (root/'events'/'0000.parquet').read_bytes() == before
    source['demo']['event_inventory']['extraction_complete']=False
    assert analytics.enrich_snapshot(source,'111',snapshot)['status'] == 'needs_refresh'

def test_spatial_only_refresh_preserves_ready_weapon_archive(tmp_path,monkeypatch):
    monkeypatch.setattr(profiles,'DATA',tmp_path)
    source = row('a',[rnd('r1',2)],1,2)
    archived = json.loads(source['snapshot'])
    # Ability is a separate refresh axis; keep it present so this test isolates
    # the spatial-only path.
    archived['modules']['player_ability'] = {'status': 'partial', 'metrics': [], 'evidence': []}
    result = dict(job_id='a',demo={'demo_hash':'same','header':{'map_name':'de_test'}},
                  players=[archived['player']],rounds=[],modules=archived['modules'])
    monkeypatch.setattr(profiles,'load_result',lambda _:result)
    ready = {**archived['analytics'],'version':analytics.VERSION}
    monkeypatch.setattr(profiles,'enrich_snapshot',lambda *args:ready)
    monkeypatch.setattr(profiles,'build_snapshot',lambda *args:dict(status='needs_refresh',version=1))
    app = FastAPI();app.include_router(profiles.router)
    with TestClient(app) as client:
        pid = client.post('/api/profiles',json={'name':'Archive'}).json()['id']
        base = '/api/profiles/'+pid
        saved = client.post(base+'/entries',json={'job_id':'a','player_ids':['111']}).json()['entries'][0]
        before = client.get(base+'/players/111/dashboard').json()
        assert before['summary']['needs_refresh_count'] == 1
        assert before['summary']['weapon_snapshot_match_count'] == 1
        assert before['matches'][0]['needs_spatial_refresh']
        assert len(before['weapons']) == 1
        monkeypatch.setattr(profiles,'enrich_snapshot',lambda *args:dict(status='needs_refresh',reason='events cleaned'))
        monkeypatch.setattr(profiles,'build_snapshot',lambda *args:dict(status='ready',version=1,points=[]))
        assert client.post(base+'/entries/'+saved['id']+'/refresh').status_code == 200
        after = client.get(base+'/players/111/dashboard').json()
        assert after['summary']['needs_refresh_count'] == 0
        assert after['weapons'] == before['weapons']
        assert client.post(base+'/entries/'+saved['id']+'/refresh').status_code == 409
        old = client.get(base+'/entries/'+saved['id']+'?revision=1').json()['snapshot']
        assert old['spatial']['status'] == 'needs_refresh'

def test_weapon_events_use_same_victim_participation_inclusion_as_basic():
    rounds = [rnd('r1',1)]
    base = dict(round_id='r1',in_live_round=True,weapon='ak47',user_steamid='222',
                attacker_steamid='111',user_team_num=3,attacker_team_num=2)
    events = [dict(base,event_id='valid-kill',event_name='player_death',headshot=True),
              dict(base,event_id='late-join-kill',event_name='player_death',headshot=True,user_steamid='333'),
              dict(base,event_id='valid-hurt',event_name='player_hurt',dmg_health=100),
              dict(base,event_id='late-join-hurt',event_name='player_hurt',dmg_health=100,user_steamid='333')]
    result = analytics.summarize_events(rounds,events,'111',{'player_death':{'valid-kill'},'player_hurt':{'valid-hurt'}})
    assert result[0]['kills'] == 1
    assert result[0]['raw_damage'] == 100

def test_hurt_family_resolution_requires_both_unique_same_tick_fire_and_state():
    def event(eid,name,weapon,tick=10):
        return dict(event_id=eid,event_name=name,weapon=weapon,tick=tick,round_id='r1',in_live_round=True,
                    attacker_steamid='111',user_steamid='111' if name=='weapon_fire' else '222',
                    attacker_team_num=2,user_team_num=3,dmg_health=60)
    hurt = event('hurt','player_hurt','m4a1')
    fire_s = event('fire','weapon_fire','weapon_m4a1_silencer')
    states = [dict(tick=10,active_weapon_name='M4A1-S')]
    resolved,audit = analytics.resolve_weapon_events([hurt,fire_s],states)
    assert resolved[0]['resolved_weapon'] == 'm4a1_silencer'
    assert audit[0]['method'] == 'same_tick_unique_fire_and_active_weapon'
    # The actual M4A4 remains a distinct identity.
    resolved,_ = analytics.resolve_weapon_events([hurt,event('fire','weapon_fire','m4a1')],[dict(tick=10,active_weapon_name='M4A4')])
    assert resolved[0]['resolved_weapon'] == 'm4a1'
    for fires,state in [([fire_s],[]), ([],states), ([event('near','weapon_fire','m4a1_silencer',11)],states),
                        ([fire_s],[dict(tick=10,active_weapon_name='M4A4')]),
                        ([fire_s,event('other','weapon_fire','m4a1')],states)]:
        resolved,_ = analytics.resolve_weapon_events([hurt]+fires,state)
        assert resolved[0]['resolved_weapon'] == 'ambiguous:m4a1'
    usp = event('usp','player_hurt','hkp2000')
    resolved,_ = analytics.resolve_weapon_events([usp,event('fire','weapon_fire','usp_silencer')],[dict(tick=10,active_weapon_name='USP-S')])
    assert resolved[0]['resolved_weapon'] == 'usp_silencer'
    resolved,_ = analytics.resolve_weapon_events([usp,event('fire','weapon_fire','hkp2000')],[dict(tick=10,active_weapon_name='P2000')])
    assert resolved[0]['resolved_weapon'] == 'hkp2000'


def test_weapon_categories_shares_and_ambiguous_damage_null():
    entry = row('a',[rnd('r1',2)],1,2)
    snapshot = json.loads(entry['snapshot'])
    def w(name,fires,kills,damage):
        return dict(round_id='r1',team=2,weapon=name,fire_events=fires,kills=kills,hs_kills=0,raw_damage=damage)
    snapshot['analytics']['weapons_by_round'] = [w('m4a1_silencer',10,1,20),w('m4a1',5,1,30),
        w('ambiguous:m4a1',0,0,100),w('knife',29,0,0),w('hegrenade',2,0,15)]
    entry['snapshot']=json.dumps(snapshot)
    result = dash([entry])
    weapons = {w['weapon']:w for w in result['weapons']}
    assert set(weapons) == {'m4a1_silencer','m4a1','ambiguous:m4a1'}
    assert weapons['m4a1_silencer']['fire_share'] == 10/15
    assert weapons['m4a1_silencer']['kill_share'] == .5
    assert weapons['m4a1_silencer']['raw_damage'] is None
    assert weapons['m4a1_silencer']['raw_damage_known'] == 20
    assert weapons['m4a1_silencer']['damage_status'] == 'partial'
    assert weapons['ambiguous:m4a1']['raw_damage'] == 100
    assert weapons['ambiguous:m4a1']['damage_status'] == 'ambiguous'
    assert '未归属' in weapons['ambiguous:m4a1']['label']
    all_weapons = dash([entry],weapon_category='all')['weapons']
    assert len(all_weapons) == 5
    assert next(w for w in all_weapons if w['weapon']=='knife')['category'] == 'melee'
    assert next(w for w in all_weapons if w['weapon']=='m4a1_silencer')['fire_share'] == 10/46
    assert dash([entry],weapon_category='utility')['weapons'][0]['fire_share'] == 1


def test_schema_one_weapon_snapshot_requires_refresh():
    entry = row('a',[rnd('r1',2)],1,2)
    snapshot = json.loads(entry['snapshot']);snapshot['analytics']['version']=1
    entry['snapshot']=json.dumps(snapshot)
    result = dash([entry])
    assert result['weapons'] == []
    assert result['matches'][0]['needs_analytics_refresh']
    assert result['summary']['weapon_snapshot_match_count'] == 0
    assert result['summary']['kills'] == 2  # Existing basic evidence remains available.

@pytest.mark.parametrize('source_id', ['recomputed', None])
def test_backfilled_ability_trend_keeps_its_own_source(source_id):
    entry = row('original', [rnd('r1', 2)], 1, 2)
    snapshot = json.loads(entry['snapshot'])
    snapshot['ability_backfilled'] = True
    ability = copy.deepcopy(snapshot['modules']['stop_shooting'])
    if source_id:
        ability['source_job_id'] = source_id
    snapshot['modules']['player_ability'] = ability
    entry['snapshot'] = json.dumps(snapshot)
    tracks = {m['module_id']: m['points'][0] for m in dash([entry])['metrics']}
    assert tracks['stop_shooting']['job_id'] == 'original'
    assert tracks['player_ability']['job_id'] == source_id


def test_pattern_occurrences_use_the_selected_side_and_observed_round_roster():
    first = row('a',[rnd('r1',1),rnd('r2',2,3)],1,2)
    snapshot = json.loads(first['snapshot'])
    def clip(eid, rid, side=None):
        return {'evidence_id':eid,'round_id':rid,'team':side,'algorithm_version':'1',
                'tick':10,'tags':[{'code':'utility_death','quality':'observed'}]}
    clips=[clip('t','r1'),clip('ct','r2',3),clip('conflict','r2',2),clip('unlinked',None)]
    snapshot['modules']['combat_review']={'metrics':[],'evidence':clips}
    first['snapshot']=json.dumps(snapshot)
    pattern=dash([first],side='CT')['patterns'][0]
    assert pattern['count']==1 and pattern['occurrences'][0]['evidence_id']=='ct'
    assert dash([first])['patterns'][0]['count']==4
    snapshot.pop('analytics')
    first['snapshot']=json.dumps(snapshot)
    assert dash([first],side='CT')['patterns']==[]

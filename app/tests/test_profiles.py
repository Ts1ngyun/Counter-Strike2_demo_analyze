import copy
import json
from fastapi import FastAPI
from fastapi.testclient import TestClient
import pytest
from backend.routers import profiles
from backend.core.common import metric


def fixture_result(digest='a', n=1, d=2, version='1'):
    modules = {'stop_shooting': {'status': 'partial', 'metrics': [], 'evidence': []}}
    for pid in ['111', '222']:
        m = metric('stop_shooting', 'ready_rate', n/d, {'player_id': pid}, 'ratio', n=n,d=d,eligible=d)
        m.update(algorithm_version=version, parameter_snapshot={}, identities={'provider':'same'}, definition={'title':'达标率'})
        modules['stop_shooting']['metrics'].append(m)
        modules['stop_shooting']['evidence'].append({'player_id':pid,'evidence_id':pid,'tick':10,'reason':'fixture'})
    return {'job_id':digest,'demo':{'demo_hash':digest*64,'header':{'map_name':'de_test'},'tick_seconds':.015625},
            'players':[{'player_id':p,'name':'P'+p} for p in ['111','222']], 'rounds':[], 'modules':modules}


@pytest.fixture
def client(tmp_path,monkeypatch):
    monkeypatch.setattr(profiles,'DATA',tmp_path)
    monkeypatch.setattr(profiles,'load_result',lambda jid: fixture_result(jid))
    app=FastAPI();app.include_router(profiles.router)
    return TestClient(app)


def make_profile(client):
    return client.post('/api/profiles',json={'name':'训练档案'}).json()['id']


def save(client,pid,job='a',players=None):
    return client.post(f'/api/profiles/{pid}/entries',json={'job_id':job,'player_ids':players or ['111']})


def test_multiple_ids_selected_only_and_idempotent(client):
    pid=make_profile(client)
    one=save(client,pid).json()['entries'][0]
    snap=client.get(f'/api/profiles/{pid}/entries/{one["id"]}').json()['snapshot']
    assert snap['player']['player_id']=='111'
    assert all(m['scope']['player_id']=='111' for m in snap['modules']['stop_shooting']['metrics'])
    assert all(e['player_id']=='111' for e in snap['modules']['stop_shooting']['evidence'])
    assert save(client,pid).json()['entries'][0]['action']=='already_saved'
    save(client,pid,players=['111','222','222'])
    result=client.get('/api/profiles/'+pid).json()
    assert result['distinct_demos']==1 and len(result['entries'])==2
    assert len(result['series'])==2  # Distinct IDs must not become one trend.
    assert client.get('/api/profiles').json()[0]['player_count']==2


def test_invalid_selection_atomic(client):
    pid=make_profile(client)
    assert save(client,pid,players=['111','999']).status_code==422
    assert not client.get('/api/profiles/'+pid).json()['entries']
    assert save(client,pid,players=['0']).status_code==422
    assert save(client,pid,players=['1e9']).status_code==422
    assert client.post('/api/profiles',json={'name':'  '}).status_code==422


def test_revisions_and_reversible_removal(client,monkeypatch):
    pid=make_profile(client);entry=save(client,pid).json()['entries'][0]['id']
    monkeypatch.setattr(profiles,'load_result',lambda jid:fixture_result('a',n=2,d=3))
    assert save(client,pid).json()['entries'][0]['revision']==2
    old=client.get(f'/api/profiles/{pid}/entries/{entry}?revision=1').json()
    assert old['snapshot']['modules']['stop_shooting']['metrics'][0]['value']==.5
    client.patch(f'/api/profiles/{pid}/entries/{entry}',json={'hidden':True})
    assert not client.get('/api/profiles/'+pid).json()['series']
    assert len(client.get('/api/profiles/'+pid+'?include_hidden=true').json()['hidden_entries'])==1
    client.patch(f'/api/profiles/{pid}/entries/{entry}',json={'hidden':False})
    assert len(client.get('/api/profiles/'+pid).json()['entries'])==1
    # Snapshots continue to work without original results.
    monkeypatch.setattr(profiles,'load_result',lambda jid: (_ for _ in ()).throw(RuntimeError('missing original')))
    assert client.get(f'/api/profiles/{pid}/entries/{entry}').status_code==200
    export=client.get(f'/api/profiles/{pid}/export/json').json()
    assert len(export['entries'][0]['history'])==2


def test_weighted_aggregation_versions_and_unknown(client,monkeypatch):
    pid=make_profile(client)
    save(client,pid)
    monkeypatch.setattr(profiles,'load_result',lambda jid:fixture_result('b',9,10))
    save(client,pid,'b')
    data=client.get('/api/profiles/'+pid).json()
    assert len(data['series'])==1
    assert data['series'][0]['value']==10/12
    monkeypatch.setattr(profiles,'load_result',lambda jid:fixture_result('c',9,10,version='2'))
    save(client,pid,'c')
    assert len(client.get('/api/profiles/'+pid).json()['series'])==2
    broken=fixture_result('d');broken['modules']['stop_shooting']['metrics'][0].update(value=None,numerator=None,quality='unknown')
    monkeypatch.setattr(profiles,'load_result',lambda jid:broken)
    save(client,pid,'d')
    data=client.get('/api/profiles/'+pid).json()
    assert next(s for s in data['series'] if s['algorithm_version']=='1')['value'] is None


def test_quantiles_not_averaged_and_profile_isolation(client,monkeypatch):
    pid=make_profile(client);other=make_profile(client)
    r=fixture_result();r['modules']['stop_shooting']['metrics'][0]['aggregation']='none'
    monkeypatch.setattr(profiles,'load_result',lambda jid:r)
    entry=save(client,pid).json()['entries'][0]['id']
    assert client.get('/api/profiles/'+pid).json()['series'][0]['value'] is None
    assert client.get(f'/api/profiles/{other}/entries/{entry}').status_code==404
    assert client.patch(f'/api/profiles/{other}/entries/{entry}',json={'hidden':True}).status_code==404


def test_pattern_headings_are_stable_and_occurrences_keep_specific_facts(client,monkeypatch):
    pid=make_profile(client)
    labels=[('队友在 2.34 秒后击杀原击杀者','片段内受到 2 名敌人伤害'),
            ('队友在 4.50 秒后击杀原击杀者','片段内受到 4 名敌人伤害')]
    for index,digest in enumerate(['a','b']):
        r=fixture_result(digest)
        tags=[{'code':code,'label':label,'quality':'observed'} for code,label in zip(['traded','multiple_attackers'],labels[index])]
        tags.append({'code':'future_signal','label':f'具体片段 {index}','quality':'derived'})
        r['modules']['combat_review']={'status':'succeeded','metrics':[],'evidence':[{
            'evidence_id':'combat:'+digest,'player_id':'111','algorithm_version':'1','parameter_snapshot':{},
            'tick':10+index,'round_id':'r001','reason':'；'.join(labels[index]),'tags':tags}]}
        monkeypatch.setattr(profiles,'load_result',lambda jid,result=r:result)
        assert save(client,pid,digest).status_code==200
    patterns={p['code']:p for p in client.get('/api/profiles/'+pid).json()['patterns']}
    assert patterns['traded']['label']=='队友完成补枪'
    assert patterns['multiple_attackers']['label']=='受到多名敌人伤害'
    # Unknown future codes also avoid promoting the first clip's dynamic detail to a heading.
    assert patterns['future_signal']['label']=='future_signal'
    for code,index in [('traded',0),('multiple_attackers',1)]:
        pattern=patterns[code]
        assert pattern['count']==2 and pattern['match_count']==2
        assert [o['label'] for o in pattern['occurrences']]==[pair[index] for pair in labels]
        assert all(o['label'] in o['reason'] for o in pattern['occurrences'])


def test_knife_match_cannot_be_archived(client, monkeypatch):
    result = fixture_result()
    result['rounds'] = [{'phase': 'warmup'}, {'phase': 'knife', 'complete': False}]
    monkeypatch.setattr(profiles, 'load_result', lambda _: result)
    profile = make_profile(client)
    assert save(client, profile).status_code == 422
    assert client.get('/api/profiles/' + profile).json()['distinct_demos'] == 0
    result['rounds'].append({'phase': 'official', 'complete': True})
    assert save(client, profile).status_code == 200


def test_old_knife_snapshot_removed_from_summary_without_deletion(client):
    profile = make_profile(client)
    saved = save(client, profile).json()['entries'][0]
    with profiles.connect() as con:
        row = con.execute('SELECT snapshot FROM entries WHERE id=?', (saved['id'],)).fetchone()
        snapshot = json.loads(row['snapshot'])
        snapshot['rounds'] = [{'phase': 'knife'}]
        con.execute('UPDATE entries SET snapshot=?, summary=NULL WHERE id=?', (json.dumps(snapshot), saved['id']))
    assert client.get('/api/profiles/' + profile).json()['distinct_demos'] == 0
    assert client.get(f'/api/profiles/{profile}/entries/{saved["id"]}').status_code == 200


def test_ability_archive_keeps_groups_and_both_excludes_sides(client, monkeypatch):
    result = fixture_result()
    result['modules']['player_ability'] = {
        'status': 'succeeded', 'evidence': [],
        'metrics': [metric('player_ability', 'kills_per_round', value, scope)
                    for scope, value in [({'player_id': '111'}, 1), ({'player_id': '111', 'team': 2}, 2)]],
        'details': {'metric_groups': [{'id': 'firepower', 'metric_ids': ['kills_per_round']}],
                    'formulas': {'test': 'preserved'}, 'limitations': ['synthetic']}}
    monkeypatch.setattr(profiles, 'load_result', lambda _: result)
    profile = make_profile(client)
    assert save(client, profile).status_code == 200
    endpoint = f'/api/profiles/{profile}/players/111/ability'
    both = client.get(endpoint).json()
    assert both['formulas'] == {'test': 'preserved'}
    assert [m['value'] for m in both['groups'][0]['metrics']] == [1]
    assert [m['value'] for m in client.get(endpoint+'?side=T').json()['groups'][0]['metrics']] == [2]


def test_archive_refresh_conflicts_with_newer_saved_revision(client, monkeypatch, tmp_path):
    profile = make_profile(client)
    entry_id = save(client, profile).json()['entries'][0]['id']
    entry_url = f'/api/profiles/{profile}/entries/{entry_id}'
    monkeypatch.setattr(profiles.jobs, 'DATA', tmp_path)

    def load_while_saving(_):
        newer = fixture_result(n=3, d=4)
        snapshot = profiles.player_snapshot(newer, '111')
        profiles.store_snapshots(profile, 'new-analysis', [('111', snapshot)])
        return fixture_result()

    monkeypatch.setattr(profiles, 'load_result', load_while_saving)
    monkeypatch.setattr(profiles, 'build_snapshot', lambda *_: {'status': 'ready', 'new': True})
    assert client.post(entry_url + '/refresh').status_code == 409
    entry = client.get(entry_url).json()
    assert entry['revision'] == 2
    assert entry['current_job_id'] == 'new-analysis'
    assert entry['snapshot']['modules']['stop_shooting']['metrics'][0]['value'] == .75


def test_workspace_deduplicates_visible_matches_and_preserves_sparse_scores(client, tmp_path, monkeypatch):
    monkeypatch.setattr(profiles.jobs, 'DATA', tmp_path)
    first, second = make_profile(client), make_profile(client)
    save(client, first)
    save(client, second)
    save(client, second, 'b')
    desk = client.get('/api/profiles/workspace/111?limit=1').json()
    assert desk['total_matches'] == 2 and len(desk['matches']) == 1
    assert desk['matches'][0]['demo_hash'] == 'b' * 64
    assert all(desk['matches'][0][key] is None for key in ['job_id', 'swing', 'lab_rating3', 'outcome'])
    assert client.get('/api/profiles/workspace/222').json()['matches'] == []
    with profiles.connect() as con:
        con.execute("UPDATE entries SET hidden=1 WHERE demo_hash=?", ('b' * 64,))
        con.execute("UPDATE entries SET summary=NULL WHERE profile_id=?", (second,))
    assert client.get('/api/profiles/workspace/111').json()['total_matches'] == 1


def test_workspace_requires_corroborated_match_end_for_outcome():
    from backend.services.workspace import recorded_outcome

    result = {'rounds': [{'phase': 'official', 'complete': True, 'score_after_by_clan': {'A': 13, 'B': 10},
                           'participants_json': json.dumps([{'player_id': '111', 'team_clan_name': 'A'}])}],
              'demo': {'final_state': [{'team_clan_name': 'A', 'team_rounds_total': 13},
                                       {'team_clan_name': 'B', 'team_rounds_total': 10}],
                       'event_inventory': {'available': ['cs_win_panel_match']}}}
    assert recorded_outcome(result, '111') == 'win'
    assert recorded_outcome(result, '222') is None
    result['demo']['final_state'][0]['team_rounds_total'] = 12
    assert recorded_outcome(result, '111') is None
    result['demo']['final_state'][0]['team_rounds_total'] = 13
    result['demo']['event_inventory']['available'] = []
    assert recorded_outcome(result, '111') is None

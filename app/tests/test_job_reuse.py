"""Import reuse contract: byte identity, computation identity and explicit retries."""
from concurrent.futures import ThreadPoolExecutor
import json
from pathlib import Path
import pytest
from fastapi.testclient import TestClient
from backend.core import jobs
from backend import main

CONFIG = {'modules':['basic_stats'],'parameters':{'basic_stats':{'trade_seconds':5}}}
VERSIONS = {'basic_stats':'1.4.0'}


@pytest.fixture
def store(tmp_path,monkeypatch):
    monkeypatch.setattr(jobs,'DATA',tmp_path)
    monkeypatch.setattr(main,'DATA',tmp_path)
    return tmp_path


def completed(store,status='succeeded',versions=None):
    item = jobs.create('digest','demo.dem',store/'demo.dem',CONFIG)
    output = store/(item['id']+'.json')
    output.write_text(json.dumps({'modules':{'basic_stats':{'metrics':[
        {'metric_id':'kills','algorithm_version':(versions or VERSIONS)['basic_stats'],'identities':{'facts':jobs.fact_import_identity()}}]}}}),encoding='utf8')
    jobs.update(item['id'],status=status,result=str(output))
    return item,output


@pytest.mark.parametrize('status',['queued','running'])
def test_active_same_identity_reuses_original_job_without_extra_rows(store,status):
    first,reused = jobs.create_or_reuse('digest','original.dem',store/'original.dem',CONFIG,VERSIONS)
    jobs.update(first['id'],status=status)
    found,reused = jobs.create_or_reuse('digest','renamed.dem',store/'new.dem',dict(reversed(list(CONFIG.items()))),VERSIONS)
    assert reused and found['id'] == first['id']
    assert found['filename'] == 'original.dem'
    assert len(jobs.list_jobs()) == 1


@pytest.mark.parametrize('status',['succeeded','partial'])
def test_completed_same_config_and_version_reuses(store,status):
    first,_ = completed(store,status)
    found,reused = jobs.create_or_reuse('digest','same.dem',store/'source',CONFIG,VERSIONS)
    assert reused and found['id'] == first['id']
    assert len(jobs.list_jobs()) == 1


@pytest.mark.parametrize('change',['config','version','digest'])
def test_new_computation_identity_creates_job(store,change):
    first,_ = completed(store)
    config = {**CONFIG,'parameters':{'basic_stats':{'trade_seconds':3}}} if change=='config' else CONFIG
    versions = {'basic_stats':'9.0.0'} if change=='version' else VERSIONS
    found,reused = jobs.create_or_reuse('other' if change=='digest' else 'digest','new.dem',store/'source',config,versions)
    assert not reused and found['id'] != first['id']
    again,reused_again = jobs.create_or_reuse(found['demo_hash'],'new.dem',store/'source',config,versions)
    assert reused_again and again['id'] == found['id']
    assert len(jobs.list_jobs()) == 2


@pytest.mark.parametrize('reason',['failed','cancelled','missing','malformed','empty_metrics','wrong_metric_version'])
def test_failed_or_unusable_result_is_never_reused(store,reason):
    first,output = completed(store)
    if reason in ('failed','cancelled'):
        jobs.update(first['id'],status=reason)
    elif reason=='missing':
        output.unlink()
    elif reason=='malformed':
        output.write_text('{broken',encoding='utf8')
    elif reason=='empty_metrics':
        output.write_text('{"modules":{"basic_stats":{"metrics":[]}}}',encoding='utf8')
    elif reason=='wrong_metric_version':
        output.write_text('{"modules":{"basic_stats":{"metrics":[{"algorithm_version":"0.0"}]}}}',encoding='utf8')
    new,reused = jobs.create_or_reuse('digest','new.dem',store/'source',CONFIG,VERSIONS)
    assert not reused and new['id'] != first['id']
    assert jobs.get(first['id'])['status'] == (reason if reason in ('failed','cancelled') else 'succeeded')
    assert len(jobs.list_jobs()) == 2


def test_concurrent_duplicate_imports_coalesce_atomically(store):
    # Initialize schema before threads so this test isolates transaction behavior.
    with jobs.connect(): pass
    with ThreadPoolExecutor(max_workers=6) as pool:
        outputs = list(pool.map(lambda _:jobs.create_or_reuse('digest','same.dem',store/'source',CONFIG,VERSIONS),range(8)))
    assert len({item['id'] for item,_ in outputs}) == 1
    assert sum(not reused for _,reused in outputs) == 1
    assert len(jobs.list_jobs()) == 1


def upload(client,policy=None,config=None,payload=None):
    data = {'config':json.dumps(config or {'modules':['basic_stats']})}
    if policy is not None: data['duplicate_policy']=policy
    return client.post('/api/upload',data=data,files={'file':('example.dem',payload or b'PBDEMS2\0'+b'\0'*24,'application/octet-stream')})


def test_upload_default_reuses_explicit_reanalyze_and_retry_each_create_once(store):
    # Without a TestClient lifespan context, real workers never start on synthetic bytes.
    client = TestClient(main.app)
    initial = upload(client).json()
    assert not initial['duplicate'] and not initial['reused_job']
    same = upload(client).json()
    assert same['id'] == initial['id'] and same['duplicate'] and same['reused_job']
    explicit = upload(client,'reanalyze').json()
    assert explicit['id'] != initial['id'] and explicit['duplicate'] and not explicit['reused_job']
    assert len(jobs.list_jobs()) == 2
    retry = client.post('/api/jobs/'+initial['id']+'/retry').json()
    assert retry['id'] not in (initial['id'],explicit['id'])
    assert len(jobs.list_jobs()) == 3
    reused = upload(client).json()
    assert reused['reused_job'] and reused['id'] == initial['id']
    assert len(jobs.list_jobs()) == 3
    assert len(client.get('/api/matches').json()) == 1
    assert client.get('/api/matches').json()[0]['analysis_count'] == 3
    assert len(list((store/'uploads').glob('*.dem'))) == 1
    assert not list((store/'uploads').glob('*.part'))


def test_upload_invalid_policy_creates_neither_job_nor_file(store):
    response = upload(TestClient(main.app),'invalid')
    assert response.status_code == 422
    assert not (store/'uploads').exists()
    assert jobs.list_jobs() == []


def test_upload_changed_config_does_not_reuse_existing_job(store):
    client = TestClient(main.app)
    initial = upload(client).json()
    changed = upload(client,config={'modules':['basic_stats'],'parameters':{'basic_stats':{'trade_seconds':3}}}).json()
    assert changed['duplicate'] and not changed['reused_job']
    assert changed['id'] != initial['id'] and len(jobs.list_jobs()) == 2


@pytest.mark.parametrize('status',['queued','running'])
def test_changed_version_or_extraction_identity_does_not_reuse_active(store,monkeypatch,status):
    first,_ = jobs.create_or_reuse('digest','same.dem',store/'source',CONFIG,VERSIONS)
    jobs.update(first['id'],status=status)
    changed,reused = jobs.create_or_reuse('digest','same.dem',store/'source',CONFIG,{'basic_stats':'2.0.0'})
    assert not reused and changed['id'] != first['id']
    actual = jobs.fact_import_identity()
    monkeypatch.setattr(jobs,'fact_import_identity',lambda:{**actual,'adapter_code':'new-event-extraction'})
    changed_adapter,reused = jobs.create_or_reuse('digest','same.dem',store/'source',CONFIG,VERSIONS)
    assert not reused and changed_adapter['id'] not in (first['id'],changed['id'])


def test_completed_old_extraction_is_not_reused_even_with_same_module_version(store,monkeypatch):
    first,_ = completed(store)
    actual = jobs.fact_import_identity()
    monkeypatch.setattr(jobs,'fact_import_identity',lambda:{**actual,'adapter_code':'new-detonation-events'})
    found,reused = jobs.create_or_reuse('digest','same.dem',store/'source',CONFIG,VERSIONS)
    assert not reused and found['id'] != first['id']


@pytest.mark.parametrize('status',['queued','running'])
def test_legacy_untagged_active_jobs_are_not_reused(store,status):
    first = jobs.create('digest','same.dem',store/'source',CONFIG)
    jobs.update(first['id'],status=status)
    found,reused = jobs.create_or_reuse('digest','same.dem',store/'source',CONFIG,VERSIONS)
    assert not reused and found['id'] != first['id']


def test_structurally_invalid_completed_result_falls_back_to_new_job(store):
    first,output = completed(store)
    output.write_text('{"modules":{"basic_stats":{"metrics":[null]}}}',encoding='utf8')
    found,reused = jobs.create_or_reuse('digest','same.dem',store/'source',CONFIG,VERSIONS)
    assert not reused and found['id'] != first['id']


def test_upload_recovery_rejects_another_recording_before_storing_it(store):
    client = TestClient(main.app)
    response = client.post('/api/upload', data={'duplicate_policy':'reanalyze','expected_hash':'0'*64},
                           files={'file':('other.dem', b'PBDEMS2\0'+bytes(32))})
    assert response.status_code == 422 and 'SHA-256' in response.json()['detail']
    assert not jobs.list_jobs()
    assert not list((store/'uploads').iterdir())

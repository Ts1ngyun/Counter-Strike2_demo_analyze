from pathlib import Path

import pytest
from backend.services import demo_catalog
from backend.services.demo_catalog import DemoCatalog


def finish(catalog):
    if catalog.worker:
        catalog.worker.join(timeout=10)
    assert not catalog.scanning
    return catalog.status()


def demo(path, seed):
    path.write_bytes(b'PBDEMS2\0' + seed * 24)


def test_multiple_folders_roster_frequency_cache_and_detach(tmp_path, monkeypatch):
    first = tmp_path / 'one'
    second = tmp_path / 'two'
    first.mkdir()
    second.mkdir()
    sub = first / 'nested'
    sub.mkdir()
    a = sub / 'a.dem'
    b = second / 'b.DEM'
    copy = second / 'copy.dem'
    demo(a, b'a')
    demo(copy, b'a')
    demo(b, b'b')
    (first / 'bad.dem').write_bytes(b'?' * 24)
    reads = []
    def roster(path):
        reads.append(path)
        return {'42': 'shared', '17': 'guest'} if path.read_bytes().endswith(b'a') else {'42': 'renamed'}
    monkeypatch.setattr(demo_catalog, 'read_roster', roster)
    catalog = DemoCatalog(tmp_path / 'data')
    catalog.change_roots([str(first), str(sub), str(second)])
    result = finish(catalog)
    assert len(reads) == len(result['demos']) == 2
    assert [(p['id'], p['count']) for p in result['players']] == [('42',2), ('17',1)]
    assert len(result['errors']) == 1
    assert not (catalog.data / 'uploads').exists()
    catalog = DemoCatalog(catalog.data)
    catalog.refresh()
    assert len(finish(catalog)['demos']) == len(reads) == 2
    catalog.change_roots([str(second)], remove=True)
    assert len(finish(catalog)['demos']) == 1
    assert b.exists() and copy.exists()
    a.unlink()
    catalog.refresh()
    assert finish(catalog)['demos'] == []


def test_selected_file_is_verified_before_queueing(tmp_path, monkeypatch):
    root = tmp_path / 'demos'
    root.mkdir()
    path = root / 'sample.dem'
    demo(path,b'a')
    catalog = DemoCatalog(tmp_path / 'data')
    monkeypatch.setattr(demo_catalog, 'read_roster', lambda path: {})
    catalog.change_roots([str(root)])
    digest = finish(catalog)['demos'][0]['id']
    observed = []
    def create(key, name, target, cfg, versions):
        observed.append((key, name, Path(target).read_bytes()))
        return {'id':'selected'}, False
    monkeypatch.setattr(demo_catalog.jobs, 'create_or_reuse', create)
    assert catalog.enqueue(digest, {'modules':[]}) == {'id':'selected','reused':False}
    assert observed == [(digest, path.name, path.read_bytes())]
    demo(path,b'b')
    with pytest.raises(ValueError):
        catalog.enqueue(digest, {'modules':[]})
    assert len(observed) == 1
    assert not list((catalog.data/'uploads').glob('*.part'))


def test_corrupt_roster_cannot_be_selected_and_is_rechecked_when_changed(tmp_path, monkeypatch):
    root = tmp_path / 'demos'
    root.mkdir()
    path = root / 'truncated.dem'
    demo(path, b'x')
    reads = []

    def parse(path):
        reads.append(path)
        if path.read_bytes().endswith(b'x'):
            raise demo_catalog.InvalidDemo('truncated demo')
        return {'76561198244754626': 'player'}

    monkeypatch.setattr(demo_catalog, 'read_roster', parse)
    catalog = DemoCatalog(tmp_path / 'data')
    catalog.change_roots([str(root)])
    first = finish(catalog)
    assert first['errors'] and first['demos'] == []
    digest = demo_catalog.hash_file(path)
    with pytest.raises(ValueError):
        catalog.enqueue(digest, {'modules': []})
    catalog.refresh()
    assert finish(catalog)['demos'] == [] and reads == [path]
    demo(path, b'y')
    catalog.refresh()
    assert finish(catalog)['players'][0]['id'] == '76561198244754626'
    root.rename(tmp_path / 'offline')
    catalog.refresh()
    assert finish(catalog)['demos'] == []
    (tmp_path / 'offline').rename(root)
    catalog.refresh()
    assert finish(catalog)['demos'][0]['paths'] == [str(path)]
    assert reads == [path, path]


def test_file_changed_during_scan_is_not_selectable(tmp_path, monkeypatch):
    path = tmp_path / 'capture.dem'
    demo(path, b'a')

    def append_during_read(source):
        with source.open('ab') as recording:
            recording.write(b'another packet')
        return {'76561198244754626': 'player'}

    monkeypatch.setattr(demo_catalog, 'read_roster', append_during_read)
    catalog = DemoCatalog(tmp_path / 'data')
    catalog.change_roots([str(tmp_path)])
    result = finish(catalog)
    assert result['demos'] == result['players'] == []
    assert len(result['errors']) == 1


def test_desk_summary_deduplicates_and_preserves_unknown(tmp_path,monkeypatch):
    catalog = DemoCatalog(tmp_path/'data')
    monkeypatch.setattr(demo_catalog.jobs, 'DATA', catalog.data)
    catalog.state = {'roots': ['/examples'], 'files': {'a.dem': {'hash': 'a'}, 'copy.dem': {'hash':'a'}, 'b.dem':{'hash':'b'}}}
    assert catalog.summary() == {'roots':1,'demos':2,'errors':0,'scanning':False,'pending':2}
    jid = demo_catalog.jobs.create('a','a.dem','/examples/a.dem',{})
    demo_catalog.jobs.update(jid['id'], status='partial', result='/examples/report.json')
    assert catalog.summary()['pending'] == 1
    catalog.scanning = True
    assert catalog.summary()['pending'] is None
    catalog.scanning = False
    catalog.state['files']['b.dem']['offline'] = True
    assert catalog.summary()['demos'] == 1 and catalog.summary()['pending'] is None

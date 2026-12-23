import copy
from concurrent.futures import ThreadPoolExecutor
from threading import Barrier
from time import sleep

import pytest
from backend.services import browser_report, results
from backend.services.browser_report import accepts_gzip, pack_preview


def test_browser_transport_preserves_missing_fields_and_nested_metadata():
    rows = [
        {'metric_id':'kills','definition':{'title':'击杀'},'scope':{'player_id':'1'},'value':0},
        {'metric_id':'kills','definition':{'title':'击杀'},'scope':{'player_id':'2'},'value':None},
        {'metric_id':'kills','definition':None,'scope':{},'method':'alternative'},
    ]
    preview = {'modules':{'basic_stats':{'metrics':rows, 'details':{'version':'old'}}}}
    old = copy.deepcopy(preview)
    packed = pack_preview(preview)
    module = packed['modules']['basic_stats']
    decoded = [{**module['metric_templates'][index], **rest} for index, rest in module['metrics']]
    assert len(module['metric_templates']) == 2 and decoded == rows
    assert preview == old


def test_gzip_negotiation_respects_explicit_exclusions():
    assert accepts_gzip('br, gzip; q=0.5') and accepts_gzip('*')
    assert not accepts_gzip('gzip;q=0, *;q=1')
    assert not accepts_gzip('gzip;q=bad') and not accepts_gzip('')


@pytest.mark.parametrize('read', [results._read, browser_report._encoded])
def test_concurrent_cold_report_requests_share_one_version(read, tmp_path, monkeypatch):
    path = tmp_path/'result.json'
    path.write_text('{"modules": {}}')
    key = str(path), path.stat().st_mtime_ns, path.stat().st_size
    ready = Barrier(4)
    original = results.read_json

    def slow_read(filename):
        sleep(0.03)  # Give overlapping requests a chance to encounter a cold cache.
        return original(filename)

    def request(_):
        ready.wait(timeout=5)
        return read(*key)

    monkeypatch.setattr(results, 'read_json', slow_read)
    with ThreadPoolExecutor(max_workers=4) as pool:
        reports = list(pool.map(request, range(4)))
    assert all(report is reports[0] for report in reports)
    path.write_text('{"modules": {}, "version": 2}')
    assert read(str(path), path.stat().st_mtime_ns, path.stat().st_size) != reports[0]

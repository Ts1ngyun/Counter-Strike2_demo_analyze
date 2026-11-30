import copy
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

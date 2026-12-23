import hashlib
import json
from pathlib import Path

import pytest
from fastapi import HTTPException
from fastapi.testclient import TestClient

from backend.main import app
from backend.routers import demo_edits

client = TestClient(app)
JID = '1' * 32
ENDPOINT = '/api/jobs/' + JID + '/demo-edits'


@pytest.fixture
def source(tmp_path, monkeypatch):
    src = tmp_path / 'match.dem'
    src.write_bytes(b'original recording')
    job = {'source': str(src), 'demo_hash': hashlib.sha256(src.read_bytes()).hexdigest()}
    monkeypatch.setattr(demo_edits.jobs, 'get', lambda jid: job if jid == JID else None)
    monkeypatch.setattr(demo_edits, 'DATA', tmp_path)
    monkeypatch.setattr(demo_edits, 'WRITER', Path(__file__))
    return src


def test_verified_export_and_repeat_download(source, monkeypatch):
    calls = []
    def sky(args):
        _, input_file, output_file, color = args
        assert input_file != source
        output_file.write_bytes(input_file.read_bytes() + color.encode())
        calls.append(color)
        return {'sky_snapshots': 3}
    monkeypatch.setattr(demo_edits, 'run_writer', sky)
    one = client.post(ENDPOINT, json={'sky': 'off'})
    two = client.post(ENDPOINT, json={'sky': 'off'})
    assert one.status_code == two.status_code == 200
    assert one.json() == two.json() and one.json()['sky_snapshots'] == 3
    assert calls == ['off']
    response = client.get(one.json()['url'])
    assert response.content == b'original recordingoff'
    assert response.headers['content-disposition'].endswith(one.json()['filename'] + '"')
    assert source.read_bytes() == b'original recording'


def test_changed_source_and_partial_writer_output_are_never_published(source, monkeypatch):
    def fail(args):
        args[2].write_bytes(b'partial')
        raise HTTPException(422, 'failed verification')
    monkeypatch.setattr(demo_edits, 'run_writer', fail)
    assert client.post(ENDPOINT, json={'sky': '123456'}).status_code == 422
    assert source.read_bytes() == b'original recording'
    source.write_bytes(b'replaced')
    assert client.post(ENDPOINT, json={'sky': 'off'}).status_code == 409
    assert not list((source.parent / 'demo-edits').rglob('*.dem'))


@pytest.mark.parametrize('edit', [{}, {'sky': 'invalid'}, {'weapon': {
    'steam_id': '1' * 17, 'definition': 7, 'stickers': [0, 0, 0, 0, 0]}}])
def test_reject_invalid_edits(edit):
    assert client.post(ENDPOINT, json=edit).status_code == 422


FIRST = dict(steam_id='1' * 17, definition=7, paint=282, stickers=[76, 0, 0, 0, 0])
SECOND = dict(steam_id='2' * 17, definition=9, paint=344, stickers=[0, 0, 0, 0, 0])


def fake_writer(args, report=None):
    if args[0] == '--sky':
        _, src, dst, tint = args
        dst.write_bytes(src.read_bytes() + tint.encode())
        return {'sky_snapshots': 4}
    request = json.loads(args[1].read_text())
    target, = request['passes']
    item, = target['items']
    definition = item['definition_index']
    Path(request['output_dem']).write_bytes(Path(request['input_dem']).read_bytes() + bytes([definition]))
    slots = sum(bool(x) for x in item['stickers'])
    placements = [dict(steam_id64=target['steam_id64'], definition_index=definition,
                       first_active_tick=tick) for tick in (-1, 120)] if slots else []
    return dict(ok=True, weapon_count=2 if item['paint_kit'] else 0, sticker_slot_count=2*slots,
                missing_sticker_slot_count=0, resolved_sticker_placements=placements)


def test_distinct_rules_and_sky_publish_one_file(source, monkeypatch):
    monkeypatch.setattr(demo_edits, 'run_writer', fake_writer)
    result = client.post(ENDPOINT, json={'weapons': [FIRST, SECOND], 'sky': 'off'})
    assert result.status_code == 200
    data = result.json()
    assert data['weapons'] == 4 and data['stickers'] == 2 and data['sky_snapshots'] == 4
    assert [r['active_tick'] for r in data['rules']] == [120, None]
    assert [r['steam_id'] for r in data['rules']] == [FIRST['steam_id'], SECOND['steam_id']]
    content = client.get(data['url']).content
    assert content == b'original recording\x07\x09off'
    assert data['sha256'] == hashlib.sha256(content).hexdigest() and data['size_bytes'] == len(content)
    assert len(list((source.parent / 'demo-edits').rglob('*.dem'))) == 1
    assert source.read_bytes() == b'original recording'


def test_single_rule_legacy_and_new_form_share_cache(source, monkeypatch):
    monkeypatch.setattr(demo_edits, 'run_writer', fake_writer)
    stickers_only = dict(FIRST, paint=0)
    result = client.post(ENDPOINT, json={'weapon': stickers_only, 'sky': 'ab34ff'}).json()
    assert result['weapons'] == 0 and result['stickers'] == 2
    monkeypatch.setattr(demo_edits, 'run_writer', lambda *_: pytest.fail('Unexpected rewrite'))
    params = {'weapons': [stickers_only], 'sky': 'AB34FF'}
    assert client.post(ENDPOINT, json=params).json() == result
    source.write_bytes(b'replaced')
    assert client.post(ENDPOINT, json=params).status_code == 409


@pytest.mark.parametrize('bad_report', [
    {}, {'weapon_count': 0}, {'missing_sticker_slot_count': 1}, {'sticker_slot_count': 1},
    {'resolved_sticker_placements': [dict(steam_id64=SECOND['steam_id'], definition_index=9,
                                         first_active_tick=10)] * 2},
])
def test_later_failed_rule_publishes_nothing(source, monkeypatch, bad_report):
    def partial(args, report):
        result = fake_writer(args, report)
        if result['sticker_slot_count']:
            result.update(bad_report)
            return result if bad_report else {}
        return result
    monkeypatch.setattr(demo_edits, 'run_writer', partial)
    result = client.post(ENDPOINT, json={'weapons': [SECOND, FIRST]})
    assert result.status_code == 422 and '规则 2' in result.json()['detail']
    assert not list((source.parent / 'demo-edits').rglob('*.dem'))
    assert source.read_bytes() == b'original recording'


@pytest.mark.parametrize('edit', [
    {'weapon': FIRST, 'weapons': [SECOND]},
    {'weapons': [FIRST, dict(SECOND, definition=7)]},
    {'weapons': [dict(FIRST, definition=id_) for id_ in [7, 9, 16, 60, 61]]},
])
def test_reject_ambiguous_or_excessive_rules(edit):
    assert client.post(ENDPOINT, json=edit).status_code == 422


@pytest.mark.parametrize('damage', ['receipt', 'same_size', 'deleted'])
def test_damaged_cache_blocks_download_then_repairs(source, monkeypatch, damage):
    monkeypatch.setattr(demo_edits, 'run_writer', fake_writer)
    params = {'sky': 'off'}
    result = client.post(ENDPOINT, json=params).json()
    path, = (source.parent / 'demo-edits').rglob('*.dem')
    if damage == 'receipt':
        path.with_name('receipt.json').write_text('{')
    elif damage == 'same_size':
        path.write_bytes(b'!' * path.stat().st_size)
    else:
        path.unlink()
    assert client.get(result['url']).status_code in (404, 409)
    assert client.post(ENDPOINT, json=params).json() == result
    assert client.get(result['url']).content == b'original recordingoff'


@pytest.mark.parametrize('count', [0, True, '1', None])
def test_malformed_sky_receipt_is_not_published(source, monkeypatch, count):
    monkeypatch.setattr(demo_edits, 'run_writer', lambda args: {'sky_snapshots': count})
    assert client.post(ENDPOINT, json={'sky': 'off'}).status_code == 422


def test_success_report_without_output_is_not_published(source, monkeypatch):
    monkeypatch.setattr(demo_edits, 'run_writer', lambda args: {'sky_snapshots': 1})
    assert client.post(ENDPOINT, json={'sky': 'off'}).status_code == 422
    assert not list((source.parent / 'demo-edits').rglob('receipt.json'))


def test_writer_upgrade_gets_distinct_copy(source, monkeypatch):
    writer = source.with_name('writer')
    monkeypatch.setattr(demo_edits, 'WRITER', writer)
    monkeypatch.setattr(demo_edits, 'run_writer', fake_writer)
    writer.write_bytes(b'first version')
    first = client.post(ENDPOINT, json={'sky': 'off'}).json()
    writer.write_bytes(b'second version')
    second = client.post(ENDPOINT, json={'sky': 'off'}).json()
    assert first['url'] != second['url']
    assert client.get(first['url']).content == client.get(second['url']).content == b'original recordingoff'

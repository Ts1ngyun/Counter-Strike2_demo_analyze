import hashlib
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
    'steam_id': '76561198191616018', 'definition': 7, 'stickers': [0, 0, 0, 0, 0]}}])
def test_reject_invalid_edits(edit):
    assert client.post(ENDPOINT, json=edit).status_code == 422

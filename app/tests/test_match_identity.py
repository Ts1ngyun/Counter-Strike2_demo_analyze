from concurrent.futures import ThreadPoolExecutor
from backend.core import jobs
from backend import main
import asyncio
import io
import sqlite3
import pytest
from starlette.datastructures import UploadFile


def test_analysis_versions_share_one_match(tmp_path, monkeypatch):
    monkeypatch.setattr(jobs, 'DATA', tmp_path)
    digest = 'a' * 64
    def create(index):
        return jobs.create(digest, f'renamed-{index}.dem', tmp_path/'same.dem', {'version': index})
    with ThreadPoolExecutor(max_workers=4) as pool:
        versions = list(pool.map(create, range(12)))
    assert len(jobs.list_matches()) == 1
    assert jobs.list_matches()[0]['analysis_count'] == 12
    assert len(jobs.list_jobs()) == 12
    jobs.update(versions[0]['id'], status='partial')
    assert jobs.list_matches()[0]['id'] == versions[0]['id']


def test_unknown_identity_is_not_merged(tmp_path, monkeypatch):
    monkeypatch.setattr(jobs, 'DATA', tmp_path)
    for _ in range(2):
        jobs.create(None, 'same.dem', tmp_path/'missing.dem', {})
    assert len(jobs.list_matches()) == 2


def test_backfill_retains_job_links(tmp_path, monkeypatch):
    monkeypatch.setattr(jobs, 'DATA', tmp_path)
    job = jobs.create('b'*64, 'match.dem', tmp_path/'match.dem', {})
    with jobs.connect() as con:
        con.executescript('''
            DROP TRIGGER register_match;
            DROP TABLE match_jobs;
            DROP TABLE matches;
            PRAGMA user_version = 0;
        ''')
    # Before the match library existed, the row lived only in jobs.
    (tmp_path/'migrations'/'before-match-index.sqlite').unlink()
    assert jobs.list_matches()[0]['id'] == job['id']
    assert jobs.get(job['id'])['filename'] == 'match.dem'
    backup = tmp_path/'migrations'/'before-match-index.sqlite'
    con = sqlite3.connect(backup)
    try:
        assert con.execute('SELECT id FROM jobs').fetchone() == (job['id'],)
    finally:
        con.close()
    # Normal lookups should work while another connection holds a WAL writer lock.
    with jobs.connect() as con:
        con.execute('BEGIN IMMEDIATE')
        assert jobs.get(job['id'])['id'] == job['id']


def test_interrupted_upload_leaves_no_match_and_can_retry(tmp_path, monkeypatch):
    monkeypatch.setattr(jobs, 'DATA', tmp_path)
    monkeypatch.setattr(main, 'DATA', tmp_path)
    class Interrupted(UploadFile):
        reads = 0
        async def read(self, size=-1):
            self.reads += 1
            if self.reads > 1:
                raise ConnectionError('client disconnected')
            return b'PBDEMS2\0' + b'\0' * 32
    with pytest.raises(ConnectionError):
        asyncio.run(main.upload(Interrupted(io.BytesIO(), filename='same.dem'), '{"modules":["basic_stats"]}', 'reuse'))
    assert jobs.list_matches() == []
    assert not list((tmp_path/'uploads').glob('*.part'))
    asyncio.run(main.upload(UploadFile(io.BytesIO(b'PBDEMS2\0'+b'\0'*32), filename='same.dem'), '{"modules":["basic_stats"]}', 'reuse'))
    assert len(jobs.list_matches()) == 1


def test_interrupted_old_backup_does_not_block_a_verified_replacement(tmp_path, monkeypatch):
    monkeypatch.setattr(jobs, 'DATA', tmp_path)
    job = jobs.create('b'*64, 'match.dem', tmp_path/'match.dem', {})
    with jobs.connect() as con:
        con.executescript('DROP TRIGGER register_match; DROP TABLE matches; DROP TABLE match_jobs; PRAGMA user_version=0;')
    existing = tmp_path/'migrations'/'before-match-index.sqlite'
    existing.write_bytes(b'incomplete legacy backup')
    assert jobs.list_matches()[0]['id'] == job['id']
    verified, = existing.parent.glob('before-match-index-*.sqlite')
    with sqlite3.connect(verified) as con:
        assert con.execute('SELECT id FROM jobs').fetchone() == (job['id'],)
    assert existing.read_bytes() == b'incomplete legacy backup'

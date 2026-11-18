from concurrent.futures import ThreadPoolExecutor
from threading import Event

import pytest

from backend.core import jobs


@pytest.fixture
def job_store(tmp_path, monkeypatch):
    monkeypatch.setattr(jobs, 'DATA', tmp_path)
    monkeypatch.setenv('CS2_WORKERS', '1')
    return lambda: jobs.create('a' * 64, 'match.dem', tmp_path/'match.dem', {})['id']


def test_concurrent_claim_and_queued_cancel(job_store):
    cancelled, pending = job_store(), job_store()
    jobs.cancel(cancelled)
    with ThreadPoolExecutor(max_workers=2) as pool:
        claims = list(pool.map(lambda _: jobs.claim_next(), range(2)))
    assert claims.count(pending) == 1
    assert claims.count(None) == 1
    assert jobs.get(cancelled)['status'] == 'cancelled'


def test_running_cancel_blocks_result_publication_without_resetting_grace_period(job_store):
    jid = job_store()
    assert jobs.claim_next() == jid
    jobs.cancel(jid)
    marker = jobs.cancel_path(jid)
    marker_time = marker.stat().st_mtime_ns
    jobs.cancel(jid)
    assert marker.stat().st_mtime_ns == marker_time
    with pytest.raises(InterruptedError):
        jobs.publish_result(jid, 'succeeded', 'ready', 'result.json', None)
    assert jobs.get(jid)['result'] is None


def test_scheduler_continues_after_spawn_error_and_preserves_completed_job_on_close(job_store, monkeypatch):
    first, second = job_store(), job_store()
    completed = Event()

    class Process:
        exitcode = 0

        def __init__(self, target, args, daemon):
            self.jid = args[0]

        def start(self):
            if self.jid == first:
                raise OSError('unavailable')
            jobs.update(self.jid, status='partial', result='result.json')
            completed.set()

        def is_alive(self):
            return False

        def join(self):
            pass

        def close(self):
            pass

    monkeypatch.setattr(jobs.multiprocessing, 'get_context', lambda _: type('Spawn', (), {'Process': Process}))
    scheduler = jobs.Scheduler()
    scheduler.start()
    try:
        assert completed.wait(5)
    finally:
        scheduler.close()
    assert jobs.get(first)['status'] == 'failed'
    assert jobs.get(second)['status'] == 'partial'
    assert jobs.get(second)['result'] == 'result.json'

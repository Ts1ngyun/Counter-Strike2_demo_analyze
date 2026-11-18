import os

from backend.core import jobs
from backend.services.demo_directory import DemoDirectory


def finish(service):
    service.worker.join(10)
    assert not service.worker.is_alive()
    return service.status()


def test_restart_recurses_skips_unchanged_and_reuses_copies(tmp_path, monkeypatch):
    data = tmp_path / 'cache'
    monkeypatch.setattr(jobs, 'DATA', data)
    root = tmp_path / 'matches'
    sub = root / 'season'
    sub.mkdir(parents=True)
    demo = sub / 'one.DEM'
    original = b'PBDEMS2\0' + bytes(32)
    demo.write_bytes(original)
    (root / 'other.txt').write_text('ignore')
    if os.name != 'nt':
        (root / 'shortcut').symlink_to(root, target_is_directory=True)
    service = DemoDirectory(data)
    service.start(root)
    assert finish(service)['imported'] == 1
    service.close()
    restarted = DemoDirectory(data)
    (root / 'copy.dem').write_bytes(original)
    restarted.start()
    report = finish(restarted)
    assert (report['imported'], report['unchanged'], report['failed']) == (1, 1, 0)
    assert len(jobs.list_jobs()) == 1
    demo.write_bytes(original + b'new')
    restarted.start()
    assert finish(restarted)['imported'] == 1
    assert len(jobs.list_jobs()) == 2
    assert demo.is_file()


def test_invalid_demo_retried_and_offline_folder_reported(tmp_path, monkeypatch):
    data = tmp_path / 'cache'
    monkeypatch.setattr(jobs, 'DATA', data)
    root = tmp_path / 'matches'
    root.mkdir()
    demo = root / 'broken.dem'
    demo.write_bytes(bytes(20))
    service = DemoDirectory(data)
    service.start(root)
    assert finish(service)['failed'] == 1
    demo.write_bytes(b'PBDEMS2\0' + bytes(32))
    service.start()
    assert finish(service)['imported'] == 1
    root.rename(tmp_path / 'offline')
    service.start()
    assert finish(service)['failed'] == 1
    assert not list((data/'uploads').glob('*.part'))


def test_picker_cancel_preserves_source_and_disconnect_stops_reopen(tmp_path, monkeypatch):
    from backend.services import demo_directory

    root = tmp_path / 'matches'
    root.mkdir()
    svc = DemoDirectory(tmp_path/'cache')
    monkeypatch.setattr(demo_directory, 'pick_directory', lambda: str(root))
    svc.choose()
    assert finish(svc)['directory'] == str(root)
    monkeypatch.setattr(demo_directory, 'pick_directory', lambda: '')
    svc.choose()
    assert svc.status()['directory'] == str(root)
    svc.disconnect()
    reopened = DemoDirectory(svc.data)
    reopened.start()
    assert not reopened.directory() and reopened.worker is None

import sqlite3
from concurrent.futures import ThreadPoolExecutor
from contextlib import closing
from backend.routers import profiles


def test_concurrent_old_archive_upgrade_keeps_rows_and_backup(tmp_path, monkeypatch):
    monkeypatch.setattr(profiles, 'DATA', tmp_path)
    with closing(profiles.connect()) as seed:
        seed.execute('ALTER TABLE entries DROP COLUMN summary')
        seed.execute("INSERT INTO profiles VALUES('p','archive','notes',1)")
        seed.execute("INSERT INTO entries VALUES('e','p','hash','123','j',1,3,'sig','{}',0)")
        seed.execute("INSERT INTO revisions VALUES('e',2,1,'{}')")
        seed.commit()
        def read(_):
            with closing(profiles.connect()) as db:
                return db.execute('SELECT revision,summary FROM entries').fetchone()[:]
        with ThreadPoolExecutor(4) as pool:
            assert list(pool.map(read, range(8))) == [(3,None)] * 8
    backup, = (tmp_path/'migrations').glob('*.sqlite')
    with closing(sqlite3.connect(backup)) as old:
        assert 'summary' not in [r[1] for r in old.execute('PRAGMA table_info(entries)')]
        assert old.execute('SELECT revision FROM revisions').fetchone() == (2,)
        assert old.execute('SELECT note FROM profiles').fetchone() == ('notes',)

"""Publish a verified SQLite backup while the caller holds the database write lock."""
from contextlib import closing
from pathlib import Path
import sqlite3
import uuid


def backup_before_migration(database: Path, target: Path):
    target.parent.mkdir(parents=True, exist_ok=True)
    if target.exists():
        target = target.with_stem(target.stem + '-' + uuid.uuid4().hex)
    temporary = target.with_suffix('.' + uuid.uuid4().hex + '.part')
    try:
        with closing(sqlite3.connect(database.as_uri() + '?mode=ro', uri=True)) as source:
            with closing(sqlite3.connect(temporary)) as destination:
                source.backup(destination)
                if destination.execute('PRAGMA quick_check').fetchone()[0] != 'ok':
                    raise sqlite3.DatabaseError('Backup integrity check failed')
        temporary.replace(target)
    finally:
        temporary.unlink(missing_ok=True)

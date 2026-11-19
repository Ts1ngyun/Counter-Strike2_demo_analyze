"""Check recorded counts against Parquet footers without decoding playback rows."""
from functools import lru_cache
from pathlib import Path

import pyarrow.parquet as parquet

from .common import read_json


@lru_cache(maxsize=4096)
def _row_count(path: Path, size: int, modified_ns: int) -> int:
    return parquet.read_metadata(path).num_rows


def replay_gaps(root: Path, demo: dict) -> list[str]:
    if not root.is_dir():
        return ['player_states', 'events']
    counts = demo.get('event_inventory', {}).get('counts')
    expected = {'player_states': demo.get('state_rows'), 'events': sum(counts.values()) if counts is not None else None}
    missing = []
    for table, total in expected.items():
        if total is None:
            continue
        try:
            rows = 0
            for path in (root/table).glob('*.parquet'):
                stat = path.stat()
                rows += _row_count(path, stat.st_size, stat.st_mtime_ns)
            if rows == total:
                continue
        except (OSError, ValueError):
            pass
        missing.append(table)
    return missing


def reusable_facts(root: Path) -> bool:
    if not all((root/name).is_file() for name in ('complete.json', 'demos.json', 'capabilities.json', 'fields.json')):
        return False
    try:
        return not replay_gaps(root, read_json(root/'demos.json'))
    except (OSError, ValueError):
        return False

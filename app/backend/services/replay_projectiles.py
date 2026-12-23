"""Observed projectile entities from the original demo, cached independently of analysis facts."""
import importlib.metadata
import os
from pathlib import Path
import subprocess
import sys
from threading import Lock
import uuid

import numpy as np
import pandas as pd
import pyarrow as pa
import pyarrow.parquet as pq

from ..core.common import APP, hash_file

_CACHE_VERSION = 1
_PARSER_VERSION = importlib.metadata.version('demoparser2')
_DECODE_LOCK = Lock()
_TRACK_SCHEMA = pa.schema([
    ('tick', pa.int32()), ('entity_id', pa.int32()), ('track', pa.int32()),
    ('grenade_type', pa.string()), ('thrower_id', pa.string()),
    ('x', pa.float32()), ('y', pa.float32()), ('z', pa.float32()),
])
_SAMPLE_STEP = 4
_MAX_SAMPLES = 20000


def observations(raw):
    """Split reused entity slots and discard inventory grenades without projectile geometry."""
    columns = ['tick', 'grenade_entity_id', 'grenade_type', 'steamid', 'x', 'y', 'z']
    if raw.empty:
        return pa.Table.from_batches([], schema=_TRACK_SCHEMA)
    rows = raw.loc[raw.grenade_type.str.endswith('Projectile', na=False), columns].copy()
    rows = rows.loc[np.isfinite(rows[['x', 'y', 'z']]).all(axis=1)].copy()
    rows = rows.dropna(subset=['tick', 'grenade_entity_id']).rename(columns={'grenade_entity_id': 'entity_id'})
    # Older parser versions can report the owner as a float; it cannot represent a 64-bit SteamID.
    owners = rows.pop('steamid')
    if pd.api.types.is_float_dtype(owners):
        owners = owners.where(owners.abs() < 2**53)
    rows['thrower_id'] = owners.astype('UInt64').replace(0, pd.NA).astype('string')
    rows = rows.drop_duplicates().sort_values(['entity_id', 'tick'])
    rows = rows.loc[~rows.duplicated(['entity_id', 'tick'], keep=False)].copy()
    owner = rows.thrower_id.fillna('')
    start = (rows.entity_id.ne(rows.entity_id.shift()) | rows.tick.diff().ne(1)
             | rows.grenade_type.ne(rows.grenade_type.shift()) | owner.ne(owner.shift(fill_value='')))
    rows['track'] = start.to_numpy(dtype=np.int32).cumsum(dtype=np.int32)
    rows = rows.sort_values('tick')
    return pa.Table.from_pandas(rows, schema=_TRACK_SCHEMA, preserve_index=False)


def _source_state(source):
    stat = source.stat()
    return stat.st_size, stat.st_mtime_ns, stat.st_ino


def _extract(source, digest, output):
    """Runs in a worker so the web server can release all native parser memory after reading."""
    from demoparser2 import DemoParser
    before = _source_state(source)
    if hash_file(source) != digest:
        return 2
    table = observations(DemoParser(str(source)).parse_grenades())
    if _source_state(source) != before:
        return 2
    pq.write_table(table, output, compression='zstd', row_group_size=16384)
    return 0


def _populate(source, digest, cache):
    if not source or not Path(source).is_file():
        return 'source_unavailable'
    temp = cache.with_name(f'.{cache.name}.{uuid.uuid4().hex}.tmp')
    try:
        cache.parent.mkdir(parents=True, exist_ok=True)
        completed = subprocess.run(
            [sys.executable, '-m', 'backend.services.replay_projectiles', str(source), digest, str(temp)],
            cwd=APP, stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL,
            stderr=subprocess.DEVNULL, timeout=240, check=False,
        )
        if completed.returncode == 2:
            return 'source_mismatch'
        if completed.returncode != 0:
            return 'decode_failed'
        os.replace(temp, cache)
    except subprocess.TimeoutExpired:
        return 'decode_failed'
    except OSError:
        return 'cache_unavailable'
    finally:
        temp.unlink(missing_ok=True)
    return None


def round_tracks(cache, lo, hi):
    rows = pq.read_table(cache, filters=[('tick', '>=', lo), ('tick', '<=', hi)]).to_pandas()
    if rows.empty:
        return []
    grouped = rows.groupby('track', sort=False).tick
    first, last = grouped.transform('min'), grouped.transform('max')
    # Every returned point was actually recorded. Include boundaries after clipping to this round.
    step = max(_SAMPLE_STEP, (len(rows) + _MAX_SAMPLES - 1) // _MAX_SAMPLES)
    kept = rows.loc[((rows.tick - first) % step == 0) | rows.tick.eq(last)]
    if len(kept) > _MAX_SAMPLES * 2:
        raise OverflowError('Too many projectile runs in this round')
    tracks = []
    for _, group in kept.groupby('track', sort=False):
        group = group.sort_values('tick')
        head = group.iloc[0]
        tracks.append({'entity_id': int(head.entity_id), 'grenade_type': str(head.grenade_type),
                       'thrower_id': None if pd.isna(head.thrower_id) else str(head.thrower_id),
                       'samples': [[int(t), x, y, z] for t, x, y, z in
                                   group[['tick', 'x', 'y', 'z']].itertuples(index=False, name=None)]})
    return tracks


def projectile_replay(data, digest, source, lo, hi):
    meta = {'parser_version': _PARSER_VERSION, 'semantics': 'observed_projectile_entity_positions'}
    if not isinstance(digest, str) or len(digest) != 64 or any(c not in '0123456789abcdef' for c in digest):
        return {**meta, 'status': 'unavailable', 'reason': 'source_mismatch', 'tracks': []}
    cache = data / 'replay' / 'projectiles' / f'v{_CACHE_VERSION}-{_PARSER_VERSION}' / f'{digest}.parquet'
    # Readers see only complete files. Multiple overlapping UI requests share the first decode.
    for repair in (False, True):
        if repair or not cache.exists():
            with _DECODE_LOCK:
                if repair or not cache.exists():
                    reason = _populate(source, digest, cache)
                    if reason:
                        return {**meta, 'status': 'unavailable', 'reason': reason, 'tracks': []}
        try:
            return {**meta, 'status': 'ready', 'tracks': round_tracks(cache, lo, hi)}
        except OverflowError:
            return {**meta, 'status': 'unavailable', 'reason': 'round_too_dense', 'tracks': []}
        except (OSError, pa.ArrowInvalid):
            continue
    return {**meta, 'status': 'unavailable', 'reason': 'cache_unavailable', 'tracks': []}


if __name__ == '__main__':
    sys.exit(_extract(Path(sys.argv[1]), sys.argv[2], Path(sys.argv[3])))

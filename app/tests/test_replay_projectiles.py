import hashlib
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
import threading

import pandas as pd
import pyarrow.parquet as pq
from backend.services import replay_projectiles as projectiles


def sample(tick, entity_id=54, kind='CFlashbangProjectile', owner=76561199800092351, x=None):
    return dict(tick=tick, grenade_entity_id=entity_id, grenade_type=kind, steamid=owner,
                x=float(tick if x is None else x), y=25., z=60.)


def test_native_runs_exclude_inventory_and_split_ambiguous_or_reused_slots(tmp_path):
    rows = [sample(t) for t in range(10, 22)]
    rows += [sample(22, kind='CHEGrenadeProjectile'), sample(23, kind='CHEGrenadeProjectile', owner=0)]
    rows += [sample(16), sample(18, x=101), sample(12, entity_id=55, kind='CFlashbang')]
    rows += [sample(12, entity_id=56, x=float('nan')), sample(35, owner=76561199800092352)]
    path = tmp_path/'cache.parquet'
    pq.write_table(projectiles.observations(pd.DataFrame(rows)), path)
    tracks = projectiles.round_tracks(path, 11, 35)
    assert [t['entity_id'] for t in tracks] == [54] * 5
    assert [[s[0] for s in t['samples']] for t in tracks] == [[11, 15, 17], [19, 21], [22], [23], [35]]
    assert tracks[2]['grenade_type'] == 'CHEGrenadeProjectile'
    assert [t['thrower_id'] for t in tracks] == ['76561199800092351']*3 + [None, '76561199800092352']
    assert projectiles.round_tracks(path, 99, 100) == []


def test_floating_owner_does_not_invent_a_steamid(tmp_path):
    path = tmp_path/'cache.parquet'
    frame = pd.DataFrame([sample(10)]).astype({'steamid': 'float64'})
    pq.write_table(projectiles.observations(frame), path)
    assert projectiles.round_tracks(path, 0, 100)[0]['thrower_id'] is None


def test_cache_is_atomic_repaired_and_reusable_offline(tmp_path, monkeypatch):
    source = tmp_path/'user.dem'
    source.write_bytes(b'demo')
    digest = hashlib.sha256(b'demo').hexdigest()
    calls = []
    lock = threading.Lock()

    def fake_decoder(args, **kwargs):
        with lock:
            calls.append(1)
        target = Path(args[-1])
        assert target.suffix == '.tmp'
        table = projectiles.observations(pd.DataFrame([sample(i) for i in range(4, 13)]))
        pq.write_table(table, target)

        class Done:
            returncode = 0
        return Done()

    monkeypatch.setattr(projectiles.subprocess, 'run', fake_decoder)
    def read(_=None):
        return projectiles.projectile_replay(tmp_path, digest, source, 4, 9)
    with ThreadPoolExecutor(max_workers=4) as pool:
        results = list(pool.map(read, range(4)))
    assert len(calls) == 1 and all(r['status'] == 'ready' for r in results)
    assert results[0]['tracks'][0]['samples'][-1][0] == 9
    cache = next((tmp_path/'replay').rglob('*.parquet'))
    cache.write_bytes(b'interrupted')
    assert read()['status'] == 'ready' and len(calls) == 2
    source.unlink()
    assert read() == results[0] and len(calls) == 2


def test_changed_source_and_native_decode_error_are_reported(tmp_path):
    source = tmp_path/'changed.dem'
    source.write_bytes(b'invalid demo source')
    get = lambda digest: projectiles.projectile_replay(tmp_path, digest, source, 1, 20)
    assert get('a' * 64)['reason'] == 'source_mismatch'
    assert get(hashlib.sha256(source.read_bytes()).hexdigest())['reason'] == 'decode_failed'
    assert not list((tmp_path/'replay').rglob('*.parquet'))
    assert not list((tmp_path/'replay').rglob('*.tmp'))

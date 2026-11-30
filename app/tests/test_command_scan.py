import pytest
import pyarrow.parquet as parquet
from backend.adapters.demo import container


def test_command_batches_commit_only_after_complete_scan(tmp_path, monkeypatch):
    monkeypatch.setattr(container,'COMMAND_BATCH',2)
    path = tmp_path/'short.dem'
    path.write_bytes(b'PBDEMS2\0'+bytes(8)+bytes([1,1,0,1,2,0,0,3,0]))
    out = tmp_path/'commands'
    meta = container.scan(path,out)
    assert meta['command_count'] == 3
    table = out/'0000.parquet'
    assert parquet.read_table(table)['tick'].to_pylist() == [1,2,3]
    assert parquet.read_metadata(table).num_row_groups == 2
    def cancel():
        raise InterruptedError()
    with pytest.raises(InterruptedError):
        container.scan(path,out,cancel)
    assert list(out.iterdir()) == [table]
    assert parquet.read_table(table)['sequence'].to_pylist() == [0,1,2]

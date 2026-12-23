"""PBDEMS2 framing only, not a replacement for entity decoding."""
import mmap, struct
from pathlib import Path
from tempfile import NamedTemporaryFile
import pyarrow as pa
import pyarrow.parquet as pq
import snappy

def varint(buf,pos):
    v=0
    for s in range(0,70,7):
        if pos>=len(buf): raise ValueError('截断 varint')
        b=buf[pos];pos+=1;v|=(b&127)<<s
        if b<128:return v,pos
    raise ValueError('非法 varint')

def fields(buf):
    p=0
    while p<len(buf):
        tag,p=varint(buf,p);n,w=tag>>3,tag&7
        if w==0:v,p=varint(buf,p)
        elif w in (1,5):
            size=8 if w==1 else 4; v=buf[p:p+size]; p+=size
        elif w==2:
            size,p=varint(buf,p);v=buf[p:p+size];p+=size
        else:raise ValueError('不支持的 protobuf wire')
        if p>len(buf):raise ValueError('截断 protobuf')
        yield n,w,v

COMMAND_BATCH = 8192
# FileInfo is a small metadata protobuf. Bound this separate allocation even
# when the file contains large packet bodies, which are skipped by this scan.
MAX_FILE_INFO = 16 * 1024 * 1024
COMMAND_SCHEMA = pa.schema([(key, pa.int64()) for key in
    ('sequence','tick','command_id','offset','body_offset','stored_bytes')] + [('compressed', pa.bool_())])


def file_info(buf, start, size, compressed):
    if size > MAX_FILE_INFO:
        raise ValueError('FileInfo metadata exceeds the 16 MiB decoding limit')
    body = buf[start:start+size]
    if compressed:
        unpacked, _ = varint(body, 0)
        if unpacked > MAX_FILE_INFO:
            raise ValueError('FileInfo metadata exceeds the 16 MiB decoding limit')
        body = snappy.decompress(body)
    info = {}
    for number, wire, value in fields(body):
        if number == 1 and wire == 5:
            info['playback_seconds'] = struct.unpack('<f', value)[0]
        if number == 2 and wire == 0:
            info['playback_ticks'] = value
    return info


def scan(path, out, cancel=lambda: None):
    out = Path(out)
    out.mkdir(parents=True, exist_ok=True)
    with NamedTemporaryFile(dir=out, suffix='.part', delete=False) as temp:
        staging = Path(temp.name)
    try:
        with open(path, 'rb') as stream, mmap.mmap(stream.fileno(), 0, access=mmap.ACCESS_READ) as data:
            if len(data) < 16 or data[:8] != b'PBDEMS2\0':
                raise ValueError('不是 PBDEMS2 demo')
            if any(off and not 16 <= off < len(data) for off in struct.unpack('<II',data[8:16])):
                raise ValueError('容器头偏移越界')
            with pq.ParquetWriter(staging, COMMAND_SCHEMA) as writer:
                rows, info = [], {}
                count = max_tick = 0
                pos = 16
                seen_stop = False
                while pos < len(data):
                    offset = pos
                    raw, pos = varint(data, pos)
                    tick, pos = varint(data, pos)
                    size, pos = varint(data, pos)
                    if pos + size > len(data):
                        raise ValueError(f'容器截断：命令偏移 {offset}')
                    tick = (tick & 0xffffffff) - (0x100000000 if tick & 0x80000000 else 0)
                    cmd, compressed = raw & ~64, bool(raw & 64)
                    rows.append(dict(sequence=count, tick=tick, command_id=cmd, offset=offset,
                                     body_offset=pos, stored_bytes=size, compressed=compressed))
                    if cmd == 0:
                        seen_stop = True
                    if cmd == 2:
                        info.update(file_info(data, pos, size, compressed))
                    max_tick = max(max_tick, tick)
                    count += 1
                    pos += size
                    if len(rows) == COMMAND_BATCH:
                        cancel()
                        writer.write_table(pa.Table.from_pylist(rows, schema=COMMAND_SCHEMA))
                        rows.clear()
                if not seen_stop:
                    raise ValueError('缺少 DEM_Stop：文件可能尚未录制完成或已截断')
                if rows:
                    writer.write_table(pa.Table.from_pylist(rows, schema=COMMAND_SCHEMA))
            cancel()
            staging.replace(out/'0000.parquet')
    finally:
        staging.unlink(missing_ok=True)
    return {**info, 'last_command_tick':max_tick, 'command_count':count, 'complete_container':True}

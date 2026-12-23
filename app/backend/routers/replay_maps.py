"""Serve read-only, operator-installed Awpy collision geometry to the local replay."""
import json
import os
import re
import struct
from pathlib import Path

from fastapi import APIRouter, HTTPException
from fastapi.responses import FileResponse

from ..core.common import DATA

router = APIRouter(prefix='/api/replay-maps')
MAX_MESH_BYTES = 96 * 1024 * 1024


def _lookup(name: str, patch: str | None):
    if not re.fullmatch(r'[a-zA-Z0-9_-]{1,96}', name):
        raise HTTPException(404, 'Unknown map')
    directory = os.environ.get('CS2_REPLAY_MAP_DIR') or DATA / 'replay-maps'
    try:
        root = Path(directory).expanduser().resolve()
        if patch and re.fullmatch(r'[0-9.]{1,20}', patch):
            identifier = patch.replace('.', '')
            if identifier:
                version = (root / 'versions' / identifier).resolve()
                if version.is_relative_to(root) and (version / f'{name}.mesh').is_file():
                    root = version
        path = (root / f'{name}.mesh').resolve()
        if path.parent != root or not path.is_file():
            return None, {'state': 'missing'}
        with path.open('rb') as stream:
            header = stream.read(16)
            size = os.fstat(stream.fileno()).st_size
        if len(header) != 16:
            return None, {'state': 'invalid'}
        magic, version, vertices, triangles = struct.unpack('<4sIII', header)
        if (magic != b'AWMH' or version != 1 or vertices < 3 or triangles < 1
                or size != 16 + 12 * (vertices + triangles) or size > MAX_MESH_BYTES):
            return None, {'state': 'invalid'}
    except (OSError, RuntimeError):
        return None, {'state': 'unreadable'}
    metadata = {'state': 'ready', 'format': 'AWMH-1', 'vertices': vertices, 'triangles': triangles}
    try:
        manifest_path = (root / 'manifest.json').resolve()
        if manifest_path.parent == root and manifest_path.stat().st_size <= 64_000:
            manifest = json.loads(manifest_path.read_text(encoding='utf-8'))
            if isinstance(manifest, dict) and name in (manifest.get('maps') or []):
                for key in ('patch_version', 'client_version'):
                    value = manifest.get(key)
                    if isinstance(value, (str, int)) and len(str(value)) <= 64:
                        metadata[key] = str(value)
    except (OSError, ValueError, TypeError, RuntimeError):
        pass
    return path, metadata


@router.get('/{name}/metadata')
def map_metadata(name: str, patch: str | None = None):
    return _lookup(name, patch)[1]


@router.get('/{name}/geometry')
def map_geometry(name: str, patch: str | None = None):
    path, metadata = _lookup(name, patch)
    if not path:
        raise HTTPException(404 if metadata['state'] == 'missing' else 422, 'Map mesh unavailable')
    return FileResponse(path, media_type='application/octet-stream', headers={'Cache-Control': 'no-cache'})
